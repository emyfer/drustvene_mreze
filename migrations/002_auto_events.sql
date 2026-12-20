-- Migracija za postojeće baze: automatski prijedlozi druženja u grupama.
-- (Nove baze dobivaju ovo preko schema.sql.)

-- true = druženje je stvorila aplikacija; smiju ga uređivati i brisati svi članovi grupe
ALTER TABLE events ADD COLUMN IF NOT EXISTS is_auto boolean NOT NULL DEFAULT false;

-- Zapis kad je koji dnevni posao zadnji put pokrenut (da se ne pokrene dvaput u danu,
-- ni kad radi više backend instanci nad istom bazom)
CREATE TABLE IF NOT EXISTS scheduled_jobs (
  name         text PRIMARY KEY,
  last_run_on  date NOT NULL
);
