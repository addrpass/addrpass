ALTER TABLE access_logs
    DROP COLUMN IF EXISTS label_reference,
    DROP COLUMN IF EXISTS courier_id,
    DROP COLUMN IF EXISTS reason,
    DROP COLUMN IF EXISTS outcome,
    DROP COLUMN IF EXISTS event;
ALTER TABLE delegations DROP COLUMN IF EXISTS scan_scope;
ALTER TABLE labels
    DROP CONSTRAINT IF EXISTS labels_window_order,
    DROP COLUMN IF EXISTS delivered_at,
    DROP COLUMN IF EXISTS window_end,
    DROP COLUMN IF EXISTS window_start;
