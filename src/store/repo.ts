// 데이터 저장소. 지금은 "체험 모드"(이 브라우저에만 저장).
// Supabase 연결 시 같은 모양(DB)을 클라우드에서 읽고 쓰는 구현으로 바꾼다.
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

const KEY = 'kd-dashboard:v1';
const empty = (): DB => ({
  version: 1, currentSiteId: null, sites: [], scopes: [], logs: [], materials: [], photos: [], workers: [], timesheets: [], cash: [], bills: [],
  workTypes: ['배관', '배선'], savedAt: null,
});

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

/** 변경은 모두 이 함수로: 새 객체를 만들어 화면이 다시 그려지게 한다. */
export function update(fn: (d: DB) => DB) {
  db = { ...fn(db), savedAt: new Date().toISOString() };
  persist();
  emit();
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
export const putPhoto = (id: string, b: Blob) => set(`photo:${id}`, b);
export const getPhoto = (id: string) => get<Blob>(`photo:${id}`);
export const deletePhoto = (id: string) => del(`photo:${id}`);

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
export const putTemplate = (siteId: string, kind: 'act' | 'invoice', b: Blob) => set(`tpl:${kind}:${siteId}`, b);
export const getTemplate = (siteId: string, kind: 'act' | 'invoice') => get<Blob>(`tpl:${kind}:${siteId}`);
