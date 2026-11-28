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
