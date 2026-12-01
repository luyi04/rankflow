import React, { useEffect, useState } from 'react';
import { formatIct, type RunStatus } from '../data/runStatus';
import { isActive, type RunRequest } from '../data/runRequest';
import { zh } from '../i18n/zh-CN';
import { scheduleTzLabel } from '../utils/time';
import { requestLabel, requestLogical, runLabel, runLogical } from '../utils/status';
import { daysLabel, formatNextRun, formatNextRunFull, nextRun, TIME_RE } from '../utils/schedule';

interface Props {
  status: RunStatus | null;
  loading: boolean;
  onRefresh: () => void;
  /** v0.2.4 '立即采集' */
  request: RunRequest | null;
  onRunNow: () => void;
  runNowBusy: boolean;
  runNowError: string | null;
}

function RequestChip({ r }: { r: RunRequest }): React.ReactElement {
  const logical = requestLogical(r.status);
  const label = requestLabel(r.status);
  const when =
    logical === 'running' ? r.startedAt ?? r.requestedAt : r.finishedAt ?? r.startedAt ?? r.requestedAt;
  const cls =
    logical === 'failed' ? 'rq-failed' : logical === 'done' ? 'rq-done' : isActive(r) ? 'rq-active' : 'rq-muted';
  const extra = logical === 'done' && r.resultStatus ? ` · ${runLabel(r.resultStatus)}` : '';
  const title = [r.requestId, r.runId && `run ${r.runId}`, r.note].filter(Boolean).join(' · ');
  return (
    <span className={`rq-chip ${cls}`} title={title}>
      {zh.status.request}：<b>{label}</b>
      {extra} · {formatIct(when)}
      {r.runId ? <span className="rq-run"> · {r.runId}</span> : null}
    </span>
  );
}

const n = (v: number | null) => (v == null ? '—' : String(v));

/** '下次采集' from structured schedule_* fields (fallback: schedule_note text). */
function NextRun({ status, now }: { status: RunStatus; now: number }): React.ReactElement {
  const s = status.schedule;
  if (!s) {
    return (
      <span title={zh.status.noScheduleFields}>
        {zh.status.nextRun}：<b>{status.scheduleNote || '—'}</b>
      </span>
    );
  }
  const rule = `${daysLabel(s.days)} ${s.time || '—'} ${scheduleTzLabel(s.tz)}`;
  if (!s.enabled) {
    return (
      <span title={zh.status.scheduleOffTitle(rule)}>
        {zh.status.nextRun}：<b className="rs-muted">{zh.status.scheduleOff}</b>
      </span>
    );
  }
  const next = nextRun(s, now);
  const invalid = !TIME_RE.test(s.time) || !s.days.length;
  return (
    <span title={next ? `${formatNextRunFull(next, s.tz)} · ${zh.status.scheduleRule(rule)}` : zh.status.scheduleInvalid(rule)}>
      {zh.status.nextRun}：<b className={invalid ? 'rs-failed' : undefined}>{next ? formatNextRun(next, s.tz) : '—'}</b>
      <span className="rs-muted"> · {rule}</span>
    </span>
  );
}

/** Compact latest-run line shown above both tabs (热力图 | 监控词). */
export function RunStatusLine({
  status,
  loading,
  onRefresh,
  request,
  onRunNow,
  runNowBusy,
  runNowError,
}: Props): React.ReactElement {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(t);
  }, []);
  if (!status) {
    return (
      <div className="run-status" aria-live="polite">
        <span className="rs-muted">{loading ? zh.status.loading : zh.status.missing}</span>
      </div>
    );
  }
  const st = runLogical(status.status || '');
  const failedPairs = status.pairsFailed ?? 0;
  const level =
    st === 'failed' ? 'danger' : st === 'partial' || failedPairs > 0 ? 'warn' : st === 'running' ? 'info' : 'ok';
  const label = status.status ? runLabel(status.status) : '—';
  const icon = level === 'danger' ? '⛔' : level === 'warn' ? '⚠' : level === 'info' ? '⏳' : '●';
  return (
    <div className={`run-status rs-${level}`} role={level === 'danger' || level === 'warn' ? 'alert' : 'status'}>
      <span className="rs-main">
        <span className="rs-icon" aria-hidden>
          {icon}
        </span>
        {zh.status.latestRun}：<b>{formatIct(status.runAt)}</b> · <b className="rs-state">{label}</b> ·{' '}
        <b>
          {n(status.pairsFound)}/{n(status.pairsTotal)}
        </b>{' '}
        {zh.status.pairs}
        {failedPairs > 0 && (
          <>
            {' '}
            · <b className="rs-failed">{zh.status.failedBlocked(failedPairs)}</b>
          </>
        )}
        {status.pairsNotFound != null && (
          <span className="rs-muted"> · {zh.status.notFound}：{status.pairsNotFound}</span>
        )}
      </span>
      <span className="rs-sep">|</span>
      <NextRun status={status} now={now} />
      <span className="rs-sep">|</span>
      <span className="rs-muted" title={zh.status.pullBase}>
        {zh.status.pullBase}：{formatIct(status.lastPulledAt)}
      </span>
      {status.mode === 'unavailable' && <span className="rs-demo">{zh.status.baseUnavailable}</span>}
      {request ? (
        <RequestChip r={request} />
      ) : (
        <span className="rq-chip rq-muted" title={zh.status.requestNone}>
          {zh.status.request}：<b>{zh.status.requestIdle}</b>
        </span>
      )}
      <button
        type="button"
        className="rs-run-now"
        onClick={onRunNow}
        disabled={status.mode !== 'bitable' || runNowBusy || isActive(request)}
        title={
          status.mode !== 'bitable'
            ? zh.status.demoNoRequest
            : isActive(request)
              ? zh.status.alreadyActive
              : zh.status.runNowTitle
        }
      >
        {runNowBusy ? zh.status.sending : zh.status.runNow}
      </button>
      <button type="button" className="rs-refresh" onClick={onRefresh} disabled={loading} title={zh.status.reloadStatus}>
        ↻
      </button>
      {runNowError && <div className="rs-error rs-err-strong">{zh.status.sendFailed(runNowError)}</div>}
      {status.error && (level === 'danger' || level === 'warn') && (
        <div className="rs-error" title={status.error}>
          {zh.status.error(status.error)}
        </div>
      )}
      {status.mode === 'bitable' && status.loadError && (
        <div className="rs-error rs-muted">{zh.status.readFailed(status.loadError)}</div>
      )}
    </div>
  );
}
