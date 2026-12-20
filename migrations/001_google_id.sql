-- Migracija za postojeće baze: podrška za Google prijavu.
-- (Nove baze dobivaju stupac preko schema.sql.)
ALTER TABLE users ADD COLUMN IF NOT EXISTS google_id text UNIQUE;
