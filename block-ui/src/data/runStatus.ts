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
import { isDefaultWatchlist } from '../utils/status';
import { parseScheduleTz } from '../utils/time';
import type { DataSourceMode } from '../types';
import { asNumber, asString } from '../utils/cellValue';
import { zh } from '../i18n/zh-CN';
import { formatLocal } from '../utils/time';
import { asBoolCell, parseDays, type DayToken, type Schedule } from '../utils/schedule';
import demoRunStatus from './demo-run-status.json';
import { errMessage, listRecords, tableById, tryBitable } from './schema';

export interface RunStatus {
  mode: DataSourceMode;
  /** Shanghai-time timestamp of the latest crawl (started_at / last_run_at). */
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

/** Format a timestamp as 'YYYY-MM-DD HH:MM 上海时间'. Missing → '—'. */
export const formatIct = formatLocal;
export { formatLocal };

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
    schedule: hasStructured ? { enabled, days: days as DayToken[], time, tz: parseScheduleTz(asString(field(rec, W.schedule_tz))) } : null,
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
      bitable ? zh.errors.unresolvedWatchlist : zh.errors.hostUnavailableStatus
    );
  }
  try {
    const wlRecs = await listRecords(await tableById(bitable, WATCHLIST_SETTINGS_TABLE_ID));
    const wl =
      wlRecs.find((r) => isDefaultWatchlist(asString(field(r, W.watchlist_id)))) || wlRecs[0];
    const meta = scheduleFromWatchlist(wl);

    let loadError: string | undefined;
    let latest: IRecord | undefined;
    if (CRAWL_RUN_TABLE_ID) {
      try {
        const runs = await listRecords(await tableById(bitable, CRAWL_RUN_TABLE_ID));
        const mine = runs.filter((r) => {
          const id = asString(field(r, C.watchlist_id));
          return !id || isDefaultWatchlist(id) || id === meta.watchlistId || isDefaultWatchlist(meta.watchlistId);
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
    return demoStatus(zh.errors.readStatus(errMessage(e)));
  }
}
