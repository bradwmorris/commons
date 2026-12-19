import { useId, type ReactNode } from "react";
import { request } from "./api";
import { ExcerptSource } from "./Research";
import type { Artifact, Fields, RecordObject } from "./types";

export const noteTypes = [
  { value: "original", label: "Idea" },
  { value: "excerpt", label: "Excerpt" },
] as const;
export type NoteIntent = typeof noteTypes[number]["value"];

export function NoteTypeIcon({ intent }: { intent: NoteIntent }) {
  return <svg className="note-type-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {intent === "original"
      ? <path d="M9 18h6m-5 3h4m-5-6c0-1.6-3-2.8-3-6a6 6 0 1 1 12 0c0 3.2-3 4.4-3 6" />
      : <path d="M10 11H5m5 0v5H5v-5c0-3 1.5-5 4-6m10 6h-5m5 0v5h-5v-5c0-3 1.5-5 4-6" />}
  </svg>;
}

export function NoteTypeBadge({ value, fallback = null }: { value: unknown; fallback?: ReactNode }) {
  const option = noteTypes.find(option => option.value === value);
  return option ? <span className="note-type-label" role="img" aria-label={option.label} title={option.label}><NoteTypeIcon intent={option.value} /></span> : fallback;
}

export function NoteType({ value, onChange, required = false, disabled = false }: {
  value: unknown; onChange: (value: NoteIntent) => void; required?: boolean; disabled?: boolean;
}) {
  const group = useId();
  return <fieldset className="note-type" disabled={disabled}>
    <legend className="sr-only">Note type</legend>
    {noteTypes.map(option => <label key={option.value} title={option.label}>
      <input type="radio" aria-label={option.label} name={group} value={option.value} required={required}
        checked={value === option.value} onChange={() => onChange(option.value)} />
      <span><NoteTypeIcon intent={option.value} /></span>
    </label>)}
  </fieldset>;
}

export type PassageDraft = { document: string; passage: string };
export const emptyPassage = { document: "", passage: "" };

export function NoteSourceFields({ draft, change }: { draft: PassageDraft; change: (draft: PassageDraft) => void }) {
  return <details className="detail-disclosure note-source-fields" open onInvalid={event => { event.currentTarget.open = true; }}>
    <summary>Source passage</summary>
    <label className="research-field">Source document
      <input required value={draft.document} placeholder="Paste the Commons document link"
        onChange={event => change({ ...draft, document: event.target.value })} />
    </label>
    <label className="research-field">Original passage
      <textarea value={draft.passage} placeholder="Paste the original wording if you edited the excerpt"
        onChange={event => change({ ...draft, passage: event.target.value })} />
    </label>
  </details>;
}

export async function findSourcePassage(draft: PassageDraft, body: string): Promise<Fields> {
  const document = draft.document.trim().split(/[?#]/, 1)[0].replace(/\/$/, "");
  const id = document.match(/(?:^|\/artifacts\/)([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/i)?.[1];
  if (!id) throw new Error("Paste a link to the original Commons document.");
  const { artifact } = await request<{ artifact: Artifact }>(`artifacts/${id}`);
  const passage = draft.passage || body;
  const offset = artifact.body?.indexOf(passage) ?? -1;
  if (!passage.trim() || offset === -1 || artifact.body === null) {
    throw new Error("Paste the exact original passage from the source document.");
  }
  if (artifact.body.indexOf(passage, offset + 1) !== -1) {
    throw new Error("This passage appears more than once. Paste a longer selection to identify the source.");
  }
  const start = Array.from(artifact.body.slice(0, offset)).length;
  return {
    source_artifact_id: artifact.id,
    source_locator: { kind: "text_offset", start, end: start + Array.from(passage).length },
  };
}

export function NoteTypeDetails({ object }: { object: RecordObject }) {
  return <div className="note-type-details">
    <NoteTypeBadge value={object.fields.intent} />
    {typeof object.fields.source_artifact_id === "string" &&
      <ExcerptSource key={object.fields.source_artifact_id} object={object} simple />}
  </div>;
}
