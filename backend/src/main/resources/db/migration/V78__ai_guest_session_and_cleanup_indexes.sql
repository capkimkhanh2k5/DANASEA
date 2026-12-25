ALTER TABLE ai_conversations
    ADD COLUMN IF NOT EXISTS guest_token_hash VARCHAR(128);

CREATE INDEX IF NOT EXISTS idx_ai_conversations_guest_updated_at
    ON ai_conversations (user_id, updated_at);
