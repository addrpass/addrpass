-- Envelope encryption for the address vault.
--
-- users.address_key           per-user data key, wrapped (AES-256-GCM) under ADDRESS_KEK
-- addresses.encrypted_fields  JSON of the personal fields, sealed (AES-256-GCM) under the
--                             owner's data key with the address id as additional data
--
-- The plaintext columns are removed. SQL cannot encrypt them, so addresses written
-- before this migration are deleted, together with their shares, delegations, labels
-- and access logs (ON DELETE CASCADE). This was run before the service had users.
DELETE FROM addresses;

ALTER TABLE users ADD COLUMN address_key BYTEA;

ALTER TABLE addresses
    DROP COLUMN line1,
    DROP COLUMN line2,
    DROP COLUMN city,
    DROP COLUMN state,
    DROP COLUMN post_code,
    DROP COLUMN country,
    DROP COLUMN phone,
    ADD COLUMN encrypted_fields BYTEA NOT NULL;
