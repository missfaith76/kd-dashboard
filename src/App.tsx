import { useEffect, useState } from 'react';
import { currentSite, getSaveError, readStore, TRIAL_KEY, useDB } from './store/repo';
import { importTrialData, leaveTrial, signOut, syncNow, useCloud } from './store/cloud';
import { cloudConfigured } from './config';
import { Login, NewPassword, NoAccess } from './screens/Login';
import { Today } from './screens/Today';
import { Daily } from './screens/Daily';
import { Materials } from './screens/Materials';
import { SiteInfo } from './screens/SiteInfo';
import { Labor } from './screens/Labor';
import { Cash } from './screens/Cash';
import { Bills } from './screens/Bills';
import { SiteSwitcher } from './screens/SiteSwitcher';
import { loadSample } from './store/sample';

const VIEWS = [
  { id: 'today', label: '① 오늘' },
  { id: 'daily', label: '② 작업일보' },
  { id: 'materials', label: '③ 자재·단가' },
  { id: 'bills', label: '④ 기성' },
  { id: 'site', label: '⑤ 현장 정보' },
  { id: 'labor', label: '⑧ 노무비 명세서' },
  { id: 'cash', label: '⑨ 출납부' },
] as const;
export type View = (typeof VIEWS)[number]['id'];

function useHash(): View {
  const read = () => {
    const h = location.hash.slice(1);
    return (VIEWS.some((v) => v.id === h) ? h : 'today') as View;
  };
  const [v, setV] = useState<View>(read);
  useEffect(() => {
    const on = () => { setV(read()); window.scrollTo(0, 0); };
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return v;
}

function useOnline() {
  const [on, setOn] = useState(navigator.onLine);
  useEffect(() => {
    const u = () => setOn(navigator.onLine);
    window.addEventListener('online', u);
    window.addEventListener('offline', u);
    return () => { window.removeEventListener('online', u); window.removeEventListener('offline', u); };
  }, []);
  return on;
}

let toastTimer = 0;
export function toast(msg: string) {
  window.dispatchEvent(new CustomEvent('toast', { detail: msg }));
}

export function SaveBadge() {
  const db = useDB();
  const online = useOnline();
  const cloud = useCloud();
  const err = getSaveError();
  const t = db.savedAt ? new Date(db.savedAt).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' }) : '-';
  if (err) return <span className="pill warn" role="status">⚠ {err}</span>;
  if (cloud.session) {
    const hm = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' }) : '-');
    if (cloud.error) return <button className="pill err" role="status" onClick={() => void syncNow()} title={cloud.error}>⚠ 동기화 실패 · 다시 시도</button>;
    if (!online) return <span className="pill warn" role="status" title="인터넷이 연결되면 자동으로 올립니다">◐ 오프라인 · 이 기기에 저장됨{cloud.pending ? ` · 올릴 것 ${cloud.pending}건` : ''}</span>;
    if (cloud.pending || cloud.syncing) return <span className="pill warn" role="status">↻ 올리는 중{cloud.pending ? ` ${cloud.pending}건` : ''}</span>;
    return <button className="pill ok" role="status" onClick={() => void syncNow()} title="눌러서 지금 맞추기">✓ 클라우드 저장됨 · {hm(cloud.lastSync)}</button>;
  }
  return (
    <span className="pill warn" role="status" title="Supabase 연결 전 체험 모드입니다. 데이터는 이 브라우저에만 저장됩니다.">
      ◐ 이 기기에만 저장됨 · {t}{online ? '' : ' · 오프라인'}
    </span>
  );
}

export function Account({ className = '' }: { className?: string }) {
  const cloud = useCloud();
  if (!cloudConfigured()) return null;
  if (cloud.trial) return <div className={`acct ${className}`}><span>체험 모드</span><button onClick={leaveTrial}>로그인하러 가기</button></div>;
  if (!cloud.session) return null;
  const roleLabel = cloud.role === 'owner' ? '소유자' : cloud.role === 'editor' ? '입력 담당' : '보기 전용';
  return (
    <div className={`acct ${className}`}>
      <span>{cloud.session.user.email} · {roleLabel}</span>
      <button onClick={() => void signOut()}>로그아웃</button>
    </div>
  );
}

/** 로그인 직후, 클라우드가 비어 있고 이 기기에 체험 데이터가 있으면 옮길지 묻는다 */
function MigrateTrial() {
  const db = useDB();
  const cloud = useCloud();
  const [hidden, setHidden] = useState(() => localStorage.getItem('kd-dashboard:migrate-dismissed') === '1');
  if (hidden || !cloud.session || cloud.role !== 'owner' || db.sites.length || !cloud.lastSync) return null;
  const trial = readStore(TRIAL_KEY);
  const real = trial?.sites.filter((s) => !s.name.startsWith('[예시]')) ?? [];
  if (!trial || !real.length) return null;
  const close = () => { localStorage.setItem('kd-dashboard:migrate-dismissed', '1'); setHidden(true); };
  return (
    <div className="panel migrate">
      <b>이 기기의 체험 모드에 현장 {real.length}곳이 있습니다</b>
      <p className="sub">클라우드로 옮기면 다른 PC와 휴대폰에서도 보입니다. 예시 현장은 옮기지 않습니다.</p>
      <div className="row">
        <button className="btn primary" onClick={() => {
          const ids = new Set(real.map((s) => s.id));
          const keep = <T extends { siteId?: string; id: string }>(xs: T[]) => xs.filter((x) => (x.siteId ? ids.has(x.siteId) : true));
          importTrialData({ ...trial, sites: real, scopes: keep(trial.scopes), logs: keep(trial.logs), materials: keep(trial.materials), photos: keep(trial.photos), workers: keep(trial.workers), timesheets: keep(trial.timesheets), cash: keep(trial.cash), bills: keep(trial.bills) });
          close();
          toast('클라우드로 옮기는 중입니다');
        }}>클라우드로 옮기기</button>
        <button className="btn" onClick={close}>옮기지 않기</button>
      </div>
    </div>
  );
}

export default function App() {
  const cloud = useCloud();
  if (cloudConfigured()) {
    if (!cloud.ready) return <div className="login"><p className="sub">불러오는 중…</p></div>;
    if (cloud.recovery && cloud.session) return <NewPassword />;
    if (!cloud.session && !cloud.trial) return <Login />;
    if (cloud.session && !cloud.role) return <NoAccess email={cloud.session.user.email ?? ''} onOut={() => void signOut()} />;
  }
  return <Shell />;
}

function Shell() {
  const cloudTrial = useCloud().trial;
  const view = useHash();
  const db = useDB();
  const site = currentSite(db);
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => {
    const on = (e: Event) => {
      setMsg((e as CustomEvent<string>).detail);
      clearTimeout(toastTimer);
      toastTimer = window.setTimeout(() => setMsg(null), 2200);
    };
    window.addEventListener('toast', on);
    return () => window.removeEventListener('toast', on);
  }, []);

  return (
    <div className="app">
      <nav className="side" aria-label="메뉴">
        <div className="brand">현장 대시보드</div>
        <SiteSwitcher className="pc-only" />
        {VIEWS.map((v) => (
          <a key={v.id} href={`#${v.id}`} className={view === v.id ? 'on' : ''} aria-current={view === v.id ? 'page' : undefined}>{v.label}</a>
        ))}
        <span>보고서 (추가 구축)</span>
        <span>⑥ 분석 (추가 구축)</span>
        <span>⑦ 설정 (추가 구축)</span>
        <Account className="pc-only" />
      </nav>
      <main className="main">
        <SiteSwitcher className="m-only" />
        <MigrateTrial />
        {!site && view !== 'site' ? (
          <div className="panel empty">
            <h1>현장을 먼저 등록하세요</h1>
            <p className="sub">현장을 등록하고 견적 엑셀을 가져오면 일보와 자재 화면을 쓸 수 있습니다.</p>
            <div className="row" style={{ justifyContent: 'center' }}>
              <a className="btn primary" href="#site">현장 등록하기</a>
              {(!cloudConfigured() || cloudTrial) && <button className="btn" onClick={() => { loadSample(); location.hash = 'today'; }}>예시 데이터로 둘러보기</button>}
            </div>
          </div>
        ) : view === 'today' ? <Today /> : view === 'daily' ? <Daily /> : view === 'materials' ? <Materials /> : view === 'labor' ? <Labor /> : view === 'cash' ? <Cash /> : view === 'bills' ? <Bills /> : <SiteInfo />}
      </main>
      {msg && <div className="toast" role="status">{msg}</div>}
    </div>
  );
}
