-- 0. Roles, extension and privileges (run by the migration user, before switching to app_owner)
-- app_owner: owns every object. app_user: API runtime, subject to RLS.
-- The roles live in the cluster, not in the database, so they may already exist.
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'app_owner') THEN
    CREATE ROLE app_owner NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'app_user') THEN
    CREATE ROLE app_user NOLOGIN;
  END IF;
END
$$;

-- btree_gist lets the EXCLUDE constraint combine room_id (=) with a time range (&&).
CREATE EXTENSION IF NOT EXISTS btree_gist;

GRANT USAGE, CREATE ON SCHEMA public TO app_owner;
GRANT USAGE ON SCHEMA public TO app_user;

SET ROLE app_owner;

-- 1. Types
CREATE TYPE user_role AS ENUM ('BUILDING_ADMIN', 'COMPANY_ADMIN', 'EMPLOYEE');
CREATE TYPE booking_status AS ENUM ('CONFIRMED', 'CANCELLED');

-- 2. Tables
CREATE TABLE companies (
  id             uuid PRIMARY KEY,
  name           varchar(120) NOT NULL,
  is_active      boolean NOT NULL DEFAULT true,
  deactivated_at timestamptz,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT companies_deactivation_ck CHECK (is_active = (deactivated_at IS NULL))
);

CREATE TABLE users (
  id             uuid PRIMARY KEY,
  company_id     uuid REFERENCES companies (id),
  name           varchar(120) NOT NULL,
  email          varchar(254) NOT NULL,
  password_hash  text NOT NULL,
  role           user_role NOT NULL,
  is_active      boolean NOT NULL DEFAULT true,
  deactivated_at timestamptz,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT users_tenant_ck CHECK ((role = 'BUILDING_ADMIN') = (company_id IS NULL)),
  CONSTRAINT users_deactivation_ck CHECK (is_active = (deactivated_at IS NULL)),
  CONSTRAINT users_id_company_uq UNIQUE (id, company_id)
);

CREATE TABLE refresh_tokens (
  id         uuid PRIMARY KEY,
  user_id    uuid NOT NULL REFERENCES users (id),
  family_id  uuid NOT NULL,
  token_hash char(64) NOT NULL,
  expires_at timestamptz NOT NULL,
  used_at    timestamptz,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT refresh_tokens_hash_uq UNIQUE (token_hash)
);

CREATE TABLE rooms (
  id         uuid PRIMARY KEY,
  name       varchar(60) NOT NULL,
  capacity   smallint NOT NULL,
  is_active  boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT rooms_capacity_ck CHECK (capacity BETWEEN 1 AND 100)
);

CREATE TABLE bookings (
  id                   uuid PRIMARY KEY,
  company_id           uuid NOT NULL REFERENCES companies (id),
  room_id              uuid NOT NULL REFERENCES rooms (id),
  organizer_id         uuid NOT NULL,
  title                varchar(100) NOT NULL,
  start_time           timestamptz NOT NULL,
  end_time             timestamptz NOT NULL,
  status               booking_status NOT NULL DEFAULT 'CONFIRMED',
  allow_guests_to_edit boolean NOT NULL DEFAULT false,
  version              integer NOT NULL DEFAULT 1,
  cancelled_at         timestamptz,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT bookings_id_company_uq UNIQUE (id, company_id),
  CONSTRAINT bookings_organizer_fk FOREIGN KEY (organizer_id, company_id)
    REFERENCES users (id, company_id),
  CONSTRAINT bookings_time_order_ck CHECK (end_time > start_time),
  CONSTRAINT bookings_min_duration_ck CHECK (end_time - start_time >= interval '30 minutes'),
  CONSTRAINT bookings_grid_ck CHECK (
    extract(epoch FROM start_time)::bigint % 900 = 0
    AND extract(epoch FROM end_time)::bigint % 900 = 0),
  CONSTRAINT bookings_title_ck CHECK (char_length(btrim(title)) BETWEEN 3 AND 100),
  CONSTRAINT bookings_cancel_ck CHECK ((status = 'CANCELLED') = (cancelled_at IS NOT NULL)),
  CONSTRAINT bookings_version_ck CHECK (version >= 1),
  CONSTRAINT bookings_no_overlap_ex EXCLUDE USING gist (
    room_id WITH =,
    tstzrange(start_time, end_time, '[)') WITH &&
  ) WHERE (status = 'CONFIRMED')
);

CREATE TABLE booking_guests (
  booking_id uuid NOT NULL,
  user_id    uuid NOT NULL,
  company_id uuid NOT NULL,
  PRIMARY KEY (booking_id, user_id),
  CONSTRAINT booking_guests_booking_fk FOREIGN KEY (booking_id, company_id)
    REFERENCES bookings (id, company_id) ON DELETE CASCADE,
  CONSTRAINT booking_guests_user_fk FOREIGN KEY (user_id, company_id)
    REFERENCES users (id, company_id)
);

CREATE TABLE idempotency_keys (
  user_id         uuid NOT NULL REFERENCES users (id),
  key             uuid NOT NULL,
  company_id      uuid NOT NULL REFERENCES companies (id),
  request_hash    char(64) NOT NULL,
  response_status smallint,
  response_body   jsonb,
  created_at      timestamptz NOT NULL DEFAULT now(),
  expires_at      timestamptz NOT NULL,
  PRIMARY KEY (user_id, key)
);

-- 3. Indexes
CREATE UNIQUE INDEX companies_active_name_uq ON companies (lower(name)) WHERE is_active;
CREATE UNIQUE INDEX users_email_uq ON users (lower(email));
CREATE INDEX users_company_active_idx ON users (company_id) WHERE is_active;
CREATE INDEX refresh_tokens_family_idx ON refresh_tokens (family_id);
CREATE INDEX refresh_tokens_user_open_idx ON refresh_tokens (user_id) WHERE revoked_at IS NULL;
CREATE UNIQUE INDEX rooms_name_uq ON rooms (lower(name));
CREATE INDEX bookings_company_start_idx ON bookings (company_id, start_time);
CREATE INDEX bookings_organizer_confirmed_idx ON bookings (organizer_id, start_time)
  WHERE status = 'CONFIRMED';
CREATE INDEX booking_guests_user_idx ON booking_guests (user_id);
CREATE INDEX idempotency_keys_expires_idx ON idempotency_keys (expires_at);

-- 4. Cross-tenant read model and helpers (owned by app_owner, so they see every row)
CREATE VIEW room_occupancy WITH (security_barrier = true) AS
  SELECT room_id, start_time, end_time
  FROM bookings
  WHERE status = 'CONFIRMED';

CREATE FUNCTION app_company_id() RETURNS uuid
  LANGUAGE sql STABLE
  AS $$ SELECT NULLIF(current_setting('app.company_id', true), '')::uuid $$;

CREATE FUNCTION app_role() RETURNS text
  LANGUAGE sql STABLE
  AS $$ SELECT NULLIF(current_setting('app.role', true), '') $$;

-- Answers "is this slot taken?" without returning any row of another tenant.
CREATE FUNCTION room_has_conflict(p_room_id uuid, p_start timestamptz, p_end timestamptz,
                                  p_ignore_booking_id uuid DEFAULT NULL)
  RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
  AS $$
    SELECT EXISTS (
      SELECT 1 FROM bookings b
      WHERE b.room_id = p_room_id
        AND b.status = 'CONFIRMED'
        AND tstzrange(b.start_time, b.end_time, '[)') && tstzrange(p_start, p_end, '[)')
        AND b.id IS DISTINCT FROM p_ignore_booking_id)
  $$;

-- Largest head count (organizer + guests) among future confirmed bookings of a room.
CREATE FUNCTION room_max_future_attendees(p_room_id uuid) RETURNS integer
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
  AS $$
    SELECT COALESCE(MAX(1 + (SELECT count(*) FROM booking_guests g WHERE g.booking_id = b.id)), 0)::integer
    FROM bookings b
    WHERE b.room_id = p_room_id AND b.status = 'CONFIRMED' AND b.start_time > now()
  $$;

-- Login and refresh run before any tenant context exists.
CREATE FUNCTION auth_find_user_by_email(p_email text)
  RETURNS TABLE (id uuid, company_id uuid, role user_role, password_hash text,
                 user_active boolean, company_active boolean)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
  AS $$
    SELECT u.id, u.company_id, u.role, u.password_hash, u.is_active, COALESCE(c.is_active, true)
    FROM users u LEFT JOIN companies c ON c.id = u.company_id
    WHERE lower(u.email) = lower(p_email)
  $$;

CREATE FUNCTION auth_find_user_by_id(p_user_id uuid)
  RETURNS TABLE (id uuid, company_id uuid, role user_role,
                 user_active boolean, company_active boolean)
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
  AS $$
    SELECT u.id, u.company_id, u.role, u.is_active, COALESCE(c.is_active, true)
    FROM users u LEFT JOIN companies c ON c.id = u.company_id
    WHERE u.id = p_user_id
  $$;

-- 5. Row-Level Security
ALTER TABLE companies        ENABLE ROW LEVEL SECURITY;
ALTER TABLE users            ENABLE ROW LEVEL SECURITY;
ALTER TABLE rooms            ENABLE ROW LEVEL SECURITY;
ALTER TABLE bookings         ENABLE ROW LEVEL SECURITY;
ALTER TABLE booking_guests   ENABLE ROW LEVEL SECURITY;
ALTER TABLE idempotency_keys ENABLE ROW LEVEL SECURITY;

CREATE POLICY companies_select ON companies FOR SELECT TO app_user
  USING (app_role() = 'BUILDING_ADMIN' OR id = app_company_id());
CREATE POLICY companies_insert ON companies FOR INSERT TO app_user
  WITH CHECK (app_role() = 'BUILDING_ADMIN');
CREATE POLICY companies_update ON companies FOR UPDATE TO app_user
  USING (app_role() = 'BUILDING_ADMIN') WITH CHECK (app_role() = 'BUILDING_ADMIN');

CREATE POLICY users_select ON users FOR SELECT TO app_user
  USING (app_role() = 'BUILDING_ADMIN' OR company_id = app_company_id());
CREATE POLICY users_insert ON users FOR INSERT TO app_user
  WITH CHECK (app_role() = 'BUILDING_ADMIN'
    OR (app_role() = 'COMPANY_ADMIN' AND company_id = app_company_id() AND role = 'EMPLOYEE'));
CREATE POLICY users_update ON users FOR UPDATE TO app_user
  USING (app_role() = 'BUILDING_ADMIN'
    OR (app_role() = 'COMPANY_ADMIN' AND company_id = app_company_id() AND role = 'EMPLOYEE'))
  WITH CHECK (app_role() = 'BUILDING_ADMIN'
    OR (app_role() = 'COMPANY_ADMIN' AND company_id = app_company_id() AND role = 'EMPLOYEE'));

CREATE POLICY rooms_select ON rooms FOR SELECT TO app_user USING (true);
CREATE POLICY rooms_insert ON rooms FOR INSERT TO app_user
  WITH CHECK (app_role() = 'BUILDING_ADMIN');
CREATE POLICY rooms_update ON rooms FOR UPDATE TO app_user
  USING (app_role() = 'BUILDING_ADMIN') WITH CHECK (app_role() = 'BUILDING_ADMIN');

CREATE POLICY bookings_tenant ON bookings FOR ALL TO app_user
  USING (company_id = app_company_id()) WITH CHECK (company_id = app_company_id());
CREATE POLICY booking_guests_tenant ON booking_guests FOR ALL TO app_user
  USING (company_id = app_company_id()) WITH CHECK (company_id = app_company_id());
CREATE POLICY idempotency_keys_tenant ON idempotency_keys FOR ALL TO app_user
  USING (company_id = app_company_id()) WITH CHECK (company_id = app_company_id());

-- 6. Grants (no DELETE on core tables: everything is soft delete)
GRANT SELECT, INSERT, UPDATE ON companies, users, rooms, bookings, refresh_tokens TO app_user;
GRANT SELECT, INSERT, DELETE ON booking_guests TO app_user;
GRANT SELECT, INSERT, UPDATE, DELETE ON idempotency_keys TO app_user;
GRANT SELECT ON room_occupancy TO app_user;
REVOKE ALL ON FUNCTION room_has_conflict(uuid, timestamptz, timestamptz, uuid),
                       room_max_future_attendees(uuid),
                       auth_find_user_by_email(text),
                       auth_find_user_by_id(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION room_has_conflict(uuid, timestamptz, timestamptz, uuid),
                          room_max_future_attendees(uuid),
                          auth_find_user_by_email(text),
                          auth_find_user_by_id(uuid) TO app_user;
RESET ROLE;
