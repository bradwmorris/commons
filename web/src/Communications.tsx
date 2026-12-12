import { useEffect, useState } from "react";
import { request } from "./api";
import { interceptNavigation } from "./routing";
import "./communications.css";

const channels = { email: "Email", whatsapp: "WhatsApp", imessage: "iMessage", sms: "SMS" };
type Contact = { name?: string | null; address: string; role?: string | null };
export type Communication = {
  sender: Contact; recipients: Contact[]; direction?: "inbound" | "outbound" | null;
  subject?: string | null; reply_to?: string | null;
};

type Entry = Pick<Communication, "sender" | "direction" | "subject"> & {
  id: string; thread_id: string; title: string; channel: keyof typeof channels;
  source_created_at: string | null; received_at: string; preview: string;
  attachments: number; item_index: number;
};
type Page = { items: Entry[]; next_offset: number | null };

export function displayContact(contact: Contact) {
  const address = contact.address === "local:me" ? "Me" : contact.address.replace(/^(\d+)@s\.whatsapp\.net$/, "+$1");
  return contact.name ? `${contact.name} <${address}>` : address;
}

export function MessageHeader({ message }: { message: Communication }) {
  return <div className="message-contacts">
    <strong>{displayContact(message.sender)}</strong>
    <span className="muted">{message.direction === "outbound" ? "Sent" : message.direction === "inbound" ? "Received" : "External"} · Supplied identity</span>
    {message.subject && <div>{message.subject}</div>}
    {!!message.recipients?.length && <details>
      <summary>{message.recipients.length} {message.recipients.length === 1 ? "recipient" : "recipients"}</summary>
      {message.recipients.map((recipient, index) => <div key={index}>
        <span className="muted">{(recipient.role || "to").toUpperCase()}</span> {displayContact(recipient)}
      </div>)}
    </details>}
    {message.reply_to && <span className="muted">In reply to {message.reply_to}</span>}
  </div>;
}

export function ThreadViews({ communications }: { communications: boolean }) {
  return <nav className="communication-nav" aria-label="Thread views">
    {[["/threads", "All threads"], ["/threads?view=communications", "Communications"]].map(([path, title], i) =>
      <a key={path} href={path} aria-current={communications === Boolean(i) ? "page" : undefined}
         onClick={event => interceptNavigation(event, path)}>{title}</a>)}
  </nav>;
}

export function Communications({ refreshKey }: { refreshKey: number }) {
  const [channel, setChannel] = useState("");
  const [input, setInput] = useState("");
  const [participant, setParticipant] = useState("");
  const [offset, setOffset] = useState(0);
  const [page, setPage] = useState<Page | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams({ offset: String(offset), limit: "50" });
    if (channel) params.set("channel", channel);
    if (participant) params.set("participant", participant);
    setError(""); setPage(null);
    request<Page>(`communications?${params}`, undefined, controller.signal)
      .then(next => { if (!controller.signal.aborted) setPage(next); })
      .catch(cause => { if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "Could not load messages."); });
    return () => controller.abort();
  }, [channel, participant, offset, refreshKey]);
  return <section className="list-view thread-list-view" aria-label="Communications">
    <ThreadViews communications />
    <form className="communication-controls thread-search-form" onSubmit={event => {
      event.preventDefault(); setOffset(0); setParticipant(input.trim());
    }}>
      <label>Channel<select value={channel} onChange={event => { setOffset(0); setChannel(event.target.value); }}>
        <option value="">All channels</option>
        {Object.entries(channels).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
      </select></label>
      <label>Sender or recipient<input type="search" value={input} maxLength={512}
        placeholder="Name, email or number" onChange={event => setInput(event.target.value)} /></label>
      <button type="submit">Filter</button>
      {(input || participant || channel) && <button type="button" onClick={() => {
        setInput(""); setParticipant(""); setChannel(""); setOffset(0);
      }}>Clear</button>}
    </form>
    <div className="communication-feed">
      {error && <p role="alert">{error}</p>}
      {!page && !error && <p role="status">Loading messages…</p>}
      {page && !page.items.length && <p className="muted">{channel || participant ? "No messages match these filters." : "No communications saved yet."}</p>}
      {page?.items.map(item => {
        const path = `/threads/${item.thread_id}?offset=${Math.floor(item.item_index / 50) * 50}#message-${item.id}`;
        const date = item.source_created_at || item.received_at;
        return <a key={item.id} className="communication-entry" href={path} onClick={event => interceptNavigation(event, path)}>
          <div><span>{channels[item.channel]}</span><strong>{displayContact(item.sender)}</strong>
            <time dateTime={date}>{item.source_created_at ? "" : "Imported "}{new Date(date).toLocaleString()}</time></div>
          {item.subject || !/^(Whatsapp|Imessage|Sms|Email) · [a-f0-9]{10}$/i.test(item.title)
            ? <b>{item.subject || item.title}</b> : null}
          <p>{item.preview}</p>
          {!!item.attachments && <small>{item.attachments} {item.attachments === 1 ? "stored file" : "stored files"}</small>}
        </a>;
      })}
    </div>
    {page && (offset > 0 || page.next_offset !== null) && <div className="inline-editor-actions">
      <button disabled={!offset} onClick={() => setOffset(offset - 50)}>Newer</button>
      <span>Page {offset / 50 + 1}</span>
      <button disabled={!page.next_offset} onClick={() => setOffset(page.next_offset ?? offset)}>Older</button>
    </div>}
  </section>;
}
