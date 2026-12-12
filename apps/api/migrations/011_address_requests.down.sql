DELETE FROM access_logs WHERE event = 'export';

ALTER TABLE access_logs
    DROP CONSTRAINT access_logs_event_check,
    ADD CONSTRAINT access_logs_event_check CHECK (event IN ('resolve', 'scan', 'delivered')),
    DROP COLUMN reader_name,
    DROP COLUMN reader_user_id;

DROP INDEX idx_shares_grantee_user_id;
DROP INDEX idx_shares_request_answer;

-- A pass that answered a request has no public reader; without the grantee
-- column nobody could read it, so it goes with the request.
DELETE FROM shares WHERE grantee_user_id IS NOT NULL OR request_id IS NOT NULL;

ALTER TABLE shares
    DROP COLUMN answered_at,
    DROP COLUMN grantee_user_id,
    DROP COLUMN request_id;

DROP TABLE address_requests;
