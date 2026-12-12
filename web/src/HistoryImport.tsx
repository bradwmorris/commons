import { useState } from "react";
import { api, request } from "./api";
import type { Identity } from "./types";

type Item = {
  id: string; source_item_id: string; turn_id: string; position: number;
  kind: string; role: string; body: string; source_created_at: string | null;
  speaker_id: null; artifact_ids: never[]; tool_name: string | null;
  tool_call_id: string | null; status: string | null;
};
type Source = { provider: string; namespace: string; thread_id: string };
type Batch = {
  source: Source; title: string; batch_id: string; history: true; contract_version: string;
  items: Item[]; attachments: never[]; runs: never[]; chat_id?: string;
  coverage: { status: string; messages: string; tools: string; attachments: string; history: string; gaps: string[] };
};
type Packet = {
  format: string; origin: string; installation: string; anchor: string;
  existing: string | null; batches: Batch[]; prior: Record<string, string>;
};
type Thread = { id: string; revision: number; archived_at?: string; provenance: { capture?: Source & { deleted_at?: string } } };
type Page = { object: Thread; items: Item[]; next_offset: number | null; total: number };
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const same = (a: Source, b: Source) => a.provider === b.provider && a.namespace === b.namespace && a.thread_id === b.thread_id;
const keys = (o: object, names: string) => Object.keys(o).every(k => names.split(" ").includes(k));
function check(ok: unknown): asserts ok { if (!ok) throw new Error("Import held"); }

export function validatePacket(p: Packet, origin: string, installation: string) {
  check(p.format === "commons.history-review/1" && p.origin === origin && p.installation === installation);
  check(uuid.test(p.anchor) && (p.existing === null || uuid.test(p.existing)) && p.batches.length > 0);
  const first = p.batches[0], ids = new Set<string>(), positions = new Set<number>(), batches = new Set<string>();
  check(first.source.provider === "codex" && uuid.test(first.source.thread_id) && first.source.namespace.trim());
  check(first.title.trim() && first.title.length <= 200);
  for (const b of p.batches) {
    check(keys(b, "contract_version source title batch_id history items attachments runs coverage chat_id"));
    check(b.contract_version === "commons.capture/1" && b.history === true && (b.chat_id ?? null) === p.existing);
    check(keys(b.source, "provider namespace thread_id") && same(first.source, b.source) && b.title === first.title);
    check(!batches.has(b.batch_id) && /^[a-f0-9]{64}$/.test(b.batch_id));
    batches.add(b.batch_id);
    check(Array.isArray(b.runs) && Array.isArray(b.attachments) && !b.runs.length && !b.attachments.length);
    check(keys(b.coverage, "status messages tools attachments history gaps") && b.coverage.status === "partial" && Array.isArray(b.coverage.gaps));
    check(Array.isArray(b.items) && b.items.length > 0 && b.items.length <= 200);
    for (const x of b.items) {
      check(keys(x, "id source_item_id turn_id position kind role body source_created_at speaker_id artifact_ids tool_name tool_call_id status"));
      check(uuid.test(x.id) && uuid.test(x.turn_id) && typeof x.body === "string" && x.speaker_id === null && !x.artifact_ids.length);
      check(typeof x.source_item_id === "string" && x.source_item_id.length && !ids.has(x.source_item_id));
      check(Number.isSafeInteger(x.position) && x.position >= 0 && !positions.has(x.position));
      check(["message","tool_call","tool_result"].includes(x.kind) && ["human","agent","tool"].includes(x.role));
      ids.add(x.source_item_id); positions.add(x.position);
    }
  }
  return p;
}

async function fingerprint(x: Item) {
  const value = JSON.stringify([x.source_item_id, x.turn_id, x.role, x.kind, x.body, x.position]);
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes), v => v.toString(16).padStart(2,"0")).join("");
}
async function session(identity: Identity) {
  const me = await api.me();
  check(me.role === "admin" && me.mode === "session" && me.id === identity.id);
}
async function lookup(p: Packet) {
  const source = p.batches[0].source;
  let offset: number | null = 0, found: string | null = null, anchor = false;
  const seen = new Set<string>();
  while (offset !== null) {
    const page: { objects: Thread[]; total: number; next_offset: number | null } =
      await request("objects?kind=thread&limit=200&offset=" + offset);
    for (const o of page.objects) {
      check(!seen.has(o.id)); seen.add(o.id);
      if (o.id === p.anchor) anchor = true;
      const c = o.provenance.capture;
      if (c?.provider === source.provider && c.thread_id === source.thread_id) {
        check(!found && same(c, source) && !o.archived_at && !c.deleted_at && uuid.test(o.id));
        found = o.id;
      }
    }
    check(page.next_offset === null || page.next_offset > offset);
    offset = page.next_offset;
    if (offset === null) check(seen.size === page.total);
  }
  check(anchor && (!p.existing || found === p.existing));
  return found;
}
async function inspect(p: Packet, id: string | null) {
  const saved = new Map<string,Item>();
  let offset: number | null = id ? 0 : null, revision: number | undefined;
  while (offset !== null) {
    const page: Page = await request("threads/" + id + "?limit=200&offset=" + offset);
    const o = page.object, cap = o.provenance.capture;
    check(o.id === id && cap && same(cap, p.batches[0].source) && !o.archived_at && !cap.deleted_at);
    check(revision === undefined || revision === o.revision); revision = o.revision;
    for (const x of page.items) { check(!saved.has(x.source_item_id)); saved.set(x.source_item_id,x); }
    check(page.next_offset === null || page.next_offset > offset);
    offset = page.next_offset;
    if (offset === null) check(saved.size === page.total);
  }
  const positions = new Set<number>();
  for (const [key, hash] of Object.entries(p.prior)) {
    const item = saved.get(key);
    check(item && await fingerprint(item) === hash);
    saved.delete(key); positions.add(item.position);
  }
  const missing = new Set<string>();
  for (const b of p.batches) {
    let count = 0;
    for (const x of b.items) {
      check(!positions.has(x.position));
      const old = saved.get(x.source_item_id);
      if (!old) continue;
      check(old.id === x.id && old.tool_call_id === x.tool_call_id && old.tool_name === x.tool_name &&
        old.status === x.status && old.speaker_id === x.speaker_id && await fingerprint(old) === await fingerprint(x));
      count++; saved.delete(x.source_item_id);
    }
    check(count === 0 || count === b.items.length);
    if (!count) missing.add(b.batch_id);
  }
  check(saved.size === 0);
  return missing;
}

export function HistoryImport({identity}: {identity: Identity}) {
  const [packet,setPacket] = useState<Packet | null>(null);
  const [busy,setBusy] = useState(false), [reviewed,setReviewed] = useState(false);
  const [status,setStatus] = useState("Choose a local review file. Nothing is sent until you confirm.");
  if (identity.mode !== "session" || identity.role !== "admin") return null;
  async function open(file: File) {
    setBusy(true);setPacket(null);setReviewed(false);
    try {
      check(file.size <= 64 * 1024 * 1024);
      const health = await request<{branding: {name: string}}>("health");
      const p = validatePacket(JSON.parse(await file.text()), location.origin, health.branding.name);
      await session(identity);
      const missing = await inspect(p, await lookup(p));
      setPacket(p);
      setStatus(missing.size ? missing.size + (missing.size === 1 ? " batch" : " batches") + " to import. Review the visible content below." : "Already verified. No changes needed.");
    } catch { setStatus("File held. Check the installation, session, source identity and existing records."); }
    finally { setBusy(false); }
  }
  async function submit(p: Packet) {
    setBusy(true);setReviewed(false);setStatus("Checking existing items…");
    try {
      await session(identity);
      let id = await lookup(p), missing = await inspect(p,id), written = 0;
      for (const b of p.batches) {
        if (!missing.has(b.batch_id)) continue;
        await session(identity);
        const ack = await request<{chat_id:string}>("capture", b);
        check(uuid.test(ack.chat_id) && (!id || ack.chat_id === id));
        id = ack.chat_id; missing = await inspect(p,id);
        check(!missing.has(b.batch_id)); written++;
        setStatus(written + " batches verified.");
      }
      check(id && !missing.size);
      setStatus(written ? "Import verified. No batches remain." : "Already verified. No changes needed.");
    } catch { setStatus("Stopped. Reopen this file to check saved items before retrying.");setPacket(null); }
    finally { setBusy(false); }
  }
  return <section className="section">
    <h2>Import conversation history</h2>
    <p>Everyone signed in to this installation can read imported conversations.</p>
    <label>Review file <input type="file" disabled={busy} accept=".json" onChange={event=>{
      const f=event.target.files?.[0];event.target.value="";if(f)void open(f);
    }}/></label>
    <p role="status">{status}</p>
    {packet && <>
      <h3>{packet.batches[0].title}</h3>
      <p>{packet.installation} · Codex thread <code>{packet.batches[0].source.thread_id}</code></p>
      <div style={{maxHeight:"40vh",overflow:"auto"}}>
        {packet.batches.map(b=><details key={b.batch_id}><summary>{b.items.length} {b.items.length === 1 ? "item" : "items"}</summary>
          <pre style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{JSON.stringify(b,null,2)}</pre>
        </details>)}
      </div>
      <label className="check"><input type="checkbox" disabled={busy} checked={reviewed} onChange={e=>setReviewed(e.target.checked)}/> I checked the destination, privacy and deletion history.</label>
      <button disabled={busy || !reviewed} onClick={()=>void submit(packet)}>Import reviewed history</button>
    </>}
  </section>;
}
