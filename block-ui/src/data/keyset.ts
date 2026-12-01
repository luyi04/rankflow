/**
 * 监控词: load / diff / save watchlist_item + watchlist settings.
 * Never deletes a pair — removal is enabled=false. No crawl on save.
 */
import type { IOpenCellValue, IRecord } from '@lark-opdev/block-bitable-api';
import {
  DEFAULT_TOP_N,
  DEFAULT_WATCHLIST_ID,
  MEMBER_TABLE_ID,
  WATCHLIST_FIELDS as I,
  WATCHLIST_SETTINGS_FIELDS as S,
  WATCHLIST_SETTINGS_TABLE_ID,
  WATCHLIST_TABLE_ID,
} from '../config';
import { isDefaultWatchlist } from '../utils/status';
import { scheduleTzDisplayValue, type ScheduleTz } from '../utils/time';
import type { DataSourceMode } from '../types';
import { asNumber, asString, asUser, userLabel } from '../utils/cellValue';
import {
  asBoolCell,
  formatDays,
  isoIct,
  parseDays,
  scheduleErrors,
  scheduleNoteText,
  type DayToken,
} from '../utils/schedule';
import { membersFromRows, mergeOwnerOptions, type OwnerOption } from './members';
import { errCode, errMessage, listRecords, tableById, tryBitable, type BitableHost } from './schema';
import { zh } from '../i18n/zh-CN';

const ASIN_RE = /^(B0[A-Z0-9]{8}|\d{9}[\dX])$/i;
const MAX_TOP_N = 1000;
const BATCH = 500;
const PERM_DENIED = 10214997;

export interface KeySetItem {
  recordId: string;
  watchlist_id: string;
  asin: string;
  keyword: string;
  enabled: boolean;
  group: string;
  owner: { id: string; name: string | null } | null;
}

export interface WatchlistSettings {
  recordId: string;
  watchlist_id: string;
  name: string;
  marketplace: string;
  zip: string;
  top_n: number;
  sponsored: boolean;
  schedule_note: string;
  schedule_enabled: boolean;
  schedule_days: DayToken[];
  schedule_time: string;
  schedule_tz: string;
}

export interface MemberSource {
  count: number;
  error?: string;
}

export interface KeySetData {
  mode: DataSourceMode;
  items: KeySetItem[];
  settings: WatchlistSettings;
  owners: OwnerOption[];
  memberSource?: MemberSource;
  error?: string;
}

export interface GroupDraft {
  uid: string;
  name: string;
  asinText: string;
  kwText: string;
  ownerId?: string;
}

export interface ParsedGroup {
  uid: string;
  name: string;
  asins: string[];
  keywords: string[];
  errors: string[];
  ownerId: string;
}

export interface SettingsDraft {
  top: string;
  zipOn: boolean;
  zip: string;
  sponsored: boolean;
  schedOn: boolean;
  schedDays: DayToken[];
  schedTime: string;
  schedTz: ScheduleTz;
}

export interface PairRef {
  asin: string;
  keyword: string;
  group?: string;
  fromGroup?: string;
  ownerId?: string;
  fromOwner?: string;
}

export interface SettingChange {
  field: string;
  from: string;
  to: string;
  kind?: 'schedule' | 'crawl';
}

export interface AddPatch {
  asin: string;
  keyword: string;
  group: string;
  ownerId: string;
}

export interface SetPatch {
  recordId: string;
  enabled?: boolean;
  group?: string;
  ownerId?: string;
}

export interface KeySetDiff {
  added: PairRef[];
  reenabled: PairRef[];
  disabled: PairRef[];
  regrouped: PairRef[];
  reowned: PairRef[];
  settings: SettingChange[];
  unchanged: number;
  _add: AddPatch[];
  _set: SetPatch[];
}

export function newUid(): string {
  return `g-${Math.random().toString(36).slice(2, 10)}`;
}

export function pairKey(asin: string, keyword: string): string {
  return `${asin.trim().toUpperCase()}\t${keyword.trim().toLowerCase()}`;
}

export function tidyLines(text: string, kind: 'asin' | 'kw'): string {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of text.split(/\r?\n/)) {
    let line = raw.trim();
    if (!line) continue;
    if (kind === 'asin') line = line.toUpperCase();
    const key = kind === 'asin' ? line : line.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(line);
  }
  return out.join('\n');
}

export function parseGroup(g: GroupDraft): ParsedGroup {
  const asins: string[] = [];
  const keywords: string[] = [];
  const errors: string[] = [];
  const seenA = new Set<string>();
  const seenK = new Set<string>();
  for (const raw of (g.asinText || '').split(/\r?\n/)) {
    const a = raw.trim().toUpperCase();
    if (!a) continue;
    if (!ASIN_RE.test(a)) {
      errors.push(zh.errors.invalidAsin(raw));
      continue;
    }
    if (seenA.has(a)) continue;
    seenA.add(a);
    asins.push(a);
  }
  for (const raw of (g.kwText || '').split(/\r?\n/)) {
    const k = raw.trim();
    if (!k) continue;
    const key = k.toLowerCase();
    if (seenK.has(key)) continue;
    seenK.add(key);
    keywords.push(k);
  }
  return { uid: g.uid, name: (g.name || '').trim(), asins, keywords, errors, ownerId: g.ownerId ?? '' };
}

export function settingsErrors(settings: SettingsDraft): string[] {
  const errs: string[] = [];
  const top = settings.top.trim();
  const n = Number(top);
  if (!/^\d+$/.test(top) || !Number.isInteger(n) || n < 1 || n > MAX_TOP_N) {
    errs.push(zh.errors.topRange(MAX_TOP_N));
  }
  if (settings.zipOn && !/^\d{5}$/.test(settings.zip.trim())) {
    errs.push(zh.errors.zipDigits);
  }
  errs.push(
    ...scheduleErrors({
      enabled: settings.schedOn,
      days: settings.schedDays,
      time: settings.schedTime,
      tz: settings.schedTz,
    })
  );
  return errs;
}

export function knownOwners(items: KeySetItem[]): OwnerOption[] {
  const map = new Map<string, OwnerOption>();
  for (const it of items) {
    if (!it.owner?.id || map.has(it.owner.id)) continue;
    map.set(it.owner.id, {
      id: it.owner.id,
      name: it.owner.name || it.owner.id,
      source: 'owner',
    });
  }
  return [...map.values()].sort((a, b) => a.name.localeCompare(b.name, 'vi'));
}

function lines(values: string[]): string {
  return values.join('\n');
}

/** Enabled items → cards. Named groups stay together when ASIN×KW is rectangular; empty group splits per ASIN. */
export function groupsFromItems(items: KeySetItem[]): { groups: GroupDraft[]; notes: string[] } {
  const notes: string[] = [];
  const enabled = items.filter((it) => it.enabled);
  type Bucket = { group: string; ownerId: string; ownerName: string; pairs: KeySetItem[] };
  const buckets = new Map<string, Bucket>();
  for (const it of enabled) {
    const ownerId = it.owner?.id || '';
    const group = it.group || '';
    // Empty group name: one card per ASIN (docs: empty → per ASIN).
    const key = group ? `${ownerId}::g:${group}` : `${ownerId}::asin:${it.asin.toUpperCase()}`;
    let b = buckets.get(key);
    if (!b) {
      b = { group, ownerId, ownerName: it.owner?.name || '', pairs: [] };
      buckets.set(key, b);
    }
    b.pairs.push(it);
  }

  // Same group name, different owners → already split; mention it once.
  const byName = new Map<string, Set<string>>();
  for (const b of buckets.values()) {
    if (!b.group) continue;
    const set = byName.get(b.group) || new Set();
    set.add(b.ownerId);
    byName.set(b.group, set);
  }
  for (const [name, owners] of byName) {
    if (owners.size > 1) notes.push(zh.errors.groupSplitByOwner(name));
  }

  const groups: GroupDraft[] = [];
  for (const b of buckets.values()) {
    const asins = unique(
      b.pairs.map((p) => p.asin.toUpperCase()),
      (x) => x
    );
    const kws = unique(
      b.pairs.map((p) => p.keyword),
      (x) => x.toLowerCase()
    );
    const actual = new Set(b.pairs.map((p) => pairKey(p.asin, p.keyword)));
    const rectangular = asins.every((a) => kws.every((k) => actual.has(pairKey(a, k)))) && actual.size === asins.length * kws.length;
    if (rectangular || asins.length <= 1) {
      groups.push({
        uid: newUid(),
        name: b.group,
        asinText: lines(asins),
        kwText: lines(kws),
        ownerId: b.ownerId,
      });
    } else {
      notes.push(
        b.group
          ? zh.errors.groupNotRect(b.group)
          : zh.errors.ungroupedByAsin
      );
      const perAsin = new Map<string, string[]>();
      for (const p of b.pairs) {
        const a = p.asin.toUpperCase();
        const list = perAsin.get(a) || [];
        list.push(p.keyword);
        perAsin.set(a, list);
      }
      for (const [asin, keywords] of perAsin) {
        groups.push({
          uid: newUid(),
          name: b.group,
          asinText: asin,
          kwText: lines(unique(keywords, (x) => x.toLowerCase())),
          ownerId: b.ownerId,
        });
      }
    }
  }
  return { groups, notes };
}

function unique<T>(xs: T[], key: (x: T) => string): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const x of xs) {
    const k = key(x);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(x);
  }
  return out;
}

function ownerEquals(item: KeySetItem, ownerId: string): boolean {
  const cur = item.owner?.id || '';
  return cur === (ownerId || '');
}

function groupName(item: KeySetItem): string {
  return item.group || '';
}

export function computeDiff(data: KeySetData, parsed: ParsedGroup[], settings: SettingsDraft): KeySetDiff {
  const byKey = new Map<string, KeySetItem[]>();
  for (const it of data.items) {
    const k = pairKey(it.asin, it.keyword);
    const list = byKey.get(k) || [];
    list.push(it);
    byKey.set(k, list);
  }
  const pick = (asin: string, keyword: string): KeySetItem | undefined => {
    const list = byKey.get(pairKey(asin, keyword));
    if (!list?.length) return undefined;
    return list.find((x) => x.enabled) || list[0];
  };

  const used = new Set<string>();
  const added: PairRef[] = [];
  const reenabled: PairRef[] = [];
  const regrouped: PairRef[] = [];
  const reowned: PairRef[] = [];
  const _add: AddPatch[] = [];
  const _set: SetPatch[] = [];
  let unchanged = 0;

  for (const g of parsed) {
    for (const asin of g.asins) {
      for (const keyword of g.keywords) {
        const key = pairKey(asin, keyword);
        used.add(key);
        const existing = pick(asin, keyword);
        const ref: PairRef = { asin, keyword, group: g.name, ownerId: g.ownerId };
        if (!existing) {
          added.push(ref);
          _add.push({ asin, keyword, group: g.name, ownerId: g.ownerId });
          continue;
        }
        const groupChanged = groupName(existing) !== (g.name || '');
        const ownerChanged = !ownerEquals(existing, g.ownerId);
        const wasOff = !existing.enabled;
        if (!wasOff && !groupChanged && !ownerChanged) {
          unchanged += 1;
          continue;
        }
        const patch: SetPatch = { recordId: existing.recordId, enabled: true };
        if (groupChanged) patch.group = g.name;
        if (ownerChanged) patch.ownerId = g.ownerId;
        _set.push(patch);
        if (wasOff) {
          reenabled.push({ ...ref, fromGroup: groupName(existing) });
        } else {
          if (groupChanged) {
            regrouped.push({ ...ref, fromGroup: groupName(existing) });
          }
          if (ownerChanged) {
            reowned.push({
              ...ref,
              fromOwner: existing.owner ? userLabel(existing.owner) : '',
            });
          }
        }
      }
    }
  }

  const disabled: PairRef[] = [];
  for (const it of data.items) {
    if (!it.enabled) continue;
    if (used.has(pairKey(it.asin, it.keyword))) continue;
    disabled.push({ asin: it.asin, keyword: it.keyword, group: groupName(it) });
    _set.push({ recordId: it.recordId, enabled: false });
  }

  return {
    added,
    reenabled,
    disabled,
    regrouped,
    reowned,
    settings: settingsDiff(data.settings, settings),
    unchanged,
    _add,
    _set,
  };
}

function settingsDiff(cur: WatchlistSettings, draft: SettingsDraft): SettingChange[] {
  const out: SettingChange[] = [];
  const push = (field: string, from: string, to: string, kind: SettingChange['kind']) => {
    if (from !== to) out.push({ field, from, to, kind });
  };
  push('top_n', String(cur.top_n), draft.top.trim(), 'crawl');
  const zipTo = draft.zipOn ? draft.zip.trim() : '';
  push('zip', cur.zip || '', zipTo, 'crawl');
  push('sponsored', cur.sponsored ? 'true' : 'false', draft.sponsored ? 'true' : 'false', 'crawl');
  const daysTo = formatDays(draft.schedDays);
  const daysFrom = formatDays(cur.schedule_days);
  const before = out.length;
  push('schedule_enabled', cur.schedule_enabled ? 'true' : 'false', draft.schedOn ? 'true' : 'false', 'schedule');
  push('schedule_days', daysFrom, daysTo, 'schedule');
  push('schedule_time', cur.schedule_time || '', draft.schedTime.trim(), 'schedule');
  push('schedule_tz', scheduleTzDisplayValue(cur.schedule_tz), scheduleTzDisplayValue(draft.schedTz), 'schedule');
  // schedule_note is derived display text — only include it when a structured schedule field actually changed.
  if (out.length > before) {
    const noteTo = scheduleNoteText({
      enabled: draft.schedOn,
      days: draft.schedDays,
      time: draft.schedTime.trim(),
      tz: draft.schedTz,
    });
    push('schedule_note', cur.schedule_note || '', noteTo, 'schedule');
  }
  return out;
}

export function hasChanges(d: KeySetDiff): boolean {
  return (
    d.added.length +
      d.reenabled.length +
      d.disabled.length +
      d.regrouped.length +
      d.reowned.length +
      d.settings.length >
    0
  );
}

export function formatSaveError(e: unknown): string {
  const msg = errMessage(e);
  const code = errCode(e);
  const isPerm =
    code === PERM_DENIED ||
    code === String(PERM_DENIED) ||
    /RecordPermissionDeniedError/i.test(msg) ||
    /Error code:\s*B4/i.test(msg) ||
    /\(Error code:B4\)/i.test(msg);
  if (isPerm) {
    return zh.errors.saveViewOnly;
  }
  return zh.errors.saveFailed(msg);
}

export async function checkWritePermission(bitable: BitableHost): Promise<{ ok: boolean }> {
  const { PermissionEntity, OperationType } = await import('@lark-opdev/block-bitable-api');
  const baseOk = await bitable.base.getPermission({
    entity: PermissionEntity.Base,
    type: OperationType.Editable,
  });
  if (baseOk === false) return { ok: false };
  if (WATCHLIST_TABLE_ID) {
    const tableEdit = await bitable.base.getPermission({
      entity: PermissionEntity.Table,
      param: { tableId: WATCHLIST_TABLE_ID },
      type: OperationType.Editable,
    });
    const tableAdd = await bitable.base.getPermission({
      entity: PermissionEntity.Table,
      param: { tableId: WATCHLIST_TABLE_ID },
      type: OperationType.Addable,
    });
    if (tableEdit === false || tableAdd === false) return { ok: false };
  }
  return { ok: true };
}

function recField(rec: IRecord, id: string): unknown {
  return rec.fields?.[id];
}

function itemFromRecord(rec: IRecord): KeySetItem | null {
  const asin = asString(recField(rec, I.asin));
  const keyword = asString(recField(rec, I.keyword));
  if (!asin && !keyword) return null;
  const enabledRaw = recField(rec, I.enabled);
  return {
    recordId: rec.recordId,
    watchlist_id: asString(recField(rec, I.watchlist_id)),
    asin,
    keyword,
    enabled: asBoolCell(enabledRaw, asString(enabledRaw)),
    group: asString(recField(rec, I.group)),
    owner: asUser(recField(rec, I.owner)),
  };
}

function settingsFromRecord(rec: IRecord | undefined): WatchlistSettings {
  if (!rec) {
    return {
      recordId: '',
      watchlist_id: DEFAULT_WATCHLIST_ID,
      name: '',
      marketplace: 'amazon.com',
      zip: '10001',
      top_n: DEFAULT_TOP_N,
      sponsored: false,
      schedule_note: '',
      schedule_enabled: false,
      schedule_days: [],
      schedule_time: '',
      schedule_tz: '美西时间',
    };
  }
  const days = parseDays(asString(recField(rec, S.schedule_days))).days;
  const enabledRaw = recField(rec, S.schedule_enabled);
  const sponsoredRaw = recField(rec, S.sponsored);
  return {
    recordId: rec.recordId,
    watchlist_id: asString(recField(rec, S.watchlist_id)) || DEFAULT_WATCHLIST_ID,
    name: asString(recField(rec, S.name)),
    marketplace: asString(recField(rec, S.marketplace)) || 'amazon.com',
    zip: asString(recField(rec, S.zip)),
    top_n: asNumber(recField(rec, S.top_n)) ?? DEFAULT_TOP_N,
    sponsored: asBoolCell(sponsoredRaw, asString(sponsoredRaw)),
    schedule_note: asString(recField(rec, S.schedule_note)),
    schedule_enabled: asBoolCell(enabledRaw, asString(enabledRaw)),
    schedule_days: days,
    schedule_time: asString(recField(rec, S.schedule_time)),
    schedule_tz: scheduleTzDisplayValue(asString(recField(rec, S.schedule_tz))),
  };
}

interface DemoWatchlistFile {
  settings: WatchlistSettings;
  items: KeySetItem[];
}

async function loadDemoWatchlist(): Promise<DemoWatchlistFile> {
  const { default: file } = await import('./demoWatchlist');
  return file as unknown as DemoWatchlistFile;
}

function demoData(error: string, file: DemoWatchlistFile): KeySetData {
  const items = (file.items || []).map((it) => ({
    ...it,
    owner: it.owner ?? null,
    enabled: it.enabled !== false,
    group: it.group || '',
  }));
  return {
    mode: 'unavailable',
    items,
    settings: file.settings,
    owners: knownOwners(items),
    error,
  };
}

export async function loadKeySet(): Promise<KeySetData> {
  const bitable = await tryBitable();
  if (!bitable || !WATCHLIST_TABLE_ID) {
    const file = await loadDemoWatchlist();
    return demoData(
      bitable
        ? zh.errors.unresolvedItems
        : zh.errors.hostUnavailable,
      file
    );
  }
  try {
    const recs = await listRecords(await tableById(bitable, WATCHLIST_TABLE_ID));
    const items = recs
      .map(itemFromRecord)
      .filter((x): x is KeySetItem => !!x)
      .filter((it) => !it.watchlist_id || isDefaultWatchlist(it.watchlist_id));

    let settings = settingsFromRecord(undefined);
    if (WATCHLIST_SETTINGS_TABLE_ID) {
      const wls = await listRecords(await tableById(bitable, WATCHLIST_SETTINGS_TABLE_ID));
      const hit = wls.find((r) => isDefaultWatchlist(asString(recField(r, S.watchlist_id)))) || wls[0];
      settings = settingsFromRecord(hit);
    }

    let owners = knownOwners(items);
    let memberSource: MemberSource | undefined;
    if (MEMBER_TABLE_ID) {
      try {
        const memRecs = await listRecords(await tableById(bitable, MEMBER_TABLE_ID));
        const members = membersFromRows(memRecs);
        owners = mergeOwnerOptions(members, owners);
        memberSource = { count: members.length };
      } catch (e) {
        memberSource = { count: 0, error: errMessage(e) };
      }
    }

    return { mode: 'bitable', items, settings, owners, memberSource };
  } catch (e) {
    const file = await loadDemoWatchlist();
    return demoData(zh.errors.readKeyset(errMessage(e)), file);
  }
}

function ownerCell(ownerId: string | undefined): IOpenCellValue {
  if (!ownerId) return null;
  return [{ id: ownerId }] as unknown as IOpenCellValue;
}

async function writeBatches(
  table: Awaited<ReturnType<typeof tableById>>,
  adds: Array<{ fields: Record<string, IOpenCellValue> }>,
  sets: Array<{ recordId: string; fields: Record<string, IOpenCellValue> }>
): Promise<void> {
  for (let i = 0; i < adds.length; i += BATCH) {
    await table.addRecords(adds.slice(i, i + BATCH));
  }
  for (let i = 0; i < sets.length; i += BATCH) {
    await table.setRecords(sets.slice(i, i + BATCH));
  }
}

export async function saveDiff(
  data: KeySetData,
  diff: KeySetDiff,
  settings: SettingsDraft
): Promise<{ added: number; updated: number; settings: boolean; ownerWarning?: string }> {
  if (data.mode !== 'bitable') throw new Error(zh.errors.demoCannotSave);
  const bitable = await tryBitable();
  if (!bitable || !WATCHLIST_TABLE_ID) throw new Error(zh.errors.baseUnavailableSave);
  const table = await tableById(bitable, WATCHLIST_TABLE_ID);
  const now = isoIct();
  const wl = data.settings.watchlist_id || DEFAULT_WATCHLIST_ID;

  const adds = diff._add.map((p) => ({
    fields: {
      [I.asin]: p.asin,
      [I.keyword]: p.keyword,
      [I.watchlist_id]: wl,
      [I.group]: p.group,
      [I.enabled]: true,
      [I.updated_at]: now,
      [I.source]: 'ui',
      [I.owner]: ownerCell(p.ownerId),
    } as Record<string, IOpenCellValue>,
  }));
  const sets = diff._set.map((u) => {
    const fields: Record<string, IOpenCellValue> = {
      [I.enabled]: u.enabled !== false,
      [I.updated_at]: now,
      [I.source]: 'ui',
    };
    if (u.group !== undefined) fields[I.group] = u.group;
    if (u.ownerId !== undefined) fields[I.owner] = ownerCell(u.ownerId);
    return { recordId: u.recordId, fields };
  });

  let ownerWarning: string | undefined;
  try {
    await writeBatches(table, adds, sets);
  } catch (e) {
    const msg = errMessage(e);
    if (/owner|User|person|1250|open_id/i.test(msg)) {
      const addsNoOwner = adds.map(({ fields }) => {
        const { [I.owner]: _o, ...rest } = fields;
        return { fields: rest };
      });
      const setsNoOwner = sets.map(({ recordId, fields }) => {
        const { [I.owner]: _o, ...rest } = fields;
        return { recordId, fields: rest };
      });
      await writeBatches(table, addsNoOwner, setsNoOwner);
      ownerWarning = zh.errors.ownerNotWritten;
    } else {
      throw e;
    }
  }

  let wroteSettings = false;
  if (diff.settings.length && WATCHLIST_SETTINGS_TABLE_ID) {
    const sched: Parameters<typeof scheduleNoteText>[0] = {
      enabled: settings.schedOn,
      days: settings.schedDays,
      time: settings.schedTime.trim(),
      tz: settings.schedTz,
    };
    const fields: Record<string, IOpenCellValue> = {
      [S.watchlist_id]: wl,
      [S.top_n]: Number(settings.top.trim()) || DEFAULT_TOP_N,
      [S.zip]: settings.zipOn ? settings.zip.trim() : '',
      [S.sponsored]: settings.sponsored,
      [S.schedule_enabled]: settings.schedOn,
      [S.schedule_days]: formatDays(settings.schedDays),
      [S.schedule_time]: settings.schedTime.trim(),
      [S.schedule_tz]: scheduleTzDisplayValue(settings.schedTz),
      [S.schedule_note]: scheduleNoteText(sched),
    };
    if (S.updated_at) fields[S.updated_at] = now;
    const settingsTable = await tableById(bitable, WATCHLIST_SETTINGS_TABLE_ID);
    if (data.settings.recordId) {
      await settingsTable.setRecord(data.settings.recordId, { fields });
    } else {
      await settingsTable.addRecord({ fields });
    }
    wroteSettings = true;
  }

  return { added: diff._add.length, updated: diff._set.length, settings: wroteSettings, ownerWarning };
}
