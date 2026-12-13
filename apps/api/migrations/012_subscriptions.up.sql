-- Paid plans through Stripe: what the account's subscription looks like now,
-- and which webhook events have been handled.
ALTER TABLE users
    ADD COLUMN subscription_status TEXT,
    ADD COLUMN plan_interval TEXT CHECK (plan_interval IN ('month', 'year')),
    ADD COLUMN current_period_end TIMESTAMPTZ,
    ADD COLUMN cancel_at_period_end BOOLEAN NOT NULL DEFAULT FALSE;

-- One account per Stripe customer: a webhook finds its account by it.
CREATE UNIQUE INDEX idx_users_stripe_customer ON users (stripe_customer_id) WHERE stripe_customer_id IS NOT NULL;

-- The free plan went from 50 to 250 resolutions a month.
ALTER TABLE users ALTER COLUMN plan_resolution_limit SET DEFAULT 250;
UPDATE users SET plan_resolution_limit = 250 WHERE plan = 'free' AND plan_resolution_limit = 50;

-- Stripe delivers an event at least once. processed_at is set when its work
-- is done; an event seen again after that is acknowledged and skipped.
CREATE TABLE stripe_events (
    id TEXT PRIMARY KEY,
    type TEXT NOT NULL,
    received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    processed_at TIMESTAMPTZ
);
