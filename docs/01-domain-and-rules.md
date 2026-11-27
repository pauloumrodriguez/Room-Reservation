# Especificação de Domínio e Regras de Negócio — Workplace Room Booking

## Visão Geral

Sistema backend para gestão e reserva de salas de reunião de um andar comercial (estilo WeWork), onde empresas externas (tenants) alugam salas compartilhadas para seus funcionários.

## Atores e Permissões (RBAC + ACL)

1. **BUILDING_ADMIN** (Administrador do Prédio - conta fixa/seed):
   - Pode: Criar, editar e desativar salas (`Room`); criar e excluir empresas (`Company`) e usuários (`COMPANY_ADMIN` e `EMPLOYEE`).
   - Não pode: Criar, editar ou cancelar reservas.
2. **COMPANY_ADMIN** (Administrador da Empresa Cliente):
   - Pode: Criar e excluir `EMPLOYEE` da própria empresa; criar, editar e cancelar reservas da própria empresa; visualizar todas as reservas da própria empresa.
3. **EMPLOYEE** (Funcionário da Empresa Cliente):
   - Pode: Criar reservas; visualizar todas as reservas da própria empresa; editar e cancelar reservas criadas por ele.
   - ACL de Convidado: Se estiver na lista de convidados de uma reserva onde `allowGuestsToEdit = true`, pode editar horário, sala, título e lista de convidados dessa reserva.

## Visibilidade e Privacidade Multi-Tenant

- Todas as empresas visualizam todas as salas ativas do andar.
- Para reservas da **mesma empresa** (`booking.companyId === user.companyId`): retorna todos os detalhes (título, organizador, convidados, horário, sala).
- Para reservas de **outras empresas** (`booking.companyId !== user.companyId`): retorna apenas o bloqueio de horário (`status: "OCCUPIED"`, `roomId`, `startTime`, `endTime`), ocultando empresa, organizador, título e convidados.

## Regras Invariantes de Reserva (`Booking`)

1. **Funcionamento do Prédio:** Todas as reservas devem começar `>= 08:00` e terminar `<= 23:00` do mesmo dia.
2. **Duração Mínima:** `endTime - startTime >= 30 minutos`.
3. **Regra de Tempo Real (Sem passado):** No momento da criação ou alteração de horário, `startTime >= currentTimestamp` (precisão de segundos: se agora é `14:00:00`, `14:00:00` é válido; se agora é `14:00:01`, `14:00:00` é inválido).
4. **Capacidade da Sala:** `1 (organizador) + total de convidados <= room.capacity`.
5. **Escopo de Convidados:** Convidados são opcionais (pode reservar para si mesmo). Todo convidado deve ser um usuário ativo cadastrado na **mesma empresa** (`companyId`) do organizador. Não são permitidos convidados externos.
6. **Conflito de Horário (No Overlap):** Uma sala ativa não pode ter duas reservas com status `CONFIRMED` em intervalos sobrepostos (`startA < endB && endA > startB`).
7. **Estado da Sala:** Não é possível criar ou mover reservas para salas com `isActive = false`.
