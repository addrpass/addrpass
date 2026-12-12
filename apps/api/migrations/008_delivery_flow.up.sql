-- Delivery flow: carrier labels get a delivery window and a delivered marker,
-- delegations can grant a windowed "scan" scope, and the access log records
-- which kind of event happened, to whom, and how it ended.

ALTER TABLE labels
    ADD COLUMN window_start TIMESTAMPTZ,
    ADD COLUMN window_end TIMESTAMPTZ,
    ADD COLUMN delivered_at TIMESTAMPTZ,
    ADD CONSTRAINT labels_window_order
        CHECK (window_start IS NULL OR window_end IS NULL OR window_start < window_end);

-- What a courier scan may reveal for this delegation (NULL = scanning not granted).
-- `scope` keeps governing what normal token resolution returns.
ALTER TABLE delegations
    ADD COLUMN scan_scope TEXT
        CHECK (scan_scope IS NULL OR scan_scope IN ('full', 'delivery', 'zone', 'verify'));

ALTER TABLE access_logs
    ADD COLUMN event TEXT NOT NULL DEFAULT 'resolve'
        CHECK (event IN ('resolve', 'scan', 'delivered')),
    ADD COLUMN outcome TEXT NOT NULL DEFAULT 'allowed'
        CHECK (outcome IN ('allowed', 'refused')),
    ADD COLUMN reason TEXT NOT NULL DEFAULT '',
    ADD COLUMN courier_id TEXT NOT NULL DEFAULT '',
    ADD COLUMN label_reference TEXT NOT NULL DEFAULT '';
