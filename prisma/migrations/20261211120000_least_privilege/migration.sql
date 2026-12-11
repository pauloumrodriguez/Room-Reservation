-- The API stops signing in as the user that owns the database. It signs in as app_api,
-- a role with no privilege of its own: everything it can do comes from the two roles
-- it is a member of, and every transaction narrows it to one of them.
--   app_user: a transaction of a tenant, under Row-Level Security.
--   app_auth: login, refresh and logout, which run before anyone is identified.
-- app_api is created without a password, so nobody can sign in as it until one is set
-- outside the repository (prisma/dev-roles.sql does it for local development).

-- 0. Roles and the database itself (run by the migration user, before switching to app_owner)
-- The roles live in the cluster, not in the database, so they may already exist.
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'app_auth') THEN
    CREATE ROLE app_auth NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'app_api') THEN
    CREATE ROLE app_api LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS INHERIT;
  END IF;
END
$$;

-- INHERIT matters: the statement that opens a tenant transaction switches to app_user
-- and calls app_lock_actor() at once, and the right to call a function is checked
-- before the switch happens.
GRANT app_user, app_auth TO app_api;

GRANT USAGE ON SCHEMA public TO app_auth;

-- A temporary table hides a real table of the same name from every query that does
-- not name its schema. Nothing in the API needs one.
DO $$
BEGIN
  EXECUTE format('REVOKE TEMPORARY ON DATABASE %I FROM PUBLIC', current_database());
END
$$;

SET ROLE app_owner;

-- 1. SECURITY DEFINER functions look up names in public first and in pg_temp last.
-- With search_path = public alone, pg_temp is searched first, implicitly.
ALTER FUNCTION room_has_conflict(uuid, timestamptz, timestamptz, uuid)
  SET search_path = public, pg_temp;
ALTER FUNCTION room_lock_for_booking(uuid) SET search_path = public, pg_temp;
ALTER FUNCTION auth_find_user_by_email(text) SET search_path = public, pg_temp;
ALTER FUNCTION auth_find_user_by_id(uuid) SET search_path = public, pg_temp;

-- The count covers the bookings of every company, and only the commands of a room,
-- which belong to the BUILDING_ADMIN, need it. plpgsql, so it can refuse anyone else.
CREATE OR REPLACE FUNCTION room_bookings_over_capacity(p_room_id uuid, p_capacity integer,
                                                       p_after timestamptz)
  RETURNS integer
  LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
BEGIN
  IF app_role() IS DISTINCT FROM 'BUILDING_ADMIN' THEN
    RAISE EXCEPTION 'room_bookings_over_capacity() is for the BUILDING_ADMIN only'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  RETURN (
    SELECT count(*)::integer
    FROM bookings b
    WHERE b.room_id = p_room_id
      AND b.status = 'CONFIRMED'
      AND b.start_time > p_after
      AND 1 + (SELECT count(*) FROM booking_guests g WHERE g.booking_id = b.id) > p_capacity);
END
$$;

-- 2. Login reads users through these two functions, and one of them returns the
-- password hash: a tenant has no use for either.
REVOKE EXECUTE ON FUNCTION auth_find_user_by_email(text), auth_find_user_by_id(uuid) FROM app_user;
GRANT EXECUTE ON FUNCTION auth_find_user_by_email(text), auth_find_user_by_id(uuid) TO app_auth;

-- 3. A tenant reads every column of users except the password hash, and changes only
-- what a deactivation changes. INSERT stays whole: a new user comes with a hash.
REVOKE SELECT, UPDATE ON users FROM app_user;
GRANT SELECT (id, company_id, name, email, role, is_active, deactivated_at, created_at, updated_at)
  ON users TO app_user;
GRANT UPDATE (is_active, deactivated_at, updated_at) ON users TO app_user;

-- 4. Sessions belong to login. A tenant can do one thing to them: revoke those of the
-- users it may deactivate, the same people the users_update policy lets it change. It
-- sees no token hash, and it cannot bring a revoked session back.
REVOKE ALL ON refresh_tokens FROM app_user;
GRANT SELECT, INSERT, UPDATE ON refresh_tokens TO app_auth;
GRANT SELECT (user_id, revoked_at), UPDATE (revoked_at) ON refresh_tokens TO app_user;

ALTER TABLE refresh_tokens ENABLE ROW LEVEL SECURITY;

CREATE POLICY refresh_tokens_auth ON refresh_tokens FOR ALL TO app_auth
  USING (true) WITH CHECK (true);

CREATE POLICY refresh_tokens_select ON refresh_tokens FOR SELECT TO app_user
  USING (EXISTS (
    SELECT 1 FROM users u
    WHERE u.id = refresh_tokens.user_id
      AND (app_role() = 'BUILDING_ADMIN'
        OR (app_role() = 'COMPANY_ADMIN' AND u.company_id = app_company_id() AND u.role = 'EMPLOYEE'))));

CREATE POLICY refresh_tokens_revoke ON refresh_tokens FOR UPDATE TO app_user
  USING (EXISTS (
    SELECT 1 FROM users u
    WHERE u.id = refresh_tokens.user_id
      AND (app_role() = 'BUILDING_ADMIN'
        OR (app_role() = 'COMPANY_ADMIN' AND u.company_id = app_company_id() AND u.role = 'EMPLOYEE'))))
  WITH CHECK (revoked_at IS NOT NULL);

RESET ROLE;
