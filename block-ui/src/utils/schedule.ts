/**
 * Structured schedule — schedule_time is 24h HH:MM in the selected zone
 * (default America/Los_Angeles, PST/PDT). Past-run display stays Asia/Shanghai.
 */
import { DAY_LONG_ZH, DAY_SHORT_ZH, zh } from '../i18n/zh-CN';
import {
  DISPLAY_TZ,
  DISPLAY_TZ_LABEL,
  SCHEDULE_TZ_PACIFIC,
  SCHEDULE_TZ_SHANGHAI,
  formatZonedClock,
  isoLocal,
  parseScheduleTz,
  scheduleTzLabel,
  type ScheduleTz,
  zonedParts,
  zonedWallToUtc,
} from './time';
export { isoLocal as isoIct, isoLocal };

export const DAY_TOKENS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;
export type DayToken = (typeof DAY_TOKENS)[number];

/** Chinese weekday labels: chip (short) + long ('周二'). */
export const DAY_SHORT_VI = DAY_SHORT_ZH;
export const DAY_LONG_VI = DAY_LONG_ZH;
export const DAY_SHORT = DAY_SHORT_ZH;
export const DAY_LONG = DAY_LONG_ZH;

export const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

export interface Schedule {
  enabled: boolean;
  days: DayToken[]; // normalized Mon→Sun order, unique
  time: string; // raw trimmed text; valid iff TIME_RE
  tz?: ScheduleTz | string;
}

/** Parse Base text → tokens (case-insensitive, spaces ignored). Unknown tokens returned separately. */
export function parseDays(raw: string): { days: DayToken[]; unknown: string[] } {
  const set = new Set<DayToken>();
  const unknown: string[] = [];
  for (const part of raw.split(/[,;\s]+/)) {
    const p = part.trim();
    if (!p) continue;
    const hit = DAY_TOKENS.find((d) => d.toLowerCase() === p.slice(0, 3).toLowerCase() && p.length <= 9);
    if (hit) set.add(hit);
    else unknown.push(p);
  }
  return { days: DAY_TOKENS.filter((d) => set.has(d)), unknown };
}

export const formatDays = (days: DayToken[]): string => DAY_TOKENS.filter((d) => days.includes(d)).join(',');

function dayRangeLabel(days: DayToken[]): { short: string; long: string; tokens: string } {
  const idx = DAY_TOKENS.map((d, i) => (days.includes(d) ? i : -1)).filter((i) => i >= 0);
  if (!idx.length) return { short: '—', long: '—', tokens: '' };
  if (idx.length === 7) {
    return { short: zh.schedule.everyday, long: zh.schedule.everyday, tokens: 'Daily' };
  }
  const contiguous = idx.length >= 3 && idx[idx.length - 1] - idx[0] === idx.length - 1;
  if (contiguous) {
    return {
      short: `${DAY_SHORT_ZH[DAY_TOKENS[idx[0]]]}–${DAY_SHORT_ZH[DAY_TOKENS[idx[idx.length - 1]]]}`,
      long: `${DAY_LONG_ZH[DAY_TOKENS[idx[0]]]}至${DAY_LONG_ZH[DAY_TOKENS[idx[idx.length - 1]]]}`,
      tokens: `${DAY_TOKENS[idx[0]]}–${DAY_TOKENS[idx[idx.length - 1]]}`,
    };
  }
  return {
    short: idx.map((i) => DAY_SHORT_ZH[DAY_TOKENS[i]]).join('、'),
    long: idx.map((i) => DAY_LONG_ZH[DAY_TOKENS[i]]).join('、'),
    tokens: formatDays(days),
  };
}

/** Compact weekday label, e.g. '一–五' or '每天'. */
export function daysLabel(days: DayToken[]): string {
  return dayRangeLabel(days).short;
}
export const daysLabelVi = daysLabel;

export function scheduleZone(s: Pick<Schedule, 'tz'> | string | null | undefined): ScheduleTz {
  if (s && typeof s === 'object') return parseScheduleTz(s.tz);
  return parseScheduleTz(typeof s === 'string' ? s : undefined);
}

/** Human display text written to schedule_note on save (display only, not parsed). */
export function scheduleNoteText(s: Schedule, now = Date.now()): string {
  const { long } = dayRangeLabel(s.days);
  const tz = scheduleZone(s);
  const clock = s.time && TIME_RE.test(s.time) ? clockWithEquivalent(s.time, tz, now) : s.time;
  const rule = s.days.length && clock ? `${long} ${clock}` : '';
  if (!s.enabled) return rule ? zh.schedule.offWithRule(rule) : zh.schedule.off;
  return rule;
}

export function scheduleErrors(s: Schedule): string[] {
  const errs: string[] = [];
  // time is required when the schedule is on; when off, only validate if something was typed
  if ((s.enabled || s.time.trim() !== '') && !TIME_RE.test(s.time.trim())) errs.push(zh.schedule.timeError);
  if (s.enabled && !s.days.length) errs.push(zh.schedule.daysError);
  return errs;
}

/** First slot strictly after `now` (epoch ms), or null when disabled/invalid. DST-safe. */
export function nextRun(s: Schedule | null, now = Date.now()): number | null {
  if (!s || !s.enabled || !s.days.length || !TIME_RE.test(s.time)) return null;
  const [hh, mm] = s.time.split(':').map(Number);
  const tz = scheduleZone(s);
  const today = zonedParts(now, tz);
  for (let add = 0; add <= 7; add += 1) {
    const wall = new Date(Date.UTC(today.year, today.month - 1, today.day + add, 0, 0));
    const slot = zonedWallToUtc(wall.getUTCFullYear(), wall.getUTCMonth() + 1, wall.getUTCDate(), hh, mm, tz);
    if (slot <= now) continue;
    const parts = zonedParts(slot, tz);
    const tok = DAY_TOKENS[(parts.weekday + 6) % 7];
    if (s.days.includes(tok)) return slot;
  }
  return null;
}

function clockParts(ms: number, timeZone: string): { tok: DayToken; hhmm: string; date: string } {
  const p = zonedParts(ms, timeZone);
  const tok = DAY_TOKENS[(p.weekday + 6) % 7];
  return {
    tok,
    hhmm: `${String(p.hour).padStart(2, '0')}:${String(p.minute).padStart(2, '0')}`,
    date: formatZonedClock(ms, timeZone),
  };
}

/** '周二 09:52 美西时间（周三 01:52 上海时间）' */
export function formatNextRun(ms: number, tz: string = SCHEDULE_TZ_PACIFIC): string {
  const zone = parseScheduleTz(tz);
  const main = clockParts(ms, zone);
  const mainText = `${DAY_LONG_ZH[main.tok]} ${main.hhmm} ${scheduleTzLabel(zone)}`;
  if (zone === SCHEDULE_TZ_SHANGHAI) return mainText;
  const sh = clockParts(ms, DISPLAY_TZ);
  return `${mainText}（${DAY_LONG_ZH[sh.tok]} ${sh.hhmm} ${DISPLAY_TZ_LABEL}）`;
}

/** '2026-09-29 09:52 美西时间（2026-09-30 00:52 上海时间）' for tooltips. */
export function formatNextRunFull(ms: number, tz: string = SCHEDULE_TZ_PACIFIC): string {
  const zone = parseScheduleTz(tz);
  const main = `${formatZonedClock(ms, zone)} ${scheduleTzLabel(zone)}`;
  if (zone === SCHEDULE_TZ_SHANGHAI) return main;
  return `${main}（${formatZonedClock(ms, DISPLAY_TZ)} ${DISPLAY_TZ_LABEL}）`;
}

/** '09:30 美西时间（01:30 上海时间）' using the next occurrence of that clock time. */
export function clockWithEquivalent(hhmm: string, tz: string = SCHEDULE_TZ_PACIFIC, now = Date.now()): string {
  const zone = parseScheduleTz(tz);
  const label = `${hhmm} ${scheduleTzLabel(zone)}`;
  if (!TIME_RE.test(hhmm)) return label;
  if (zone === SCHEDULE_TZ_SHANGHAI) return label;
  const [hh, mm] = hhmm.split(':').map(Number);
  const today = zonedParts(now, zone);
  let slot = zonedWallToUtc(today.year, today.month, today.day, hh, mm, zone);
  if (slot <= now) {
    const wall = new Date(Date.UTC(today.year, today.month - 1, today.day + 1, hh, mm));
    slot = zonedWallToUtc(wall.getUTCFullYear(), wall.getUTCMonth() + 1, wall.getUTCDate(), hh, mm, zone);
  }
  const sh = zonedParts(slot, DISPLAY_TZ);
  const shClock = `${String(sh.hour).padStart(2, '0')}:${String(sh.minute).padStart(2, '0')}`;
  return `${label}（${shClock} ${DISPLAY_TZ_LABEL}）`;
}

export function asBoolCell(v: unknown, text: string): boolean {
  if (typeof v === 'boolean') return v;
  if (typeof v === 'number') return v !== 0;
  const s = text.toLowerCase();
  return s === 'true' || s === '1';
}

export { scheduleTzLabel, parseScheduleTz, SCHEDULE_TZ_PACIFIC, SCHEDULE_TZ_SHANGHAI };
