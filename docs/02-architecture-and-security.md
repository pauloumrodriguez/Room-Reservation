# Stack, Folder Structure and Technical Requirements

## Tech Stack

- **Language:** TypeScript (strict mode)
- **Framework:** NestJS (modular REST API)
- **Database:** PostgreSQL with Row-Level Security (RLS)
- **ORM:** Prisma
- **Testing:** Jest or Vitest (TDD in the domain and application layers + integration tests with Testcontainers/Postgres)
- **Infrastructure & Deployment:** Docker, Docker Compose, GitHub Actions (CI/CD), Google Cloud Run

## Architecture: Clean Architecture + DDD + CQRS

Recommended folder structure per module (e.g., modules/booking, modules/room, modules/iam):

```text
src/
├── shared/
│   ├── domain/          # Entity, AggregateRoot, ValueObject, DomainEvent, Result/Errors
│   └── infrastructure/  # PrismaService (with RLS context), Guards, Interceptors, Filters
└── modules/
    ├── iam/             # Company (Tenant), User, Auth, RBAC
    ├── room/            # Room (registration and availability)
    └── booking/         # Core Domain (Bookings, Guests, Conflicts)
        ├── domain/
        │   ├── entities/        # Booking, Guest
        │   ├── value-objects/   # TimeSlot, BookingTitle
        │   ├── repositories/    # Interfaces (IBookingRepository)
        │   └── services/        # BookingConflictChecker
        ├── application/
        │   ├── commands/        # CreateBookingCommand + Handler, UpdateBookingCommand + Handler, CancelBookingCommand + Handler
        │   └── queries/         # ListRoomAvailabilityQuery + Handler, GetCompanyBookingsQuery + Handler
        ├── infrastructure/
        │   └── persistence/     # PrismaBookingRepository, BookingMapper
        └── presentation/
            ├── controllers/     # BookingController (REST)
            └── dtos/            # Request/Response DTOs (class-validator / zod)
```

## Production

The API runs as a container on Google Cloud Run, in São Paulo (southamerica-east1), and talks to a PostgreSQL 16 database on Neon, also in São Paulo (aws-sa-east-1). GitHub Actions is the only way to production: nobody deploys from their own machine.

```mermaid
flowchart LR
  merge[Merge into main] --> verify[verify job]
  verify -->|passed| deploy[deploy job]
  deploy -->|1. build and push the image| registry[(Artifact Registry)]
  deploy -->|2. prisma migrate deploy| neon[(Neon PostgreSQL 16)]
  deploy -->|3. new revision| run[Cloud Run]
  deploy -->|4. GET /health| run
  registry --> run
  secrets[Secret Manager] --> run
  secrets --> deploy
  client[HTTP client] -->|HTTPS| run
  run -->|TLS, as app_api| neon
```

| Piece     | Configuration                                                                                                       | Why                                                                                                                                                                                             |
| :-------- | :------------------------------------------------------------------------------------------------------------------ | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Cloud Run | 1 vCPU, 512 MiB, from 0 to 2 instances, billed per request                                                          | It scales to zero when nobody calls, and the ceiling of 2 instances bounds both the bill and the connections to the database: 10 for each instance                                              |
| Neon      | PostgreSQL 16, direct connection                                                                                    | The same major version as docker-compose.yml and the CI. The pooler of Neon is not used: it drops the session settings every connection of the API asks for (docs/04, section 7)                |
| Image     | Built by the Dockerfile in two stages. What runs has the compiled JavaScript and the production dependencies only   | No compiler, no test and no source in production, and the process runs as a user that owns no file of the image                                                                                 |
| Secrets   | Secret Manager. The service reads database-url and jwt-secret, and only the deploy job reads migration-database-url | Neither the repository nor GitHub keeps a password or a key: the deploy job signs in with Workload Identity Federation, which Google Cloud only accepts from the main branch of this repository |
| Health    | GET /health does not touch the database                                                                             | A probe that ran a query would keep the database awake all day                                                                                                                                  |

The API and the database both sleep when nobody calls. The first request after a quiet period waits for an instance to start and for the database to wake up, which takes a few seconds, and the ones after it do not.

### Deploy

Every merge into main runs the two jobs of .github/workflows/ci.yml. verify is the same job a pull request runs: format, lint, types, audit, tests and build. deploy runs only on main, only after verify passes, only for the commit main still points to, so a run of an older commit that is started again deploys nothing, and only when the repository has the variables GCP_PROJECT_ID, GCP_WORKLOAD_IDENTITY_PROVIDER and GCP_DEPLOY_SERVICE_ACCOUNT, so a copy of it without them deploys nothing either:

1. **Image:** it builds the image and pushes it to Artifact Registry, tagged with the commit.
2. **Migrations:** it applies them with prisma migrate deploy, as the owner of the database, before the new revision exists. A migration therefore has to work with the code that is still serving: it only adds, and what it replaces is removed in a later release.
3. **Revision:** it deploys the image as a new revision. Cloud Run only sends requests to a revision after its container starts, and the API only starts after it checked, in the database, the role it signed in with and the settings of its session (docs/04, sections 6.1 and 7). A revision that cannot reach the database, or reaches it as the wrong role, never serves.
4. **Check:** it calls GET /health on the public address. If that fails, the requests go back to the revision that was serving and the run fails.

A run on main is never cancelled by a newer one, so a deploy is not stopped between two migrations.

The service itself was created once, by hand, open to the internet and with the service account it runs as. The deploy job only replaces its revision, so the identity of the job needs no permission to change who may call the service, and who may call each route is decided by the API (docs/03, section 6).

### Environment Variables

| Variable                                               | Use                                                        | Local   | Production                                           |
| :----------------------------------------------------- | :--------------------------------------------------------- | :------ | :--------------------------------------------------- |
| DATABASE_URL                                           | Connection of the API, as app_api                          | .env    | Secret Manager                                       |
| MIGRATION_DATABASE_URL                                 | Connection of prisma migrate, as the owner of the database | .env    | Secret Manager, read only by the deploy job          |
| JWT_SECRET                                             | Signs the access tokens                                    | .env    | Secret Manager                                       |
| PORT                                                   | HTTP port                                                  | 3000    | Set by Cloud Run                                     |
| NODE_ENV                                               | production writes the log as JSON                          | Not set | production, set in the image                         |
| TRUST_PROXY_HOPS                                       | Proxies in front of the API                                | 0       | 1                                                    |
| CORS_ALLOWED_ORIGINS                                   | Origins whose pages may call the API                       | Empty   | Empty                                                |
| SEED_ADMIN_NAME, SEED_ADMIN_EMAIL, SEED_ADMIN_PASSWORD | First BUILDING_ADMIN, read by npm run db:seed              | .env    | Given to the one run of the seed, and stored nowhere |
| TEST_DATABASE_URL                                      | Database of the integration tests                          | .env    | Not used                                             |

### The Image on a Local Machine

docker compose --profile api up --build --wait builds the same image and runs it against the PostgreSQL of docker-compose.yml, on the port of PORT. Without the profile, as in npm run db:up, only the database starts.
