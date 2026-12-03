// The building opens at 08:00 and closes at 23:00, local time, and bookings follow a
// 15-minute grid. Minutes are counted from local midnight.
export const OPENING_MINUTE = 8 * 60;
export const CLOSING_MINUTE = 23 * 60;
export const SLOT_MINUTES = 15;

// 480 becomes "08:00".
export function formatMinuteOfDay(minuteOfDay: number): string {
  const hour = Math.floor(minuteOfDay / 60);
  const minute = minuteOfDay % 60;

  return `${twoDigits(hour)}:${twoDigits(minute)}`;
}

function twoDigits(value: number): string {
  return String(value).padStart(2, '0');
}
