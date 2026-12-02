-- Start with an empty Inbox on upgrade. Only subsequent inserts are pending.
ALTER TABLE objects ADD COLUMN review_state text NOT NULL DEFAULT 'processed'
    CHECK (review_state IN ('inbox', 'processed'));
ALTER TABLE objects ALTER COLUMN review_state SET DEFAULT 'inbox';
CREATE INDEX objects_inbox_recent ON objects ((metadata->>'created_at') DESC NULLS LAST, id)
    WHERE review_state = 'inbox';
