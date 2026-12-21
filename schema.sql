CREATE EXTENSION IF NOT EXISTS citext; -- ekstenzija koja ne razlikuje mala i velika slova (Ana@Gmail.cOM == ana@gmail.com)

-- ---------- Enumi ----------------------------------------------------
CREATE TYPE group_role         AS ENUM ('owner', 'admin', 'member');
CREATE TYPE invitation_status  AS ENUM ('pending', 'accepted', 'declined', 'revoked');
CREATE TYPE event_status       AS ENUM ('proposed', 'confirmed', 'cancelled', 'finished');
CREATE TYPE vote_choice        AS ENUM ('yes', 'no', 'maybe');

-- ---------- Pomoćna funkcija: updated_at -----------------------------
CREATE FUNCTION set_updated_at() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END $$;

-- ---------- Korisnici -------------------------------------------------
CREATE TABLE users (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email          citext NOT NULL UNIQUE,
  password_hash  text,                                   -- NULL ako se koristi samo OAuth
  google_id      text UNIQUE,                            -- Google "sub"; NULL ako se ne koristi Google prijava
  display_name   text NOT NULL,
  username       citext NOT NULL UNIQUE,                 -- jedinstven, case-insensitive (@korisnik)
  bio            text,
  timezone       text NOT NULL DEFAULT 'Europe/Zagreb',  -- IANA zona
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER users_updated_at BEFORE UPDATE ON users
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ---------- Grupe ------------------
CREATE TABLE groups (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name         text NOT NULL,
  description  text,
  created_by   uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  deleted_at   timestamptz
);
CREATE TRIGGER groups_updated_at BEFORE UPDATE ON groups
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Članstvo postoji samo za prihvaćene pozive. Izlazak/uklanjanje = brisanje retka.
CREATE TABLE group_members (
  group_id   uuid NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  user_id    uuid NOT NULL REFERENCES users(id)  ON DELETE CASCADE,
  role       group_role NOT NULL DEFAULT 'member',
  joined_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (group_id, user_id)
);
CREATE INDEX group_members_user_idx ON group_members (user_id);

-- Zahtjev za ulazak u grupu koji korisnik prihvaća ili odbija.
-- Pri prihvaćanju: u istoj transakciji status -> 'accepted' + INSERT u group_members.
CREATE TABLE group_invitations (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id         uuid NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  invited_user_id  uuid NOT NULL REFERENCES users(id)  ON DELETE CASCADE,
  invited_by       uuid REFERENCES users(id) ON DELETE SET NULL,
  status           invitation_status NOT NULL DEFAULT 'pending',
  created_at       timestamptz NOT NULL DEFAULT now(),
  responded_at     timestamptz,
  CHECK ((status = 'pending') = (responded_at IS NULL))
);
-- Najviše jedan otvoren poziv po (grupa, korisnik)
CREATE UNIQUE INDEX group_invitations_one_pending
  ON group_invitations (group_id, invited_user_id) WHERE status = 'pending';
CREATE INDEX group_invitations_inbox_idx
  ON group_invitations (invited_user_id) WHERE status = 'pending';

-- ---------- Druženja --------------------------------------------------
-- Vidljivost je izvedena: group_id IS NULL -> javno, inače samo članovi grupe.
CREATE TABLE events (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_by            uuid REFERENCES users(id) ON DELETE SET NULL,
  group_id              uuid REFERENCES groups(id) ON DELETE CASCADE,

  title                 text NOT NULL,
  description           text,

  starts_at             timestamptz NOT NULL,
  ends_at               timestamptz,
  timezone              text NOT NULL DEFAULT 'Europe/Zagreb',

  location_name         text,
  address               text,

  status                event_status NOT NULL DEFAULT 'proposed',
  min_participants      integer CHECK (min_participants >= 1), -- ako je postavljeno: auto-potvrda kad ima toliko "yes"

  -- Samo informacija da se druženje plaća (platforma ne evidentira uplate).
  -- NULL = besplatno. Prikazuje se uz druženje kao "Cijena: 10,00 EUR".
  price_cents           integer CHECK (price_cents > 0),

  -- true = druženje je automatski predložila aplikacija (created_by je tada NULL);
  -- smiju ga uređivati i brisati svi članovi grupe
  is_auto               boolean NOT NULL DEFAULT false,

  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now(),
  deleted_at            timestamptz,

  CHECK (ends_at IS NULL OR ends_at > starts_at)
);
CREATE TRIGGER events_updated_at BEFORE UPDATE ON events
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE INDEX events_public_upcoming_idx
  ON events (starts_at) WHERE deleted_at IS NULL AND group_id IS NULL;
CREATE INDEX events_created_by_idx ON events (created_by);
CREATE INDEX events_group_idx
  ON events (group_id, starts_at) WHERE deleted_at IS NULL AND group_id IS NOT NULL;

-- ---------- Glasanje --------------------------------------------------
-- Jedan glas po korisniku po druženju (PK), glas se može mijenjati.
-- 'yes' ujedno znači "dolazim" i tako se broji za potvrdu.
CREATE TABLE event_votes (
  event_id    uuid NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  user_id     uuid NOT NULL REFERENCES users(id)  ON DELETE CASCADE,
  vote        vote_choice NOT NULL,
  voted_at    timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (event_id, user_id)
);
CREATE INDEX event_votes_user_idx ON event_votes (user_id);
CREATE TRIGGER event_votes_updated_at BEFORE UPDATE ON event_votes
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Uključuje i druženja bez glasova (brojači su tada 0).
CREATE VIEW event_vote_counts AS
SELECT e.id AS event_id,
       count(*) FILTER (WHERE v.vote = 'yes')   AS yes_count,
       count(*) FILTER (WHERE v.vote = 'no')    AS no_count,
       count(*) FILTER (WHERE v.vote = 'maybe') AS maybe_count
FROM events e
LEFT JOIN event_votes v ON v.event_id = e.id
GROUP BY e.id;

-- ---------- Komentari -------------------------------------------------
CREATE TABLE event_comments (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id    uuid NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  user_id     uuid REFERENCES users(id) ON DELETE SET NULL,   -- NULL = obrisani korisnik
  parent_id   uuid,
  body        text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  edited_at   timestamptz,
  deleted_at  timestamptz,
  UNIQUE (id, event_id),
  -- roditelj mora pripadati istom druženju
  FOREIGN KEY (parent_id, event_id) REFERENCES event_comments (id, event_id) ON DELETE CASCADE
);
CREATE INDEX event_comments_event_idx ON event_comments (event_id, created_at);
CREATE INDEX event_comments_parent_idx ON event_comments (parent_id) WHERE parent_id IS NOT NULL;

-- ---------- Tagovi i interesi (osnova za prijedloge) -----------------
CREATE TABLE tags (
  id    integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name  citext NOT NULL UNIQUE
);
CREATE TABLE event_tags (
  event_id  uuid    NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  tag_id    integer NOT NULL REFERENCES tags(id)   ON DELETE CASCADE,
  PRIMARY KEY (event_id, tag_id)
);
CREATE INDEX event_tags_tag_idx ON event_tags (tag_id);
CREATE TABLE user_interests (
  user_id  uuid    NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  tag_id   integer NOT NULL REFERENCES tags(id)  ON DELETE CASCADE,
  PRIMARY KEY (user_id, tag_id)
);
CREATE INDEX user_interests_tag_idx ON user_interests (tag_id);
-- ---------- Obavijesti -------------------------------------------------
-- Npr. type = 'group_invitation' | 'event_confirmed' | 'event_cancelled'
--            | 'event_comment' | 'event_reminder'
-- event_id / group_id omogućuju "označi kao pročitano kad otvori druženje"
-- i automatsko brisanje obavijesti kad se druženje ili grupa obrišu.
CREATE TABLE notifications (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id        uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type           text NOT NULL,
  actor_id       uuid REFERENCES users(id)  ON DELETE SET NULL,  -- tko je izazvao obavijest
  event_id       uuid REFERENCES events(id) ON DELETE CASCADE,
  group_id       uuid REFERENCES groups(id) ON DELETE CASCADE,
  payload        jsonb NOT NULL DEFAULT '{}',
  -- Sprječava duplikate kad se job pokrene više puta,
  -- npr. 'reminder:<event_id>' ili 'confirmed:<event_id>'.
  dedupe_key     text,
  created_at     timestamptz NOT NULL DEFAULT now(),
  read_at        timestamptz,
  email_sent_at  timestamptz,   -- NULL = e-mail još nije poslan (ili ga korisnik ne želi)
  push_sent_at   timestamptz
);
CREATE UNIQUE INDEX notifications_dedupe_uq
  ON notifications (user_id, dedupe_key) WHERE dedupe_key IS NOT NULL;
CREATE INDEX notifications_user_idx
  ON notifications (user_id, created_at DESC);
CREATE INDEX notifications_event_idx ON notifications (event_id) WHERE event_id IS NOT NULL;
CREATE INDEX notifications_group_idx ON notifications (group_id) WHERE group_id IS NOT NULL;
CREATE INDEX notifications_unread_idx
  ON notifications (user_id) WHERE read_at IS NULL;      -- brojač nepročitanih

-- Postavke po vrsti obavijesti i kanalu. Nema retka = zadane vrijednosti iz koda.
CREATE TABLE notification_preferences (
  user_id  uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type     text NOT NULL,
  in_app   boolean NOT NULL DEFAULT true,
  email    boolean NOT NULL DEFAULT true,
  push     boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, type)
);
CREATE TRIGGER notification_preferences_updated_at BEFORE UPDATE ON notification_preferences
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Web push (PWA): jedan korisnik može imati više uređaja.
CREATE TABLE push_subscriptions (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  endpoint    text NOT NULL UNIQUE,
  p256dh      text NOT NULL,
  auth        text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX push_subscriptions_user_idx ON push_subscriptions (user_id);

-- Zadnje pokretanje dnevnih poslova (npr. automatski prijedlozi druženja)
CREATE TABLE scheduled_jobs (
  name         text PRIMARY KEY,
  last_run_on  date NOT NULL
);

-- =====================================================================
-- Pravila vidljivosti na jednom mjestu
-- Svaki upit koji korisniku vraća druženja treba ići kroz ovu funkciju.
-- Provjeru članstva treba napraviti i pri glasanju i komentiranju.
-- =====================================================================
CREATE FUNCTION visible_events(p_user uuid) RETURNS SETOF events
LANGUAGE sql STABLE AS $$
  SELECT e.*
  FROM events e
  WHERE e.deleted_at IS NULL
    AND (
      e.group_id IS NULL
      OR EXISTS (SELECT 1
                 FROM group_members gm
                 JOIN groups g ON g.id = gm.group_id
                 WHERE gm.group_id = e.group_id
                   AND gm.user_id  = p_user
                   AND g.deleted_at IS NULL)
    );
$$;

-- =====================================================================
-- Jednostavni prijedlozi druženja (bez strojnog učenja)
-- Bodovanje: zajednički tagovi, druženje iz moje grupe, popularnost
-- (broj "yes", do 10) i blizina datuma (bliže = bolje, do 14 dana).
-- Preskaču se druženja na koja je korisnik već glasao.
-- =====================================================================
CREATE FUNCTION suggested_events(p_user uuid, p_limit integer DEFAULT 20)
RETURNS TABLE (event_id uuid, score numeric)
LANGUAGE sql STABLE AS $$
  SELECT e.id,
         ( 3.0 * COALESCE(tg.shared_tags, 0)
         + 2.0 * (e.group_id IS NOT NULL)::int
         + 0.5 * LEAST(COALESCE(v.yes_votes, 0), 10)
         + 2.0 * GREATEST(0, 1 - EXTRACT(EPOCH FROM (e.starts_at - now())) / (14 * 86400))
         )::numeric AS score
  FROM visible_events(p_user) e
  LEFT JOIN LATERAL (
      SELECT count(*) AS shared_tags
      FROM event_tags et
      JOIN user_interests ui ON ui.tag_id = et.tag_id AND ui.user_id = p_user
      WHERE et.event_id = e.id
  ) tg ON true
  LEFT JOIN LATERAL (
      SELECT count(*) AS yes_votes
      FROM event_votes ev
      WHERE ev.event_id = e.id AND ev.vote = 'yes'
  ) v ON true
  WHERE e.starts_at > now()
    AND e.created_by IS DISTINCT FROM p_user
    AND e.status IN ('proposed', 'confirmed')
    AND NOT EXISTS (SELECT 1 FROM event_votes mine
                    WHERE mine.event_id = e.id AND mine.user_id = p_user)
  ORDER BY score DESC, e.starts_at
  LIMIT p_limit;
$$;

-- =====================================================================
-- Bivša druženja korisnika: ona na koja je glasao "yes", već su završila,
-- potvrđena su (nisu otkazana niti ostala samo prijedlog) i još ih smije vidjeti
-- (ako je u međuvremenu izašao iz grupe, grupna druženja nestaju).
-- =====================================================================
CREATE FUNCTION past_events(p_user uuid) RETURNS SETOF events
LANGUAGE sql STABLE AS $$
  SELECT e.*
  FROM visible_events(p_user) e
  JOIN event_votes v ON v.event_id = e.id
                    AND v.user_id  = p_user
                    AND v.vote     = 'yes'
  WHERE e.status IN ('confirmed', 'finished')
    AND COALESCE(e.ends_at, e.starts_at + interval '3 hours') < now()
  ORDER BY e.starts_at DESC;
$$;

-- =====================================================================
-- Integritet koji baza provodi sama
-- =====================================================================

-- (a) Glasati može samo onaj tko druženje smije vidjeti, i to dok se ono
--     još može održati (nije obrisano, otkazano, završeno ni prošlo).
CREATE FUNCTION check_vote_allowed() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  ev events%ROWTYPE;
BEGIN
  SELECT * INTO ev FROM events WHERE id = NEW.event_id;

  IF ev.deleted_at IS NOT NULL
     OR ev.status IN ('cancelled', 'finished')
     OR COALESCE(ev.ends_at, ev.starts_at + interval '3 hours') < now() THEN
    RAISE EXCEPTION 'Glasanje nije moguće: druženje je obrisano, otkazano ili završeno'
      USING ERRCODE = 'check_violation';
  END IF;

  IF ev.group_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM group_members gm
       WHERE gm.group_id = ev.group_id AND gm.user_id = NEW.user_id) THEN
    RAISE EXCEPTION 'Korisnik nije član grupe ovog druženja'
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END $$;

CREATE TRIGGER event_votes_check
  BEFORE INSERT OR UPDATE OF vote ON event_votes
  FOR EACH ROW EXECUTE FUNCTION check_vote_allowed();

-- (b) Komentirati može samo onaj tko druženje smije vidjeti
--     (komentari na završenim i otkazanim druženjima ostaju dopušteni).
CREATE FUNCTION check_comment_allowed() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  ev events%ROWTYPE;
BEGIN
  SELECT * INTO ev FROM events WHERE id = NEW.event_id;

  IF ev.deleted_at IS NOT NULL THEN
    RAISE EXCEPTION 'Druženje je obrisano' USING ERRCODE = 'check_violation';
  END IF;

  IF ev.group_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM group_members gm
       WHERE gm.group_id = ev.group_id AND gm.user_id = NEW.user_id) THEN
    RAISE EXCEPTION 'Korisnik nije član grupe ovog druženja'
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END $$;

CREATE TRIGGER event_comments_check
  BEFORE INSERT ON event_comments
  FOR EACH ROW EXECUTE FUNCTION check_comment_allowed();

-- (c) Kad korisnik izađe iz grupe (ili bude uklonjen), brišu se njegovi glasovi
--     na druženjima te grupe. Tako se ne broje u potvrdi, prijedlozima ni brojačima.
CREATE FUNCTION delete_votes_of_leaving_member() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  DELETE FROM event_votes v
  USING events e
  WHERE v.event_id = e.id
    AND e.group_id = OLD.group_id
    AND v.user_id  = OLD.user_id;
  RETURN OLD;
END $$;

CREATE TRIGGER group_members_leave
  AFTER DELETE ON group_members
  FOR EACH ROW EXECUTE FUNCTION delete_votes_of_leaving_member();

-- (d) Ako se druženje premjesti u grupu, glasovi onih koji u njoj nisu članovi se brišu.
CREATE FUNCTION delete_votes_of_non_members() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  DELETE FROM event_votes v
  WHERE v.event_id = NEW.id
    AND NOT EXISTS (SELECT 1 FROM group_members gm
                    WHERE gm.group_id = NEW.group_id AND gm.user_id = v.user_id);
  RETURN NEW;
END $$;

CREATE TRIGGER events_moved_to_group
  AFTER UPDATE OF group_id ON events
  FOR EACH ROW
  WHEN (NEW.group_id IS NOT NULL AND OLD.group_id IS DISTINCT FROM NEW.group_id)
  EXECUTE FUNCTION delete_votes_of_non_members();

-- =====================================================================
-- Automatika bez cron jobova
-- =====================================================================

-- Auto-potvrda: prijedlog postaje 'confirmed' čim skupi min_participants "yes"
-- glasova. Pokreće se triggerom pri promjeni glasa (ili min_participants/starts_at),
-- pa nije potreban periodični job. Jedan UPDATE s uvjetom status = 'proposed'
-- siguran je i kod istovremenih glasova. Obavijest ima dedupe_key
-- 'confirmed:<event_id>', pa se ne može poslati dvaput.
CREATE FUNCTION confirm_event_if_ready(p_event uuid) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
  ev events%ROWTYPE;
BEGIN
  UPDATE events e
  SET status = 'confirmed'
  WHERE e.id = p_event
    AND e.status = 'proposed'
    AND e.deleted_at IS NULL
    AND e.min_participants IS NOT NULL
    AND e.starts_at > now()
    AND (SELECT count(*) FROM event_votes v
         WHERE v.event_id = e.id AND v.vote = 'yes') >= e.min_participants
  RETURNING e.* INTO ev;

  IF FOUND THEN
    INSERT INTO notifications (user_id, type, event_id, group_id, payload, dedupe_key)
    SELECT v.user_id, 'event_confirmed', ev.id, ev.group_id,
           jsonb_build_object('title', ev.title, 'starts_at', ev.starts_at),
           'confirmed:' || ev.id::text
    FROM event_votes v
    WHERE v.event_id = ev.id AND v.vote = 'yes'
    ON CONFLICT (user_id, dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING;
  END IF;
END $$;

CREATE FUNCTION event_votes_confirm_trg() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM confirm_event_if_ready(NEW.event_id);
  RETURN NULL;
END $$;

CREATE TRIGGER event_votes_confirm
  AFTER INSERT OR UPDATE OF vote ON event_votes
  FOR EACH ROW EXECUTE FUNCTION event_votes_confirm_trg();

CREATE FUNCTION events_confirm_trg() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM confirm_event_if_ready(NEW.id);
  RETURN NULL;
END $$;

CREATE TRIGGER events_confirm
  AFTER UPDATE OF min_participants, starts_at ON events
  FOR EACH ROW EXECUTE FUNCTION events_confirm_trg();

-- Status 'finished' se ne upisuje periodičkim jobom nego se izvodi pri čitanju:
-- potvrđeno druženje čiji je kraj prošao smatra se završenim. Kraj je ends_at,
-- a ako nije zadan, starts_at + 3 sata. Isti izraz koriste past_events() i
-- check_vote_allowed(), a API ga vraća kao effective_ends_at i status.
CREATE FUNCTION event_effective_end(p_starts_at timestamptz, p_ends_at timestamptz)
RETURNS timestamptz
LANGUAGE sql IMMUTABLE AS $$
  SELECT COALESCE(p_ends_at, p_starts_at + interval '3 hours');
$$;

CREATE FUNCTION event_effective_status(p_status event_status, p_starts_at timestamptz, p_ends_at timestamptz)
RETURNS event_status
LANGUAGE sql STABLE AS $$
  SELECT CASE WHEN p_status = 'confirmed'
               AND event_effective_end(p_starts_at, p_ends_at) < now()
              THEN 'finished'::event_status
              ELSE p_status
         END;
$$;

-- =====================================================================
-- Podsjetnici: obavijest svima koji su glasali "yes" za potvrđeno druženje
-- koje počinje unutar p_ahead. dedupe_key jamči jedan podsjetnik po
-- korisniku i druženju, pa funkciju možete zvati koliko god često.
-- Vraća broj novostvorenih obavijesti (slanje e-maila/pusha radi aplikacija).
-- =====================================================================
CREATE FUNCTION create_event_reminders(p_ahead interval DEFAULT interval '24 hours')
RETURNS integer
LANGUAGE sql AS $$
  WITH ins AS (
    INSERT INTO notifications (user_id, type, event_id, group_id, payload, dedupe_key)
    SELECT v.user_id, 'event_reminder', e.id, e.group_id,
           jsonb_build_object('title', e.title, 'starts_at', e.starts_at),
           'reminder:' || e.id::text
    FROM events e
    JOIN event_votes v ON v.event_id = e.id AND v.vote = 'yes'
    WHERE e.deleted_at IS NULL
      AND e.status = 'confirmed'
      AND e.starts_at > now()
      AND e.starts_at <= now() + p_ahead
    ON CONFLICT (user_id, dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING
    RETURNING 1
  )
  SELECT count(*)::int FROM ins;
$$;

-- =====================================================================
-- Metrike: aktivnost korisnika po danu (dan se računa po zagrebačkom vremenu)
-- =====================================================================
CREATE TABLE user_activity (
  user_id  uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day      date NOT NULL,
  PRIMARY KEY (user_id, day)
);
CREATE INDEX user_activity_day_idx ON user_activity (day);

-- Broj različitih korisnika koji su koristili aplikaciju taj dan.
CREATE VIEW daily_active_users AS
  SELECT day, count(*)::int AS active_users
  FROM user_activity
  GROUP BY day
  ORDER BY day DESC;


-- Sudionici (glas 'yes') čije je potvrđeno druženje naknadno otkazano.
-- Prijelaz 'confirmed' -> 'cancelled' bilježi se triggerom jer povijest statusa ne postoji.
CREATE TABLE event_cancellations (
  id            bigserial PRIMARY KEY,
  event_id      uuid NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  user_id       uuid NOT NULL REFERENCES users(id)  ON DELETE CASCADE,
  cancelled_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX event_cancellations_user_idx  ON event_cancellations (user_id);
CREATE INDEX event_cancellations_event_idx ON event_cancellations (event_id);

CREATE FUNCTION log_confirmed_event_cancelled() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO event_cancellations (event_id, user_id)
  SELECT NEW.id, v.user_id
  FROM event_votes v
  WHERE v.event_id = NEW.id AND v.vote = 'yes';
  RETURN NULL;
END $$;

CREATE TRIGGER events_log_cancelled
  AFTER UPDATE OF status ON events
  FOR EACH ROW
  WHEN (OLD.status = 'confirmed' AND NEW.status = 'cancelled')
  EXECUTE FUNCTION log_confirmed_event_cancelled();


-- =====================================================================
-- Pozivni linkovi za grupe. Link može iskoristiti više ljudi dok ne istekne ili se ne poništi.
-- Grupa ima najviše jedan aktivan link; novi link poništava stari.
-- =====================================================================
CREATE TABLE group_invite_links (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id    uuid NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  token       text NOT NULL UNIQUE,
  created_by  uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  expires_at  timestamptz NOT NULL,
  revoked_at  timestamptz
);
CREATE UNIQUE INDEX group_invite_links_one_active
  ON group_invite_links (group_id) WHERE revoked_at IS NULL;

-- Administratori aplikacije, blokiranje korisnika i zapis administratorskih radnji.
-- Administratora postavlja skripta: npm run make-admin <email> (u backend/).
ALTER TABLE users ADD COLUMN IF NOT EXISTS is_app_admin boolean NOT NULL DEFAULT false;
-- NULL = račun aktivan; inače vrijeme blokiranja. Blokirani korisnik se ne može prijaviti,
-- a postojeći token mu prestaje vrijediti.
ALTER TABLE users ADD COLUMN IF NOT EXISTS disabled_at timestamptz;

CREATE TABLE IF NOT EXISTS admin_audit_log (
  id           bigserial PRIMARY KEY,
  admin_id     uuid REFERENCES users(id) ON DELETE SET NULL,  -- NULL = skripta ili obrisan admin
  action       text NOT NULL,          -- npr. 'user_block', 'group_delete'
  target_type  text NOT NULL,          -- 'user' | 'group' | 'event'
  target_id    uuid,
  details      jsonb NOT NULL DEFAULT '{}',  -- npr. naziv grupe u trenutku radnje
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS admin_audit_log_created_idx ON admin_audit_log (created_at DESC);
