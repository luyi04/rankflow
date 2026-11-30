/**
 * Load snapshot rows from Base (bitable getRecords) or fall back to demo JSON.
 * Never invents organic_rank — null/missing stays null.
 */
import type { IRecord } from '@lark-opdev/block-bitable-api';
import {
  CRAWL_RUN_FIELDS,
  CRAWL_RUN_TABLE_ID,
  SNAPSHOT_FIELDS as F,
  SNAPSHOT_TABLE_ID,
  WATCHLIST_FIELDS as W,
  WATCHLIST_TABLE_ID,
} from '../config';
import type { CellDetail, LoadResult, RankSnapshot } from '../types';
import { asDay, asImageUrl, asNumber, asString, asUser, userLabel } from '../utils/cellValue';
import { parsePagePos } from '../utils/pagePos';
import { errMessage, listRecords, tableById, tryBitable } from './schema';
import { SNAPSHOT_OPTIONAL_FIELDS as OPT } from './schema';
import demoSnapshots from './demo-snapshots.json';

function field(rec: IRecord, id: string): unknown {
  return rec.fields?.[id];
}

interface ItemEnrich {
  watchlist_id: string;
  group: string;
  owner_id: string | null;
  owner_name: string | null;
}

function pairKey(asin: string, keyword: string): string {
  return `${asin.toUpperCase()}\t${keyword.trim().toLowerCase()}`;
}

function recordToSnapshot(rec: IRecord, items: Map<string, ItemEnrich>): RankSnapshot | null {
  const asin = asString(field(rec, F.asin));
  const keyword = asString(field(rec, F.keyword));
  const snapshot_day = asDay(field(rec, F.snapshot_day));
  if (!asin && !keyword && !snapshot_day) return null;
  const pos = parsePagePos(field(rec, F.position_on_page));
  const status = asString(field(rec, F.status));
  const rank = asNumber(field(rec, F.organic_rank));
  const owner = asUser(field(rec, OPT.owner));
  const item = items.get(pairKey(asin, keyword));
  return {
    snapshot_day,
    asin,
    keyword,
    organic_rank: rank,
    page_number: pos.page_number,
    position_on_page: pos.position_on_page,
    status,
    price_cents: asNumber(field(rec, F.price_cents)),
    image_url: asImageUrl(field(rec, F.image_url)),
    run_id: asString(field(rec, F.run_id)),
    marketplace: asString(field(rec, F.marketplace)) || undefined,
    zip: asString(field(rec, F.zip)) || undefined,
    watchlist_id: asString(field(rec, 'watchlist_id')) || item?.watchlist_id || null,
    group: asString(field(rec, OPT.group)) || item?.group || null,
    owner_id: owner?.id || item?.owner_id || null,
    owner_name: owner ? userLabel(owner) : item?.owner_name || null,
  };
}

async function itemsByPair(bitable: NonNullable<Awaited<ReturnType<typeof tryBitable>>>): Promise<Map<string, ItemEnrich>> {
  const map = new Map<string, ItemEnrich>();
  if (!WATCHLIST_TABLE_ID) return map;
  try {
    const recs = await listRecords(await tableById(bitable, WATCHLIST_TABLE_ID));
    for (const rec of recs) {
      const asin = asString(field(rec, W.asin));
      const keyword = asString(field(rec, W.keyword));
      if (!asin || !keyword) continue;
      const owner = asUser(field(rec, W.owner));
      map.set(pairKey(asin, keyword), {
        watchlist_id: asString(field(rec, W.watchlist_id)),
        group: asString(field(rec, W.group)),
        owner_id: owner?.id || null,
        owner_name: owner ? userLabel(owner) : null,
      });
    }
  } catch {
    // enrichment is optional
  }
  return map;
}

/** Best-effort run enrichment (watchlist_id) keyed by run_id. */
async function runsById(bitable: NonNullable<Awaited<ReturnType<typeof tryBitable>>>): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  if (!CRAWL_RUN_TABLE_ID) return map;
  try {
    const recs = await listRecords(await tableById(bitable, CRAWL_RUN_TABLE_ID));
    for (const rec of recs) {
      const runId = asString(field(rec, CRAWL_RUN_FIELDS.run_id));
      const wl = asString(field(rec, CRAWL_RUN_FIELDS.watchlist_id));
      if (runId && wl) map.set(runId, wl);
    }
  } catch {
    // optional
  }
  return map;
}

function demoResult(error: string): LoadResult {
  const raw = (demoSnapshots as { rows?: RankSnapshot[] }).rows ?? [];
  const rows: RankSnapshot[] = raw.map((r) => ({
    ...r,
    organic_rank: r.organic_rank ?? null,
    page_number: r.page_number ?? null,
    position_on_page: r.position_on_page ?? null,
    price_cents: r.price_cents ?? null,
  }));
  return { rows, mode: 'unavailable', error };
}

export async function loadSnapshots(): Promise<LoadResult> {
  const bitable = await tryBitable();
  if (!bitable || !SNAPSHOT_TABLE_ID) {
    return demoResult(
      bitable
        ? 'Chưa resolve được bảng snapshot (schema). Chạy ngoài Base hoặc bảng chưa tạo.'
        : 'Host bitable không khả dụng (chạy ngoài iframe Base). Đang dùng dữ liệu mẫu — không phải rank live.'
    );
  }
  try {
    const [recs, items, runs] = await Promise.all([
      listRecords(await tableById(bitable, SNAPSHOT_TABLE_ID)),
      itemsByPair(bitable),
      runsById(bitable),
    ]);
    const rows: RankSnapshot[] = [];
    for (const rec of recs) {
      const row = recordToSnapshot(rec, items);
      if (!row) continue;
      if (!row.watchlist_id && row.run_id && runs.has(row.run_id)) {
        row.watchlist_id = runs.get(row.run_id) || null;
      }
      rows.push(row);
    }
    return { rows, mode: 'bitable' };
  } catch (e) {
    return demoResult(`Không đọc được snapshot: ${errMessage(e)}`);
  }
}

/** Host toast with the cell facts (local CellDetailToast already shows). Never invents ranks. */
export async function showDetailToast(d: CellDetail): Promise<void> {
  const { bitable, ToastType } = await import('@lark-opdev/block-bitable-api');
  const rank = d.organic_rank == null ? '—' : String(d.organic_rank);
  const parts = [
    d.keyword,
    d.asin,
    d.snapshot_day,
    `rank ${rank}`,
    d.status,
  ].filter(Boolean);
  await bitable.ui.showToast({ toastType: ToastType.info, message: parts.join(' · ').slice(0, 200) });
}
