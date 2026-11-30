/**
 * Org member list → owner picker options. Name + avatar only (no email search, by design).
 */
import { MEMBER_FIELDS } from '../config';
import { asImageUrl, asString, asUser } from '../utils/cellValue';

export interface OwnerOption {
  id: string;
  name: string;
  enName?: string;
  departments?: string;
  avatar?: string;
  /** Present on some member rows; never used for search. */
  email?: string;
  source: 'member' | 'owner';
}

function fold(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'd')
    .toLowerCase();
}

function asBool(v: unknown): boolean {
  if (typeof v === 'boolean') return v;
  if (typeof v === 'number') return v !== 0;
  const s = asString(v).toLowerCase();
  return s === 'true' || s === '1';
}

export function membersFromRows(
  rows: Array<{ fields: Record<string, unknown> }>
): OwnerOption[] {
  const F = MEMBER_FIELDS;
  const out: OwnerOption[] = [];
  for (const row of rows) {
    const fields = row.fields || {};
    if (!asBool(fields[F.active])) continue;
    const person = asUser(fields[F.person]);
    const openId = asString(fields[F.open_id]);
    const id = (person?.id || openId).trim();
    const name = (asString(fields[F.name]) || person?.name || id).trim();
    if (!id || !name) continue;
    const enName = asString(fields[F.en_name]) || undefined;
    const departments = asString(fields[F.departments]) || undefined;
    const avatar = asImageUrl(fields[F.avatar_url]) || undefined;
    out.push({
      id,
      name,
      enName: enName || undefined,
      departments: departments || undefined,
      avatar,
      source: 'member',
    });
  }
  out.sort((a, b) => a.name.localeCompare(b.name, 'vi'));
  return out;
}

/** Merge org members with owners already stored on watchlist items (source=owner for leftovers). */
export function mergeOwnerOptions(members: OwnerOption[], existing: Array<{ id: string; name: string }>): OwnerOption[] {
  const seen = new Set(members.map((m) => m.id));
  const extra: OwnerOption[] = [];
  for (const o of existing) {
    if (!o?.id || seen.has(o.id)) continue;
    seen.add(o.id);
    extra.push({ id: o.id, name: o.name || o.id, source: 'owner' });
  }
  return [...members, ...extra].sort((a, b) => a.name.localeCompare(b.name, 'vi'));
}

/** Diacritics-insensitive match over name / en name / department. Email is never searchable. */
export function filterOwners(options: OwnerOption[], query: string): OwnerOption[] {
  const q = fold(query).trim();
  if (!q) return options;
  return options.filter((o) => {
    const hay = fold([o.name, o.enName, o.departments].filter(Boolean).join(' '));
    return hay.includes(q);
  });
}

/** Initials for the avatar fallback: first + last word. */
export function initials(name: string | null | undefined): string {
  const parts = (name || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  const a = parts[0][0] || '';
  const b = parts[parts.length - 1][0] || '';
  return (a + b).toUpperCase();
}
