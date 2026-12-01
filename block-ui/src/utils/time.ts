/**
 * Past-run display stays Asia/Shanghai (UTC+8), independent of the viewer's zone.
 * The crawl schedule clock is separately selected (default America/Los_Angeles).
 */
export const DISPLAY_TZ = 'Asia/Shanghai';
export const DISPLAY_TZ_LABEL = '上海时间';
export const DISPLAY_TZ_OFFSET = '+08:00';
export const DISPLAY_TZ_MS = 8 * 3600 * 1000;

export const SCHEDULE_TZ_PACIFIC = 'America/Los_Angeles';
export const SCHEDULE_TZ_SHANGHAI = 'Asia/Shanghai';
export type ScheduleTz = typeof SCHEDULE_TZ_PACIFIC | typeof SCHEDULE_TZ_SHANGHAI;

const pad = (n: number) => String(n).padStart(2, '0');

export function shanghaiDate(ms: number): Date {
  return new Date(ms + DISPLAY_TZ_MS);
}

/** '2026-11-30 18:20 上海时间'. Missing/invalid → '—'. */
export function formatLocal(raw: string | number | null | undefined): string {
  if (raw == null || raw === '') return '—';
  let ms: number;
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    ms = raw < 1e12 ? raw * 1000 : raw;
  } else {
    const s = String(raw).trim();
    if (!s) return '—';
    const parsed = Date.parse(s);
    if (!Number.isFinite(parsed)) return s;
    ms = parsed;
  }
  const t = shanghaiDate(ms);
  return (
    `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())} ` +
    `${pad(t.getUTCHours())}:${pad(t.getUTCMinutes())} ${DISPLAY_TZ_LABEL}`
  );
}

/** ISO-8601 in Asia/Shanghai (+08:00), regardless of the viewer's time zone. */
export function isoLocal(d = new Date()): string {
  const t = shanghaiDate(d.getTime());
  return (
    `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}` +
    `T${pad(t.getUTCHours())}:${pad(t.getUTCMinutes())}:${pad(t.getUTCSeconds())}${DISPLAY_TZ_OFFSET}`
  );
}

/** Keep the old name as an alias so leftover imports still format in Shanghai time. */
export const formatIct = formatLocal;
export const isoIct = isoLocal;

export function parseScheduleTz(raw: string | null | undefined): ScheduleTz {
  const value = (raw || '').trim();
  if (
    value === SCHEDULE_TZ_SHANGHAI ||
    value === '上海时间' ||
    value === 'Asia/Chongqing' ||
    value === 'CST'
  ) {
    return SCHEDULE_TZ_SHANGHAI;
  }
  return SCHEDULE_TZ_PACIFIC;
}

export function scheduleTzLabel(tz: string | null | undefined): string {
  return parseScheduleTz(tz) === SCHEDULE_TZ_SHANGHAI ? '上海时间' : '美西时间';
}

export function scheduleTzDisplayValue(tz: string | null | undefined): '美西时间' | '上海时间' {
  return parseScheduleTz(tz) === SCHEDULE_TZ_SHANGHAI ? '上海时间' : '美西时间';
}

export interface ZonedParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  weekday: number; // 0 = Sunday
}

const WEEKDAY: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

export function zonedParts(ms: number, timeZone: string): ZonedParts {
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    weekday: 'short',
  });
  const map: Record<string, string> = {};
  for (const part of fmt.formatToParts(new Date(ms))) {
    if (part.type !== 'literal') map[part.type] = part.value;
  }
  return {
    year: Number(map.year),
    month: Number(map.month),
    day: Number(map.day),
    hour: Number(map.hour),
    minute: Number(map.minute),
    second: Number(map.second),
    weekday: WEEKDAY[map.weekday] ?? 0,
  };
}

/** Instant for a wall-clock time in `timeZone`. Iterates the offset so PST/PDT is correct. */
export function zonedWallToUtc(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  timeZone: string
): number {
  let guess = Date.UTC(year, month - 1, day, hour, minute, 0);
  for (let i = 0; i < 4; i += 1) {
    const parts = zonedParts(guess, timeZone);
    const asUtc = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
    const want = Date.UTC(year, month - 1, day, hour, minute, 0);
    const diff = asUtc - want;
    if (diff === 0) return guess;
    guess -= diff;
  }
  return guess;
}

export function formatZonedClock(ms: number, timeZone: string): string {
  const p = zonedParts(ms, timeZone);
  return `${p.year}-${pad(p.month)}-${pad(p.day)} ${pad(p.hour)}:${pad(p.minute)}`;
}
