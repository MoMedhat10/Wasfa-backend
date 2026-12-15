/**
 * Daily limits reset at midnight in Cairo, where most cooks are. Egypt observes daylight
 * saving time, so the offset from UTC is read from the time-zone database, never hard-coded.
 *
 *   cairoDay(new Date("2026-12-15T21:59:00Z"))  →  "2026-12-15"   (23:59 in Cairo)
 *   cairoDay(new Date("2026-12-15T22:00:00Z"))  →  "2026-12-16"   (00:00 in Cairo)
 */

const TIME_ZONE = "Africa/Cairo";

const dayFormat = new Intl.DateTimeFormat("en-CA", {
    timeZone: TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
});

const offsetFormat = new Intl.DateTimeFormat("en-US", { timeZone: TIME_ZONE, timeZoneName: "longOffset" });

/** The calendar day in Cairo, as "YYYY-MM-DD". */
export const cairoDay = (now: Date = new Date()): string => dayFormat.format(now);

/** Cairo's offset from UTC at that instant, in minutes ("GMT+03:00" → 180). */
const offsetMinutes = (at: Date): number => {
    const name = offsetFormat.formatToParts(at).find(p => p.type === "timeZoneName")?.value ?? "GMT";
    const m = /GMT([+-])(\d{2}):(\d{2})/.exec(name);
    if (!m) return 0;
    const minutes = Number(m[2]) * 60 + Number(m[3]);
    return m[1] === "-" ? -minutes : minutes;
};

/**
 * The instant the next Cairo day starts. On the night daylight saving begins, local midnight
 * doesn't exist (clocks jump to 01:00); the instant returned is still the first one of the new day.
 */
export const nextCairoMidnight = (now: Date = new Date()): Date => {
    const [y, m, d] = cairoDay(now).split("-").map(Number);
    const midnightUtc = Date.UTC(y, m - 1, d + 1);
    let at = midnightUtc - offsetMinutes(new Date(midnightUtc)) * 60_000;
    // The offset can change between the guess and the answer (a DST switch that night).
    const settled = offsetMinutes(new Date(at));
    at = midnightUtc - settled * 60_000;
    return new Date(at);
};
