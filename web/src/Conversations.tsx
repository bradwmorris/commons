import { Communications, MessageHeader, displayContact, type Communication } from "./Communications";
import { HistoryImport } from "./HistoryImport";
import "./threadOrigins.css";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { api, request } from "./api";
import { ThreadSearch } from "./ThreadSearch";
import { NativeTrace } from "./NativeTrace";
import { ObjectReview } from "./ObjectReview";
import { ObjectId } from "./ObjectIdentity";
import { CaptureRelationships } from "./CaptureRelationships";
import { AttributionStack, ObjectTypeBadge } from "./RecordVisuals";
import { WorkspaceToolbar } from "./WorkspaceToolbar";
import { StoredText } from "./StoredText";
import { interceptNavigation, navigate } from "./routing";
import type { Identity, RecordObject, UserAttribution } from "./types";

type Coverage = { total_tokens?: number; status?: string; messages?: string; tools?: string; attachments?: string; history?: string; gaps?: string[] };
type ChatRow = { source_id?:string; id: string; title: string; provider: string; coverage: Coverage; imported: boolean; updated_at: string; participants: UserAttribution[] };
type RunRow = { participants: UserAttribution[]; id: string; kind: string; status: string; source_created_at: string | null; imported: boolean; started_at: string | null; completed_at: string | null; received_at: string; thread_title: string | null; provider: string | null; span_count: number | null };
type Item = { paired_span?: { id:string; index:number } | null; communication?: Communication; turn_id?: string; source_item_id?: string; participants: UserAttribution[]; model?: { provider?: string; id?: string }; id: string; kind: string; role: "human" | "agent" | "tool" | "system"; speaker_name: string | null; body: string;
  source_created_at: string | null; source_ingested_at: string | null; received_at: string; tool_name?: string; tool_call_id?: string;
  status?: string; artifact_ids: string[]; import_provenance: unknown;
  attachments: { id: string; title: string | null; media_type: string | null; capture_outcome: string; capture_reason: string | null; stored: boolean }[];
  correction: { reason: string; representation: unknown } | null };
type ChatDetail = { participants: UserAttribution[]; chat: { thread_id?: string; chat_id: string; provider: string; owner_id: string; coverage: Coverage; parent_chat_id: string | null; import_provenance: unknown };
  object: Pick<RecordObject, "id" | "title" | "revision" | "review_state"> & {source_title?: string}; items: Item[]; total: number; next_offset: number | null };
type RunDetail = { participants: UserAttribution[]; id: string; kind: string; status: string; parent_run_id: string | null; chat_object_id: string | null;
  actor_id: string | null; source_created_at: string | null; started_at: string | null; completed_at: string | null;
  input: unknown; trace: unknown[]; result: unknown; review: unknown; error: string | null;
  consulted_object_ids: string[]; historical_references: { object_id: string; state: string; purge_evidence: unknown[] }[];
  import_provenance: unknown };

const errorText = (cause: unknown) => cause instanceof Error ? cause.message : "Request failed. Try refreshing.";
const hasRecord = (value: unknown) => value != null && (typeof value === "string" ? !!value.trim() : typeof value === "object" ? !!Object.keys(value).length : true);
const date = (value: string | null) => value ? new Date(value).toLocaleString() : "Not recorded";
function Link({ path, children }: { path: string; children: ReactNode }) {
  return <a href={path} onClick={event => interceptNavigation(event, path)}>{children}</a>;
}
function Section({ title, children }: { title: string; children: ReactNode }) {
  return <section className="detail-section"><header><h3>{title}</h3></header>{children}</section>;
}
function JsonRecord({ value }: { value: unknown }) {
  return <pre className="source-text-preview">{JSON.stringify(value, null, 2)}</pre>;
}
function Paging({ offset, next, busy, onPage }: { offset: number; next: number | null; busy: boolean; onPage: (offset: number) => void }) {
  if (offset === 0 && next === null) return null;
  return <div className="inline-editor-actions" aria-label="Pagination">
    <button disabled={busy || offset === 0} onClick={() => onPage(Math.max(0, offset - 50))}>Previous</button>
    <span className="muted">Page {Math.floor(offset / 50) + 1}</span>
    <button disabled={busy || next === null} onClick={() => { if (next !== null) onPage(next); }}>Next</button>
  </div>;
}

export function ConversationWorkspace({ section, id, title, identity, refreshKey, onLoaded }: {
  title: string;
  section: "threads" | "traces"; id: string | null; identity: Identity; refreshKey: number; onLoaded: (value: { id: string; title: string }) => void;
}) {
  const workspace = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!id || section !== "threads") return;
    const root = workspace.current;
    const trigger = root?.querySelector<HTMLAnchorElement>(".record-open[aria-current]");
    trigger?.scrollIntoView({block: "nearest"});
    const close = root?.querySelector<HTMLButtonElement>(".close-trace");
    close?.focus({preventScroll:true});
    function escape(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.defaultPrevented || document.querySelector('[role="dialog"]')) return;
      if (event.target instanceof HTMLInputElement) return;
      navigate("/traces");
    }
    window.addEventListener("keydown", escape);
    return () => {
      window.removeEventListener("keydown", escape);
      if (trigger?.isConnected && !trigger.hasAttribute("aria-current")) trigger.focus({preventScroll:true});
    };
  }, [id, section]);
  if (section === "traces") return id
    ? <section className="trace-detail-page"><Run key={id} id={id} refreshKey={refreshKey} onLoaded={onLoaded} /></section>
    : <Collection identity={identity} section={section} refreshKey={refreshKey} />;
  if (!id && new URLSearchParams(window.location.search).get("view") === "communications") return <Communications refreshKey={refreshKey} />;
  return <div ref={workspace} className={id ? "conversation-browser inspecting" : "conversation-browser"}>
    <Collection selected={id} identity={identity} section={section} refreshKey={refreshKey} />
    {id && <aside className="conversation-reader" aria-label="Trace reader">
      <div className="reader-bar">
        <button className="close-trace" aria-label="Close trace" title="Close trace (Esc)" onClick={() => navigate("/traces")}>
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><path d="M3 3l10 10M13 3L3 13"/></svg>
        </button>
        <h1 title={title}>{title}</h1>
      </div>
      <div className="reader-body record-primary" key={id + window.location.search + window.location.hash}>
        <Conversation id={id} identity={identity} refreshKey={refreshKey} onLoaded={onLoaded} />
      </div>
    </aside>}
  </div>;
}

type OriginRow = { id:string; source_title?:string; provenance?:{ capture?:{thread_id?:string; provider?:string} } };
function titleFor(saved:string, provider:string, source?:string, id?:string) {
  if (provider !== "codex" || !/(^| — )codex conversation$/i.test(saved)) return saved;
  return source || (id ? "Codex thread · " + id.slice(-8) : saved);
}
function SourceId({value,label}:{value:string;label:string}) {
  const [message,setMessage] = useState("");
  return <button className="thread-source-id" type="button" title={"Copy " + label + " " + value}
    aria-label={"Copy " + label + " " + value} onClick={async ()=>{
      try { await navigator.clipboard.writeText(value); setMessage("Copied"); }
      catch { setMessage("Copy failed"); }
      window.setTimeout(()=>setMessage(""),1800);
    }}><span>{label}</span><code>{value}</code><span aria-live="polite">{message || "Copy"}</span></button>;
}
function Collection({ section, refreshKey, identity, selected }: { selected?: string | null; identity:Identity; section: "threads" | "traces"; refreshKey: number }) {
  const [page, setPage] = useState<{ objects?: ChatRow[]; runs?: RunRow[]; total: number; next_offset: number | null } | null>(null);
  const [offset, setOffset] = useState(0);
  const [showImport,setShowImport] = useState(false);
  const [origins,setOrigins] = useState(new Map<string,OriginRow>());
  useEffect(()=>{
    if(section!=="threads")return;
    const controller=new AbortController();
    setOrigins(new Map());
    request<{objects:OriginRow[]}>(`objects?kind=thread&sort=updated&limit=50&offset=${offset}&source_labels=1`,undefined,controller.signal)
      .then(result=>{if(!controller.signal.aborted)setOrigins(new Map(result.objects.map(x=>[x.id,x])));})
      .catch(()=>{ /* The thread list remains usable when optional metadata is unavailable. */ });
    return ()=>controller.abort();
  },[section,offset,refreshKey]);
  const [format, setFormat] = useState("all");
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    setBusy(true); setError("");
    request<NonNullable<typeof page>>(`${section}?limit=50&offset=${offset}${section === "traces" ? `&format=${format}` : ""}`).then(result => { if (active) setPage(result); })
      .catch(cause => { if (active) setError(errorText(cause)); }).finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
  }, [section, offset, format, refreshKey]);
  if (section === "threads") return <section className="list-view thread-list-view" aria-label="Conversation traces" aria-busy={busy}>
    <ThreadSearch>
      {identity.role === "admin" && identity.mode === "session" &&
        <button type="button" className="secondary" aria-expanded={showImport}
          onClick={() => setShowImport(!showImport)}>{showImport ? "Close import" : "Import history"}</button>}
      <span className="collection-count" aria-label={`${page?.total ?? 0} traces`}>{page?.total ?? 0}</span>
    </ThreadSearch>
    {showImport && identity.role === "admin" && identity.mode === "session" &&
      <div className="thread-import"><HistoryImport identity={identity}/></div>}
    {error && <p role="alert" className="form-error">{error}</p>}
    {busy && <p role="status" className="muted">Loading traces…</p>}
    <div className="record-list">{page?.objects?.map(chat => {
      const origin=origins.get(chat.id);
      const capture=origin?.provenance?.capture;
      const sourceId=chat.source_id ?? (capture?.provider===chat.provider ? capture.thread_id : undefined);
      const title=titleFor(chat.title,chat.provider,origin?.source_title,sourceId);
      const seconds = Math.max(0, Math.round((Date.now() - new Date(chat.updated_at).getTime()) / 1000));
      const updated = seconds < 60 ? "now" : seconds < 3600 ? `${Math.floor(seconds / 60)}m ago` : seconds < 86400 ? `${Math.floor(seconds / 3600)}h ago` : `${Math.floor(seconds / 86400)}d ago`;
      return <div className="record thread-origin-row" key={chat.id}>
        <a className="record-open" title={title} aria-current={selected === chat.id ? "page" : undefined} href={`/threads/${chat.id}`} aria-label={`Open ${title}`} onClick={event => interceptNavigation(event, `/threads/${chat.id}`)} />
        <span className="record-kind"><ObjectTypeBadge kind="trace" compact /></span>
        <span className="record-id"><ObjectId id={chat.id} rowPill /></span>
        <strong className="record-title">{title}</strong>
        <span className="trace-provider" title={chat.provider}>{chat.provider === "codex" ? "Codex" : chat.provider}</span>
        <span className="trace-people"><AttributionStack users={chat.participants ?? []} /></span>
        <time dateTime={chat.updated_at} title={`Updated ${date(chat.updated_at)}`}>{updated}</time>
      </div>;
    })}</div>
    {!busy && !error && page?.total === 0 && <div className="empty-list">No conversations captured.</div>}
    <Paging offset={offset} next={page?.next_offset ?? null} busy={busy} onPage={setOffset} />
  </section>;
  return <section className="list-view trace-collection" aria-label="Traces" aria-busy={busy}>
    <WorkspaceToolbar className="trace-collection-toolbar"><label><span className="sr-only">Trace format</span><select aria-label="Trace format" value={format} onChange={event => { setFormat(event.target.value); setOffset(0); }}><option value="native">Native traces</option><option value="history">Other executions</option><option value="all">All activity</option></select></label><span className="collection-count">{page?.total ?? 0} {format === "native" ? "traces" : "records"}</span></WorkspaceToolbar>
    {error && <p role="alert" className="form-error">{error}</p>}
    {busy && <p role="status" className="muted">Loading traces…</p>}
    <div className="list-group-head"><span className="status-ring" /><strong>{format === "native" ? "Traces" : format === "history" ? "Other executions" : "All activity"}</strong><span>{page?.runs?.length ?? 0}</span></div>
    <div className="record-list" aria-label="Saved traces">
      {page?.runs?.map(run => {
        const elapsed = run.started_at && run.completed_at ? new Date(run.completed_at).getTime() - new Date(run.started_at).getTime() : null;
        const duration = elapsed === null ? "Duration not recorded" : elapsed >= 1000 ? `${(elapsed / 1000).toFixed(2)} s` : `${elapsed.toFixed(1)} ms`;
        const label = run.kind === "opentelemetry" ? run.thread_title || "OpenTelemetry trace" : run.kind;
        const seconds = run.started_at ? Math.max(0, Math.round((Date.now() - new Date(run.started_at).getTime()) / 1000)) : null;
        const started = seconds === null ? "—" : seconds < 60 ? "now" : seconds < 3600 ? `${Math.floor(seconds / 60)}m ago` : seconds < 86400 ? `${Math.floor(seconds / 3600)}h ago` : `${Math.floor(seconds / 86400)}d ago`;
        return <div className="record trace-record" key={run.id}>
          <a className="record-open" href={`/traces/${run.id}`} aria-label={`Open trace ${label}, ${run.provider || "External"}, ${run.status}, ${duration}, ${date(run.started_at)}`} onClick={event => interceptNavigation(event, `/traces/${run.id}`)} />
          <span className="record-kind"><ObjectTypeBadge kind="trace" compact /></span>
          <span className="record-id"><ObjectId id={run.id} rowPill /></span>
          <span className="record-main"><span className="record-title"><strong>{label}</strong><span className={`trace-status ${run.status === "error" || run.status === "failed" ? "error" : ""}`}>{run.status}</span></span><span className="record-users"><AttributionStack users={run.participants ?? []} /></span></span>
          <p className="description-snippet">{run.provider || (run.imported ? "Imported" : "External")} · {duration}{run.span_count !== null ? ` · ${run.span_count} spans` : ""}</p>
          <time dateTime={run.started_at || undefined} title={date(run.started_at)}>{started}</time>
        </div>;
      })}
    </div>
    {!busy && !error && page?.total === 0 && <div className="empty-list">{format === "native" ? "No traces received." : "No activity saved."}</div>}
    <Paging offset={offset} next={page?.next_offset ?? null} busy={busy} onPage={setOffset} />
  </section>;
}

function Conversation({ id, identity, refreshKey, onLoaded }: { id: string; identity: Identity; refreshKey: number; onLoaded: (value: { id: string; title: string }) => void }) {
  const [page, setPage] = useState<ChatDetail | null>(null);
  const [offset] = useState(() => {
    const start = Number(new URLSearchParams(window.location.search).get("offset"));
    return Number.isSafeInteger(start) && start >= 0 && start % 50 === 0 ? start : 0;
  });
  useEffect(() => {
    if (page && window.location.hash === "#transcript") {
      document.getElementById("transcript")?.scrollIntoView();
    }
    if (page && window.location.hash.startsWith("#message-")) {
      const target = document.getElementById(window.location.hash.slice(1));
      if (!target) return;
      const row = target.querySelector<HTMLButtonElement>(".span-row");
      row?.focus({ preventScroll: true });
      row?.scrollIntoView({ block: "center" });
    }
  }, [page]);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [deleting, setDeleting] = useState(false);
  useEffect(() => {
    let active = true;
    setBusy(true); setError(""); setConfirm(false);
    request<ChatDetail>(`chats/${id}?limit=50&offset=${offset}&source_labels=1`).then(result => { if (active) { setPage(result); onLoaded({ id, title: titleFor(result.object.title,result.chat.provider,result.object.source_title,result.chat.thread_id) }); } })
      .catch(cause => { if (active) { setError(errorText(cause)); setPage(null); } }).finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
  }, [id, offset, refreshKey, onLoaded]);
  if (!page) return <p role={error ? "alert" : "status"}>{error || "Loading trace…"}</p>;
  const coverage = page.chat.coverage;
  const tokens = coverage.total_tokens;
  const reported = typeof tokens === "number" && Number.isSafeInteger(tokens) && tokens >= 0;
  const canDelete = identity.role !== "reader" && (identity.id === page.chat.owner_id || identity.role === "admin");
  return <>
    <div className="reader-meta">
      <details className="reader-info"><summary>{page.chat.provider === "codex" ? "Codex" : page.chat.provider} · {page.total} spans
        <span className="trace-token-count" title={reported ? "Total tokens reported at last sync" : "Token usage unavailable for this trace"}>
          Total tokens <b>{reported ? tokens.toLocaleString("en-US") : "—"}</b>
        </span></summary>
        {page.chat.thread_id && <SourceId value={page.chat.thread_id} label={page.chat.provider==="codex" ? "Codex ID" : "Source ID"} />}
        <div className="trace-participant-links">{(page.participants ?? []).map(user =>
          <Link key={user.user_object_id} path={`/users/${user.user_object_id}`}>{user.title}</Link>)}</div>
        <p>Coverage · {coverage.status || "unknown"}</p>
        {(["messages", "tools", "attachments", "history"] as const).map(key => <p key={key}><strong>{key}</strong> · {coverage[key] || "Not recorded"}</p>)}
        {coverage.gaps?.map((gap, index) => <p key={index}>{gap}</p>)}
      </details>
      <ObjectReview state={page.object.review_state} writable={identity.role !== "reader"} disabled={busy || deleting}
      onComplete={() => api.completeReview(page.object, async () => {
        const { object } = await request<ChatDetail>(`chats/${id}?limit=1`);
        setPage(current => current && current.object.revision <= object.revision ? { ...current, object } : current);
      })} />
    </div>
    <section id="transcript" aria-label="Conversation">
      {busy && <p role="status">Loading…</p>}
      {!page.total && <p className="muted">No visible items were supplied.</p>}
      {page.items.map(item => <TranscriptItem key={item.id} item={item} provider={page.chat.provider} />)}
      <Paging offset={offset} next={page.next_offset} busy={busy}
        onPage={start => navigate(`${window.location.pathname}?offset=${start}#transcript`)} />
    </section>
    <div id="relationships"><CaptureRelationships id={id} title={page.object.title} section="threads" refreshKey={refreshKey} /></div>
    <details className="detail-disclosure"><summary>Record details</summary><div className="properties-grid"><Property label="Object ID"><ObjectId id={id} compact /></Property><Property label="Revision">{page.object.revision}</Property></div>
      <p className="muted">Shared with all authenticated people and agents here. Speaker names are supplied attribution, not verified authorship.</p>
    </details>
    {page.chat.import_provenance != null && <details className="detail-disclosure"><summary>Original conversation history</summary><JsonRecord value={page.chat.import_provenance} /></details>}
    {error && <p role="alert" className="form-error">{error}</p>}
    {canDelete && <details className="detail-disclosure"><summary>Delete managed conversation copies</summary>
      <p className="muted">Removes this transcript, its attachments, registered raw excerpts, linked Run payloads and their stored history. Independently authored knowledge, vendor originals, downloads and historical backups may remain. Old backups can restore deleted content.</p>
      <label className="check"><input type="checkbox" checked={confirm} disabled={deleting} onChange={event => setConfirm(event.target.checked)} />I understand the managed-copy deletion boundary.</label>
      <div className="inline-editor-actions"><button className="secondary" disabled={!confirm || deleting || busy} onClick={async () => {
        setDeleting(true); setError("");
        try { await request(`chats/${id}/delete`, { expected_revision: page.object.revision, acknowledge_managed_copy_deletion: true }); navigate("/traces"); }
        catch (cause) { setError(errorText(cause)); setConfirm(false); } finally { setDeleting(false); }
      }}>{deleting ? "Deleting…" : "Delete conversation"}</button></div>
    </details>}
  </>;
}

function Run({ id, refreshKey, onLoaded }: { id: string; refreshKey: number; onLoaded: (value: { id: string; title: string }) => void }) {
  const [run, setRun] = useState<RunDetail | null>(null);
  const [correction, setCorrection] = useState<unknown>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true; setError("");
    request<{ run: RunDetail; correction: unknown }>(`runs/${id}`).then(result => { if (active) { setRun(result.run); setCorrection(result.correction); onLoaded({ id, title: result.run.kind === "opentelemetry" ? `Trace ${id.slice(0, 8)}` : result.run.kind }); } })
      .catch(cause => { if (active) { setError(errorText(cause)); setRun(null); } });
    return () => { active = false; };
  }, [id, refreshKey, onLoaded]);
  if (!run) return <p role={error ? "alert" : "status"}>{error || "Loading Run…"}</p>;
  if (run.kind === "opentelemetry") return <>
    <NativeTrace id={id} entries={run.trace} coverage={run.review} source={{ id: run.id, input: run.input, started_at: run.started_at, completed_at: run.completed_at }} context={<><AttributionStack users={run.participants ?? []} />{run.started_at && <time>{date(run.started_at)}</time>}{run.chat_object_id && <Link path={`/threads/${run.chat_object_id}`}>Source thread ↗</Link>}</>} />
  </>;
  return <>
    <AttributionStack users={run.participants ?? []} /><h1 className="detail-title">{run.kind === "opentelemetry" ? "OpenTelemetry trace" : run.kind}</h1>
    <section className="properties-block" aria-label="Run properties"><div className="properties-grid"><Property label="Type">{run.kind === "opentelemetry" ? "Trace" : "Run"}</Property><Property label="Status">{run.status}</Property><Property label="Started">{date(run.started_at)}</Property><Property label="Completed">{date(run.completed_at)}</Property></div></section>
    {run.chat_object_id && <p><Link path={`/threads/${run.chat_object_id}`}>Open source thread</Link></p>}
    {run.error && <pre className="source-text-preview run-error">{run.error}</pre>}
    {hasRecord(run.input) && <details className="detail-disclosure"><summary>Input</summary><JsonRecord value={run.input} /></details>}
    {run.kind === "opentelemetry" ? <NativeTrace id={id} entries={run.trace} coverage={run.review} /> : <details className="detail-disclosure"><summary>Trace · {run.trace.length} entries</summary>{!run.trace.length && <p className="muted">No trace supplied.</p>}{run.trace.map((entry, index) => <details className="detail-disclosure" key={index}><summary>Trace entry {index + 1}</summary><JsonRecord value={entry} /></details>)}</details>}
    {hasRecord(run.result) && <details className="detail-disclosure" open={typeof run.result === "string" && !!run.result}><summary>Result</summary>{typeof run.result === "string" ? <StoredText body={run.result} format="markdown" /> : <JsonRecord value={run.result} />}</details>}
    {hasRecord(run.review) && <details className="detail-disclosure"><summary>Review</summary><JsonRecord value={run.review} /></details>}
    {correction != null && <Section title="Correction (original preserved)"><JsonRecord value={correction} /></Section>}
    {!!run.consulted_object_ids.length && <details className="detail-disclosure"><summary>Consulted objects</summary>
      {run.consulted_object_ids.map((objectId, index) => {
        const reference = run.historical_references?.find(ref => ref.object_id === objectId);
        return <div key={index}>{!reference || reference.state === "present" ? <ObjectId id={objectId} compact /> : <>
          <p className="muted">{objectId} · {reference.state === "deleted" ? "Deleted in source history" : "Missing; cause unknown"}</p>
          {!!reference.purge_evidence.length && <details className="detail-disclosure"><summary>Retained source purge evidence</summary><JsonRecord value={reference.purge_evidence} /></details>}
        </>}</div>;
      })}
    </details>}
    <CaptureRelationships id={id} title={run.kind} section="traces" refreshKey={refreshKey} />
    <details className="detail-disclosure"><summary>Record details</summary><Property label="Run ID">{run.id}</Property><Property label="Source date">{date(run.source_created_at)}</Property></details>
    <RunHistory id={id} refreshKey={refreshKey} />
    {run.import_provenance != null && <details className="detail-disclosure"><summary>Original Run history (never resumed)</summary><JsonRecord value={run.import_provenance} /></details>}
  </>;
}

function RunHistory({ id, refreshKey }: { id: string; refreshKey: number }) {
  const [page, setPage] = useState<{ history: { id: string; action: string; occurred_at: string | null; revision: number | null }[]; next_offset: number | null } | null>(null);
  const [offset, setOffset] = useState(0);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true; setBusy(true); setError("");
    request<NonNullable<typeof page>>(`runs/${id}/history?limit=50&offset=${offset}`).then(result => { if (active) setPage(result); })
      .catch(cause => { if (active) setError(errorText(cause)); }).finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
  }, [id, offset, refreshKey]);
  return <Section title="Run history">{error && <p role="alert">{error}</p>}{busy ? <p role="status">Loading history…</p> : page && <>
    {!page.history.length && <p className="muted">No history on this page.</p>}
    {page.history.map(event => <details className="detail-disclosure" key={event.id}><summary>{event.action} · revision {event.revision ?? "unknown"} · {date(event.occurred_at)}</summary><JsonRecord value={event} /></details>)}
    <Paging offset={offset} next={page.next_offset} busy={busy} onPage={setOffset} />
  </>}</Section>;
}

function Property({ label, children }: { label: string; children: ReactNode }) {
  return <div className="property"><span>{label}</span><div>{children}</div></div>;
}

const spanIcons = {
  User: "M4 4h16v13H9l-5 4Z M8 9h8M8 13h5",
  Assistant: "M11 5 3 12l8 7v-4c5 0 8 1 10 5-1-8-4-11-10-11Z",
  Call: "M21 7a6 6 0 0 1-8 7L6 21a2 2 0 0 1-3-3l7-7a6 6 0 0 1 7-8l-4 4 1 3 3 1Z",
  Result: "M20 4v8q0 3-3 3H4m5-5-5 5 5 5",
  System: "M3 4h18v13H3Z M12 17v4m-5 0h10",
  Tool: "M4 5h16v14H4Z M7 9l3 3-3 3m6 0h4",
  Log: "M4 6h16M4 12h16M4 18h11",
};

function TranscriptItem({ item, provider }: { item: Item; provider: string }) {
  const message = item.kind === "message";
  const speaker = item.communication ? displayContact(item.communication.sender) : item.speaker_name || ({ human: "User", agent: "Assistant", tool: "Tool", system: "System" }[item.role] ?? item.role);
  const pair = item.paired_span;
  const pairPath = pair && `${window.location.pathname}?offset=${Math.floor(pair.index / 50) * 50}#message-${pair.id}`;
  const action = message ? ({ human: "User", agent: "Assistant", tool: "Tool", system: "System" } as const)[item.role]
    : item.kind === "tool_call" ? "Call" : item.kind === "tool_result" ? "Result" : "Log";
  const failed = item.status === "failed" || item.status === "error";
  const current = window.location.hash === `#message-${item.id}`;
  const [expanded, setExpanded] = useState(current);
  const actor = item.participants?.find(user => user.user_kind === (item.role === "tool" ? "agent" : item.role));
  const name = actor?.title || item.speaker_name || (item.communication || action === "User" || action === "System" ? speaker : provider);
  const preview = item.body.trimStart().slice(0, 200) || item.attachments[0]?.title || "No text";
  return <article id={`message-${item.id}`} aria-current={current ? "location" : undefined}
    className="conversation-item" aria-label={`${item.kind} from ${speaker}`}>
    <button type="button" className={failed ? "span-row failed" : "span-row"} aria-expanded={expanded}
      onClick={() => setExpanded(!expanded)} title={[name, action, item.tool_name, date(item.source_created_at)].filter(Boolean).join(" · ")}>
      {actor ? <AttributionStack users={[actor]} /> :
        <span className={action === "User" ? "user-avatar" : "user-avatar agent"} role="img" aria-label={name}>{name.slice(0, 1).toUpperCase()}</span>}
      <span className="span-action">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d={spanIcons[action]} /></svg>
        <span>{action}</span>
      </span>
      {failed && <strong>Failed</strong>}
      {item.tool_name && <span className="span-tool">{item.tool_name}</span>}
      <span className="span-preview">{preview}</span>
      <svg className="span-chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6" /></svg>
    </button>
    {expanded && <div className="span-content">
      <header>
        {item.communication ? <MessageHeader message={item.communication} /> : <>
          <strong title={speaker}>{message ? speaker : item.tool_name || "Tool"}</strong>
          {!message && <span className="muted">{item.kind.replaceAll("_", " ")}{item.status === "failed" && " · failed"}</span>}
          {pairPath && <Link path={pairPath}>{item.kind === "tool_call" ? "View result" : "View call"}</Link>}
          {message && item.source_created_at && <time dateTime={item.source_created_at} title={date(item.source_created_at)}>
            {new Date(item.source_created_at).toLocaleTimeString([], {hour:"2-digit", minute:"2-digit"})}
          </time>}
        </>}
      </header>
      {message ? <StoredText body={item.body} format={provider === "slack" ? "slack" : ["amp", "codex", "claude", "claude_code"].includes(provider) ? "markdown" : "plain_text"} />
        : <pre className="source-text-preview">{item.body}</pre>}
      {item.attachments.map(artifact => <div key={artifact.id}>
        <p>{artifact.stored ? <a href={`/api/artifacts/${artifact.id}/content`} download={artifact.media_type === "application/octet-stream" ? (item.communication && artifact.title === "original.eml" ? "original.eml" : artifact.id) : undefined} target="_blank" rel="noreferrer">{item.communication && artifact.title === "original.eml" ? "Download original email (.eml)" : <>Stored attachment · {artifact.title || artifact.id.slice(0, 8)}</>}</a> : <strong>{artifact.title || "Attachment not stored"}</strong>}{item.communication && artifact.stored && artifact.media_type === "application/octet-stream" ? null : <> · {artifact.media_type} · {artifact.capture_outcome}</>}</p>
        {artifact.capture_reason && <p className="muted">{artifact.capture_reason}</p>}
      </div>)}
      {item.correction && <details className="detail-disclosure"><summary>Correction (original preserved)</summary><p>{item.correction.reason}</p><JsonRecord value={item.correction.representation} /></details>}
      <details className="detail-disclosure transcript-metadata"><summary>{message ? "Message details" : "Source details"}</summary>
        <AttributionStack users={item.participants ?? []} />
        <p>Created {date(item.source_created_at)}{item.status && ` · ${item.status}`}</p>
        {item.role === "agent" && <p>{item.model ? `${item.model.provider ?? "Provider not recorded"} · ${item.model.id ?? "Model not recorded"}` : "Model not recorded"}</p>}
        {message && <details className="detail-disclosure"><summary>Original message text</summary><pre className="source-text-preview">{item.body}</pre></details>}
        <p className="muted">ID {item.id} · received by Commons {date(item.received_at)}{item.tool_call_id ? ` · tool call ${item.tool_call_id}` : ""}</p>
        {item.turn_id && <SourceId label="Turn ID" value={item.turn_id}/>}
        {item.source_item_id && <SourceId label="Source item" value={item.source_item_id}/>}
        <p className="muted">Original ingestion time: {date(item.source_ingested_at)}</p>
        {item.import_provenance != null && <JsonRecord value={item.import_provenance} />}
      </details>
    </div>}
  </article>;
}
