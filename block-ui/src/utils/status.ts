/**
 * User-visible status tokens: Base and the heatmap show Simplified Chinese.
 * Readers accept both the old English tokens and the new Chinese values.
 */
import { zh } from '../i18n/zh-CN';

export const DEFAULT_WATCHLIST_ID = '默认';
const LEGACY_DEFAULT = new Set(['default', 'Default', '默认', '']);

export function isDefaultWatchlist(id: string | null | undefined): boolean {
  const value = (id || '').trim();
  return LEGACY_DEFAULT.has(value) || value.toLowerCase() === 'default';
}

export function canonicalWatchlist(id: string | null | undefined): string {
  const value = (id || '').trim();
  if (isDefaultWatchlist(value)) return DEFAULT_WATCHLIST_ID;
  return value;
}

const SNAPSHOT_LOGICAL: Record<string, 'found' | 'not_found' | 'unverified_blocked' | 'unverified_parser_error'> = {
  found: 'found',
  ranked: 'found',
  已排名: 'found',
  not_found: 'not_found',
  未找到: 'not_found',
  unverified_blocked: 'unverified_blocked',
  '未验证（拦截）': 'unverified_blocked',
  unverified_parser_error: 'unverified_parser_error',
  '未验证（解析失败）': 'unverified_parser_error',
};

const SNAPSHOT_LABEL: Record<string, string> = {
  found: '已排名',
  ranked: '已排名',
  已排名: '已排名',
  not_found: '未找到',
  未找到: '未找到',
  unverified_blocked: '未验证（拦截）',
  '未验证（拦截）': '未验证（拦截）',
  unverified_parser_error: '未验证（解析失败）',
  '未验证（解析失败）': '未验证（解析失败）',
};

export function snapshotLogical(status: string | null | undefined): string {
  const value = (status || '').trim();
  return SNAPSHOT_LOGICAL[value] || value;
}

export function snapshotLabel(status: string | null | undefined): string {
  const value = (status || '').trim();
  return SNAPSHOT_LABEL[value] || value || '—';
}

export function isRankedStatus(status: string | null | undefined): boolean {
  return snapshotLogical(status) === 'found';
}

export function isUnverifiedStatus(status: string | null | undefined): boolean {
  const logical = snapshotLogical(status);
  return logical === 'unverified_blocked' || logical === 'unverified_parser_error';
}

export function isNotFoundStatus(status: string | null | undefined): boolean {
  return snapshotLogical(status) === 'not_found';
}

const RUN_LOGICAL: Record<string, string> = {
  queued: 'queued',
  排队中: 'queued',
  pending: 'pending',
  等待中: 'pending',
  running: 'running',
  采集中: 'running',
  success: 'success',
  成功: 'success',
  ok: 'success',
  partial: 'partial',
  部分成功: 'partial',
  failed: 'failed',
  失败: 'failed',
  cancelled: 'cancelled',
  已取消: 'cancelled',
  idle: 'idle',
  空闲: 'idle',
};

export function runLogical(status: string | null | undefined): string {
  const value = (status || '').trim();
  return RUN_LOGICAL[value] || value.toLowerCase();
}

export function runLabel(status: string | null | undefined): string {
  const logical = runLogical(status);
  const labels: Record<string, string> = {
    queued: '排队中',
    pending: zh.status.runPending,
    running: zh.status.runRunning,
    success: zh.status.runSuccess,
    partial: zh.status.runPartial,
    failed: zh.status.runFailed,
    cancelled: zh.status.reqCancelled,
    idle: zh.status.requestIdle,
  };
  return labels[logical] || (status || '').trim() || '—';
}

const REQUEST_LOGICAL: Record<string, string> = {
  pending: 'pending',
  等待中: 'pending',
  claimed: 'claimed',
  已领取: 'claimed',
  running: 'running',
  采集中: 'running',
  done: 'done',
  已完成: 'done',
  failed: 'failed',
  失败: 'failed',
  cancelled: 'cancelled',
  已取消: 'cancelled',
};

export function requestLogical(status: string | null | undefined): string {
  const value = (status || '').trim();
  return REQUEST_LOGICAL[value] || value.toLowerCase();
}

export function requestLabel(status: string | null | undefined): string {
  const logical = requestLogical(status);
  const labels: Record<string, string> = {
    pending: zh.status.reqPending,
    claimed: zh.status.reqPending,
    running: zh.status.reqRunning,
    done: zh.status.reqDone,
    failed: zh.status.reqFailed,
    cancelled: zh.status.reqCancelled,
  };
  return labels[logical] || (status || '').trim() || '—';
}

export function isActiveRequestStatus(status: string | null | undefined): boolean {
  const logical = requestLogical(status);
  return logical === 'pending' || logical === 'claimed' || logical === 'running';
}

/** Value written to Base select fields going forward. */
export const REQUEST_STATUS_PENDING = '等待中';
export const SNAPSHOT_STATUS_RANKED = '已排名';
