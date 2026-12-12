-- A read only needs to know whether its caller is still active. app_lock_actor() also
-- holds the caller and their company FOR SHARE until the transaction ends, which a
-- command needs and a read does not: reads that never stop coming would keep a
-- deactivation waiting for as long as they overlap.
--
-- app_check_actor() asks the same question and locks nothing. It does not wait for a
-- deactivation in progress either: until that one commits, the caller is active.
SET ROLE app_owner;

-- The same answer as app_lock_actor(), from the same record of the caller: false for an
-- unknown user, another company or another role, as well as for an inactive one.
CREATE FUNCTION app_check_actor() RETURNS boolean
  LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
DECLARE
  v_company_active boolean := true;
  v_user_active boolean;
BEGIN
  IF app_role() IS DISTINCT FROM 'BUILDING_ADMIN' THEN
    SELECT c.is_active INTO v_company_active
    FROM companies c
    WHERE c.id = app_company_id();
  END IF;

  SELECT u.is_active INTO v_user_active
  FROM users u
  WHERE u.id = app_user_id()
    AND u.role::text = app_role()
    AND (u.role = 'BUILDING_ADMIN' OR u.company_id = app_company_id());

  RETURN COALESCE(v_company_active AND v_user_active, false);
END
$$;

REVOKE ALL ON FUNCTION app_check_actor() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_check_actor() TO app_user;

RESET ROLE;
