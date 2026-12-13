DROP TABLE IF EXISTS stripe_events;
ALTER TABLE users ALTER COLUMN plan_resolution_limit SET DEFAULT 50;
DROP INDEX IF EXISTS idx_users_stripe_customer;
ALTER TABLE users
    DROP COLUMN IF EXISTS cancel_at_period_end,
    DROP COLUMN IF EXISTS current_period_end,
    DROP COLUMN IF EXISTS plan_interval,
    DROP COLUMN IF EXISTS subscription_status;
