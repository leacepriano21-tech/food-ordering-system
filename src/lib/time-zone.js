/**
 * Calendar days in a named time zone (e.g. Asia/Manila), so "today" means the café's business day,
 * not the day on the server's clock. Uses only the built-in Intl API and handles daylight saving time.
 */

const formatters = new Map();

function wallClockFormatter(timeZone) {
  let formatter = formatters.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
    });
    formatters.set(timeZone, formatter);
  }
  return formatter;
}

/** The date and time a wall clock in `timeZone` shows at `epochMs`, as numbers ({ year, month, day, hour, ... }). */
function wallClock(epochMs, timeZone) {
  const parts = wallClockFormatter(timeZone).formatToParts(epochMs);
  return Object.fromEntries(parts.map(({ type, value }) => [type, Number(value)]));
}

/** How far the zone's wall clock is ahead of UTC at `epochMs`, in milliseconds (+8 hours for Asia/Manila). */
function utcOffsetMs(epochMs, timeZone) {
  const t = wallClock(epochMs, timeZone);
  const wholeSeconds = Math.floor(epochMs / 1000) * 1000;
  return Date.UTC(t.year, t.month - 1, t.day, t.hour, t.minute, t.second) - wholeSeconds;
}

export function isValidTimeZone(timeZone) {
  if (typeof timeZone !== 'string' || timeZone === '') return false;
  try {
    wallClockFormatter(timeZone);
    return true;
  } catch {
    return false; // RangeError: unknown time zone
  }
}

/**
 * The moment local midnight began in `timeZone` on the day that contains `now`, going back `daysBefore` days.
 *
 *   startOfLocalDay(new Date('2026-03-10T17:00:00Z'), 'Asia/Manila')  →  2026-03-10T16:00:00.000Z
 *   (17:00 UTC is already 01:00 on 11 March in Manila, and that day began at 16:00 UTC.)
 */
export function startOfLocalDay(now, timeZone, daysBefore = 0) {
  const { year, month, day } = wallClock(now.getTime(), timeZone);
  const midnightAsIfUtc = Date.UTC(year, month - 1, day - daysBefore); // Date.UTC rolls over months and years
  // Subtract the zone's offset. Check it a second time in case daylight saving time changed in between.
  let start = midnightAsIfUtc - utcOffsetMs(midnightAsIfUtc, timeZone);
  start = midnightAsIfUtc - utcOffsetMs(start, timeZone);
  return new Date(start);
}
