/**
 * Resolve Base table / field ids by NAME at runtime and rewrite the maps in config.ts in place.
 * Live ES-module bindings mean later loaders see field ids, not names.
 */
import type { IBase, IFieldMeta, IRecord, ITable } from '@lark-opdev/block-bitable-api';

/** Host surface of `bitable` (BitableApp is not part of the package's public type exports). */
export type BitableHost = {
  base: IBase;
  bridge: { getUserId(): Promise<string> };
  ui: { showToast(opts: { toastType?: string; message: string }): Promise<boolean> };
};
import {
  CRAWL_RUN_FIELDS,
  MEMBER_FIELDS,
  RUN_REQUEST_FIELDS,
  SNAPSHOT_FIELDS,
  SNAPSHOT_OWNER_FIELD,
  TABLE_NAMES,
  TABLE_NAME_ALIASES,
  WATCHLIST_FIELDS,
  WATCHLIST_SETTINGS_FIELDS,
  setTableIds,
} from '../config';

/** Optional snapshot columns (matched by name when present). */
export const SNAPSHOT_OPTIONAL_FIELDS: { group: string; owner: string } = {
  group: '分组',
  owner: SNAPSHOT_OWNER_FIELD,
};

/** Bitable v1 URL cell — a bare string fails with 1254068 URLFieldConvFail. */
export function urlCell(href: string): { text: string; link: string } {
  return { text: href, link: href };
}

function remap(fields: Record<string, string>, metas: IFieldMeta[]): void {
  const byName = new Map(metas.map((f) => [f.name, f.id]));
  for (const key of Object.keys(fields)) {
    const name = fields[key];
    const id = byName.get(name) || byName.get(key);
    if (id) fields[key] = id;
  }
}

export async function resolveSchema(bitable: BitableHost): Promise<void> {
  const metas = await bitable.base.getTableMetaList();
  const byName = new Map(metas.map((t) => [t.name, t.id]));
  const id = (key: keyof typeof TABLE_NAMES): string => {
    for (const name of TABLE_NAME_ALIASES[key]) {
      const found = byName.get(name);
      if (found) return found;
    }
    throw new Error(`未找到数据表「${TABLE_NAMES[key]}」`);
  };
  const memberId = TABLE_NAME_ALIASES.member.map((n) => byName.get(n)).find(Boolean) || '';
  setTableIds({
    snapshot: id('snapshot'),
    watchlist_item: id('watchlist_item'),
    watchlist: id('watchlist'),
    crawl_run: id('crawl_run'),
    run_request: id('run_request'),
    member: memberId,
  });

  const fieldList = async (tableId: string): Promise<IFieldMeta[]> => {
    if (!tableId) return [];
    const table: ITable = await bitable.base.getTable(tableId);
    return table.getFieldMetaList();
  };

  const {
    SNAPSHOT_TABLE_ID,
    WATCHLIST_TABLE_ID,
    WATCHLIST_SETTINGS_TABLE_ID,
    CRAWL_RUN_TABLE_ID,
    RUN_REQUEST_TABLE_ID,
    MEMBER_TABLE_ID,
  } = await import('../config');

  remap(SNAPSHOT_FIELDS, await fieldList(SNAPSHOT_TABLE_ID));
  remap(SNAPSHOT_OPTIONAL_FIELDS, await fieldList(SNAPSHOT_TABLE_ID));
  remap(WATCHLIST_FIELDS, await fieldList(WATCHLIST_TABLE_ID));
  remap(WATCHLIST_SETTINGS_FIELDS, await fieldList(WATCHLIST_SETTINGS_TABLE_ID));
  remap(CRAWL_RUN_FIELDS, await fieldList(CRAWL_RUN_TABLE_ID));
  remap(RUN_REQUEST_FIELDS, await fieldList(RUN_REQUEST_TABLE_ID));
  if (MEMBER_TABLE_ID) remap(MEMBER_FIELDS, await fieldList(MEMBER_TABLE_ID));
}

const PAGE = 500;

export async function listRecords(table: ITable): Promise<IRecord[]> {
  const out: IRecord[] = [];
  let pageToken: string | undefined;
  do {
    const res = await table.getRecords({ pageSize: PAGE, pageToken });
    out.push(...(res.records || []));
    pageToken = res.hasMore ? res.pageToken : undefined;
  } while (pageToken);
  return out;
}

export async function tableById(bitable: BitableHost, tableId: string): Promise<ITable> {
  return bitable.base.getTable(tableId);
}

export function errMessage(e: unknown): string {
  if (e instanceof Error && e.message) return e.message;
  if (e && typeof e === 'object') {
    const o = e as { message?: unknown; msg?: unknown; error?: unknown };
    if (typeof o.message === 'string' && o.message) return o.message;
    if (typeof o.msg === 'string' && o.msg) return o.msg;
    if (typeof o.error === 'string' && o.error) return o.error;
  }
  return String(e);
}

export function errCode(e: unknown): number | string | undefined {
  if (e && typeof e === 'object' && 'code' in e) {
    const c = (e as { code?: unknown }).code;
    if (typeof c === 'number' || typeof c === 'string') return c;
  }
  return undefined;
}

export async function tryBitable(): Promise<BitableHost | null> {
  try {
    const { bitable } = await import('@lark-opdev/block-bitable-api');
    return bitable;
  } catch {
    return null;
  }
}
