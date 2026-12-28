ALTER TABLE ai_customer_preferences
    ADD COLUMN onboarding_pending BOOLEAN NOT NULL DEFAULT FALSE;
