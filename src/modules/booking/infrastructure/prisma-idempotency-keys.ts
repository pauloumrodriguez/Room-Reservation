import { createHash } from 'node:crypto';

import type { TenantDatabase } from '../../../shared/infrastructure/database/tenant-database';
import type {
  IdempotencyKeys,
  KeyReservation,
  ReservedKey,
} from '../application/ports/idempotency-keys';

interface KeyRow {
  requestHash: string;
  bookingId: string;
}

// The key is reserved with the answer already in it: the id of the booking this request
// creates, which the domain knows before saving. If the creation fails, the ROLLBACK
// takes the key away with it, so a stored key always points to a booking that exists.
export class PrismaIdempotencyKeys implements IdempotencyKeys {
  constructor(private readonly database: TenantDatabase) {}

  async reserve(reservation: KeyReservation): Promise<ReservedKey> {
    const requestHash = createHash('sha256').update(reservation.fingerprint).digest('hex');

    const row = await this.database.transaction(async (tx) => {
      // A free key, or one that expired, takes this request. A key held by a request
      // still in progress makes the INSERT wait for that transaction to end.
      const taken = await tx.$queryRaw<KeyRow[]>`
        INSERT INTO idempotency_keys (user_id, key, company_id, request_hash, response_status,
                                      response_body, created_at, expires_at)
        VALUES (${reservation.userId}::uuid, ${reservation.key}::uuid,
                ${reservation.companyId}::uuid, ${requestHash}, 201,
                jsonb_build_object('bookingId', ${reservation.bookingId}::text),
                ${reservation.now}, ${reservation.expiresAt})
        ON CONFLICT (user_id, key) DO UPDATE
          SET company_id = EXCLUDED.company_id,
              request_hash = EXCLUDED.request_hash,
              response_status = EXCLUDED.response_status,
              response_body = EXCLUDED.response_body,
              created_at = EXCLUDED.created_at,
              expires_at = EXCLUDED.expires_at
          WHERE idempotency_keys.expires_at <= EXCLUDED.created_at
        RETURNING request_hash AS "requestHash", response_body->>'bookingId' AS "bookingId"`;

      if (taken[0] !== undefined) {
        return taken[0];
      }

      const held = await tx.$queryRaw<KeyRow[]>`
        SELECT request_hash AS "requestHash", response_body->>'bookingId' AS "bookingId"
        FROM idempotency_keys
        WHERE user_id = ${reservation.userId}::uuid AND key = ${reservation.key}::uuid`;

      return held[0];
    });

    if (row === undefined) {
      throw new Error('The idempotency key was neither reserved nor found.');
    }

    return { bookingId: row.bookingId, sameRequest: row.requestHash === requestHash };
  }
}
