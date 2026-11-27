# Etapa 3: Contrato da API REST

Este documento especifica todos os endpoints, payloads de entrada e saída, regras de acesso e códigos de status HTTP dos módulos **IAM**, **Room** e **Booking**.

---

## 1. Convenções Gerais da API

- **Formato de Dados:** Todas as requisições com corpo (`Body`) e todas as respostas utilizam `Content-Type: application/json`.
- **Autenticação:** Rotas protegidas exigem o cabeçalho:
  `Authorization: Bearer <accessToken>`
- **Datas e Fuso Horário:**
  - Todas as datas e horas trafegam no padrão **ISO 8601 em UTC** (ex.: `2026-11-28T13:00:00.000Z`).
  - O servidor converte os horários para o fuso fixo do prédio (**`America/Sao_Paulo`**) para validar a janela de funcionamento (**`08:00` às `23:00` do mesmo dia**), a duração mínima (**`30 minutos`**) e a grade de **múltiplos de `15 minutos`** (segundos zerados).
- **Controle de Concorrência (Optimistic Locking):**
  - Toda reserva possui um campo inteiro `version` (inicia em `1`).
  - Operações de alteração (`PATCH /bookings/:id` e `PATCH /bookings/:id/cancel`) exigem o envio do `version` atual para evitar sobrescrita silenciosa.

### Semântica dos Códigos HTTP Utilizados

| Status                         | Significado no Sistema                                                                                                                                       |
| :----------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **`200 OK`**                   | Consulta, atualização ou ação (desativação/cancelamento) concluída com sucesso.                                                                              |
| **`201 Created`**              | Novo recurso criado com sucesso (`POST`).                                                                                                                    |
| **`400 Bad Request`**          | Payload malformado, tipo de dado inválido, campo obrigatório ausente ou intervalo inválido (`endTime <= startTime`).                                         |
| **`401 Unauthorized`**         | Token JWT ausente, inválido ou expirado; ou credenciais inválidas / usuário ou empresa desativados no login.                                                 |
| **`403 Forbidden`**            | Usuário autenticado, mas sem permissão de papel (RBAC) ou de vínculo com a reserva (ACL).                                                                    |
| **`404 Not Found`**            | Recurso inexistente **ou** pertencente a outra empresa (isolamento via RLS para não confirmar existência de IDs externos).                                   |
| **`409 Conflict`**             | Sobreposição de horário na sala (`EXCLUDE constraint`), divergência de `version` (edição simultânea) ou reserva já cancelada.                                |
| **`422 Unprocessable Entity`** | Payload bem formado, mas que viola uma regra de negócio (fora do horário, capacidade excedida, convidado de outra empresa, sala com reservas futuras, etc.). |
| **`429 Too Many Requests`**    | Limite de tentativas atingido (proteção contra força bruta no login).                                                                                        |

### Formato Padrão de Resposta de Erro

```json
{
  "statusCode": 422,
  "error": "Unprocessable Entity",
  "code": "BOOKING_OUTSIDE_BUSINESS_HOURS",
  "message": "A reserva deve ocorrer entre 08:00 e 23:00 no mesmo dia (horário de São Paulo).",
  "timestamp": "2026-11-28T12:00:00.000Z",
  "path": "/bookings"
}
```

---

## 2. Módulo IAM (Autenticação, Empresas e Usuários)

### 2.1 Autenticar Usuário (Login)

- **Endpoint:** `POST /auth/login`
- **Acesso:** Público (sem token)
- **Body (Entrada):**

```json
{
  "email": "paulo@empresa-a.com",
  "password": "SenhaForte@123"
}
```

- **Sucesso (`200 OK`):**

```json
{
  "accessToken": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
  "user": {
    "id": "550e8400-e29b-41d4-a716-446655440001",
    "name": "Paulo Rodrigues",
    "email": "paulo@empresa-a.com",
    "role": "EMPLOYEE",
    "companyId": "550e8400-e29b-41d4-a716-446655440010"
  }
}
```

- **Erros:**
  - `400 Bad Request`: E-mail inválido ou senha vazia.
  - `401 Unauthorized`: E-mail/senha incorretos, usuário desativado ou empresa desativada (sempre com mensagem genérica).
  - `429 Too Many Requests`: Excesso de tentativas de login.

---

### 2.2 Cadastrar Empresa

- **Endpoint:** `POST /companies`
- **Acesso:** Autenticado — Apenas `BUILDING_ADMIN`
- **Body (Entrada):**

```json
{
  "name": "Empresa Alpha Ltda",
  "document": "12345678000199"
}
```

- **Sucesso (`201 Created`):**

```json
{
  "id": "550e8400-e29b-41d4-a716-446655440010",
  "name": "Empresa Alpha Ltda",
  "document": "12345678000199",
  "isActive": true,
  "createdAt": "2026-11-28T12:00:00.000Z"
}
```

- **Erros:**
  - `400 Bad Request`: Campos obrigatórios ausentes ou formato inválido.
  - `401 Unauthorized`: Token ausente ou inválido.
  - `403 Forbidden`: Usuário não é `BUILDING_ADMIN`.
  - `409 Conflict`: Já existe uma empresa cadastrada com o mesmo `document`.

---

### 2.3 Listar Empresas

- **Endpoint:** `GET /companies`
- **Acesso:** Autenticado — Apenas `BUILDING_ADMIN`
- **Sucesso (`200 OK`):**

```json
[
  {
    "id": "550e8400-e29b-41d4-a716-446655440010",
    "name": "Empresa Alpha Ltda",
    "document": "12345678000199",
    "isActive": true
  }
]
```

- **Erros:** `401 Unauthorized`, `403 Forbidden`.

---

### 2.4 Cadastrar Usuário

- **Endpoint:** `POST /users`
- **Acesso:** Autenticado — `BUILDING_ADMIN` ou `COMPANY_ADMIN`
  - _Regra RBAC:_ Apenas `BUILDING_ADMIN` pode criar `COMPANY_ADMIN` (informando `companyId`). `COMPANY_ADMIN` cria apenas `EMPLOYEE` vinculados automaticamente à sua própria empresa.
- **Body (Entrada):**

```json
{
  "name": "Ana Silva",
  "email": "ana@empresa-a.com",
  "password": "SenhaForte@123",
  "role": "EMPLOYEE",
  "companyId": "550e8400-e29b-41d4-a716-446655440010"
}
```

- **Sucesso (`201 Created`):**

```json
{
  "id": "550e8400-e29b-41d4-a716-446655440002",
  "name": "Ana Silva",
  "email": "ana@empresa-a.com",
  "role": "EMPLOYEE",
  "companyId": "550e8400-e29b-41d4-a716-446655440010",
  "isActive": true,
  "createdAt": "2026-11-28T12:05:00.000Z"
}
```

- **Erros:**
  - `400 Bad Request`: Dados inválidos ou senha fora do padrão mínimo.
  - `401 Unauthorized`: Token ausente ou inválido.
  - `403 Forbidden`: `EMPLOYEE` tentando criar usuário, ou `COMPANY_ADMIN` tentando criar outro `COMPANY_ADMIN` / usuário em outra empresa.
  - `404 Not Found`: `companyId` informado não existe.
  - `409 Conflict`: E-mail já cadastrado.
  - `422 Unprocessable Entity`: Empresa destino está desativada (`isActive: false`).

---

### 2.5 Listar Usuários

- **Endpoint:** `GET /users`
- **Acesso:** Autenticado (`BUILDING_ADMIN` lista todos; `COMPANY_ADMIN` e `EMPLOYEE` listam apenas usuários ativos da própria empresa para seleção de convidados).
- **Sucesso (`200 OK`):**

```json
[
  {
    "id": "550e8400-e29b-41d4-a716-446655440001",
    "name": "Paulo Rodrigues",
    "email": "paulo@empresa-a.com",
    "role": "EMPLOYEE",
    "companyId": "550e8400-e29b-41d4-a716-446655440010",
    "isActive": true
  }
]
```

- **Erros:** `401 Unauthorized`.

---

### 2.6 Desativar Usuário (Soft Delete)

- **Endpoint:** `PATCH /users/:id/deactivate`
- **Acesso:** Autenticado — `BUILDING_ADMIN` ou `COMPANY_ADMIN` (apenas para `EMPLOYEE` da própria empresa).
- **Efeito Colateral:** Define `isActive = false`, cancela reservas futuras onde o usuário era organizador e o remove da lista de convidados de reservas futuras.
- **Sucesso (`200 OK`):**

```json
{
  "id": "550e8400-e29b-41d4-a716-446655440002",
  "isActive": false
}
```

- **Erros:**
  - `401 Unauthorized`: Token ausente ou inválido.
  - `403 Forbidden`: Sem permissão para desativar este usuário (ex.: `COMPANY_ADMIN` tentando desativar outro `COMPANY_ADMIN`).
  - `404 Not Found`: Usuário não encontrado ou pertence a outra empresa.

---

## 3. Módulo Room (Salas de Reunião)

### 3.1 Cadastrar Sala

- **Endpoint:** `POST /rooms`
- **Acesso:** Autenticado — Apenas `BUILDING_ADMIN`
- **Body (Entrada):**

```json
{
  "name": "Sala Atlântica - 3º Andar",
  "capacity": 8
}
```

- **Sucesso (`201 Created`):**

```json
{
  "id": "660e8400-e29b-41d4-a716-446655440001",
  "name": "Sala Atlântica - 3º Andar",
  "capacity": 8,
  "isActive": true,
  "createdAt": "2026-11-28T12:10:00.000Z"
}
```

- **Erros:**
  - `400 Bad Request`: Nome vazio ou capacidade menor que 1.
  - `401 Unauthorized`: Token ausente ou inválido.
  - `403 Forbidden`: Usuário não é `BUILDING_ADMIN`.
  - `409 Conflict`: Já existe sala com este nome.

---

### 3.2 Listar Salas Ativas

- **Endpoint:** `GET /rooms`
- **Acesso:** Autenticado (todos os papéis)
- **Sucesso (`200 OK`):**

```json
[
  {
    "id": "660e8400-e29b-41d4-a716-446655440001",
    "name": "Sala Atlântica - 3º Andar",
    "capacity": 8,
    "isActive": true
  }
]
```

- **Erros:** `401 Unauthorized`.

---

### 3.3 Atualizar Sala (Nome ou Capacidade)

- **Endpoint:** `PATCH /rooms/:id`
- **Acesso:** Autenticado — Apenas `BUILDING_ADMIN`
- **Body (Entrada):**

```json
{
  "name": "Sala Atlântica (Reformada)",
  "capacity": 6
}
```

- **Sucesso (`200 OK`):**

```json
{
  "id": "660e8400-e29b-41d4-a716-446655440001",
  "name": "Sala Atlântica (Reformada)",
  "capacity": 6,
  "isActive": true
}
```

- **Erros:**
  - `400 Bad Request`: Payload inválido.
  - `401 Unauthorized`: Token ausente ou inválido.
  - `403 Forbidden`: Usuário não é `BUILDING_ADMIN`.
  - `404 Not Found`: Sala não encontrada.
  - `422 Unprocessable Entity`: Tentativa de reduzir `capacity` enquanto existem reservas futuras com status `CONFIRMED` (`ROOM_HAS_FUTURE_BOOKINGS`).

---

### 3.4 Desativar Sala (Soft Delete)

- **Endpoint:** `PATCH /rooms/:id/deactivate`
- **Acesso:** Autenticado — Apenas `BUILDING_ADMIN`
- **Sucesso (`200 OK`):**

```json
{
  "id": "660e8400-e29b-41d4-a716-446655440001",
  "isActive": false
}
```

- **Erros:**
  - `401 Unauthorized`: Token ausente ou inválido.
  - `403 Forbidden`: Usuário não é `BUILDING_ADMIN`.
  - `404 Not Found`: Sala não encontrada.
  - `422 Unprocessable Entity`: A sala possui reservas futuras com status `CONFIRMED` (`ROOM_HAS_FUTURE_BOOKINGS`).

---

## 4. Módulo Booking (Reservas e Disponibilidade)

### 4.1 Cadastrar Reserva

- **Endpoint:** `POST /bookings`
- **Acesso:** Autenticado — `COMPANY_ADMIN` ou `EMPLOYEE` (`BUILDING_ADMIN` recebe `403`)
- **Body (Entrada):**

```json
{
  "roomId": "660e8400-e29b-41d4-a716-446655440001",
  "title": "Alinhamento Sprint Backend",
  "startTime": "2026-11-29T13:00:00.000Z",
  "endTime": "2026-11-29T14:30:00.000Z",
  "guestIds": ["550e8400-e29b-41d4-a716-446655440002"],
  "allowGuestsToEdit": true
}
```

- **Sucesso (`201 Created`):**

```json
{
  "id": "770e8400-e29b-41d4-a716-446655440099",
  "roomId": "660e8400-e29b-41d4-a716-446655440001",
  "companyId": "550e8400-e29b-41d4-a716-446655440010",
  "organizerId": "550e8400-e29b-41d4-a716-446655440001",
  "title": "Alinhamento Sprint Backend",
  "startTime": "2026-11-29T13:00:00.000Z",
  "endTime": "2026-11-29T14:30:00.000Z",
  "status": "CONFIRMED",
  "allowGuestsToEdit": true,
  "guestIds": ["550e8400-e29b-41d4-a716-446655440002"],
  "version": 1,
  "createdAt": "2026-11-28T12:15:00.000Z"
}
```

- **Erros:**
  - `400 Bad Request`: Campos obrigatórios ausentes, UUID inválido, título fora de 3–100 caracteres, ou `endTime <= startTime`.
  - `401 Unauthorized`: Token ausente ou inválido.
  - `403 Forbidden`: Usuário é `BUILDING_ADMIN`.
  - `404 Not Found`: Sala (`roomId`) não encontrada.
  - `409 Conflict`: Sala já ocupada nesse intervalo (validado no domínio e garantido pela constraint `EXCLUDE USING gist` no PostgreSQL).
  - `422 Unprocessable Entity`:
    - Sala está desativada (`isActive: false`);
    - Horário no passado (`startTime <= now`), fora da janela `08:00–23:00` (`America/Sao_Paulo`), cruzando para outro dia, duração `< 30 min` ou fora dos múltiplos de `15 min`;
    - Capacidade excedida (`1 + convidados únicos > room.capacity`);
    - Convidado inexistente, desativado, de outra empresa ou igual ao próprio organizador.

---

### 4.2 Consultar Disponibilidade e Reservas da Sala por Dia

- **Endpoint:** `GET /rooms/:roomId/availability?date=2026-11-29`
- **Acesso:** Autenticado (todos os papéis)
- **Query Params:**
  - `date` _(obrigatório)_: Data no formato `YYYY-MM-DD` (interpretada no fuso `America/Sao_Paulo`).
- **Comportamento de Privacidade Multi-Tenant:**
  - Reservas `CANCELLED` não são retornadas.
  - Reservas `CONFIRMED` da **mesma empresa do usuário** retornam todos os detalhes.
  - Reservas `CONFIRMED` de **outras empresas** (ou vistas pelo `BUILDING_ADMIN`) vêm da view `room_occupancy` e retornam **apenas** `availability: "OCCUPIED"`, `startTime` e `endTime` (sem `bookingId`, título, organizador ou convidados).
- **Sucesso (`200 OK`):**

```json
{
  "roomId": "660e8400-e29b-41d4-a716-446655440001",
  "date": "2026-11-29",
  "timezone": "America/Sao_Paulo",
  "slots": [
    {
      "availability": "OCCUPIED",
      "startTime": "2026-11-29T11:00:00.000Z",
      "endTime": "2026-11-29T12:00:00.000Z"
    },
    {
      "availability": "CONFIRMED",
      "bookingId": "770e8400-e29b-41d4-a716-446655440099",
      "title": "Alinhamento Sprint Backend",
      "startTime": "2026-11-29T13:00:00.000Z",
      "endTime": "2026-11-29T14:30:00.000Z",
      "organizer": {
        "id": "550e8400-e29b-41d4-a716-446655440001",
        "name": "Paulo Rodrigues"
      },
      "guests": [
        {
          "id": "550e8400-e29b-41d4-a716-446655440002",
          "name": "Ana Silva"
        }
      ],
      "allowGuestsToEdit": true,
      "version": 1
    }
  ]
}
```

- **Erros:**
  - `400 Bad Request`: Parâmetro `date` ausente ou fora do formato `YYYY-MM-DD`.
  - `401 Unauthorized`: Token ausente ou inválido.
  - `404 Not Found`: Sala (`roomId`) não encontrada.

---

### 4.3 Atualizar Reserva

- **Endpoint:** `PATCH /bookings/:id`
- **Acesso:** Autenticado — `COMPANY_ADMIN` da empresa, **Organizador** da reserva, ou **Convidado** da reserva quando `allowGuestsToEdit: true`.
  - _Restrição ACL:_ Convidado editor pode alterar `roomId`, `title`, `startTime`, `endTime` e `guestIds`, mas **não** pode alterar `allowGuestsToEdit` nem o organizador.
- **Body (Entrada):** _(o campo `version` é obrigatório; os demais são opcionais)_

```json
{
  "version": 1,
  "title": "Alinhamento Sprint Backend (Atualizado)",
  "startTime": "2026-11-29T13:15:00.000Z",
  "endTime": "2026-11-29T14:45:00.000Z",
  "guestIds": ["550e8400-e29b-41d4-a716-446655440002"],
  "allowGuestsToEdit": false
}
```

- **Sucesso (`200 OK`):**

```json
{
  "id": "770e8400-e29b-41d4-a716-446655440099",
  "roomId": "660e8400-e29b-41d4-a716-446655440001",
  "title": "Alinhamento Sprint Backend (Atualizado)",
  "startTime": "2026-11-29T13:15:00.000Z",
  "endTime": "2026-11-29T14:45:00.000Z",
  "status": "CONFIRMED",
  "allowGuestsToEdit": false,
  "guestIds": ["550e8400-e29b-41d4-a716-446655440002"],
  "version": 2,
  "updatedAt": "2026-11-28T12:20:00.000Z"
}
```

- **Erros:**
  - `400 Bad Request`: Campo `version` ausente ou tipos de dados inválidos.
  - `401 Unauthorized`: Token ausente ou inválido.
  - `403 Forbidden`: Usuário não é organizador, `COMPANY_ADMIN` ou convidado com permissão; ou convidado tentando alterar `allowGuestsToEdit`.
  - `404 Not Found`: Reserva inexistente ou pertencente a outra empresa (via RLS).
  - `409 Conflict`:
    - `version` enviada difere da atual no banco (edição simultânea);
    - Novo horário conflita com outra reserva (ignorando a própria reserva na checagem).
  - `422 Unprocessable Entity`:
    - Reserva já começou (`startTime <= now`) ou já está `CANCELLED` (imutável);
    - Violação de horário, capacidade, sala inativa ou convidados inválidos.

---

### 4.4 Cancelar Reserva

- **Endpoint:** `PATCH /bookings/:id/cancel`
- **Acesso:** Autenticado — Apenas **Organizador** da reserva ou `COMPANY_ADMIN` da empresa (convidados **não** podem cancelar, mesmo com `allowGuestsToEdit: true`).
- **Body (Entrada):**

```json
{
  "version": 2
}
```

- **Sucesso (`200 OK`):**

```json
{
  "id": "770e8400-e29b-41d4-a716-446655440099",
  "status": "CANCELLED",
  "version": 3,
  "updatedAt": "2026-11-28T12:25:00.000Z"
}
```

- **Erros:**
  - `400 Bad Request`: Campo `version` ausente ou inválido.
  - `401 Unauthorized`: Token ausente ou inválido.
  - `403 Forbidden`: Usuário não é o organizador nem o `COMPANY_ADMIN` da empresa.
  - `404 Not Found`: Reserva inexistente ou pertencente a outra empresa (via RLS).
  - `409 Conflict`: Reserva já está com status `CANCELLED` ou divergência de `version`.
  - `422 Unprocessable Entity`: Reserva já iniciou (`startTime <= now`), tornando-se imutável.
