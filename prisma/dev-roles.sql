-- Local development and tests only: npm run db:dev-role applies it, and so does the
-- setup of the integration tests. The migrations create app_api, the role the API signs
-- in with, without a password, and this file gives it one that is public on purpose.
-- In production the password is set by hand and kept in a secret manager.
ALTER ROLE app_api PASSWORD 'app_api';
