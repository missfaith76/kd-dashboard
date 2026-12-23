// 데이터 저장소. 항상 이 기기(localStorage)에 먼저 저장한다.
// 로그인하면 cloud.ts 가 바뀐 기록을 Supabase 로 올리고, 다른 기기의 변경을 받아온다.
import { del, get, set } from 'idb-keyval';
import { useSyncExternalStore } from 'react';
import type { Bill, CashEntry, DailyLog, Material, PhotoMeta, Scope, Site, Timesheet, Worker } from '../domain/types';
import { DEFAULT_ROLES } from '../domain/types';

export interface DB {
  version: 1;
  currentSiteId: string | null;
  sites: Site[];
  scopes: Scope[];
  logs: DailyLog[];
  materials: Material[];
  photos: PhotoMeta[];
  workers: Worker[];
  timesheets: Timesheet[];
  cash: CashEntry[];
  bills: Bill[];
  workTypes: string[];
  savedAt: string | null;
}

export const TRIAL_KEY = 'kd-dashboard:v1';
let KEY = TRIAL_KEY;

/** 클라우드와 주고받는 기록 묶음 (모두 id 를 가진 배열) */
export const COLLECTIONS = ['sites', 'scopes', 'logs', 'materials', 'photos', 'workers', 'timesheets', 'cash', 'bills'] as const;
export type Collection = (typeof COLLECTIONS)[number];
type Rec = { id: string };

const empty = (): DB => ({
  version: 1, currentSiteId: null, sites: [], scopes: [], logs: [], materials: [], photos: [], workers: [], timesheets: [], cash: [], bills: [],
  workTypes: ['배관', '배선'], savedAt: null,
});

export const emptyDB = empty;

function load(): DB {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? { ...empty(), ...JSON.parse(raw) } : empty();
  } catch {
    return empty();
  }
}

let db: DB = load();
let saveError: string | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

function persist() {
  try {
    localStorage.setItem(KEY, JSON.stringify(db));
    saveError = null;
  } catch (e) {
    saveError = '저장 공간이 부족해 저장하지 못했습니다';
    console.error(e);
  }
}

/** 바뀐 기록 알림 (클라우드 동기화가 듣는다) */
export interface Change { kind: Collection | 'settings'; id: string; data: unknown; deleted: boolean; siteId?: string | null }
export const siteOf = (kind: string, r: { id: string; siteId?: string }) => (kind === 'sites' ? r.id : r.siteId ?? null);
let changeHook: ((c: Change[]) => void) | null = null;
export const setChangeHook = (h: typeof changeHook) => { changeHook = h; };

export function diff(a: DB, b: DB): Change[] {
  const out: Change[] = [];
  for (const k of COLLECTIONS) {
    const A = a[k] as Rec[], B = b[k] as Rec[];
    if (A === B) continue;
    const old = new Map(A.map((r) => [r.id, r]));
    const seen = new Set<string>();
    for (const r of B) {
      seen.add(r.id);
      if (old.get(r.id) !== r) out.push({ kind: k, id: r.id, data: r, deleted: false, siteId: siteOf(k, r as Rec & { siteId?: string }) });
    }
    for (const r of A) if (!seen.has(r.id)) out.push({ kind: k, id: r.id, data: null, deleted: true, siteId: siteOf(k, r as Rec & { siteId?: string }) });
  }
  if (a.workTypes !== b.workTypes) out.push({ kind: 'settings', id: 'workTypes', data: b.workTypes, deleted: false });
  return out;
}

/** 변경은 모두 이 함수로: 새 객체를 만들어 화면이 다시 그려지게 한다. */
export function update(fn: (d: DB) => DB) {
  const prev = db;
  db = { ...fn(db), savedAt: new Date().toISOString() };
  persist();
  emit();
  if (changeHook) {
    const ch = diff(prev, db);
    if (ch.length) changeHook(ch);
  }
}

/** 다른 기기에서 받은 기록을 반영 (다시 올리지 않음) */
export function applyRemote(rows: Change[]) {
  if (!rows.length) return;
  const next: DB = { ...db };
  const byKind = new Map<string, Change[]>();
  for (const r of rows) byKind.set(r.kind, [...(byKind.get(r.kind) ?? []), r]);
  for (const [kind, list] of byKind) {
    if (kind === 'settings') {
      for (const r of list) if (r.id === 'workTypes' && Array.isArray(r.data)) next.workTypes = r.data as string[];
      continue;
    }
    if (!(COLLECTIONS as readonly string[]).includes(kind)) continue;
    const k = kind as Collection;
    const map = new Map((next[k] as Rec[]).map((x) => [x.id, x]));
    for (const r of list) {
      if (r.deleted) map.delete(r.id);
      else map.set(r.id, r.data as Rec);
    }
    (next as unknown as Record<string, Rec[]>)[k] = [...map.values()];
  }
  if (next.currentSiteId && !next.sites.some((s) => s.id === next.currentSiteId)) next.currentSiteId = next.sites[0]?.id ?? null;
  db = next;
  persist();
  emit();
}

/** 볼 수 없게 된 현장의 기록을 이 기기에서 지운다 (다시 올리지 않음) */
export function pruneSites(keep: (siteId: string) => boolean) {
  const next: DB = { ...db };
  let changed = false;
  for (const k of COLLECTIONS) {
    const list = next[k] as (Rec & { siteId?: string })[];
    const kept = list.filter((r) => keep(siteOf(k, r) ?? ''));
    if (kept.length !== list.length) { (next as unknown as Record<string, Rec[]>)[k] = kept; changed = true; }
  }
  if (!changed) return;
  if (next.currentSiteId && !next.sites.some((s) => s.id === next.currentSiteId)) next.currentSiteId = next.sites[0]?.id ?? null;
  db = next;
  persist();
  emit();
}

/** 저장 위치 바꾸기: 체험 모드(TRIAL_KEY) 또는 로그인한 계정별 칸 */
export function switchStore(key: string) {
  if (key === KEY) return;
  KEY = key;
  db = load();
  emit();
}
export const storeKey = () => KEY;
export const getDB = () => db;
export function readStore(key: string): DB | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? { ...empty(), ...JSON.parse(raw) } : null;
  } catch {
    return null;
  }
}

export function useDB(): DB {
  return useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    () => db,
  );
}
export const getSaveError = () => saveError;

export const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2) + Date.now().toString(36));

export function currentSite(d: DB): Site | null {
  return d.sites.find((s) => s.id === d.currentSiteId) ?? null;
}

export function newSite(p: Pick<Site, 'name' | 'client' | 'contractor' | 'city' | 'startDate'>): Site {
  return { id: uid(), ...p, fixedStaff: DEFAULT_ROLES.map((role) => ({ role, count: 1 })), holidays: [] };
}

// ---------- 사진: 원본 대신 보고서용 크기(긴 변 1280px)로 줄여 IndexedDB에 ----------
export async function shrinkImage(file: File, max = 1280): Promise<Blob> {
  const bmp = await createImageBitmap(file);
  const r = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * r);
  c.height = Math.round(bmp.height * r);
  c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('이미지 변환 실패'))), 'image/jpeg', 0.8));
}
/** 파일(사진·양식)을 클라우드에 올리고 받는 연결 (cloud.ts 가 채움) */
export interface BlobHook { put(path: string, b: Blob): void; get(path: string): Promise<Blob | undefined>; del(path: string): void }
let blobHook: BlobHook | null = null;
export const setBlobHook = (h: BlobHook | null) => { blobHook = h; };

async function getBlob(localKey: string, path: string) {
  const b = await get<Blob>(localKey);
  if (b || !blobHook) return b;
  const r = await blobHook.get(path);
  if (r) await set(localKey, r);
  return r;
}

export const putPhoto = async (id: string, b: Blob) => { await set(`photo:${id}`, b); blobHook?.put(`photo/${id}.jpg`, b); };
export const getPhoto = (id: string) => getBlob(`photo:${id}`, `photo/${id}.jpg`);
export const deletePhoto = async (id: string) => { await del(`photo:${id}`); blobHook?.del(`photo/${id}.jpg`); };

/** 백업: 전체 데이터를 JSON으로 (사진 제외) */
export function exportJson(): string {
  return JSON.stringify(db, null, 2);
}
export function importJson(text: string) {
  const parsed = JSON.parse(text) as DB;
  if (parsed.version !== 1 || !Array.isArray(parsed.sites)) throw new Error('이 대시보드의 백업 파일이 아닙니다');
  update(() => ({ ...empty(), ...parsed }));
}

// 기성 양식 파일 (현장별, 사용자가 등록한 원본 엑셀)
export const putTemplate = async (siteId: string, kind: 'act' | 'invoice', b: Blob) => { await set(`tpl:${kind}:${siteId}`, b); blobHook?.put(`tpl/${siteId}/${kind}.xlsx`, b); };
export const getTemplate = (siteId: string, kind: 'act' | 'invoice') => getBlob(`tpl:${kind}:${siteId}`, `tpl/${siteId}/${kind}.xlsx`);
