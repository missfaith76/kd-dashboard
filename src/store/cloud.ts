// 클라우드 동기화: 이 기기에 먼저 저장 → 바뀐 기록만 Supabase 로 올리기 → 다른 기기 변경 받아오기.
// 같은 기록을 두 곳에서 고치면 나중에 저장한 쪽이 이긴다(서버 트리거가 updated_at 비교).
import { get as idbGet } from 'idb-keyval';
import { createClient, type Session, type SupabaseClient } from '@supabase/supabase-js';
import { useSyncExternalStore } from 'react';
import { SUPABASE_KEY, SUPABASE_URL, cloudConfigured } from '../config';
import { applyRemote, diff, emptyDB, getDB, pruneSites, setBlobHook, setChangeHook, switchStore, TRIAL_KEY, type Change } from './repo';

export type Role = 'owner' | 'manager' | 'staff';            // 전체 권한
export type SiteRole = 'owner' | 'manager' | 'editor' | 'viewer'; // 현장 권한 (owner = 소유자라서 전부)
export interface CloudState {
  ready: boolean;          // 로그인 상태 확인 끝
  session: Session | null;
  role: Role | null;       // null + session = 권한 없음(초대 전)
  sites: Record<string, 'manager' | 'editor' | 'viewer'>; // 내가 배정된 현장
  trial: boolean;          // 로그인 없이 체험 모드
  pending: number;         // 아직 못 올린 기록 수
  syncing: boolean;
  lastSync: string | null;
  error: string | null;
  recovery: boolean;       // 비밀번호 재설정 링크로 들어옴
}

let state: CloudState = { ready: !cloudConfigured(), session: null, role: null, sites: {}, trial: !cloudConfigured(), pending: 0, syncing: false, lastSync: null, error: null, recovery: false };
const listeners = new Set<() => void>();
const set = (p: Partial<CloudState>) => { state = { ...state, ...p }; listeners.forEach((l) => l()); };
export const useCloud = () => useSyncExternalStore((l) => (listeners.add(l), () => listeners.delete(l)), () => state);
export const getCloud = () => state;

export const sb: SupabaseClient | null = cloudConfigured() ? createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: true, autoRefreshToken: true } }) : null;

// ---------- 못 올린 기록(outbox): 기기에 저장해 두어 창을 닫아도 남는다 ----------
type Out = Record<string, { kind: string; id: string; site_id: string | null; data: unknown; deleted: boolean; updated_at: string }>;
const outKey = (uid: string) => `kd-dashboard:outbox:${uid}`;
const cursorKey = (uid: string) => `kd-dashboard:cursor:${uid}`;
let uid: string | null = null;
let outbox: Out = {};
const saveOut = () => { if (uid) localStorage.setItem(outKey(uid), JSON.stringify(outbox)); set({ pending: Object.keys(outbox).length }); };

export const MONEY_KINDS = new Set(['materials', 'workers', 'timesheets', 'cash', 'bills']);

/** 이 현장에서 내 권한 (서버 규칙과 같은 판단) */
export function siteRoleOf(st: Pick<CloudState, 'session' | 'role' | 'sites' | 'trial'>, siteId: string | null): SiteRole | null {
  if (!st.session) return 'owner'; // 체험 모드
  if (st.role === 'owner') return 'owner';
  if (!siteId) return null;
  return st.sites[siteId] ?? null;
}
export const canCreateSite = (st: CloudState) => !st.session || st.role === 'owner' || st.role === 'manager';
function canWrite(kind: string, siteId: string | null) {
  if (state.role === 'owner') return true;
  if (!state.role) return false;
  if (kind === 'settings') return state.role === 'manager' || Object.values(state.sites).some((r) => r !== 'viewer');
  const r = siteRoleOf(state, siteId);
  return r === 'manager' || (r === 'editor' && !MONEY_KINDS.has(kind));
}

function enqueue(all: Change[]) {
  // 법인장이 새로 만든 현장은 바로 그 현장의 manager
  if (state.role === 'manager') {
    const fresh = all.filter((c) => c.kind === 'sites' && !c.deleted && !state.sites[c.id]);
    if (fresh.length) set({ sites: { ...state.sites, ...Object.fromEntries(fresh.map((c) => [c.id, 'manager' as const])) } });
  }
  // 권한 밖의 기록은 서버가 거절하므로 올리지 않는다(올릴 목록에 걸려 남지 않게)
  const ch = all.filter((c) => canWrite(c.kind, c.siteId ?? null));
  if (!ch.length) return;
  const at = new Date().toISOString();
  for (const c of ch) outbox[`${c.kind}:${c.id}`] = { kind: c.kind, id: c.id, site_id: c.siteId ?? null, data: c.deleted ? null : c.data, deleted: c.deleted, updated_at: at };
  saveOut();
  schedule(1500);
}

// ---------- 파일 올리기: 실패하면 다음 동기화 때 다시 ----------
const blobKey = (u: string) => `kd-dashboard:blobs:${u}`;
let blobQueue: Record<string, 'put' | 'del'> = {};
const saveBlobs = () => { if (uid) localStorage.setItem(blobKey(uid), JSON.stringify(blobQueue)); };
const blobLocalKey = (path: string) => {
  const m = path.match(/^photo\/(.+)\.jpg$/);
  if (m) return `photo:${m[1]}`;
  const t = path.match(/^tpl\/(.+)\/(act|invoice)\.xlsx$/);
  return t ? `tpl:${t[2]}:${t[1]}` : null;
};
async function flushBlobs() {
  if (!sb) return;
  for (const [path, op] of Object.entries(blobQueue)) {
    if (op === 'del') {
      const { error } = await sb.storage.from('files').remove([path]);
      if (!error) delete blobQueue[path];
    } else {
      const lk = blobLocalKey(path);
      const b = lk ? await idbGet<Blob>(lk) : undefined;
      if (!b) { delete blobQueue[path]; continue; }
      const { error } = await sb.storage.from('files').upload(path, b, { upsert: true, contentType: b.type || undefined });
      if (!error) delete blobQueue[path];
    }
    saveBlobs();
  }
}

// ---------- 동기화 ----------
let timer = 0;
let running: Promise<void> | null = null;
function schedule(ms: number) {
  clearTimeout(timer);
  timer = window.setTimeout(() => { void syncNow(); }, ms);
}

export function syncNow(): Promise<void> {
  if (!sb || !uid || !state.role) return Promise.resolve();
  if (running) return running;
  running = (async () => {
    set({ syncing: true });
    try {
      // 1) 올리기
      // 현장 기록을 먼저 따로 올린다(새 현장의 권한이 생긴 뒤에 나머지가 들어가도록)
      const all = Object.entries(outbox);
      const siteItems = all.filter(([, r]) => r.kind === 'sites');
      const batches: (typeof all)[] = [];
      if (siteItems.length) batches.push(siteItems);
      const rest = all.filter(([, r]) => r.kind !== 'sites');
      for (let i = 0; i < rest.length; i += 200) batches.push(rest.slice(i, i + 200));
      for (const batch of batches) {
        const rows = batch.map(([, r]) => r);
        const { data, error } = await sb!.from('records').upsert(rows, { onConflict: 'kind,id' }).select('kind,id,data,deleted,updated_at');
        if (error) throw error;
        for (const [k, r] of batch) if (outbox[k] && outbox[k].updated_at === r.updated_at) delete outbox[k];
        saveOut();
        // 서버가 더 새 것을 가지고 있었으면 그것으로 맞춘다
        const lost = (data ?? []).filter((d) => d.updated_at && batch.some(([, r]) => r.kind === d.kind && r.id === d.id && new Date(d.updated_at).getTime() > new Date(r.updated_at).getTime()));
        applyRemote(lost.map((d) => ({ kind: d.kind, id: d.id, data: d.data, deleted: d.deleted })) as Change[]);
      }
      await flushBlobs();
      // 2) 받아오기 (늦게 끝난 저장을 놓치지 않게 1분 겹쳐서)
      const since = localStorage.getItem(cursorKey(uid!));
      const from = since ? new Date(new Date(since).getTime() - 60_000).toISOString() : '1970-01-01T00:00:00Z';
      let last = since;
      for (let page = 0; ; page++) {
        const { data, error } = await sb!.from('records').select('kind,id,data,deleted,server_at').gt('server_at', from).order('server_at').range(page * 1000, page * 1000 + 999);
        if (error) throw error;
        const rows = (data ?? []).filter((r) => !outbox[`${r.kind}:${r.id}`]);
        applyRemote(rows.map((r) => ({ kind: r.kind, id: r.id, data: r.data, deleted: r.deleted })) as Change[]);
        if (data?.length) last = data[data.length - 1].server_at;
        if (!data || data.length < 1000) break;
      }
      if (last) localStorage.setItem(cursorKey(uid!), last);
      set({ lastSync: new Date().toISOString(), error: null });
    } catch (e) {
      const msg = (e as { message?: string }).message ?? String(e);
      set({ error: navigator.onLine ? `동기화 실패: ${msg}` : null });
    } finally {
      set({ syncing: false });
      running = null;
    }
  })();
  return running;
}

// ---------- 내 권한 ----------
interface Access { role: Role | null; sites: CloudState['sites'] }
const accessKey = (u: string) => `kd-dashboard:access:${u}`;
async function loadAccess(): Promise<Access> {
  const saved: Access = JSON.parse(localStorage.getItem(accessKey(uid!)) ?? '{"role":null,"sites":{}}');
  try {
    await sb!.rpc('claim_owner');
    const { data, error } = await sb!.rpc('my_access');
    if (error) throw error;
    const a = data as Access;
    const now: Access = { role: a.role ?? null, sites: a.sites ?? {} };
    if (JSON.stringify(now) !== JSON.stringify(saved)) {
      localStorage.setItem(accessKey(uid!), JSON.stringify(now));
      localStorage.removeItem(cursorKey(uid!)); // 권한이 바뀌면 처음부터 다시 받기
      if (now.role !== 'owner') {
        const pendingSites = new Set(Object.values(outbox).filter((r) => r.kind === 'sites').map((r) => r.id));
        pruneSites((sid) => !!now.sites[sid] || pendingSites.has(sid));
      }
    }
    return now;
  } catch {
    return saved; // 오프라인: 마지막으로 확인한 권한
  }
}
/** 권한을 다시 확인 (설정 화면에서 바꾼 뒤, 또는 새 현장을 올린 뒤) */
export async function refreshAccess() {
  if (!sb || !uid) return;
  const a = await loadAccess();
  set({ role: a.role, sites: a.sites });
}

// ---------- 로그인 상태 ----------
async function onSession(session: Session | null) {
  if (!session) {
    uid = null;
    setChangeHook(null);
    setBlobHook(null);
    switchStore(state.trial ? TRIAL_KEY : 'kd-dashboard:signed-out');
    set({ session: null, role: null, sites: {}, ready: true, pending: 0 });
    return;
  }
  if (uid === session.user.id) { set({ session }); return; }
  uid = session.user.id;
  outbox = JSON.parse(localStorage.getItem(outKey(uid)) ?? '{}');
  blobQueue = JSON.parse(localStorage.getItem(blobKey(uid)) ?? '{}');
  switchStore(`kd-dashboard:cloud:${uid}`);
  const access = await loadAccess();
  setChangeHook(enqueue);
  setBlobHook({
    put: (p) => { blobQueue[p] = 'put'; saveBlobs(); schedule(1500); },
    del: (p) => { blobQueue[p] = 'del'; saveBlobs(); schedule(1500); },
    get: async (p) => { const { data } = await sb!.storage.from('files').download(p); return data ?? undefined; },
  });
  set({ session, role: access.role, sites: access.sites, ready: true, trial: false, pending: Object.keys(outbox).length });
  void syncNow();
}

export function initCloud() {
  if (!sb) { switchStore(TRIAL_KEY); return; }
  sb.auth.getSession().then(({ data }) => onSession(data.session));
  sb.auth.onAuthStateChange((e, session) => {
    if (e === 'PASSWORD_RECOVERY') set({ recovery: true });
    setTimeout(() => onSession(session), 0);
  });
  window.addEventListener('online', () => schedule(500));
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') schedule(500); });
  window.setInterval(() => { if (document.visibilityState === 'visible') void syncNow(); }, 30_000);
}

export function startTrial() {
  switchStore(TRIAL_KEY);
  set({ trial: true });
}
export function leaveTrial() {
  set({ trial: false });
  switchStore('kd-dashboard:signed-out');
}

export async function signIn(email: string, password: string) {
  const { error } = await sb!.auth.signInWithPassword({ email, password });
  if (error) throw new Error(error.message.includes('Invalid login') ? '이메일 또는 비밀번호가 맞지 않습니다' : error.message.includes('not confirmed') ? '메일함에서 가입 확인 링크를 먼저 눌러 주세요' : error.message);
}
export async function signUp(email: string, password: string) {
  const { data, error } = await sb!.auth.signUp({ email, password, options: { emailRedirectTo: location.origin + location.pathname } });
  if (error) throw new Error(error.message);
  return { needsConfirm: !data.session };
}
export async function resetPassword(email: string) {
  const { error } = await sb!.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname });
  if (error) throw new Error(error.message);
}
export async function setNewPassword(password: string) {
  const { error } = await sb!.auth.updateUser({ password });
  if (error) throw new Error(error.message);
  set({ recovery: false });
}
export async function signOut() {
  if (Object.keys(outbox).length) await syncNow();
  await sb!.auth.signOut();
}

/** 체험 모드에 있던 데이터를 내 클라우드 칸으로 옮긴다(전부 올리기). */
export function importTrialData(trial: ReturnType<typeof emptyDB>) {
  const ch = diff(emptyDB(), trial);
  applyRemote(ch); // 이 기기에 넣고
  enqueue(ch);     // 올릴 목록에 추가
  for (const ph of trial.photos) blobQueue[`photo/${ph.id}.jpg`] = 'put';
  for (const st of trial.sites) for (const k of ['act', 'invoice']) blobQueue[`tpl/${st.id}/${k}.xlsx`] = 'put';
  saveBlobs();
}
export const hasCloudData = () => getDB().sites.length > 0;
