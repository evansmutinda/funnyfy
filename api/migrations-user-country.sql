-- Country of the connection that reaches the API (from Vercel's x-vercel-ip-country header).
-- Stored once per user, the first time an authenticated request arrives.
-- Safe to run more than once. The API also adds this column automatically if it is missing.

ALTER TABLE users ADD COLUMN IF NOT EXISTS country_code TEXT;

COMMENT ON COLUMN users.country_code IS
  'ISO 3166-1 alpha-2 country of the network connection at first authenticated request. Approximate; not GPS.';
