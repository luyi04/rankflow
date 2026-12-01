import React, { useEffect } from 'react';
import type { CellDetail } from '../types';
import { amazonDpUrl } from '../utils/amazon';
import { zh } from '../i18n/zh-CN';
import { formatPagePos } from '../utils/pagePos';
import { snapshotLabel } from '../utils/status';

interface Props {
  detail: CellDetail | null;
  onClose: () => void;
}

export function CellDetailToast({
  detail,
  onClose,
}: Props): React.ReactElement | null {
  useEffect(() => {
    if (!detail) return;
    const t = window.setTimeout(onClose, 6000);
    return () => window.clearTimeout(t);
  }, [detail, onClose]);

  if (!detail) return null;

  return (
    <div className="local-toast" role="status">
      <button type="button" className="toast-close" onClick={onClose}>
        ×
      </button>
      <div className="toast-title">{zh.toast.title}</div>
      {detail.image_url ? (
        <img className="toast-img" src={detail.image_url} alt="" />
      ) : (
        <div className="toast-img placeholder" aria-label={zh.toast.noImage} />
      )}
      <dl className="toast-dl">
        <dt>{zh.toast.keyword}</dt>
        <dd>{detail.keyword}</dd>
        <dt>{zh.toast.day}</dt>
        <dd>{detail.snapshot_day}</dd>
        <dt>{zh.toast.asin}</dt>
        <dd>
          {detail.asin ? (
            <a
              href={amazonDpUrl(detail.asin)}
              target="_blank"
              rel="noreferrer"
            >
              {detail.asin}
            </a>
          ) : (
            '—'
          )}
        </dd>
        <dt>{zh.toast.rank}</dt>
        <dd>{detail.organic_rank == null ? '—' : detail.organic_rank}</dd>
        <dt>{zh.toast.position}</dt>
        <dd>{formatPagePos(detail.page_number, detail.position_on_page) ?? '—'}</dd>
        <dt>{zh.toast.price}</dt>
        <dd>{detail.price_cents == null ? '—' : detail.price_cents}</dd>
        <dt>{zh.toast.status}</dt>
        <dd>{snapshotLabel(detail.status)}</dd>
        <dt>{zh.toast.runId}</dt>
        <dd>{detail.run_id || '—'}</dd>
      </dl>
    </div>
  );
}
