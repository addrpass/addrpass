-- Hashed PINs cannot be recovered; shares that had a PIN lose it.
ALTER TABLE shares
    DROP COLUMN pin_hash,
    ADD COLUMN pin TEXT NOT NULL DEFAULT '';
