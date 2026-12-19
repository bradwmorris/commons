-- Keep the original conversation and event IDs. Execution-only spans stay
-- in their own ordered stream until an explicit conversation link exists.
CREATE VIEW conversation_traces WITH (security_invoker = true) AS
SELECT id, title, metadata->>'updated_at' AS updated_at,
       provenance->'capture'->>'provider' AS provider,
       provenance->'capture'->>'thread_id' AS source_id,
       provenance->'capture'->'coverage' AS coverage,
       provenance->'import' IS NOT NULL AND provenance->'import'<>'null' AS imported
FROM objects
WHERE kind='thread' AND COALESCE(provenance->>'historical_only','false')<>'true'
  AND provenance->'capture'->>'deleted_at' IS NULL AND provenance->>'deleted_at' IS NULL;

CREATE VIEW conversation_spans WITH (security_invoker = true) AS
SELECT i.thread_id AS conversation_id, i.trace_id AS execution_id, i.id,
       i.source_item_id, i.turn_id, i.position, i.kind, i.role, i.speaker_id,
       i.source_created_at, i.source_ingested_at, i.received_at,
       i.payload->>'tool_call_id' AS call_id
FROM trace_items i JOIN conversation_traces c ON c.id=i.thread_id;
