-- Share PINs are stored as bcrypt hashes only ('' = no PIN). The plaintext column is
-- removed; 006 already deleted every share written before it.
ALTER TABLE shares
    DROP COLUMN pin,
    ADD COLUMN pin_hash TEXT NOT NULL DEFAULT '';
