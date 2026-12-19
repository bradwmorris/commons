import { NoteTypeBadge } from "./NoteType";
import type { ReactNode } from "react";
// Collection presentation adapted from Context 91b31f4 (MIT); see ../CONTEXT-LICENSE.
import { DescriptionSnippet } from "./DescriptionSnippet";
import { ObjectId } from "./ObjectIdentity";
import { AttributionStack, ObjectTypeBadge, TaskStatusBadge } from "./RecordVisuals";
import { TaskAttribution, TaskEstimate, TaskIssueLink, TaskProject, TaskReadiness, taskOf } from "./TaskIdentity";
import { formatTaskDueDate, type TaskDateGroup } from "./taskDateGroups";
import { endpointPath, interceptNavigation, sections, type Section } from "./routing";
import type { ObjectVisual, RecordObject } from "./types";

export function RecordList({ atomicNotes, objects, groups, visuals, section, now, loading, error, query, children, backlog = null, backlogOnly = false }: {
  atomicNotes?: boolean; objects: readonly RecordObject[]; groups: TaskDateGroup[] | null;
  visuals: ReadonlyMap<string, ObjectVisual>; section: Section; now: Date;
  loading: boolean; error: string; query: string; children?: ReactNode; backlog?: readonly RecordObject[] | null; backlogOnly?: boolean;
}) {
  const renderRecord = (object: RecordObject, parked = false) => {
    const task = object.kind === "task" ? taskOf(object) : null;
    const seconds = Math.max(0, Math.round((now.getTime() - new Date(object.metadata.created_at ?? "").getTime()) / 1000));
    const created = !Number.isFinite(seconds) ? "—" : seconds < 60 ? "now" : seconds < 3600 ? `${Math.floor(seconds / 60)}m ago` : seconds < 86400 ? `${Math.floor(seconds / 3600)}h ago` : `${Math.floor(seconds / 86400)}d ago`;
    const path = endpointPath(object);
    return <div className={section === "tasks" && task ? "record task-list-record" : "record"} key={object.id}>
      <a className="record-open" href={path} onClick={event => interceptNavigation(event, path)} aria-label={`Open ${object.title}`} />
      <span className="record-kind">{section === "tasks" && task ? <TaskProject task={task} /> : atomicNotes && object.kind === "note" ? <NoteTypeBadge value={object.fields.intent} fallback={<ObjectTypeBadge kind="note" compact />} /> : <ObjectTypeBadge kind={object.kind} compact />}</span>
      <span className="record-id"><ObjectId id={object.id} rowPill /></span>
      <span className="record-main"><span className="record-title"><strong>{object.title}</strong>{task && <TaskStatusBadge status={task.status} />}</span><span className="record-source" />
        <span className="record-users">{task ? <>{section !== "tasks" && <TaskProject task={task} />}<TaskAttribution task={task} visuals={visuals} /><TaskIssueLink url={task.github_issue_url} /><TaskReadiness task={task} /></> : <AttributionStack users={visuals.get(object.id)?.users ?? (visuals.get(object.metadata.created_by ?? "")?.users ?? []).map(user => ({ ...user, role: "created by" }))} />}</span>
      </span><DescriptionSnippet description={object.description} />
      {section === "tasks" && task ? <span className="task-row-timing">
        <TaskEstimate object={object} />
        {parked ? <span>{String(object.fields.priority)} priority</span> : <time dateTime={task.due_at || undefined} title={task.due_at ? new Date(task.due_at).toLocaleString() : undefined}>{formatTaskDueDate(task.due_at)}</time>}
      </span> : <time dateTime={object.metadata.created_at ?? ""}>{created}</time>}
    </div>;
  };
  const byId = new Map(objects.map(object => [object.id, object]));
  const count = groups ? groups.reduce((sum, group) => sum + group.tasks.length, 0) : objects.length;
  return <section className={backlogOnly ? "board-backlog" : "list-view"} aria-label={`${section} records`} aria-busy={loading}>
    {loading && <p className="muted" role="status">Loading {sections[section].toLowerCase()}…</p>}
    {!backlogOnly && (groups ? <div className="task-date-groups">{groups.map(group => <section className="task-date-group" aria-label={`${group.label} tasks`} key={group.key}><div className="list-group-head"><strong>{group.label}</strong><span>{group.tasks.length}</span></div><div className="record-list">{group.tasks.map(task => renderRecord(byId.get(task.object_id)!))}</div></section>)}</div> : <><div className="list-group-head"><span className="status-ring" /><strong>{section === "objects" ? "Objects" : section === "inbox" ? "Awaiting review" : `All ${sections[section].toLowerCase()}`}</strong><span>{count}</span></div><div className="record-list">{objects.map(object => renderRecord(object))}</div></>)}
    {!loading && backlog && <details className="task-backlog">
      <summary>Backlog <span>{backlog.length}</span></summary>
      {backlog.length ? <div className="record-list">{backlog.map(object => renderRecord(object, true))}</div> : <p className="muted">No backlog tasks.</p>}
    </details>}
    {!backlogOnly && !loading && !error && count === 0 && !backlog?.length && <div className="empty-list">{query.trim() ? section === "inbox" ? "No pending Objects match your search." : "No active objects match your search." : section === "inbox" ? "Inbox is empty." : "Nothing here yet."}</div>}
    {children}
  </section>;
}
