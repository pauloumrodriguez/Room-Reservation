-- An access token only proves who signed in, and it lives for 15 minutes. Every tenant
-- transaction therefore starts by locking its caller and the caller's company FOR SHARE
-- and asking whether both are still active. A deactivation (an UPDATE) waits for the
-- transactions in progress, and a transaction that starts while a deactivation is in
-- progress waits for it and then sees it: READ COMMITTED reads the row again once the
-- lock is granted.
--
-- The company is locked before the user, the same order as a company deactivation
-- (the company, then its users), so the two never wait for each other in a cycle.
-- The users and companies policies do not let an employee lock those rows, so the
-- lock is taken by a function that runs as the owner.
SET ROLE app_owner;

CREATE FUNCTION app_user_id() RETURNS uuid
  LANGUAGE sql STABLE
  AS $$ SELECT NULLIF(current_setting('app.user_id', true), '')::uuid $$;

-- VOLATILE, the default: a function that locks rows cannot be STABLE.
-- It reads only what the transaction recorded about its own caller, and it answers
-- false when that record does not match the user's row: an unknown user, another
-- company or another role is as unwelcome as an inactive one.
CREATE FUNCTION app_lock_actor() RETURNS boolean
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
DECLARE
  v_company_active boolean := true;
  v_user_active boolean;
BEGIN
  IF app_role() IS DISTINCT FROM 'BUILDING_ADMIN' THEN
    SELECT c.is_active INTO v_company_active
    FROM companies c
    WHERE c.id = app_company_id()
    FOR SHARE;
  END IF;

  SELECT u.is_active INTO v_user_active
  FROM users u
  WHERE u.id = app_user_id()
    AND u.role::text = app_role()
    AND (u.role = 'BUILDING_ADMIN' OR u.company_id = app_company_id())
  FOR SHARE;

  RETURN COALESCE(v_company_active AND v_user_active, false);
END
$$;

REVOKE ALL ON FUNCTION app_lock_actor() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_lock_actor() TO app_user;

RESET ROLE;
