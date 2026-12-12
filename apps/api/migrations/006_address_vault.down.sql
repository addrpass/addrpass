-- Restores the plaintext columns. Encrypted addresses cannot be decrypted in SQL,
-- so they are deleted, together with everything that depends on them.
DELETE FROM addresses;

ALTER TABLE addresses
    DROP COLUMN encrypted_fields,
    ADD COLUMN line1 TEXT NOT NULL,
    ADD COLUMN line2 TEXT NOT NULL DEFAULT '',
    ADD COLUMN city TEXT NOT NULL,
    ADD COLUMN state TEXT NOT NULL DEFAULT '',
    ADD COLUMN post_code TEXT NOT NULL,
    ADD COLUMN country TEXT NOT NULL,
    ADD COLUMN phone TEXT NOT NULL DEFAULT '';

ALTER TABLE users DROP COLUMN address_key;
