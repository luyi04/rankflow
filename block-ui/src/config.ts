/**
 * Block configuration. Nothing here is user-specific:
 *  - APP_ID / BLOCK_TYPE_ID / BASE_URL / DEFAULT_WATCHLIST_ID / ORG_LABEL are injected at build time from env
 *    (see block-ui/.env.example and webpack DefinePlugin).
 *  - Table ids and field ids are resolved by NAME at runtime (resolveSchema() in src/data/schema.ts).
 *    The *_FIELDS maps below start out holding the Base column NAMES and are rewritten in place to field ids.
 */
declare const process: { env: Record<string, string | undefined> };
export const APP_ID = process.env.LARK_APP_ID || '';
export const BLOCK_TYPE_ID = process.env.BLOCK_TYPE_ID || '';
/** Default organic crawl depth (watchlist.top_n) when the Base row has no value; matches backend DEFAULT_TOP_N. */
export const DEFAULT_TOP_N = Number(process.env.DEPTH || 190) || 190;
/** Optional "Open Base" link, e.g. https://<tenant>.larksuite.com/base/<base_token>. */
export const BASE_URL = process.env.RANKFLOW_BASE_URL || '';
/** Display name of the organisation in the owner picker hint (optional). */
export const ORG_LABEL = process.env.RANKFLOW_ORG_LABEL || '我的公司';

/** Base table names (must match backend TABLE_NAMES / `rankflow.py schema`). */
export const TABLE_NAMES = {
  snapshot: '每日快照',
  watchlist_item: '监控词',
  watchlist: '监控组',
  crawl_run: '采集记录',
  run_request: '运行请求',
  member: '成员',
} as const;

/** English names kept so the block still resolves a Base that has not been renamed yet. */
export const TABLE_NAME_ALIASES: Record<keyof typeof TABLE_NAMES, readonly string[]> = {
  snapshot: ['每日快照', 'snapshot'],
  watchlist_item: ['监控词', 'watchlist_item'],
  watchlist: ['监控组', 'watchlist'],
  crawl_run: ['采集记录', 'crawl_run'],
  run_request: ['运行请求', 'run_request'],
  member: ['成员', 'member'],
};

/** Filled by resolveSchema(); live ES-module bindings, so importers see the resolved ids. */
export let SNAPSHOT_TABLE_ID = '';
export let WATCHLIST_TABLE_ID = '';
export let CRAWL_RUN_TABLE_ID = '';
export let MEMBER_TABLE_ID = '';
export let WATCHLIST_SETTINGS_TABLE_ID = '';
export let RUN_REQUEST_TABLE_ID = '';
export function setTableIds(ids: Partial<Record<keyof typeof TABLE_NAMES, string>>): void {
  SNAPSHOT_TABLE_ID = ids.snapshot || SNAPSHOT_TABLE_ID;
  WATCHLIST_TABLE_ID = ids.watchlist_item || WATCHLIST_TABLE_ID;
  CRAWL_RUN_TABLE_ID = ids.crawl_run || CRAWL_RUN_TABLE_ID;
  MEMBER_TABLE_ID = ids.member || MEMBER_TABLE_ID;
  WATCHLIST_SETTINGS_TABLE_ID = ids.watchlist || WATCHLIST_SETTINGS_TABLE_ID;
  RUN_REQUEST_TABLE_ID = ids.run_request || RUN_REQUEST_TABLE_ID;
}

/** Field ids under tables.snapshot.fields */
export const SNAPSHOT_FIELDS = {
  price_cents: '价格（美分）',
  marketplace: '站点',
  snapshot_day: '日期',
  image_url: '图片',
  run_id: '运行ID',
  zip: '邮编',
  status: '状态',
  organic_rank: '自然排名',
  position_on_page: '页内位置',
  asin: 'ASIN',
  keyword: '关键词',
};

/** Field ids under tables.watchlist_item.fields */
export const WATCHLIST_FIELDS = {
  asin: 'ASIN',
  keyword: '关键词',
  watchlist_id: '监控组ID',
  group: '分组',
  enabled: '启用',
  updated_at: '更新时间',
  source: '来源',
  /** Lark "User" (person) field, single — owner per pair. Carried to snapshot.owner / crawl_run.owners by the backend. */
  owner: '负责人',
};

/** Optional result columns written by the backend (resolved by name, like snapshot.group). */
export const SNAPSHOT_OWNER_FIELD = '负责人';

/**
 * tables.member — name + avatar only (no email, by design). Org member list (Lark contact via the app token + lark-cli user identity) synced by the backend
 * (`rankflow.py members sync`, at serve start + daily). Source of the owner picker. Resolved by name.
 */
export const MEMBER_TABLE_NAME = '成员';
export const MEMBER_FIELDS = {
  name: '名称',
  open_id: 'open_id',
  person: '人员',
  en_name: '英文名',
  avatar_url: '头像',
  departments: '部门',
  active: '在职',
};

/** tables.watchlist — shared settings per key set (one row per watchlist_id). */
export const WATCHLIST_SETTINGS_FIELDS = {
  watchlist_id: '监控组ID',
  name: '名称',
  marketplace: '站点',
  zip: '邮编',
  top_n: '抓取深度',
  sponsored: '包含广告',
  schedule_note: '定时说明',
  updated_at: '更新时间',
  /** Text Shanghai ISO — written when the backend pulls Base → SQLite */
  last_pulled_at: '上次拉取',
  /** Text Shanghai / UTC ISO — derived from the latest crawl_run */
  last_run_at: '上次运行',
  /** Text — latest crawl_run.status */
  last_run_status: '上次状态',  // 成功 / 失败 / 部分成功 / …
  /** Structured schedule. When enabled, the backend pulls Base→DB 55 min before schedule_time. */
  /** Checkbox: run the pipeline automatically on schedule */
  schedule_enabled: '启用定时',
  /** Text 'Tue,Wed,Thu,Fri' (Mon..Sun, comma, Mon-first) */
  schedule_days: '定时星期',
  /** Text 'HH:MM' 24 h in schedule_tz */
  schedule_time: '定时时间',
  /** Select: 美西时间 | 上海时间. Default 美西时间. */
  schedule_tz: '定时时区',
};

/** Default key set edited on the "监控词" page. */
export const DEFAULT_WATCHLIST_ID = process.env.RANKFLOW_DEFAULT_WATCHLIST || '默认';

/** Field ids under tables.crawl_run.fields */
export const CRAWL_RUN_FIELDS = {
  run_id: '运行ID',
  watchlist_id: '监控组ID',
  marketplace: '站点',
  zip: '邮编',
  top_n: '抓取深度',
  sponsored: '包含广告',
  started_at: '开始时间',
  finished_at: '结束时间',
  /** Select: running | success | partial | failed (legacy: ok = success, pending) */
  status: '状态',
  note: '备注',
  pairs_total: '总词数',
  pairs_found: '已找到',
  pairs_not_found: '未找到',
  /** blocked/errored keywords — distinct from not_found */
  pairs_failed: '失败',
  error: '错误',
};

/** tables.run_request — '立即采集' queue (v0.2.5). SoT for on-demand runs.
 *  Extension writes pending; wake routine wakes bot (WAKE_CONTRACT.md). No 2-min poller. */
export const RUN_REQUEST_FIELDS = {
  request_id: '请求ID',
  watchlist_id: '监控组ID',
  requested_by: '请求人',
  requested_at: '请求时间',
  /** Select: pending | claimed | running | done | failed | cancelled */
  status: '状态',
  run_id: '运行ID',
  result_status: '结果状态',
  note: '备注',
  started_at: '开始时间',
  finished_at: '结束时间',
  exit_code: '退出码',
};

/** HTTP wake for the on-demand run-now wake (v0.2.5). */
export const WAKE_WEBHOOK_URL = '';
/** Bearer for the webhook (Authorization header). Required by the wake webhook. */
export const WAKE_WEBHOOK_AUTH = '';

export type SnapshotFieldKey = keyof typeof SNAPSHOT_FIELDS;
