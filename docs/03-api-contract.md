# REST API Contract

---

## 1. General Conventions

| Topic            | Rule                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| :--------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Base URL         | /api/v1. Versioning in the URL lets a future v2 coexist with v1.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| Format           | Content-Type: application/json on input, the only format the API reads: a body sent as anything else, such as a form, is not read, and the route answers as if none had come. A body may have up to 64 KB, counted after any compression. A larger one gets 413 PAYLOAD_TOO_LARGE before the route looks at it. Every route that takes a body may answer it, so the tables of routes below do not repeat it. A body nested more than 8 levels deep, and the character U+0000 anywhere in a body or in a query string, get 400 VALIDATION_ERROR, also before the route: no route takes either. Success responses use application/json; errors use application/problem+json (RFC 9457).                                                                                                                         |
| Authentication   | Authorization: Bearer \<accessToken\> on every route except /auth/login and /auth/refresh. companyId and role **always come from the token**, never from the payload or the URL. Each of these routes except /auth/logout also checks, in the transaction that does its work, that the user and their company are still active and still have that role and company: a deactivated one gets 401 UNAUTHENTICATED from the next request on. That check runs when the transaction starts, so the checks made before it answer first: the format of the request (400), the role (403) and, on some routes, the company in the path (404) and the fields of a room (422). Logout skips it, because a deactivation has already revoked every refresh token of the user. Every 401 carries WWW-Authenticate: Bearer. |
| Dates and times  | ISO 8601 **with offset** on input (2026-12-01T09:00:00-03:00 or 2026-12-01T12:00:00Z). A date without offset returns 400. Responses are always in UTC (...Z). Plain dates (day filter) are YYYY-MM-DD in the building time zone (America/Sao_Paulo).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| IDs              | UUID v7 (time-ordered, index-friendly). An id in the path that is not a UUID returns 400.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Pagination       | Cursor-based: ?limit=20&cursor=\<opaque\>. Default limit 20, maximum 100. Response: { "data": [...], "nextCursor": "..." } (nextCursor is null on the last page). Items come in creation order. An invalid limit or cursor returns 400.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Concurrency      | Booking returns ETag: "\<version\>". Editing and cancelling require If-Match: "\<version\>". Without the header: **428**. Version different from the current one, or an If-Match that is not a single quoted version: **412**.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Idempotency      | Idempotency-Key: \<uuid\> **optional** on POST /bookings. The same key with the same payload within 24h returns the same booking again, as it is now, without creating another one. The same key with a different payload: 422. Two payloads are the same when they ask for the same booking: the same instants in any offset, the same guests in any order.                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Tracing          | X-Request-Id is accepted on input or generated by the API, and is returned in every response and in the traceId field of errors. The API writes one log entry for each request, with that same id, the method, the path without the query string, the status, the duration, the address of the caller and the user and company of the access token. A body, a header and a query string are never part of what the API logs. With NODE_ENV=production each entry is one line of JSON.                                                                                                                                                                                                                                                                                                                         |
| Rate limit       | Every request to /api/v1 counts against a limit, in windows of 60 seconds of the clock: 120 requests for each user with a valid access token, wherever they call from, and 60 for each address without one. Every response carries RateLimit-Limit, RateLimit-Remaining and RateLimit-Reset, the last one in seconds until the window turns. A request past the limit gets 429 TOO_MANY_REQUESTS with Retry-After, before its body is read. Every route of /api/v1 may answer it, so the tables of routes below do not repeat it. /health and /docs are not counted. Each instance of the API counts by itself, so a caller that reaches two of them may get up to twice the limit.                                                                                                                           |
| Caller address   | The limits count a caller without a token by the address of the connection. Behind a proxy that is the address of the proxy, so TRUST_PROXY_HOPS tells the API how many proxies stand in front of it: with 1, the address is the last one of X-Forwarded-For, written by the proxy. Whatever the client puts in that header stays to the left and is ignored. With 0, the default, the header is not read at all.                                                                                                                                                                                                                                                                                                                                                                                             |
| Busy service     | 503 SERVICE_UNAVAILABLE with Retry-After: 1 when the database does not answer in the time the API gives it: a row another request keeps locked for 3 s, a statement that takes 5 s, a transaction that takes 10 s or no free connection for 3 s. The same answer goes to one of two requests that waited for each other in the database, which ends one of them. The request changed nothing and may be sent again as it is. Every route of /api/v1 may answer it, so the tables of routes below do not repeat it.                                                                                                                                                                                                                                                                                            |
| Caching          | Every response of /api/v1 carries Cache-Control: no-store, because what the API answers depends on who asks and when. No response carries an ETag except a booking, whose ETag is its version (Concurrency, above).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Security headers | Every response carries Strict-Transport-Security (one year, subdomains included), X-Content-Type-Options: nosniff, X-Frame-Options: DENY, Referrer-Policy: no-referrer, Cross-Origin-Opener-Policy and Cross-Origin-Resource-Policy: same-origin, and a Content-Security-Policy that lets a browser load nothing from a response. On /docs the policy allows only what Swagger UI needs: the scripts, styles and images the API serves with it, and calls to the API itself. X-Powered-By is not sent.                                                                                                                                                                                                                                                                                                        |
| CORS             | Closed by default: with no origin allowed, the API sends no CORS header, and a browser keeps its responses from the pages of any other site. CORS_ALLOWED_ORIGINS lists the origins allowed, separated by commas, each one a scheme, a host and maybe a port, such as https://app.example.com. A pattern such as \* stops the API from starting. A page of an allowed origin may use GET, POST, PATCH and DELETE, send Authorization, Content-Type, If-Match, Idempotency-Key and X-Request-Id, and read ETag, Location, Retry-After, the RateLimit headers and X-Request-Id. Cookies and other credentials of the browser are never allowed. With an origin allowed, a preflight (OPTIONS) gets 204 and does not count against the request limit.                                                            |
| State commands   | Actions that are not field edits become POST sub-resources: /bookings/{id}/cancel, /rooms/{id}/deactivate, /rooms/{id}/activate.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| Documentation    | GET /docs serves Swagger UI and GET /docs/openapi.json the OpenAPI 3.0 document, both public and outside /api/v1. docs/openapi.json in the repository is the same document, written by npm run openapi from the controllers. The tests fail when that file is out of date, and when any response of the integration tests does not match it.                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |

---

## 2. Status Codes and Error Format

The rule that separates the most commonly confused codes: 400 is a badly written request, 422 is a well-written request that breaks a business rule, and 409 is when the current state of some resource prevents the action. A resource from another company is always 404.

| Status                    | When                                                                                                                                                         | Example                                   |
| :------------------------ | :----------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------------------------------------- |
| 200 OK                    | Read or action that returns the resource                                                                                                                     | GET /bookings/{id}, PATCH /bookings/{id}  |
| 201 Created               | Resource created. Comes with Location and, for bookings, ETag                                                                                                | POST /bookings                            |
| 204 No Content            | Action with no response body                                                                                                                                 | POST /auth/logout, DELETE /companies/{id} |
| 400 Bad Request           | Invalid JSON, missing field, wrong type, date without offset, missing required filter                                                                        | "startTime": "tomorrow"                   |
| 401 Unauthorized          | Missing, invalid or expired token; a user or company deactivated after the token was issued; wrong credentials on login. Comes with WWW-Authenticate: Bearer | Expired access token                      |
| 403 Forbidden             | Authenticated and can see the resource, but the role or the ACL does not allow the action                                                                    | EMPLOYEE cancelling a coworker's booking  |
| 404 Not Found             | Does not exist **or** belongs to another company                                                                                                             | GET /bookings/{id} from another company   |
| 409 Conflict              | Current state prevents it: overlap, already cancelled, already started, email in use, room with future bookings                                              | Two bookings at the same time             |
| 412 Precondition Failed   | If-Match does not match the current version                                                                                                                  | Someone edited it first                   |
| 413 Content Too Large     | Body larger than 64 KB. The code is PAYLOAD_TOO_LARGE                                                                                                        | A booking sent with megabytes of padding  |
| 422 Unprocessable Content | Well-formed request that violates a domain invariant                                                                                                         | Outside 08:00–23:00, less than 30 min     |
| 428 Precondition Required | If-Match is missing where it is required                                                                                                                     | PATCH without a version                   |
| 429 Too Many Requests     | Request limit or login attempt limit reached. Comes with Retry-After                                                                                         | Brute force on login                      |
| 500 Internal Server Error | Unexpected error. Never exposes a stack trace                                                                                                                | Database is down                          |
| 503 Service Unavailable   | The database did not answer in time. Nothing was changed. Comes with Retry-After                                                                             | A room kept locked by another request     |

### 2.1 Error Format (RFC 9457)

```text
{
  "type": "https://docs.room-booking.dev/errors/booking-conflict",
  "title": "Booking conflict",
  "status": 409,
  "code": "BOOKING_CONFLICT",
  "detail": "The room already has a confirmed booking that overlaps this time slot.",
  "instance": "/api/v1/bookings",
  "traceId": "01JDX3Q0R8M2K6N4P9T5V7W1YZ"
}
```

400 and 422 errors also include errors: [{ "field": "startTime", "code": "OUTSIDE_BUSINESS_HOURS", "message": "..." }], with all violations at once. The client decides by code, never by the message text.

### 2.2 Domain Error Mapping

Each domain error maps to exactly one code and one status. A global ExceptionFilter does the translation; the domain never knows about HTTP.

| Domain error                 | code                        | Status |
| :--------------------------- | :-------------------------- | :----- |
| ValidationError              | VALIDATION_ERROR            | 400    |
| InvalidCredentialsError      | INVALID_CREDENTIALS         | 401    |
| InvalidRefreshTokenError     | INVALID_REFRESH_TOKEN       | 401    |
| UnauthenticatedError         | UNAUTHENTICATED             | 401    |
| InactiveActorError           | UNAUTHENTICATED             | 401    |
| ForbiddenActionError         | FORBIDDEN_ROLE              | 403    |
| BookingCreateForbiddenError  | FORBIDDEN_ROLE              | 403    |
| BookingEditForbiddenError    | BOOKING_EDIT_FORBIDDEN      | 403    |
| GuestCannotChangeFieldError  | GUEST_CANNOT_CHANGE_FIELD   | 403    |
| BookingCancelForbiddenError  | BOOKING_CANCEL_FORBIDDEN    | 403    |
| RoomNotFoundError            | ROOM_NOT_FOUND              | 404    |
| BookingNotFoundError         | BOOKING_NOT_FOUND           | 404    |
| UserNotFoundError            | USER_NOT_FOUND              | 404    |
| CompanyNotFoundError         | COMPANY_NOT_FOUND           | 404    |
| BookingConflictError         | BOOKING_CONFLICT            | 409    |
| BookingAlreadyCancelledError | BOOKING_ALREADY_CANCELLED   | 409    |
| BookingAlreadyStartedError   | BOOKING_ALREADY_STARTED     | 409    |
| RoomHasFutureBookingsError   | ROOM_HAS_FUTURE_BOOKINGS    | 409    |
| EmailAlreadyInUseError       | EMAIL_ALREADY_IN_USE        | 409    |
| RoomNameAlreadyInUseError    | ROOM_NAME_ALREADY_IN_USE    | 409    |
| CompanyNameAlreadyInUseError | COMPANY_NAME_ALREADY_IN_USE | 409    |
| ConcurrentModificationError  | VERSION_MISMATCH            | 412    |
| RuleViolationsError          | RULE_VIOLATIONS             | 422    |
| RoomInactiveError            | ROOM_INACTIVE               | 422    |
| OutsideBusinessHoursError    | OUTSIDE_BUSINESS_HOURS      | 422    |
| InvalidTimeGranularityError  | INVALID_TIME_GRANULARITY    | 422    |
| BookingTooShortError         | BOOKING_TOO_SHORT           | 422    |
| BookingInPastError           | BOOKING_IN_PAST             | 422    |
| InvalidGuestError            | INVALID_GUEST               | 422    |
| OrganizerCannotBeGuestError  | ORGANIZER_CANNOT_BE_GUEST   | 422    |
| RoomCapacityExceededError    | ROOM_CAPACITY_EXCEEDED      | 422    |
| InvalidBookingTitleError     | INVALID_BOOKING_TITLE       | 422    |
| InvalidRoomNameError         | INVALID_ROOM_NAME           | 422    |
| InvalidRoomCapacityError     | INVALID_ROOM_CAPACITY       | 422    |
| InvalidPasswordError         | INVALID_PASSWORD            | 422    |
| CannotDeactivateSelfError    | CANNOT_DEACTIVATE_SELF      | 422    |
| IdempotencyKeyReusedError    | IDEMPOTENCY_KEY_REUSED      | 422    |
| (missing header)             | IF_MATCH_REQUIRED           | 428    |
| TooManyAttemptsError         | TOO_MANY_ATTEMPTS           | 429    |
| DatabaseBusyError            | SERVICE_UNAVAILABLE         | 503    |

INVALID_GUEST uses the same message for a guest that does not exist, is inactive or belongs to another company. Different messages would let someone discover user ids from other companies.

RuleViolationsError carries every broken rule of a booking or a room at once: each one appears in errors with its own code. Errors that do not come from the domain keep their HTTP status and use its name as the code, such as NOT_FOUND for an unknown route of /api/v1, TOO_MANY_REQUESTS for a caller past the request limit and PAYLOAD_TOO_LARGE for a body over 64 KB. Any other error becomes 500 INTERNAL_ERROR, and its original message is only logged, never returned. A fault of the server that keeps another status, such as 503, keeps its message out of the response just the same.

---

## 3. IAM Module (Authentication, Companies and Users)

Eleven endpoints. "Delete" is always a soft delete (isActive = false).

| Method and route                             | Who                                                       | Success | Errors                       |
| :------------------------------------------- | :-------------------------------------------------------- | :------ | :--------------------------- |
| POST /auth/login                             | Public                                                    | 200     | 400, 401, 429                |
| POST /auth/refresh                           | Public (with refresh token)                               | 200     | 400, 401                     |
| POST /auth/logout                            | Authenticated                                             | 204     | 400, 401                     |
| GET /me                                      | Authenticated                                             | 200     | 400, 401                     |
| POST /companies                              | BUILDING_ADMIN                                            | 201     | 400, 401, 403, 409           |
| GET /companies                               | BUILDING_ADMIN                                            | 200     | 400, 401, 403                |
| GET /companies/{companyId}                   | BUILDING_ADMIN; COMPANY_ADMIN only their own              | 200     | 400, 401, 403, 404           |
| DELETE /companies/{companyId}                | BUILDING_ADMIN                                            | 204     | 400, 401, 403, 404           |
| POST /companies/{companyId}/users            | BUILDING_ADMIN; COMPANY_ADMIN only EMPLOYEE in their own  | 201     | 400, 401, 403, 404, 409, 422 |
| GET /companies/{companyId}/users             | BUILDING_ADMIN; COMPANY_ADMIN and EMPLOYEE only their own | 200     | 400, 401, 404                |
| DELETE /companies/{companyId}/users/{userId} | BUILDING_ADMIN; COMPANY_ADMIN only EMPLOYEE in their own  | 204     | 400, 401, 403, 404, 422      |

### 3.1 POST /auth/login

```text
// Request
{ "email": "ana@acme.com", "password": "s3cret-Passw0rd" }

// 200 OK
{
  "accessToken": "eyJhbGciOi...",
  "tokenType": "Bearer",
  "expiresIn": 900,
  "refreshToken": "rt_01JDX3..."
}
```

- 401 INVALID_CREDENTIALS for a nonexistent email, wrong password, inactive user or inactive company. Same message and same response time.
- 429 TOO_MANY_ATTEMPTS with Retry-After. Limit: 5 attempts in 15 min per email and 20 per address (section 1). An attempt counts from the moment it starts, before the password is checked, so attempts sent at the same time cannot get past the limit together. The count is kept in the database, so it is the same whichever instance of the API answers. A successful login clears the count of its email and does not count against its address.
- The access token (JWT, 15 min) carries sub (userId), role and companyId (null for BUILDING_ADMIN). It also carries iss and aud, both room-reservation-api, and exp. A token without any of these, or with another issuer or audience, gets 401 even when its signature is valid.
- The refresh token lasts 7 days. The database keeps only its SHA-256 hash.

### 3.2 POST /auth/refresh and POST /auth/logout

```text
// Request (both)
{ "refreshToken": "rt_01JDX3..." }
```

- refresh returns a new pair, in the same format as login, and invalidates the refresh token that was used (rotation).
- If an already used refresh token shows up again, the API revokes the entire token family of that session and responds 401. A token the family received at that same moment, from a rotation still in progress, is revoked too.
- refresh responds 401 INVALID_REFRESH_TOKEN for a token that is unknown, expired, revoked or already used, and when its user or company was deactivated. The new refresh token lasts 7 more days.
- logout revokes the refresh tokens of that session and responds 204. The access token remains valid until it expires (15 min at most).

### 3.3 GET /me

```text
// 200 OK
{
  "id": "0193...",
  "name": "Ana Souza",
  "email": "ana@acme.com",
  "role": "EMPLOYEE",
  "companyId": "0193..."
}
```

### 3.4 POST /companies, GET /companies and GET /companies/{companyId}

```text
// Request
{ "name": "Acme Inc" }

// 201 Created, Location: /api/v1/companies/0193...
{ "id": "0193...", "name": "Acme Inc", "isActive": true, "createdAt": "2026-11-27T19:40:00Z" }
```

- name: 1 to 120 characters, after removing the spaces around it.
- 409 COMPANY_NAME_ALREADY_IN_USE if an active company already has the same name, ignoring case. The name of a deactivated company can be used again.
- GET /companies lists companies with pagination and the ?isActive=true|false filter. Without the filter, it lists active and deactivated companies.
- GET /companies/{companyId} returns one company in the same format. A COMPANY_ADMIN asking for another company gets 404 COMPANY_NOT_FOUND, the same answer as for a company that does not exist.

### 3.5 DELETE /companies/{companyId}

Deactivates the company and all of its users, revokes their refresh tokens and cascade-cancels all of the company's future bookings, in the same transaction.

- Bookings that have already started are left as they are: a booking cannot change after its startTime.
- A company that is already deactivated returns 204 and nothing changes.
- Access tokens already issued stop working at once: from the next request on, their users get 401 UNAUTHENTICATED.
- A user created at the same moment is deactivated with the others. A creation that arrives while the deactivation is in progress waits for it, and then gets 404 COMPANY_NOT_FOUND when the BUILDING_ADMIN sent it, or 401 UNAUTHENTICATED when the company's own COMPANY_ADMIN did, since they are deactivated too.

### 3.6 POST /companies/{companyId}/users

```text
// Request
{ "name": "Bruno Lima", "email": "bruno@acme.com", "password": "Initial-Passw0rd", "role": "EMPLOYEE" }

// 201 Created, Location: /api/v1/companies/0193.../users/0193...
{ "id": "0193...", "name": "Bruno Lima", "email": "bruno@acme.com", "role": "EMPLOYEE", "companyId": "0193...", "isActive": true }
```

- name: 1 to 120 characters, after removing the spaces around it. email: a valid address of up to 254 characters, stored in lowercase.
- role accepts COMPANY_ADMIN or EMPLOYEE. BUILDING_ADMIN is never created through the API (seed only).
- COMPANY_ADMIN requesting role: "COMPANY_ADMIN": 403 FORBIDDEN_ROLE. COMPANY_ADMIN using another company's companyId: 404 COMPANY_NOT_FOUND. A deactivated company also returns 404 COMPANY_NOT_FOUND to the BUILDING_ADMIN; its own COMPANY_ADMIN is deactivated with it and gets 401 UNAUTHENTICATED.
- Password: 12 to 128 characters, counted as Unicode code points. Outside that range: 422 INVALID_PASSWORD. Stored only as an Argon2id hash and never returned.
- 409 EMAIL_ALREADY_IN_USE: email is unique across the entire system, ignoring case, and stays taken after the user is deactivated.

### 3.7 GET /companies/{companyId}/users

EMPLOYEE also has access, because employees need the list of coworkers to pick guests. Filters ?search= and ?isActive=, with pagination.

- search: part of the name or of the email, ignoring case, 1 to 100 characters. % and \_ are plain characters, not wildcards.
- For BUILDING_ADMIN and COMPANY_ADMIN, each item has the format of the POST /companies/{companyId}/users response.
- For EMPLOYEE, the list has only active users and each item has only id, name and email. The isActive filter does not apply.

```text
// 200 OK, for an EMPLOYEE
{
  "data": [{ "id": "0193...", "name": "Bruno Lima", "email": "bruno@acme.com" }],
  "nextCursor": null
}
```

### 3.8 DELETE /companies/{companyId}/users/{userId}

Deactivates the user and revokes their refresh tokens. Future bookings they organize are cancelled, and they are removed from the guest list of the others. Everything happens in the same transaction.

- Bookings that have already started are left as they are. Removing a guest changes the booking: its version goes up, and an old ETag returns 412.
- The deactivation never answers 412. An edit of the same booking already in progress commits first and the cascade works on the result; an edit that arrives during the cascade waits for it and gets 412 VERSION_MISMATCH.
- A booking that invites the user at the same moment loses them with the others. One that arrives while the deactivation is in progress gets 422 INVALID_GUEST.
- 422 CANNOT_DEACTIVATE_SELF if the actor tries to deactivate themselves.
- COMPANY_ADMIN trying to deactivate another COMPANY_ADMIN: 403 FORBIDDEN_ROLE.
- A user who does not exist or belongs to another company: 404 USER_NOT_FOUND. A user who is already deactivated: 204, and nothing changes.
- Their access token stops working at once: from the next request on, it gets 401 UNAUTHENTICATED.

---

## 4. Room Module (Rooms and Availability)

Seven endpoints. Every authenticated user can read active rooms and availability; only the BUILDING_ADMIN can write.

| Method and route                | Who            | Success | Errors                       |
| :------------------------------ | :------------- | :------ | :--------------------------- |
| POST /rooms                     | BUILDING_ADMIN | 201     | 400, 401, 403, 409, 422      |
| GET /rooms                      | Authenticated  | 200     | 400, 401                     |
| GET /rooms/{roomId}             | Authenticated  | 200     | 400, 401, 404                |
| PATCH /rooms/{roomId}           | BUILDING_ADMIN | 200     | 400, 401, 403, 404, 409, 422 |
| POST /rooms/{roomId}/deactivate | BUILDING_ADMIN | 204     | 400, 401, 403, 404, 409      |
| POST /rooms/{roomId}/activate   | BUILDING_ADMIN | 204     | 400, 401, 403, 404           |
| GET /availability               | Authenticated  | 200     | 400, 401, 404                |

### 4.1 POST /rooms and PATCH /rooms/{roomId}

```text
// Request (POST: both fields required; PATCH: either one)
{ "name": "Ipe Room", "capacity": 8 }

// 201 Created, Location: /api/v1/rooms/0193... (POST) or 200 OK (PATCH)
{ "id": "0193...", "name": "Ipe Room", "capacity": 8, "isActive": true }
```

- name: 2 to 60 characters (Unicode code points), after removing the spaces around it. Unique among all rooms, inactive ones included, ignoring case: a duplicate returns 409 ROOM_NAME_ALREADY_IN_USE. A room may change the case of its own name.
- capacity: integer from 1 to 100. A value that is not an integer is a 400.
- A name or a capacity outside these limits returns 422 RULE_VIOLATIONS, with INVALID_ROOM_NAME, INVALID_ROOM_CAPACITY or both in errors.
- PATCH changes only the fields it receives. A body without name and capacity returns 400 with the code EMPTY_BODY in errors, and null is refused like any other wrong type. Name and capacity change together or nothing changes.
- A future booking is a CONFIRMED booking that has not started yet. A booking in progress can no longer change, so it never blocks a room change.
- Reducing capacity below the number of participants (organizer and guests) of some future booking: 409 ROOM_HAS_FUTURE_BOOKINGS. The detail states how many bookings are blocking the change: "2 future bookings have more participants than the new capacity of 6."

### 4.2 POST /rooms/{roomId}/deactivate and POST /rooms/{roomId}/activate

No body. deactivate with a future booking in the room: 409 ROOM_HAS_FUTURE_BOOKINGS, with the count in the detail: "The room has 3 future bookings." Activating a room that is already active (or deactivating a room that is already inactive) responds 204 without changing anything: the action is idempotent.

### 4.3 GET /rooms and GET /rooms/{roomId}

Lists active rooms ordered by name, without pagination (a floor has few rooms). The response keeps the envelope of the other lists, without nextCursor:

```text
// GET /api/v1/rooms?minCapacity=6
// 200 OK
{ "data": [{ "id": "0193...", "name": "Ipe Room", "capacity": 8, "isActive": true }] }
```

- minCapacity: integer from 1 to 100, optional.
- includeInactive: true or false. Only the BUILDING_ADMIN can use it; for other roles the parameter is ignored.
- An inactive room requested by id by anyone other than the BUILDING_ADMIN: 404 ROOM_NOT_FOUND, the same answer as for a room that does not exist.

### 4.4 GET /availability

The occupancy grid for one day (ListRoomAvailabilityQuery). This is where the privacy rule between companies comes into play.

- date is required: a real day in the YYYY-MM-DD format, in the building time zone. Any day, past or future. Without it, or with a day the calendar does not have (2026-02-30): 400.
- roomId is optional. Without it, the grid has every active room on that day, ordered by name. Nonexistent room: 404 ROOM_NOT_FOUND. An inactive room is also 404 for anyone other than the BUILDING_ADMIN, as in GET /rooms/{roomId}.
- The day starts and ends at local midnight. A room without bookings comes with an empty occupied list.

```text
// GET /api/v1/availability?date=2026-12-01&roomId=0193...a1
// 200 OK
{
  "date": "2026-12-01",
  "timezone": "America/Sao_Paulo",
  "businessHours": { "opensAt": "08:00", "closesAt": "23:00" },
  "slotMinutes": 15,
  "rooms": [
    {
      "roomId": "0193...a1",
      "name": "Ipe Room",
      "capacity": 8,
      "occupied": [
        {
          "startTime": "2026-12-01T12:00:00Z",
          "endTime": "2026-12-01T13:00:00Z",
          "availability": "OCCUPIED",
          "booking": null
        },
        {
          "startTime": "2026-12-01T14:00:00Z",
          "endTime": "2026-12-01T15:30:00Z",
          "availability": "OCCUPIED",
          "booking": {
            "id": "0193...b7",
            "title": "Sprint planning",
            "organizer": { "id": "0193...", "name": "Ana Souza" },
            "guestCount": 4
          }
        }
      ]
    }
  ]
}
```

The first interval belongs to another company: booking is null, with no id, title or organizer. The second belongs to the user's company and includes the summary; guestCount does not count the organizer. For the BUILDING_ADMIN, every booking is null. CANCELLED bookings do not appear. The client computes the free slots from businessHours, slotMinutes and occupied.

---

## 5. Booking Module

Five endpoints: three Commands (create, edit, cancel) and two Queries (list, get details). The BUILDING_ADMIN cannot access any of them (403).

| Method and route                  | Type    | Extra headers              | Success    | Errors                                 |
| :-------------------------------- | :------ | :------------------------- | :--------- | :------------------------------------- |
| POST /bookings                    | Command | Idempotency-Key (optional) | 201 + ETag | 400, 401, 403, 404, 409, 422           |
| GET /bookings                     | Query   |                            | 200        | 400, 401, 403                          |
| GET /bookings/{bookingId}         | Query   |                            | 200 + ETag | 400, 401, 403, 404                     |
| PATCH /bookings/{bookingId}       | Command | If-Match (required)        | 200 + ETag | 400, 401, 403, 404, 409, 412, 422, 428 |
| POST /bookings/{bookingId}/cancel | Command | If-Match (required)        | 200 + ETag | 400, 401, 403, 404, 409, 412, 428      |

### 5.1 Booking Representation

Response shared by create, edit, cancel and get details. Only visible to users of the same company.

```text
{
  "id": "0193...b7",
  "roomId": "0193...a1",
  "title": "Sprint planning",
  "startTime": "2026-12-01T14:00:00Z",
  "endTime": "2026-12-01T15:30:00Z",
  "status": "CONFIRMED",
  "organizer": { "id": "0193...", "name": "Ana Souza" },
  "guests": [
    { "id": "0193...", "name": "Bruno Lima" },
    { "id": "0193...", "name": "Carla Dias" }
  ],
  "allowGuestsToEdit": false,
  "version": 1,
  "createdAt": "2026-11-27T19:45:00Z",
  "updatedAt": "2026-11-27T19:45:00Z"
}
```

### 5.2 POST /bookings

```text
// Request
{
  "roomId": "0193...a1",
  "title": "Sprint planning",
  "startTime": "2026-12-01T11:00:00-03:00",
  "endTime": "2026-12-01T12:30:00-03:00",
  "guestIds": ["0193...c2", "0193...d3"],
  "allowGuestsToEdit": false
}
// 201 Created, Location: /api/v1/bookings/0193...b7, ETag: "1"
```

- The organizer is always the caller (taken from the token). There is no organizerId field.
- guestIds and allowGuestsToEdit are optional (defaults [] and false). A guest listed twice counts once. title: 3 to 100 characters after trim, counted as Unicode code points: a simple emoji counts as one.
- Possible errors, in the order they are checked:
  - 403 FORBIDDEN_ROLE: BUILDING_ADMIN, before the body is read.
  - 400 VALIDATION_ERROR: format (IS_UUID, IS_STRING, IS_ARRAY, IS_BOOLEAN), date without offset or that is not on the calendar (IS_INSTANT), more than 100 guests (ARRAY_MAX_SIZE), a field the contract does not have (UNKNOWN_FIELD), endTime <= startTime (END_NOT_AFTER_START), an Idempotency-Key that is not a UUID (IS_UUID).
  - 401 UNAUTHENTICATED: the caller or their company was deactivated after the token was issued.
  - 422 IDEMPOTENCY_KEY_REUSED.
  - 404 ROOM_NOT_FOUND.
  - 422 ROOM_INACTIVE, OUTSIDE_BUSINESS_HOURS, INVALID_TIME_GRANULARITY, BOOKING_TOO_SHORT, BOOKING_IN_PAST, INVALID_GUEST, ORGANIZER_CANNOT_BE_GUEST, ROOM_CAPACITY_EXCEEDED, INVALID_BOOKING_TITLE.
  - 409 BOOKING_CONFLICT: from the domain check or from the database EXCLUDE constraint (race between two requests).
- When there are several 422 violations, they are all returned together in errors[].
- Repeating an Idempotency-Key that already created a booking answers 201 with the same Location, the booking as it is now and its current ETag. If it was edited in the meantime, the edit shows.

### 5.3 GET /bookings

The bookings of the user's company, with all details (GetCompanyBookingsQuery). To see the occupancy of other companies, use GET /availability.

| Parameter     | Required | Rule                                                                                                                                                                           |
| :------------ | :------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| from, to      | Yes      | YYYY-MM-DD dates in the building time zone, both included. A missing or impossible date: 400 IS_LOCAL_DATE. to before from or a range longer than 31 days: 400 INVALID_PERIOD. |
| roomId        | No       | Filters by room.                                                                                                                                                               |
| participant   | No       | me returns only bookings where the user is the organizer or a guest.                                                                                                           |
| status        | No       | CONFIRMED (default), CANCELLED or ALL.                                                                                                                                         |
| limit, cursor | No       | Standard pagination. Sorted by startTime ascending, then by id.                                                                                                                |

### 5.4 GET /bookings/{bookingId}

Returns the representation and the ETag: "\<version\>" header, which the client sends back in If-Match to edit or cancel. Booking from another company: 404.

### 5.5 PATCH /bookings/{bookingId}

```text
// Headers: If-Match: "1"
// Request (send only what changes)
{
  "roomId": "0193...e4",
  "startTime": "2026-12-01T15:00:00-03:00",
  "endTime": "2026-12-01T16:00:00-03:00",
  "title": "Sprint planning (moved)",
  "guestIds": ["0193...c2"],
  "allowGuestsToEdit": true
}
// 200 OK, ETag: "2"
```

- At least one field: an empty body returns 400 EMPTY_BODY. A field sent as null returns 400, since none of them can be cleared.
- startTime and endTime go together: sending only one of them returns 400 IS_DEFINED, on the field that is missing. endTime <= startTime: 400 END_NOT_AFTER_START.
- guestIds replaces the entire list.
- Who can edit: the organizer, the company's COMPANY_ADMIN and a guest when allowGuestsToEdit = true.
- Guest editor sending allowGuestsToEdit: 403 GUEST_CANNOT_CHANGE_FIELD. Anyone else without permission: 403 BOOKING_EDIT_FORBIDDEN.
- 409 BOOKING_ALREADY_STARTED, BOOKING_ALREADY_CANCELLED or BOOKING_CONFLICT (the check ignores the booking itself).
- 412 VERSION_MISMATCH when the If-Match is stale or is not a single quoted version, such as W/"1" or \*: the client fetches the booking again and reapplies the change. 428 IF_MATCH_REQUIRED without the header.
- All 422 rules from creation apply to the new fields.

### 5.6 POST /bookings/{bookingId}/cancel

```text
// Headers: If-Match: "2"
// No body
// 200 OK, ETag: "3", with the booking in "status": "CANCELLED"
```

- Who can cancel: the organizer and the company's COMPANY_ADMIN. A guest, even an editor, gets 403 BOOKING_CANCEL_FORBIDDEN.
- 409 BOOKING_ALREADY_CANCELLED or BOOKING_ALREADY_STARTED. 412 and 428 as in PATCH.
- It is POST .../cancel and not DELETE because the booking keeps existing; only its state changes.

---

## 6. Permission Matrix

The RBAC Guard blocks the "No" cells. Whatever depends on who the organizer or guest is (edit and cancel) is decided by the Booking aggregate, not by the Guard.

| Action                                     | BUILDING_ADMIN     | COMPANY_ADMIN                          | EMPLOYEE                               | Guest with allowGuestsToEdit |
| :----------------------------------------- | :----------------- | :------------------------------------- | :------------------------------------- | :--------------------------- |
| Login, refresh, logout, /me                | Yes                | Yes                                    | Yes                                    | Yes                          |
| Create and deactivate company              | Yes                | No                                     | No                                     | No                           |
| View company                               | All                | Own only                               | No                                     | No                           |
| Create COMPANY_ADMIN                       | Yes                | No                                     | No                                     | No                           |
| Create and deactivate EMPLOYEE             | Yes                | Own company                            | No                                     | No                           |
| List users                                 | All                | Own company                            | Own company (summary)                  | Own company (summary)        |
| Create, edit, activate and deactivate room | Yes                | No                                     | No                                     | No                           |
| List rooms                                 | Including inactive | Active                                 | Active                                 | Active                       |
| View availability                          | Occupancy only     | Own company details, others' occupancy | Own company details, others' occupancy | Same as EMPLOYEE             |
| Create booking                             | No                 | Yes                                    | Yes                                    | Yes                          |
| List and view bookings                     | No                 | Own company                            | Own company                            | Own company                  |
| Edit booking                               | No                 | Any in the company                     | Only those they organize               | Time, room, title and guests |
| Change allowGuestsToEdit                   | No                 | Yes                                    | Only those they organize               | No                           |
| Cancel booking                             | No                 | Any in the company                     | Only those they organize               | No                           |
