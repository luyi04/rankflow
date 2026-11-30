/**
 * Latest crawl_run + watchlist schedule for the status line.
 * DEMO falls back to src/data/demo-run-status.json (sample placeholder values).
 */
import type { IRecord } from '@lark-opdev/block-bitable-api';
import {
  CRAWL_RUN_FIELDS as C,
  CRAWL_RUN_TABLE_ID,
  DEFAULT_WATCHLIST_ID,
  WATCHLIST_SETTINGS_FIELDS as W,
  WATCHLIST_SETTINGS_TABLE_ID,
} from '../config';
import type { DataSourceMode } from '../types';
import { asNumber, asString } from '../utils/cellValue';
import { asBoolCell, parseDays, type DayToken, type Schedule } from '../utils/schedule';
import demoRunStatus from './demo-run-status.json';
import { errMessage, listRecords, tableById, tryBitable } from './schema';

const ICT_MS = 7 * 3600 * 1000;

export interface RunStatus {
  mode: DataSourceMode;
  /** ICT timestamp of the latest crawl (started_at / last_run_at). */
  runAt: string | null;
  status: string;
  pairsTotal: number | null;
  pairsFound: number | null;
  pairsNotFound: number | null;
  pairsFailed: number | null;
  error?: string | null;
  lastPulledAt: string | null;
  scheduleNote: string;
  schedule: Schedule | null;
  loadError?: string;
  runId?: string | null;
  watchlistId?: string | null;
}

/** Format a timestamp (ISO / epoch-ms text) as 'DD/MM/YYYY HH:MM ICT'. Missing → '—'. */
export function formatIct(raw: string | number | null | undefined): string {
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
  const t = new Date(ms + ICT_MS);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(t.getUTCDate())}/${p(t.getUTCMonth() + 1)}/${t.getUTCFullYear()} ${p(t.getUTCHours())}:${p(
    t.getUTCMinutes()
  )} ICT`;
}

function field(rec: IRecord, id: string): unknown {
  return rec.fields?.[id];
}

function scheduleFromWatchlist(rec: IRecord | undefined): { schedule: Schedule | null; scheduleNote: string; lastPulledAt: string; lastRunAt: string; lastRunStatus: string; watchlistId: string } {
  if (!rec) {
    return { schedule: null, scheduleNote: '', lastPulledAt: '', lastRunAt: '', lastRunStatus: '', watchlistId: '' };
  }
  const daysRaw = asString(field(rec, W.schedule_days));
  const time = asString(field(rec, W.schedule_time));
  const enabledRaw = field(rec, W.schedule_enabled);
  const hasStructured = enabledRaw != null || daysRaw !== '' || time !== '';
  const enabled = asBoolCell(enabledRaw, asString(enabledRaw));
  const { days } = parseDays(daysRaw);
  return {
    schedule: hasStructured ? { enabled, days: days as DayToken[], time } : null,
    scheduleNote: asString(field(rec, W.schedule_note)),
    lastPulledAt: asString(field(rec, W.last_pulled_at)),
    lastRunAt: asString(field(rec, W.last_run_at)),
    lastRunStatus: asString(field(rec, W.last_run_status)),
    watchlistId: asString(field(rec, W.watchlist_id)),
  };
}

function startedMs(rec: IRecord): number {
  const raw = asString(field(rec, C.started_at)) || asString(field(rec, C.finished_at));
  const n = Date.parse(raw);
  return Number.isFinite(n) ? n : 0;
}

function demoStatus(error?: string): RunStatus {
  const d = demoRunStatus as Omit<RunStatus, 'mode'> & { _comment?: string };
  return {
    mode: 'unavailable',
    runAt: d.runAt ?? null,
    status: d.status || '',
    pairsTotal: d.pairsTotal ?? null,
    pairsFound: d.pairsFound ?? null,
    pairsNotFound: d.pairsNotFound ?? null,
    pairsFailed: d.pairsFailed ?? null,
    error: d.error ?? null,
    lastPulledAt: d.lastPulledAt ?? null,
    scheduleNote: d.scheduleNote || '',
    schedule: d.schedule ?? null,
    runId: d.runId ?? null,
    watchlistId: d.watchlistId ?? DEFAULT_WATCHLIST_ID,
    loadError: error,
  };
}

export async function loadRunStatus(): Promise<RunStatus> {
  const bitable = await tryBitable();
  if (!bitable || !WATCHLIST_SETTINGS_TABLE_ID) {
    return demoStatus(
      bitable ? 'Chưa resolve được bảng watchlist.' : 'Host bitable không khả dụng (chạy ngoài Base).'
    );
  }
  try {
    const wlRecs = await listRecords(await tableById(bitable, WATCHLIST_SETTINGS_TABLE_ID));
    const wl =
      wlRecs.find((r) => asString(field(r, W.watchlist_id)) === DEFAULT_WATCHLIST_ID) || wlRecs[0];
    const meta = scheduleFromWatchlist(wl);

    let loadError: string | undefined;
    let latest: IRecord | undefined;
    if (CRAWL_RUN_TABLE_ID) {
      try {
        const runs = await listRecords(await tableById(bitable, CRAWL_RUN_TABLE_ID));
        const mine = runs.filter((r) => {
          const id = asString(field(r, C.watchlist_id));
          return !id || id === DEFAULT_WATCHLIST_ID || id === meta.watchlistId;
        });
        latest = mine.sort((a, b) => startedMs(b) - startedMs(a))[0];
      } catch (e) {
        loadError = errMessage(e);
      }
    }

    const runAt =
      (latest && (asString(field(latest, C.started_at)) || asString(field(latest, C.finished_at)))) ||
      meta.lastRunAt ||
      null;
    const status = (latest ? asString(field(latest, C.status)) : meta.lastRunStatus) || '';
    return {
      mode: 'bitable',
      runAt,
      status,
      pairsTotal: latest ? asNumber(field(latest, C.pairs_total)) : null,
      pairsFound: latest ? asNumber(field(latest, C.pairs_found)) : null,
      pairsNotFound: latest ? asNumber(field(latest, C.pairs_not_found)) : null,
      pairsFailed: latest ? asNumber(field(latest, C.pairs_failed)) : null,
      error: latest ? asString(field(latest, C.error)) || null : null,
      lastPulledAt: meta.lastPulledAt || null,
      scheduleNote: meta.scheduleNote,
      schedule: meta.schedule,
      loadError,
      runId: latest ? asString(field(latest, C.run_id)) || null : null,
      watchlistId: meta.watchlistId || DEFAULT_WATCHLIST_ID,
    };
  } catch (e) {
    return demoStatus(`Không đọc được trạng thái lần chạy: ${errMessage(e)}`);
  }
}
