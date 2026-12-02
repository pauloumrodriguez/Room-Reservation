// What the IAM module needs from the booking module when someone leaves. Only bookings
// that have not started change; the booking module decides how.
export interface UpcomingBookingsReleaser {
  withdrawUpcomingOfCompany(companyId: string, now: Date): Promise<void>;
  // Cancels the bookings the user organizes and takes them off the guest lists.
  releaseUser(userId: string, now: Date): Promise<void>;
}
