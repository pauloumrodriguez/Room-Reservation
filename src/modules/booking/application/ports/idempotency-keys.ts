// One POST /bookings sent with an Idempotency-Key.
export interface KeyReservation {
  userId: string;
  companyId: string;
  key: string;
  // The request in a form that is the same whenever the booking asked for is the same.
  fingerprint: string;
  // The booking this request creates if the key is free.
  bookingId: string;
  now: Date;
  expiresAt: Date;
}

export interface ReservedKey {
  // The booking the key stands for: the one of this request, or of the earlier request.
  bookingId: string;
  // Whether the earlier request asked for the same booking. True when the key was free.
  sameRequest: boolean;
}

// The keys each user sent with POST /bookings. The reservation joins the transaction
// that creates the booking, so a creation that fails leaves the key free again.
export interface IdempotencyKeys {
  // Takes the key for this request, unless an earlier request holds it and it has not
  // expired. A request with the same key still in progress makes this one wait for it.
  reserve(reservation: KeyReservation): Promise<ReservedKey>;
}
