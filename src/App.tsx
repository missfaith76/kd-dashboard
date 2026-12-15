import { useEffect, useState } from 'react';
import { currentSite, getSaveError, useDB } from './store/repo';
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
  const err = getSaveError();
  const t = db.savedAt ? new Date(db.savedAt).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' }) : '-';
  if (err) return <span className="pill warn" role="status">⚠ {err}</span>;
  return (
    <span className="pill warn" role="status" title="Supabase 연결 전 체험 모드입니다. 데이터는 이 브라우저에만 저장됩니다.">
      ◐ 이 기기에만 저장됨 · {t}{online ? '' : ' · 오프라인'}
    </span>
  );
}

export default function App() {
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
      </nav>
      <main className="main">
        <SiteSwitcher className="m-only" />
        {!site && view !== 'site' ? (
          <div className="panel empty">
            <h1>현장을 먼저 등록하세요</h1>
            <p className="sub">현장을 등록하고 견적 엑셀을 가져오면 일보와 자재 화면을 쓸 수 있습니다.</p>
            <div className="row" style={{ justifyContent: 'center' }}>
              <a className="btn primary" href="#site">현장 등록하기</a>
              <button className="btn" onClick={() => { loadSample(); location.hash = 'today'; }}>예시 데이터로 둘러보기</button>
            </div>
          </div>
        ) : view === 'today' ? <Today /> : view === 'daily' ? <Daily /> : view === 'materials' ? <Materials /> : view === 'labor' ? <Labor /> : view === 'cash' ? <Cash /> : view === 'bills' ? <Bills /> : <SiteInfo />}
      </main>
      {msg && <div className="toast" role="status">{msg}</div>}
    </div>
  );
}
