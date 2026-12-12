//! External participants are unverified source labels. They are never accounts
//! and confer no privileges. Keep them in the deletable original item payload.
use super::*;

const CHANNELS: [&str; 4] = ["email", "whatsapp", "imessage", "sms"];

#[derive(Deserialize, serde::Serialize)]
#[serde(deny_unknown_fields)]
struct Contact {
    address: String,
    name: Option<String>,
    role: Option<String>,
}

impl Contact {
    fn validate(&self, sender: bool) -> Result<()> {
        bounded(&self.address, 512)?;
        if self.address.chars().any(char::is_control)
            || self
                .name
                .as_ref()
                .is_some_and(|s| s.len() > 512 || s.chars().any(char::is_control))
            || self
                .role
                .as_deref()
                .is_some_and(|r| sender || !["to", "cc", "bcc", "member"].contains(&r))
        {
            return Err(invalid("Invalid external participant"));
        }
        Ok(())
    }
}

#[derive(Deserialize, serde::Serialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Communication {
    sender: Contact,
    #[serde(default)]
    recipients: Vec<Contact>,
    subject: Option<String>,
    reply_to: Option<String>,
    direction: Option<String>,
}

pub(super) fn validate(provider: &str, item: &Item) -> Result<()> {
    let Some(c) = &item.communication else {
        return Ok(());
    };
    if !CHANNELS.contains(&provider)
        || item.kind != "message"
        || item.role != "human"
        || item.speaker_id.is_some()
        || item.model.is_some()
        || c.recipients.len() > 500
        || c.direction
            .as_deref()
            .is_some_and(|d| !matches!(d, "inbound" | "outbound"))
        || c.subject.as_ref().is_some_and(|s| s.len() > 4096)
    {
        return Err(invalid("Invalid external message metadata"));
    }
    c.sender.validate(true)?;
    for recipient in &c.recipients {
        recipient.validate(false)?;
    }
    if let Some(reply) = &c.reply_to {
        bounded(reply, 300)?;
    }
    Ok(())
}

#[derive(Deserialize, Default)]
#[serde(default, deny_unknown_fields)]
pub struct Filter {
    channel: Option<String>,
    participant: Option<String>,
    offset: i64,
    limit: Option<i64>,
}

pub async fn timeline(
    State(app): State<App>,
    headers: HeaderMap,
    Query(q): Query<Filter>,
) -> Result<Json<Value>> {
    let limit = q.limit.unwrap_or(50);
    if !(1..=100).contains(&limit)
        || q.offset < 0
        || q.offset > i64::MAX - limit
        || q.channel.as_deref().is_some_and(|s| !CHANNELS.contains(&s))
    {
        return Err(invalid("Invalid channel or page"));
    }
    if let Some(p) = &q.participant {
        bounded(p, 512)?;
    }
    let mut tx = app.db.begin().await?;
    actor(&app, &headers, &mut tx, false).await?;
    let channels = q
        .channel
        .as_deref()
        .map_or_else(|| CHANNELS.to_vec(), |s| vec![s]);
    // Do not duplicate personal addresses in a materialized contact index.
    // Resolve the thread page only for the bounded slice of matching items.
    let mut rows = sqlx::query_scalar::<_,Value>(r#"
        WITH page AS MATERIALIZED (
          SELECT i.id, i.thread_id, i.position, i.source_created_at, i.received_at,
                 o.title, o.provenance->'capture'->>'provider' AS channel
          FROM trace_items i JOIN objects o ON o.id=i.thread_id
          WHERE o.kind='thread' AND i.kind='message'
            AND o.provenance->'capture'->>'deleted_at' IS NULL
            AND o.provenance->>'deleted_at' IS NULL
            AND COALESCE(o.provenance->>'historical_only','false')<>'true'
            AND o.provenance->'capture'->>'provider' = ANY($1::text[])
            AND jsonb_typeof(i.payload->'communication')='object'
            AND ($2::text IS NULL OR EXISTS (
                SELECT FROM jsonb_array_elements(
                    jsonb_build_array(i.payload#>'{communication,sender}') ||
                    COALESCE(i.payload#>'{communication,recipients}','[]'::jsonb)
                ) AS p
                WHERE strpos(lower(p->>'address'), lower($2)) > 0
                   OR strpos(lower(p->>'name'), lower($2)) > 0
            ))
          ORDER BY COALESCE(i.source_created_at, i.received_at) DESC, i.id
          LIMIT $3 OFFSET $4
        )
        SELECT jsonb_build_object(
            'id', p.id, 'thread_id', p.thread_id, 'title', p.title, 'channel', p.channel,
            'source_created_at', p.source_created_at, 'received_at', p.received_at,
            'sender', i.payload#>'{communication,sender}',
            'subject', i.payload#>>'{communication,subject}',
            'direction', i.payload#>>'{communication,direction}',
            'preview', left(i.payload->>'body', 240),
            'attachments', jsonb_array_length(COALESCE(i.payload->'artifact_ids','[]'::jsonb)),
            'item_index', (SELECT count(*) FROM trace_items before_item
                            WHERE before_item.thread_id=p.thread_id AND before_item.position<p.position)
        )
        FROM page p JOIN trace_items i ON i.id=p.id
        ORDER BY COALESCE(p.source_created_at,p.received_at) DESC, p.id
    "#)
    .bind(channels)
    .bind(q.participant)
    .bind(limit+1)
    .bind(q.offset)
    .fetch_all(&mut *tx).await?;
    let next = (rows.len() > limit as usize).then_some(q.offset + limit);
    rows.truncate(limit as usize);
    Ok(Json(json!({"items":rows,"next_offset":next})))
}
