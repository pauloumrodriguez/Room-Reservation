export interface LoginAttempt {
  email: string;
  ip: string;
}

// Counts login attempts per email and per IP. An attempt is counted when it starts,
// before its password is checked, and the check and the count happen in one step: many
// attempts sent at once cannot all pass the same check while the first ones are still
// verifying the password.
export interface LoginAttemptLimiter {
  // Seconds to wait before this email or IP may try again, counting nothing; or 0, and
  // the attempt counts as a failure until recordSuccess says otherwise.
  tryAcquire(attempt: LoginAttempt, now: Date): Promise<number>;
  // The password matched: forgets the failures of the email and gives the IP back the
  // attempt acquired at that same instant.
  recordSuccess(attempt: LoginAttempt, now: Date): Promise<void>;
}
