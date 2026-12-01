/**
 * '立即采集' queue: write a pending run_request row; optional best-effort wake webhook.
 * Base write is the source of truth. WAKE_WEBHOOK_URL empty → Base-only.
 */
import type { IRecord } from '@lark-opdev/block-bitable-api';
import {
  DEFAULT_WATCHLIST_ID,
  RUN_REQUEST_FIELDS as F,
  RUN_REQUEST_TABLE_ID,
  WAKE_WEBHOOK_AUTH,
  WAKE_WEBHOOK_URL,
} from '../config';
import { isActiveRequestStatus, isDefaultWatchlist, REQUEST_STATUS_PENDING, requestLogical } from '../utils/status';
import { asString } from '../utils/cellValue';
import { zh } from '../i18n/zh-CN';
import { DISPLAY_TZ_MS, isoLocal } from '../utils/time';
import { errMessage, listRecords, tableById, tryBitable } from './schema';

export interface RunRequest {
  requestId: string;
  watchlistId: string;
  status: string;
  requestedAt: string;
  startedAt?: string | null;
  finishedAt?: string | null;
  runId?: string | null;
  resultStatus?: string | null;
  note?: string | null;
  requestedBy?: string | null;
}

export function isActive(r: RunRequest | null | undefined): boolean {
  return !!r && isActiveRequestStatus(r.status);
}

function field(rec: IRecord, id: string): unknown {
  return rec.fields?.[id];
}

function recordToRequest(rec: IRecord): RunRequest {
  return {
    requestId: asString(field(rec, F.request_id)),
    watchlistId: asString(field(rec, F.watchlist_id)),
    status: asString(field(rec, F.status)),
    requestedAt: asString(field(rec, F.requested_at)),
    startedAt: asString(field(rec, F.started_at)) || null,
    finishedAt: asString(field(rec, F.finished_at)) || null,
    runId: asString(field(rec, F.run_id)) || null,
    resultStatus: asString(field(rec, F.result_status)) || null,
    note: asString(field(rec, F.note)) || null,
    requestedBy: asString(field(rec, F.requested_by)) || null,
  };
}

function requestedMs(r: RunRequest): number {
  const n = Date.parse(r.requestedAt);
  return Number.isFinite(n) ? n : 0;
}

function newRequestId(at = new Date()): string {
  // rr-YYYYMMDD-HHMMSS-xxxx in Asia/Shanghai wall clock
  const ict = new Date(at.getTime() + DISPLAY_TZ_MS);
  const p = (n: number) => String(n).padStart(2, '0');
  const stamp =
    `${ict.getUTCFullYear()}${p(ict.getUTCMonth() + 1)}${p(ict.getUTCDate())}-` +
    `${p(ict.getUTCHours())}${p(ict.getUTCMinutes())}${p(ict.getUTCSeconds())}`;
  const rand = Math.random().toString(36).slice(2, 6).padEnd(4, 'x');
  return `rr-${stamp}-${rand}`;
}

/** Best-effort wake. Never throws; empty WAKE_WEBHOOK_URL is a no-op. */
export async function signalWake(payload: {
  type: string;
  watchlist_id: string;
  request_id: string;
  source: string;
  requested_at: string;
}): Promise<void> {
  const url = (WAKE_WEBHOOK_URL || '').trim();
  if (!url) return;
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const auth = (WAKE_WEBHOOK_AUTH || '').trim();
  if (auth) headers.Authorization = auth.startsWith('Bearer ') ? auth : `Bearer ${auth}`;
  try {
    await fetch(url, { method: 'POST', headers, body: JSON.stringify(payload) });
  } catch {
    // webhook is best-effort; Base row remains SoT
  }
}

export async function loadLatestRequest(): Promise<RunRequest | null> {
  const bitable = await tryBitable();
  if (!bitable || !RUN_REQUEST_TABLE_ID) return null;
  const recs = await listRecords(await tableById(bitable, RUN_REQUEST_TABLE_ID));
  const mine = recs
    .map(recordToRequest)
    .filter((r) => !r.watchlistId || isDefaultWatchlist(r.watchlistId));
  if (!mine.length) return null;
  return mine.sort((a, b) => requestedMs(b) - requestedMs(a))[0];
}

export async function createRunRequest(): Promise<RunRequest> {
  const bitable = await tryBitable();
  if (!bitable || !RUN_REQUEST_TABLE_ID) {
    throw new Error(zh.errors.baseUnavailableRunNow);
  }
  let requestedBy = 'ui';
  try {
    requestedBy = (await bitable.bridge.getUserId()) || 'ui';
  } catch {
    requestedBy = 'ui';
  }
  const requestedAt = isoLocal();
  const requestId = newRequestId();
  const fields: Record<string, unknown> = {
    [F.request_id]: requestId,
    [F.watchlist_id]: DEFAULT_WATCHLIST_ID,
    [F.requested_by]: requestedBy,
    [F.requested_at]: requestedAt,
    [F.status]: REQUEST_STATUS_PENDING,
    [F.note]: zh.errors.runNowNote,
  };
  try {
    const table = await tableById(bitable, RUN_REQUEST_TABLE_ID);
    await table.addRecord({ fields: fields as never });
  } catch (e) {
    throw new Error(zh.errors.writeRequest(errMessage(e)));
  }
  void signalWake({
    type: 'run_now',
    watchlist_id: DEFAULT_WATCHLIST_ID,
    request_id: requestId,
    source: 'block-ui',
    requested_at: requestedAt,
  });
  return {
    requestId,
    watchlistId: DEFAULT_WATCHLIST_ID,
    status: REQUEST_STATUS_PENDING,
    requestedAt,
    requestedBy,
    note: zh.errors.runNowNote,
  };
}
