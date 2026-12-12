-- An authorization code belongs to the OAuth app that requested it, so it can
-- only be exchanged by that app and stops working when the app is revoked.
-- Codes live ten minutes; rows written before this migration cannot be exchanged.
ALTER TABLE authorization_codes ADD COLUMN client_id TEXT NOT NULL DEFAULT '';
