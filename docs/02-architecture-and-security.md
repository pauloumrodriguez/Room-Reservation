# Stack, Estrutura de Pastas e Requisitos Técnicos

## Stack Tecnológica

- **Linguagem:** TypeScript (strict mode)
- **Framework:** NestJS (API REST modular)
- **Banco de Dados:** PostgreSQL com Row-Level Security (RLS)
- **ORM:** Prisma
- **Testes:** Jest ou Vitest (TDD na camada de domínio e aplicação + testes de integração com Testcontainers/Postgres)
- **Infraestrutura & Deploy:** Docker, Docker Compose, GitHub Actions (CI/CD), Google Cloud Run

## Arquitetura: Clean Architecture + DDD + CQRS

Estrutura de pastas recomendada por módulo (ex.: `modules/booking`, `modules/room`, `modules/iam`):

```text
src/
├── shared/
│   ├── domain/          # Entity, AggregateRoot, ValueObject, DomainEvent, Result/Errors
│   └── infrastructure/  # PrismaService (com contexto RLS), Guards, Interceptors, Filters
└── modules/
    ├── iam/             # Company (Tenant), User, Auth, RBAC
    ├── room/            # Room (Cadastro e disponibilidade)
    └── booking/         # Core Domain (Reservas, Convidados, Conflitos)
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
