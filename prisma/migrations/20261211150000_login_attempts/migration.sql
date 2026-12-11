-- Login attempts are counted here, not in the memory of the API, so every instance of
-- the API counts the same attempts. The table keeps the SHA-256 of each email and of
-- each address, never the values, and no role of the API can read or write it: the
-- only ways in are the two functions at the end, made for login.

SET ROLE app_owner;

CREATE TABLE login_attempts (
  id           uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  key_hash     bytea       NOT NULL,
  attempted_at timestamptz NOT NULL,
  CONSTRAINT login_attempts_key_hash_ck CHECK (octet_length(key_hash) = 32)
);

CREATE INDEX login_attempts_key_idx ON login_attempts (key_hash, attempted_at);
CREATE INDEX login_attempts_attempted_at_idx ON login_attempts (attempted_at);

-- No policy and no grant: closed twice to everyone but the functions below, which run
-- as the owner of the table.
ALTER TABLE login_attempts ENABLE ROW LEVEL SECURITY;

-- One attempt at a time for each email and each address. The locks last until the
-- transaction ends and are always taken in the same order, so two attempts that share
-- a key wait for each other and can never wait in a circle.
CREATE FUNCTION login_attempt_lock(p_email_hash bytea, p_ip_hash bytea)
  RETURNS void
  LANGUAGE plpgsql SET search_path = public, pg_temp
  AS $$
DECLARE
  v_email_lock CONSTANT bigint :=
    hashtextextended('login_attempts:' || encode(p_email_hash, 'hex'), 0);
  v_ip_lock CONSTANT bigint :=
    hashtextextended('login_attempts:' || encode(p_ip_hash, 'hex'), 0);
BEGIN
  PERFORM pg_advisory_xact_lock(least(v_email_lock, v_ip_lock));
  PERFORM pg_advisory_xact_lock(greatest(v_email_lock, v_ip_lock));
END
$$;

-- Checks and counts an attempt in one step. Returns 0 and records the attempt, or the
-- seconds to wait and records nothing. The limits are the ones of docs/03: 5 attempts
-- per email and 20 per address in 15 minutes.
CREATE FUNCTION login_attempt_acquire(p_email_hash bytea, p_ip_hash bytea, p_now timestamptz)
  RETURNS integer
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
DECLARE
  c_window        CONSTANT interval := interval '15 minutes';
  c_max_per_email CONSTANT integer := 5;
  c_max_per_ip    CONSTANT integer := 20;
  v_blocked_until timestamptz;
BEGIN
  PERFORM login_attempt_lock(p_email_hash, p_ip_hash);

  -- Whatever left the window, of any email or address, so the table never holds more
  -- than the attempts of the last 15 minutes. Rows that another attempt is deleting at
  -- this moment are skipped, not waited for.
  DELETE FROM login_attempts
  WHERE id IN (SELECT id FROM login_attempts
               WHERE attempted_at <= p_now - c_window
               FOR UPDATE SKIP LOCKED);

  -- A key is full while the attempt that sits "limit" places from its newest one is
  -- still in the window, and has room again the moment that attempt leaves it.
  SELECT max(blocking.attempted_at) + c_window INTO v_blocked_until
  FROM (
    (SELECT attempted_at FROM login_attempts
     WHERE key_hash = p_email_hash AND attempted_at > p_now - c_window
     ORDER BY attempted_at DESC OFFSET c_max_per_email - 1 LIMIT 1)
    UNION ALL
    (SELECT attempted_at FROM login_attempts
     WHERE key_hash = p_ip_hash AND attempted_at > p_now - c_window
     ORDER BY attempted_at DESC OFFSET c_max_per_ip - 1 LIMIT 1)
  ) AS blocking;

  IF v_blocked_until IS NOT NULL THEN
    RETURN ceil(extract(epoch FROM v_blocked_until - p_now))::integer;
  END IF;

  INSERT INTO login_attempts (key_hash, attempted_at)
  VALUES (p_email_hash, p_now), (p_ip_hash, p_now);

  RETURN 0;
END
$$;

-- The password matched. The email starts over, and the address gets back the attempt
-- it spent on this login: its failures stay counted.
CREATE FUNCTION login_attempt_succeeded(p_email_hash bytea, p_ip_hash bytea, p_now timestamptz)
  RETURNS void
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
BEGIN
  PERFORM login_attempt_lock(p_email_hash, p_ip_hash);

  DELETE FROM login_attempts WHERE key_hash = p_email_hash;

  DELETE FROM login_attempts
  WHERE id = (SELECT id FROM login_attempts
              WHERE key_hash = p_ip_hash AND attempted_at = p_now
              LIMIT 1);
END
$$;

REVOKE ALL ON FUNCTION login_attempt_lock(bytea, bytea),
                       login_attempt_acquire(bytea, bytea, timestamptz),
                       login_attempt_succeeded(bytea, bytea, timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION login_attempt_acquire(bytea, bytea, timestamptz),
                          login_attempt_succeeded(bytea, bytea, timestamptz) TO app_auth;

RESET ROLE;
