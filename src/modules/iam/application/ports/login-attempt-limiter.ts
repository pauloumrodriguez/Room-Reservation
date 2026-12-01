export interface LoginAttempt {
  email: string;
  ip: string;
}

export interface LoginAttemptLimiter {
  // Seconds to wait before this email or IP may try again; 0 when the attempt is allowed.
  secondsToWait(attempt: LoginAttempt, now: Date): Promise<number>;
  recordFailure(attempt: LoginAttempt, now: Date): Promise<void>;
  recordSuccess(attempt: LoginAttempt): Promise<void>;
}
