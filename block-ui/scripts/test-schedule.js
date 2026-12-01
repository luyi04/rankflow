/**
 * DST-safe schedule clock tests (America/Los_Angeles PST/PDT + Asia/Shanghai equivalent).
 * Standalone so `npm test` does not need a TS loader.
 */
'use strict';

const assert = require('assert');

const WEEKDAY = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
const DAY_TOKENS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function zonedParts(ms, timeZone) {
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
  const map = {};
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

function zonedWallToUtc(year, month, day, hour, minute, timeZone) {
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

function nextRun(s, now) {
  if (!s || !s.enabled || !s.days.length || !/^([01]\d|2[0-3]):[0-5]\d$/.test(s.time)) return null;
  const [hh, mm] = s.time.split(':').map(Number);
  const tz = s.tz || 'America/Los_Angeles';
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

// 2026-01-15 09:30 PST = UTC-8 = 17:30Z = 2026-01-16 01:30 Shanghai
const pst = zonedWallToUtc(2026, 1, 15, 9, 30, 'America/Los_Angeles');
assert.strictEqual(new Date(pst).toISOString(), '2026-01-15T17:30:00.000Z');
const shPst = zonedParts(pst, 'Asia/Shanghai');
assert.strictEqual(`${shPst.month}-${shPst.day} ${String(shPst.hour).padStart(2, '0')}:${String(shPst.minute).padStart(2, '0')}`, '1-16 01:30');

// 2026-07-15 09:30 PDT = UTC-7 = 16:30Z = 2026-07-16 00:30 Shanghai
const pdt = zonedWallToUtc(2026, 7, 15, 9, 30, 'America/Los_Angeles');
assert.strictEqual(new Date(pdt).toISOString(), '2026-07-15T16:30:00.000Z');
const shPdt = zonedParts(pdt, 'Asia/Shanghai');
assert.strictEqual(`${shPdt.month}-${shPdt.day} ${String(shPdt.hour).padStart(2, '0')}:${String(shPdt.minute).padStart(2, '0')}`, '7-16 00:30');

// nextRun: Wednesday 10:00 PT, now = Wed 2026-01-14 18:00Z (10:00 PST) → next is Thu 10:00 PST
const now = Date.parse('2026-01-14T18:00:00Z'); // Wed 10:00 PST exactly, so next must be later
const slot = nextRun({ enabled: true, days: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'], time: '10:00', tz: 'America/Los_Angeles' }, now);
assert.ok(slot && slot > now);
assert.strictEqual(new Date(slot).toISOString(), '2026-01-15T18:00:00.000Z'); // Thu 10:00 PST

// Disabled schedule never fires
assert.strictEqual(nextRun({ enabled: false, days: ['Mon'], time: '10:00', tz: 'America/Los_Angeles' }, now), null);

console.log('test-schedule: ok');
