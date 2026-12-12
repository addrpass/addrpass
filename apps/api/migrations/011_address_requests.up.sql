-- Address requests: a collector publishes one link, and each person who
-- answers it issues a pass that only the collector can read.
--
-- address_requests         the collector's request (title, note, scope asked for)
-- shares.request_id        the request this pass answers (NULL for ordinary passes)
-- shares.grantee_user_id   the one person allowed to read it (the collector)
-- shares.answered_at       when the answer was given or last changed
-- access_logs.reader_*     the person who read; 'export' marks a read into a file
--
-- Deleting a request, or the collector's account, keeps the answerer's pass and
-- its log (the columns go NULL); the service revokes those passes first.

CREATE TABLE address_requests (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token TEXT UNIQUE NOT NULL,
    title TEXT NOT NULL,
    note TEXT NOT NULL DEFAULT '',
    scope TEXT NOT NULL CHECK (scope IN ('full', 'delivery', 'zone', 'verify')),
    closes_at TIMESTAMPTZ,
    closed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_address_requests_user_id ON address_requests(user_id);

ALTER TABLE shares
    ADD COLUMN request_id UUID REFERENCES address_requests(id) ON DELETE SET NULL,
    ADD COLUMN grantee_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
    ADD COLUMN answered_at TIMESTAMPTZ;

-- One answer per person per request.
CREATE UNIQUE INDEX idx_shares_request_answer ON shares(request_id, user_id) WHERE request_id IS NOT NULL;
CREATE INDEX idx_shares_grantee_user_id ON shares(grantee_user_id) WHERE grantee_user_id IS NOT NULL;

ALTER TABLE access_logs
    ADD COLUMN reader_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
    ADD COLUMN reader_name TEXT NOT NULL DEFAULT '',
    DROP CONSTRAINT access_logs_event_check,
    ADD CONSTRAINT access_logs_event_check CHECK (event IN ('resolve', 'scan', 'delivered', 'export'));
