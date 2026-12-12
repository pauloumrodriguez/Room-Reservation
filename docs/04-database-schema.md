# Database Schema

---

## 1. Overview

The database is PostgreSQL 16. The model has 8 tables, 1 view and 15 functions. It enforces three guarantees inside Postgres itself, which application code alone cannot fully guarantee:

- No overlapping bookings for the same room, even under concurrent requests.
- No data from one company is visible to another company.
- No organizer or guest from another company can be attached to a booking.

Business rules still live in the domain layer, which is where friendly errors come from. The database is the safety net: if a bug ever skips a domain check, Postgres rejects the write instead of storing inconsistent or leaked data.

---

## 2. Entity-Relationship Diagram

BOOKINGS is the center of the model. Every table that holds company data carries company_id, which is the key for Row-Level Security. ROOMS is the only table shared across companies. The types below are Postgres types.

```mermaid
erDiagram
    COMPANIES |o--o{ USERS : "employs"
    COMPANIES ||--o{ BOOKINGS : "owns"
    ROOMS ||--o{ BOOKINGS : "hosts"
    USERS ||--o{ BOOKINGS : "organizes"
    BOOKINGS ||--o{ BOOKING_GUESTS : "invites"
    USERS ||--o{ BOOKING_GUESTS : "attends"
    USERS ||--o{ REFRESH_TOKENS : "authenticates"
    USERS ||--o{ IDEMPOTENCY_KEYS : "sends"

    COMPANIES {
        uuid id PK
        varchar name "unique among active companies"
        boolean is_active
        timestamptz deactivated_at
    }
    USERS {
        uuid id PK
        uuid company_id FK "null only for BUILDING_ADMIN"
        varchar name
        varchar email UK "unique forever, case-insensitive"
        text password_hash "Argon2id"
        user_role role
        boolean is_active
        timestamptz deactivated_at
    }
    ROOMS {
        uuid id PK
        varchar name UK "case-insensitive"
        smallint capacity "1 to 100"
        boolean is_active
    }
    BOOKINGS {
        uuid id PK
        uuid company_id FK "tenant, RLS key"
        uuid room_id FK
        uuid organizer_id FK "composite FK with company_id"
        varchar title "3 to 100 chars"
        timestamptz start_time "multiple of 15 min"
        timestamptz end_time
        booking_status status "CONFIRMED or CANCELLED"
        boolean allow_guests_to_edit
        integer version "optimistic locking"
        timestamptz cancelled_at
    }
    BOOKING_GUESTS {
        uuid booking_id PK, FK
        uuid user_id PK, FK
        uuid company_id FK "forces same company"
    }
    REFRESH_TOKENS {
        uuid id PK
        uuid user_id FK
        uuid family_id "rotation and revocation"
        char token_hash UK "SHA-256"
        timestamptz expires_at
        timestamptz used_at
        timestamptz revoked_at
    }
    IDEMPOTENCY_KEYS {
        uuid user_id PK, FK
        uuid key PK
        uuid company_id FK
        char request_hash "SHA-256 of the normalized request"
        smallint response_status
        jsonb response_body
        timestamptz expires_at
    }
    LOGIN_ATTEMPTS {
        uuid id PK
        bytea key_hash "SHA-256 of an email or of an address"
        timestamptz attempted_at
    }
```

The company side of COMPANIES to USERS is optional because the BUILDING_ADMIN does not belong to any company. LOGIN_ATTEMPTS has no relation on purpose: it counts the attempts on an email whether a user with that email exists or not. Most tables also have created_at and updated_at columns, which are omitted from the diagram.

---

## 3. Tables, Keys and Constraints

| Table            | Purpose                                 | RLS             | Highlights                                                                                                                                                        |
| :--------------- | :-------------------------------------- | :-------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| companies        | Tenants                                 | Yes             | Name unique only among active companies. Soft delete with deactivated_at.                                                                                         |
| users            | All users, including the BUILDING_ADMIN | Yes             | Email unique across the entire system, forever. CHECK: BUILDING_ADMIN has a null company_id, every other role has one. No tenant transaction reads password_hash. |
| rooms            | Rooms on the floor                      | Yes, write only | Readable by everyone. Writable only by the BUILDING_ADMIN role.                                                                                                   |
| bookings         | Bookings                                | Yes             | Composite FK to the organizer, EXCLUDE constraint against overlap, CHECKs for the time grid and duration.                                                         |
| booking_guests   | Guests (many-to-many)                   | Yes             | Composite FKs that force the guest and the booking to belong to the same company.                                                                                 |
| refresh_tokens   | Sessions                                | Yes             | Stores only the token hash. family_id allows revoking the whole chain when reuse is detected. A tenant transaction can only revoke.                               |
| idempotency_keys | Keys sent to POST /bookings             | Yes             | PK (user_id, key). response_body keeps only the id of the booking the key created. Rows expire after 24h.                                                         |
| login_attempts   | Login attempts of the last 15 minutes   | Yes, no policy  | Stores only the SHA-256 of each email and address. No role of the API has a grant on it: two functions are the only way in (section 5.9).                         |

### 3.1 Composite Tenant Foreign Keys

This is the most important technique in the schema. users has UNIQUE (id, company_id). Because of that, bookings references its organizer with FOREIGN KEY (organizer_id, company_id) REFERENCES users (id, company_id). The FK accepts the row only if the organizer exists and belongs to the same company as the booking. booking_guests does the same for both the guest and the booking.

In practice, the rule "every guest belongs to the organizer's company" gets two layers: the domain validates it and returns INVALID_GUEST, and the database refuses the row if a bug ever lets it through.

### 3.2 Rules Backed by CHECK Constraints

Every business rule lives in the domain. A few of them also get a CHECK constraint as a safety net: the ones that are fixed and do not depend on the clock, the time zone or another table.

- end_time > start_time, and a duration of at least 30 minutes.
- A duration of at most one day. The domain is stricter, because a booking starts and ends on the same day of the building, but which day that is depends on the time zone. One day at most needs no time zone, and it is what lets the grid read only the window it is asked for (section 4).
- 15-minute grid: extract(epoch FROM start_time)::bigint % 900 = 0. This works in UTC because the America/Sao_Paulo offset (-03:00) is a whole hour, so 10:15 local time is also a multiple of 15 minutes in UTC.
- Title from 3 to 100 characters after trimming. Room name from 2 to 60 characters after trimming, and capacity from 1 to 100. char_length counts Unicode code points, the same way the domain counts them, so the two never disagree.
- status = CANCELLED if and only if cancelled_at is set.
- is_active = true if and only if deactivated_at is null (companies and users).

The CHECKs on the times, the title, the room name and the capacity back rules that a user can break. If one of them refuses a row, a bug skipped the domain, and the repository still answers with the domain error of that rule, chosen by the name of the constraint, instead of a 500. An end before the start answers as BOOKING_TOO_SHORT, as it does in the domain, and a booking longer than a day answers as OUTSIDE_BUSINESS_HOURS. The CHECKs on status and is_active keep a row consistent with itself and back no rule of the API.

These rules stay in the domain only, because a CHECK cannot express them safely: the 08:00 to 23:00 window (depends on the time zone), "not in the past" (depends on the clock), room capacity (crosses tables) and "the organizer is not a guest" (crosses tables).

### 3.3 Other Choices

- **IDs:** UUID v7 generated in the domain before persisting. The entity is born with its identity, and the primary key index does not fragment the way it does with UUID v4. The rows of login_attempts are no entity of the domain: the database gives each one a random UUID.
- **Time:** always timestamptz, stored in UTC. The driver sends and reads instants without an offset, which is only right in a session in UTC, so every connection of the API asks for TimeZone=UTC, whatever the default of the database (section 7).
- **Enums:** native Postgres enums for user_role and booking_status. Prisma maps both.
- **No DELETE:** the application role has no DELETE permission on the core tables, so soft delete is a guarantee and not just a convention. The exceptions are booking_guests (the list is replaced as a whole on PATCH) and idempotency_keys (cleanup of expired keys).

---

## 4. Indexes

Every index exists because of a concrete query in the API contract. An index without a query only makes writes slower.

| Index                                                      | Type                                                      | Query it serves                                                                                      |
| :--------------------------------------------------------- | :-------------------------------------------------------- | :--------------------------------------------------------------------------------------------------- |
| bookings_no_overlap_ex (created by the EXCLUDE constraint) | Partial GiST on (room_id, tstzrange) where CONFIRMED      | Conflict check on create and edit                                                                    |
| bookings_company_start_idx                                 | B-tree (company_id, start_time)                           | GET /bookings?from&to: the company's bookings in a period, already sorted                            |
| bookings_organizer_confirmed_idx                           | Partial B-tree (organizer_id, start_time) where CONFIRMED | participant=me and the cascade cancellation when a user is deactivated                               |
| bookings_room_start_confirmed_idx                          | Partial B-tree (room_id, start_time) where CONFIRMED      | GET /availability, already sorted, and "does the room have a future booking?"                        |
| booking_guests_user_idx                                    | B-tree (user_id)                                          | participant=me and removing a deactivated guest                                                      |
| users_email_uq                                             | Unique on lower(email)                                    | Login and 409 EMAIL_ALREADY_IN_USE                                                                   |
| users_company_active_idx                                   | Partial B-tree (company_id) where active                  | GET /companies/{companyId}/users to pick guests                                                      |
| companies_active_name_uq                                   | Partial unique on lower(name) where active                | 409 COMPANY_NAME_ALREADY_IN_USE, while still allowing the name of a deactivated company to be reused |
| rooms_name_uq                                              | Unique on lower(name)                                     | 409 ROOM_NAME_ALREADY_IN_USE                                                                         |
| refresh_tokens_hash_uq                                     | Unique on token_hash                                      | POST /auth/refresh                                                                                   |
| refresh_tokens_family_idx                                  | B-tree (family_id)                                        | Revoking the whole family when reuse is detected                                                     |
| refresh_tokens_user_open_idx                               | Partial B-tree (user_id) where not revoked                | Revoking sessions when a user or company is deactivated                                              |
| idempotency_keys_expires_idx                               | B-tree (expires_at)                                       | Cleanup job for expired keys                                                                         |
| login_attempts_key_idx                                     | B-tree (key_hash, attempted_at)                           | Login: the recent attempts of an email or of an address                                              |
| login_attempts_attempted_at_idx                            | B-tree (attempted_at)                                     | Login: removing the attempts older than 15 minutes                                                   |

Two requirements for the GiST index to actually be used:

- The query must repeat the index expression: tstzrange(start_time, end_time, '[)') && tstzrange($1, $2, '[)'). Writing start_time < $2 AND end_time > $1 returns the same result but does not use the index.
- The query must include status = 'CONFIRMED' to match the partial predicate. The room_has_conflict function does both.

The grid asks another question. It does not want to know whether one interval is taken: it wants every booking of some rooms in a window of time, sorted by start. That is a range of bookings_room_start_confirmed_idx, as long as the start has a bound on each side. The query asks for a start before the end of the window, and also for a start less than one day before the window begins: no booking is longer than a day (section 3.2), so one that started earlier cannot reach the window. Without the second bound the index would read every booking the room had before the window, and the grid would get slower as the building gets older. With a year of bookings in 20 rooms, about 100,000 rows, the grid of one day went from two sequential scans of the table to 560 entries of the index.

---

## 5. Concurrency

Every possible race has a protection in the database, and every protection maps to an error already defined in the API contract.

| Race                                                      | Database protection                                        | Signal                                     | API response                                                                     |
| :-------------------------------------------------------- | :--------------------------------------------------------- | :----------------------------------------- | :------------------------------------------------------------------------------- |
| Two bookings for the same room and time, from any company | EXCLUDE USING gist                                         | Error 23P01                                | 409 BOOKING_CONFLICT                                                             |
| Two edits of the same booking                             | UPDATE ... WHERE id = $1 AND version = $2                  | 0 rows affected                            | 412 VERSION_MISMATCH                                                             |
| Edit and cancel at the same time                          | The same version check                                     | 0 rows affected                            | 412 VERSION_MISMATCH                                                             |
| Two users created with the same email                     | Unique index                                               | Error 23505                                | 409 EMAIL_ALREADY_IN_USE                                                         |
| Two rooms with the same name                              | Unique index                                               | Error 23505                                | 409 ROOM_NAME_ALREADY_IN_USE                                                     |
| Two changes of the same room at the same time             | SELECT ... FOR UPDATE on the room row (section 5.3)        | The second transaction waits               | Each change decides on the room the other one left                               |
| A booking written while its room changes                  | FOR SHARE against FOR UPDATE on the room row (section 5.3) | The later transaction waits                | Each one decides on the room the other one left                                  |
| The same POST /bookings resent by a network retry         | idempotency_keys primary key (section 5.5)                 | The second request waits for the first one | Returns the same booking again                                                   |
| Reuse of a stolen refresh token                           | used_at set on first use                                   | Token already used                         | 401 and revocation of the whole family                                           |
| Reuse caught while the same family is being rotated       | pg_advisory_xact_lock per family (section 5.7)             | The revocation waits for the rotation      | The token the rotation added is revoked too                                      |
| A command from a user or company deactivated meanwhile    | FOR SHARE on the caller and their company (section 5.6)    | The later transaction waits                | 401 UNAUTHENTICATED                                                              |
| A guest deactivated while a booking invites them          | FOR SHARE on the guests (section 5.6)                      | The later transaction waits                | Guest removed by the cascade, or 422 INVALID_GUEST                               |
| A user created while their company is deactivated         | FOR SHARE on the company (section 5.6)                     | The later transaction waits                | User deactivated too, or 404 COMPANY_NOT_FOUND (401 for the company's own admin) |
| An edit of a booking that a deactivation cascade changes  | SELECT ... FOR UPDATE on those bookings (section 5.6)      | The later transaction waits                | The cascade goes through; the edit gets 412                                      |
| Login attempts sent at the same time, to any instance     | pg_advisory_xact_lock per email and address (section 5.9)  | The later attempt waits                    | Counted one by one: 429 TOO_MANY_ATTEMPTS once the limit is reached              |
| Any of the waits above lasting too long                   | lock_timeout and statement_timeout (section 5.8)           | Error 55P03 or 57014                       | 503 SERVICE_UNAVAILABLE with Retry-After                                         |

### 5.1 The EXCLUDE Constraint

```text
CONSTRAINT bookings_no_overlap_ex EXCLUDE USING gist (
  room_id WITH =,
  tstzrange(start_time, end_time, '[)') WITH &&
) WHERE (status = 'CONFIRMED')
```

In plain English: "there cannot be two CONFIRMED rows with the same room_id whose intervals overlap (&&)". The '[)' bound includes the start and excludes the end, so 10:00 to 11:00 and 11:00 to 12:00 can coexist. The WHERE clause takes CANCELLED bookings out of the rule, so cancelling frees the time slot immediately. The btree_gist extension is required because GiST cannot compare uuid with = on its own.

### 5.2 How a Race Plays Out

1. Session A (company Acme) inserts 14:00 to 15:00 in a room and keeps the transaction open.
2. Session B (company Beta) tries 14:30 to 15:30 in the same room. Postgres makes B wait, because the outcome depends on whether A commits or rolls back.
3. A commits. B wakes up and receives error 23P01, which the API maps to 409 BOOKING_CONFLICT.

When two overlapping bookings are inserted at the very same moment, each one can find the row of the other before either commits, and then each waits for the other. PostgreSQL notices after one second that the two wait for each other and ends one of them with error 40P01. The API answers that one with 503 SERVICE_UNAVAILABLE and Retry-After: 1, as it does for every wait it gives up on (section 5.8). The other booking is created, and the request that is sent again gets its 409.

Two bookings need no lock between them: the constraint settles the race. The only lock a booking takes is a shared one on its room (section 5.3), and shared locks do not wait for each other.

### 5.3 Room Changes

PATCH /rooms/{roomId}, deactivate and activate open a transaction with TenantDatabase.run and read the room with SELECT ... FOR UPDATE. The lock holds until COMMIT or ROLLBACK, so a second change of the same room waits for the first one to end and then reads the room it left. While the room is locked, the command counts the future bookings in its way (section 6.4) and saves the room, or changes nothing.

Only the BUILDING_ADMIN can lock a room with FOR UPDATE. FOR UPDATE is checked against the UPDATE policy of rooms, and that policy only lets the BUILDING_ADMIN through.

Creating or editing a booking reads its room through the function room_lock_for_booking (section 6.4), which locks the row with FOR SHARE until the transaction ends. FOR SHARE waits for FOR UPDATE and the other way round, but not for another FOR SHARE. So a room change waits for the bookings being written in that room, and a booking that arrives during a room change waits for it and then checks the room it left: still active, and with what capacity. Without this lock, a deactivation could count no future bookings while a booking for the same room was still being written, and both would commit. Cancelling does not lock the room, since freeing a time slot cannot break a rule of the room.

### 5.4 Transaction Boundaries

Creating, editing and cancelling a booking each run in one transaction opened by TenantDatabase.run: the room lock, the idempotency key, the booking and its guest list commit or roll back together. Cascades (deactivating a user or a company) also run in a single transaction: either everything is cancelled, or nothing changes. Creating a user is one transaction too, with its company locked (section 5.6). Creating a room or a company is a single INSERT, and it runs in TenantDatabase.run all the same: every command does, because that is what holds its caller until the commit (section 5.6).

A transaction never starts inside another one. A repository called while one is open joins it, and so does TenantDatabase.run called inside a command. Anything else that would need a transaction of its own there, such as run inside a read, runInCompany or anonymousTransaction, is refused with NestedTransactionError before it reaches the database: it would take a second connection, see nothing the first one wrote and commit by itself.

### 5.5 Idempotency Keys

POST /bookings with an Idempotency-Key writes the key first, in the same transaction that creates the booking, with the id the new booking will have:

```text
INSERT INTO idempotency_keys (user_id, key, ..., response_body, created_at, expires_at)
VALUES (..., jsonb_build_object('bookingId', '<new booking id>'), now, now + 24h)
ON CONFLICT (user_id, key) DO UPDATE SET ...
  WHERE idempotency_keys.expires_at <= EXCLUDED.created_at
RETURNING request_hash, response_body->>'bookingId'
```

- **A new or expired key:** the row is written and the booking is created.
- **A live key:** the row stays as it is and the request reads it. The same request_hash answers the booking the key created; another hash is 422 IDEMPOTENCY_KEY_REUSED.
- **A key still held by a request in progress:** the INSERT waits on the primary key for that transaction to end, then reads the key it left, or takes it if that request rolled back.

Only a booking that was created keeps its key: a refused request rolls back and frees it, so the client can fix the request and send it again with the same key. request_hash is the SHA-256 of the request in a normal form (the instants in UTC, the guests sorted without repeats), so the same booking written another way is the same request.

### 5.6 Deactivations

An access token lives for 15 minutes, so it cannot be what says a user is still active. Every transaction with a tenant starts by asking the database whether the caller and their company are still active, with the role and the company the token claims (section 6.2). The API answers false with 401 UNAUTHENTICATED.

A command, which is every transaction opened by TenantDatabase.run or runInCompany, asks through app_lock_actor(). The function also locks the caller's company and then the caller with FOR SHARE. A deactivation is an UPDATE, which waits for FOR SHARE: it waits for the commands of that user and company already in progress, and a command that starts during a deactivation waits for it and then reads the row it left. READ COMMITTED reads a row again once its lock is granted. So nothing a deactivated caller writes commits after the deactivation does.

A read, which is a repository called outside a command, asks through app_check_actor(), which locks nothing. A read has nothing to protect: one that started before the deactivation committed answers what the caller could see until then, the same as if it had arrived a moment earlier. And the lock has a cost under load, because FOR SHARE locks of reads that never stop coming overlap, and the deactivation would wait for as long as they do. A read does not wait for a deactivation in progress either.

A transaction that did not hold its caller must not write. A read is therefore READ ONLY as well: the database refuses any INSERT, UPDATE, DELETE or row lock in it, with error 25006. A command that forgets TenantDatabase.run fails in its first test instead of writing for a caller nobody held.

The company is locked before the user, the same order in which a company deactivation updates them, so the two never wait for each other in a cycle. The BUILDING_ADMIN belongs to no company and only locks itself.

The same rule covers the other reads that decide a write:

- **Guests:** creating or editing a booking reads its new guests through users_lock_for_booking (section 6.4), with FOR SHARE. A guest deactivated in the meantime is either removed by the cascade, which waits for the booking to commit and then sees it, or refused with INVALID_GUEST.
- **New users:** creating a user runs in one transaction of its company, which it reads through company_lock with FOR SHARE. A company deactivation waits and then deactivates the new user too, or the creation waits and then finds the company deactivated.
- **Cascades:** deactivating a user or a company locks the upcoming bookings it changes with SELECT ... FOR UPDATE, in id order, before loading them. An edit already in progress commits first and the cascade saves on top of the version it left; an edit that arrives later waits and then fails the version check with 412. The cascade itself never fails on a version.

### 5.7 Refresh Token Families

A rotation marks the current token as used and inserts the next one; a reuse revokes every open token of the family. Both start with pg_advisory_xact_lock on a key made from the family id, so two of them never overlap in the same family. Without it, a revocation that came while a rotation was still writing would not see the new token, which would stay valid. The lock is released at COMMIT or ROLLBACK, and other families never wait for it.

### 5.8 Time Limits

Every wait of this section has an end. The pool of the API sets the same limits on every connection, in the code, so they do not depend on the defaults of the database it is pointed at.

| Limit                                     | Value | What it ends                                                                                       |
| :---------------------------------------- | :---- | :------------------------------------------------------------------------------------------------- |
| lock_timeout                              | 3 s   | A statement waiting for a row that another transaction holds                                       |
| statement_timeout                         | 5 s   | Any single statement, whatever it waits for                                                        |
| idle_in_transaction_session_timeout       | 15 s  | A transaction left open with nothing running: the database takes its connection and its locks back |
| Wait for a connection (maxWait of Prisma) | 3 s   | A request waiting for a free connection of the pool                                                |
| Transaction (timeout of Prisma)           | 10 s  | A whole transaction, from its first statement to the commit                                        |

PostgreSQL cancels the statement with error 55P03 for the lock and 57014 for the statement, and Prisma gives up with P2028. A transaction that PostgreSQL ends because it and another one waited for each other (40P01) is treated the same way. In every case the transaction is rolled back and TenantDatabase throws DatabaseBusyError, which the API answers with 503 SERVICE_UNAVAILABLE and Retry-After: 1. Nothing was changed, so the client may send the same request again.

lock_timeout counts one wait at a time. An UPDATE on a row that several transactions share with FOR SHARE waits for each of them in turn, and each wait starts the count again, so statement_timeout is the limit that always holds. The 15 seconds of an idle transaction are longer than the 10 seconds Prisma gives a whole one on purpose: Prisma ends it first, and the database only acts on a transaction that Prisma lost track of.

### 5.9 Login Attempts

POST /auth/login allows 5 attempts per email and 20 per address in 15 minutes (docs/03, section 3.1). The count lives in the login_attempts table and not in the memory of the API, so it is the same whichever instance of the API answers.

The function login_attempt_acquire checks and counts in one step. It takes pg_advisory_xact_lock on a key made from the email and on another made from the address, always in the same order, so two attempts that share either of them go through one at a time and never wait for each other in a circle. Then it deletes the attempts older than 15 minutes, of any email or address, and looks at what is left for its own two keys: it either records the attempt and returns 0, or records nothing and returns the seconds to wait. Twenty attempts sent at once to two instances are counted as twenty, and five of them reach the password.

An attempt is counted before its password is checked. When the password matches, login_attempt_succeeded erases the attempts of that email and gives the address back the one it had just spent, so the address keeps only its failures.

The API sends the SHA-256 of the email and of the address, never the values: neither is stored, and neither reaches a log of the database. It also sends the instant of the attempt, read from the clock that dates everything else the API writes. Every attempt removes the rows that left the window, so the table holds the last 15 minutes and nothing older survives the next login.

---

## 6. Row-Level Security

RLS is the second wall of multi-tenancy. The first one is the application code, which always filters by companyId. If someone ever forgets that filter in a query, the database returns 0 rows instead of leaking another company's data.

### 6.1 Database Roles

| Role      | Used by                                                 | RLS                                                            |
| :-------- | :------------------------------------------------------ | :------------------------------------------------------------- |
| app_owner | Migrations. Owns the tables, the view and the functions | Bypassed (tables use ENABLE, not FORCE)                        |
| app_user  | Every transaction of an identified caller               | Subject to every policy. No DELETE on the core tables          |
| app_auth  | Login, refresh and logout                               | Subject to every policy. No grant on the tables of the tenants |
| app_api   | The connection of the API                               | Nothing of its own: it is a member of app_user and app_auth    |

app_owner, app_user and app_auth are NOLOGIN: nobody signs in as them. The migrations switch to app_owner with SET ROLE. The API signs in as app_api, which is not a superuser, has no BYPASSRLS and owns no object, and every transaction switches to app_user or to app_auth (section 6.2). The API never runs as app_owner. That is why ENABLE without FORCE is safe: only the view and the functions, which belong to app_owner, can see every row, and each of them returns only what is allowed to leave.

The switch lasts for one transaction, and a transaction can switch back to the role that signed in. The isolation between companies is therefore only as strong as that role is weak. Before it accepts the first request, the API asks the database which role it signed in with, and it refuses to start as a superuser, as a role with BYPASSRLS or as a member of app_owner.

The migrations create app_api without a password, so nobody signs in as it until one is set outside the repository. For local development and for the integration tests, npm run db:dev-role applies prisma/dev-roles.sql, which sets a password that is public on purpose. In production the owner of the database sets it by hand with ALTER ROLE, and it exists nowhere but in the secret that holds DATABASE_URL.

### 6.2 Per-Transaction Context

At the start of every transaction, the infrastructure layer switches to app_user, records who is calling, says whether the transaction may write and checks that the caller is still active, in one round trip:

```text
WITH tenant AS MATERIALIZED (
  SELECT set_config('role', 'app_user', true),
         set_config('app.company_id', '<company uuid, or empty for BUILDING_ADMIN>', true),
         set_config('app.role', '<BUILDING_ADMIN | COMPANY_ADMIN | EMPLOYEE>', true),
         set_config('app.user_id', '<user uuid>', true),
         set_config('transaction_read_only', '<off for a command, on for a read>', true))
SELECT app_lock_actor() AS active FROM tenant;
```

A read calls app_check_actor() in the place of app_lock_actor(): the same question, with no lock (section 5.6). The CTE runs first, so the function already reads the values it needs. When it answers false, the transaction stops before any work. transaction_read_only is the setting behind SET TRANSACTION READ ONLY: a transaction may turn it on at any moment and cannot turn it off after its first query, so a read stays a read until it ends. Login, refresh and logout skip the check: their transaction switches to app_auth and records no tenant. The seed of the first BUILDING_ADMIN runs before any account exists, so it switches to app_user and skips the check.

set_config('role', 'app_user', true) is SET LOCAL ROLE in function form: from there on, the transaction runs with the grants of app_user and under every policy. app_api may switch because it is a member of app_user, and it inherits the privileges of the roles it belongs to, which is the default for a member. The inheritance matters: the right to call the function is checked when the statement starts, before the role changes.

The third argument, true, is the detail that breaks the most projects. With false, the value sticks to the connection. Since Prisma reuses connections from a pool, the next request, from another company, would inherit the previous tenant. With true, the value disappears on COMMIT or ROLLBACK.

The policies read this context through two functions, app_company_id() and app_role(); app_user_id() reads the caller for app_lock_actor() and app_check_actor(). Without a context they return NULL, and company_id = NULL is never true: no context means no rows. RLS fails closed.

### 6.3 Policies

| Table            | Read                                                                         | Write                                                            |
| :--------------- | :--------------------------------------------------------------------------- | :--------------------------------------------------------------- |
| companies        | BUILDING_ADMIN sees all; others only their own                               | BUILDING_ADMIN only                                              |
| users            | BUILDING_ADMIN sees all; others only their own company                       | BUILDING_ADMIN; COMPANY_ADMIN only EMPLOYEE in their own company |
| rooms            | Everyone                                                                     | BUILDING_ADMIN only                                              |
| bookings         | Own company only                                                             | Own company only                                                 |
| booking_guests   | Own company only                                                             | Own company only                                                 |
| idempotency_keys | Own company only                                                             | Own company only                                                 |
| refresh_tokens   | app_auth sees all; a tenant only the sessions of the users it may deactivate | app_auth; a tenant only revokes the sessions it sees             |

Note that bookings has no exception for the BUILDING_ADMIN: the rule "the building admin does not touch bookings" also holds in the database.

The grants narrow two tables further, column by column:

- **users:** app_user reads every column except password_hash and updates only is_active, deactivated_at and updated_at, which is all a deactivation changes. The hash goes in with the INSERT of a new user and no tenant transaction reads it back. Login reads it as app_auth, through a function of section 6.4.
- **refresh_tokens:** app_user reads only user_id and revoked_at and updates only revoked_at, and the policy refuses a row whose revoked_at ends up null. A tenant transaction ends the sessions of a user it deactivates; it never sees a token hash and never brings a session back.

### 6.4 Cross-Tenant Access Points

Nine legitimate needs go past what the policies allow. Each one has a dedicated access point that returns only the minimum.

| Need                                                              | Access point                                                                                                  | What it returns                                                                          |
| :---------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------ | :--------------------------------------------------------------------------------------- |
| Occupancy grid (GET /availability)                                | View room_occupancy                                                                                           | room_id, start_time, end_time. No id, title or company                                   |
| Conflict check in the domain, ignoring the booking itself on edit | Function room_has_conflict(room, start, end, ignoreId)                                                        | Only true or false                                                                       |
| Deactivating a room or reducing its capacity (BUILDING_ADMIN)     | View room_occupancy for "any future booking?" and function room_bookings_over_capacity(room, capacity, after) | Counts only. The function refuses any role but the BUILDING_ADMIN                        |
| Login and refresh, before any tenant context exists               | Functions auth_find_user_by_email and auth_find_user_by_id, which only app_auth may call                      | One user, with active flags. The first also returns the password hash                    |
| Locking the room of a booking being written (section 5.3)         | Function room_lock_for_booking(room)                                                                          | id, capacity and active flag of that room, locked with FOR SHARE                         |
| Checking that the caller is still active (section 5.6)            | Functions app_lock_actor() for a command and app_check_actor() for a read                                     | true or false. The first one also locks the caller and their company with FOR SHARE      |
| Locking the guests of a booking being written (section 5.6)       | Function users_lock_for_booking(users)                                                                        | id, company and active flag of the guests in the caller's company, locked with FOR SHARE |
| Locking the company that gets a new user (section 5.6)            | Function company_lock(company)                                                                                | That company, locked with FOR SHARE                                                      |
| Counting login attempts, before anyone is identified (5.9)        | Functions login_attempt_acquire and login_attempt_succeeded, which only app_auth may call                     | Seconds to wait, or nothing. No role has a grant on the table they keep                  |

The grid also shows the caller's own bookings in detail. It joins room_occupancy with bookings by room and start time, which the EXCLUDE constraint makes unique, and the join only matches the caller's company. The bookings policy stands behind it: even a wrong company in the join cannot bring back another company's booking. The BUILDING_ADMIN has no company, so it sees only the times.

The functions are SECURITY DEFINER (they run with the owner's privileges), have EXECUTE revoked from PUBLIC and have search_path fixed to public, pg_temp. Without a fixed search_path, someone could hijack the function by creating an object with the same name; pg_temp is named last because PostgreSQL searches it first whenever the list leaves it out. Nothing in the API needs a temporary table, so the right to create one is revoked from PUBLIC as well. The ones that lock rows reach only what the transaction may act on: app_lock_actor reads only the caller the transaction recorded, as app_check_actor does without locking, users_lock_for_booking only the caller's company, and company_lock only the company the transaction runs in, and only for an admin. The two functions of the login attempts take their locks through a helper, login_attempt_lock, which no role of the API may call.

### 6.5 Cascades Triggered by the BUILDING_ADMIN

Deactivating a company or a user cancels bookings, but the bookings policy does not let the BUILDING_ADMIN touch them. So the command handler runs the whole cascade in one transaction opened inside the affected company: TenantDatabase.runInCompany sets app.company_id to that company and keeps app.role as BUILDING_ADMIN. Only the BUILDING_ADMIN may open a transaction inside another company; for anyone else, the attempt fails before the transaction starts. A COMPANY_ADMIN deactivating an employee runs the same cascade inside their own company.

The rule of which bookings to cancel stays in the domain; the database only checks that every write stays inside a single tenant.

---

## 7. Prisma Integration

- **Client:** Prisma 7 with the @prisma/adapter-pg driver adapter. npm install runs prisma generate, which writes the typed client to src/generated/prisma. The folder is ignored by Git.
- **schema.prisma:** maps tables, columns and relations to the names the code uses (Booking, startTime, guests). It only types the client; the database itself comes from the migrations (section 8). login_attempts is described there although the client never reads it, so that Prisma finds no difference between the file and the database when it writes the next migration.
- **Two connection URLs:** DATABASE_URL for the API, which signs in as app_api, and MIGRATION_DATABASE_URL for prisma migrate, which signs in as a user that can create roles and switch to app_owner. The API, the seed script and the integration tests build their client in the same function, createPrismaClient.
- **Session settings:** every connection of that client asks for TimeZone=UTC and for the time limits of section 5.8 when it connects, all of them in the startup parameter options: the proxy of Neon passes that one on and drops the others, even on a direct connection. Before the API accepts the first request it asks the database for these settings, next to the role it signed in with (section 6.1), and refuses to start when they are not what the pool asked for. That is what a connection pooler between the API and the database can cause, so DATABASE_URL is a direct connection.
- **Tenant context:** TenantContext keeps the caller (user, company and role) in an AsyncLocalStorage for the whole request, so repositories do not receive the tenant as a parameter. With no tenant in the context it throws before any query runs.
- **Filling the context:** a global guard checks the access token of every route not marked as public, and an interceptor runs the rest of the request inside TenantContext with the user, company and role of the token.
- **Login, refresh and logout:** they work on sessions, not on the data of a tenant, and the first two run before anyone is identified. TenantDatabase.anonymousTransaction switches to app_auth and records no tenant. app_auth has no grant on the tables of the tenants: it reads users through the functions of section 6.4, reads and writes refresh_tokens, and counts login attempts through the functions of section 5.9.
- **Password hash:** the User aggregate does not carry it. CreateUser hands the hash to UserRepository.add next to the user, and the INSERT returns only the id, because app_user cannot read the column back.
- **First BUILDING_ADMIN:** npm run db:seed creates it from the SEED_ADMIN_NAME, SEED_ADMIN_EMAIL and SEED_ADMIN_PASSWORD values of .env. It writes as a BUILDING_ADMIN through TenantDatabase.run, with no caller to check, so the insert passes the users_insert policy, and running it again changes nothing.
- **Transactions shared by repositories:** TenantDatabase opens an interactive transaction, runs the statement of section 6.2 and then the repository's queries. A caller who is no longer active stops there with InactiveActorError, which the API answers with 401. A booking and its guest list are saved in the same transaction (section 5.4), which a Prisma Client extension wrapping each query in its own transaction could not do. The open transaction is kept in an AsyncLocalStorage: a repository called while one is open joins it instead of opening another, so a cascade that goes through several repositories commits or rolls back as a whole.
- **Reads and commands:** a repository called with no transaction open starts a read, which locks nothing and cannot write (section 5.6). TenantDatabase.run starts a command with the caller's own tenant, and every command handler calls it, which is how a room command keeps the room locked from the read to the save (section 5.3). The two are the Queries and the Commands of CQRS, told apart at the database as well.
- **Time limits:** a transaction that waits past a limit of section 5.8 comes back as DatabaseBusyError, whatever ended it, and the API answers 503.
- **Database signals become domain errors:** the repository turns 23P01 into BookingConflictError and an UPDATE that matches no row into ConcurrentModificationError (section 5). A 23505 becomes CompanyNameAlreadyInUseError, EmailAlreadyInUseError or RoomNameAlreadyInUseError according to the index that refused the row, companies_active_name_uq, users_email_uq or rooms_name_uq, with no SELECT before the INSERT or the UPDATE. A COMPANY_ADMIN cannot see the users of other companies, so only the unique index knows that an email is taken. A 23514 on a CHECK that backs a rule becomes the error of that rule (section 3.2). The driver gives only the message, in the language of the server, so the repository looks for the name of the constraint in it, not for an English sentence.
- **Read side of CQRS:** the view and the functions are read with typed $queryRaw. The read model does not need a Prisma model.

```text
// shared/infrastructure/database/tenant-database.ts
async transaction<T>(work: (tx: TenantTransaction) => Promise<T>): Promise<T> {
  const open = this.openTransaction.getStore();

  if (open !== undefined) {
    return await work(open.tx);
  }

  return await this.start(this.context.current(), 'read', work);
}

async run<T>(work: () => Promise<T>): Promise<T> {
  if (this.openTransaction.getStore()?.purpose === 'command') {
    return await work();
  }

  this.assertNoneInProgress();

  return await this.start(this.context.current(), 'command', () => work());
}

private async start<T>(
  session: Session,
  purpose: Purpose,
  work: (tx: TenantTransaction) => Promise<T>,
): Promise<T> {
  try {
    return await this.prisma.$transaction(async (tx) => {
      await this.enter(tx, session, purpose);

      return await this.openTransaction.run({ tx, purpose }, () => work(tx));
    });
  } catch (error) {
    throw ranOutOfTime(error) ? new DatabaseBusyError({ cause: error }) : error;
  }
}

// enter runs the statement of section 6.2 and throws InactiveActorError when the
// function answers false.
```

---

## 8. Migrations

schema.prisma cannot express everything in this design: the EXCLUDE constraint, CHECKs, partial and lower() indexes, RLS, the view, the functions and the GRANTs. These go in as hand-written SQL inside the migration files, which npm run db:migrate applies with prisma migrate deploy.

The first migration also prepares the cluster. It creates the app_owner and app_user roles when they do not exist yet, creates the btree_gist extension and grants the schema privileges. Then it runs SET ROLE app_owner, so every table, view and function belongs to app_owner, and it ends with RESET ROLE. A later migration creates app_auth and app_api the same way and makes app_api a member of app_user and app_auth. That is why MIGRATION_DATABASE_URL needs a user that can create roles and extensions. Locally it is the postgres superuser.

On a managed PostgreSQL the owner of the database is not a superuser. On Neon, where production runs, it can create roles, but it does not own what another role owns, and SET ROLE only works for a role it was explicitly allowed to switch to, so the first migration would stop at SET ROLE app_owner. Three statements, run once by that owner before the first migration, are all the difference between a new database there and a local one:

```text
CREATE ROLE app_owner NOLOGIN;
CREATE ROLE app_user NOLOGIN;
GRANT app_owner TO CURRENT_USER WITH SET TRUE, INHERIT TRUE;
```

SET lets a migration switch to app_owner, and INHERIT lets one that does not switch still change a table of app_owner. No migration was changed for it: the first one finds the two roles and goes on. In production the deploy job applies the migrations, before the new version of the API starts (docs/02, Deploy).

To change the schema:

1. Edit schema.prisma.
2. Run npx prisma migrate dev --create-only with a --name for the change. Prisma writes the SQL it understands into a new migration file without applying it.
3. Wrap that SQL between SET ROLE app_owner and RESET ROLE, so the new objects also belong to app_owner, and append the hand-written SQL inside the same block. A constraint or an index added to an existing table needs no SET ROLE: it belongs to its table, and the user that migrates may change the tables of app_owner.
4. Run npm run db:migrate.

Prisma does not undo a migration when one of its statements fails: the statements before it stay applied. A statement that existing rows can refuse, such as a new CHECK, therefore goes first and outside SET ROLE. A failure after SET ROLE is reported as permission denied for table _prisma_migrations, because Prisma records it while the session is still app_owner, and the real error is lost.
