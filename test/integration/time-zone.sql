-- The API must not depend on the time zone of the database it is given: it keeps every
-- session of its own in UTC. The test database lives in another zone on purpose, so a
-- connection that forgets to say UTC writes and reads instants three hours off.
DO $$
BEGIN
  EXECUTE format('ALTER DATABASE %I SET timezone TO %L', current_database(), 'America/Sao_Paulo');
END
$$;
