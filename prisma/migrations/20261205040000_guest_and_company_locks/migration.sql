-- Two more reads that decide a write now lock what they read, FOR SHARE, until the
-- transaction ends. A deactivation (an UPDATE) waits for the write to commit, and then
-- its cascade sees the new row. A write that comes while a deactivation is in progress
-- waits for it, and then reads the row as the deactivation left it.
--
-- users_lock_for_booking: the guests of a booking, so nobody is invited at the moment
-- they are deactivated. company_lock: the company that gets a new user, so nobody joins
-- a company at the moment it is deactivated.
--
-- The users and companies policies only let an admin lock those rows, so the locks
-- are taken by functions that run as the owner. Each one reaches only the company the
-- transaction acts in, and company_lock only the admins, who are the ones who add people.
SET ROLE app_owner;

-- VOLATILE, the default: a function that locks rows cannot be STABLE.
CREATE FUNCTION users_lock_for_booking(p_user_ids uuid[])
  RETURNS TABLE (id uuid, company_id uuid, is_active boolean)
  LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
    SELECT u.id, u.company_id, u.is_active
    FROM users u
    WHERE u.id = ANY (p_user_ids)
      AND u.company_id = app_company_id()
    ORDER BY u.id
    FOR SHARE
  $$;

CREATE FUNCTION company_lock(p_company_id uuid)
  RETURNS TABLE (id uuid, name varchar, is_active boolean, deactivated_at timestamptz,
                 created_at timestamptz, updated_at timestamptz)
  LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
    SELECT c.id, c.name, c.is_active, c.deactivated_at, c.created_at, c.updated_at
    FROM companies c
    WHERE c.id = p_company_id
      AND c.id = app_company_id()
      AND app_role() IN ('BUILDING_ADMIN', 'COMPANY_ADMIN')
    FOR SHARE
  $$;

REVOKE ALL ON FUNCTION users_lock_for_booking(uuid[]), company_lock(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION users_lock_for_booking(uuid[]), company_lock(uuid) TO app_user;

RESET ROLE;
