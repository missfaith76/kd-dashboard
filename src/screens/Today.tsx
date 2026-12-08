import { SaveBadge } from '../App';
import { addDays, koDate, kzNow, priceState, scopeLabor, warnings, workerTotal } from '../domain/rules';
import { currentSite, useDB } from '../store/repo';

export function Today() {
  const db = useDB();
  const site = currentSite(db)!;
  const logs = db.logs.filter((l) => l.siteId === site.id);
  const scopes = db.scopes.filter((s) => s.siteId === site.id);
  const mats = db.materials.filter((m) => m.siteId === site.id);
  const { date } = kzNow();
  const ws = warnings(site, logs, mats, scopes);
  const todayLog = logs.find((l) => l.date === date);
  const last = [...logs].filter((l) => l.date < date && l.status !== 'draft').sort((a, b) => b.date.localeCompare(a.date))[0];
  const missingPrice = mats.filter((m) => priceState(m) === 'missing').length;
  const unsent = logs.filter((l) => l.status === 'done' && l.date >= addDays(date, -7)).length;

  const labor = scopeLabor(scopes, logs);
  const planned = labor.reduce((s, x) => s + x.planned, 0);
  const actual = labor.reduce((s, x) => s + x.actual, 0);
  const progress = planned ? labor.reduce((s, x) => s + Math.min(x.actual, x.planned), 0) / planned : 0;
  const href = { daily: '#daily', materials: '#materials', site: '#site' } as const;

  return (
    <>
      <header className="top">
        <div>
          <div className="sub">현재 현장 · {site.name}</div>
          <h1>{koDate(date)}</h1>
        </div>
        <SaveBadge />
      </header>

      {ws.length > 0 && (
        <section className="cards" aria-label="경고">
          {ws.map((w, i) => (
            <a key={i} href={href[w.target]} className={`card ${w.kind === 'shipping' ? 'orange' : 'red'}`}>
              <b className="k">{w.title}</b>
              <div style={{ fontSize: 14 }}>{w.detail}</div>
            </a>
          ))}
        </section>
      )}

      <div className="row">
        <section className="panel grow" aria-label="오늘 할 일">
          <h2>오늘 할 일</h2>
          {!todayLog || todayLog.status === 'draft' ? (
            <>
              <a className="btn primary big" href="#daily" style={{ textAlign: 'center' }}>{todayLog ? '작성 중인 일보 이어 쓰기' : '오늘 일보 작성하기'}</a>
              {last?.tomorrow.length ? <div className="note">어제 적은 명일 계획: {last.tomorrow.join(', ')}</div> : null}
            </>
          ) : (
            <div className="note">오늘 일보 작성 완료 · 작업자 {workerTotal(todayLog.workers)}명</div>
          )}
          <a className="btn" href="#materials" style={{ display: 'flex', justifyContent: 'space-between' }}>구매가 미입력 자재 <b>{missingPrice}품목</b></a>
          <a className="btn" href="#daily" style={{ display: 'flex', justifyContent: 'space-between' }}>전달 완료 표시 안 한 일보 (7일) <b>{unsent}건</b></a>
        </section>

        <section className="panel grow" aria-label="어제까지 진행">
          <h2>어제까지 진행</h2>
          <div className="grid2">
            <div className="stat">
              <div className="sub">진척 (인일 기준)</div>
              <div className="v">{Math.round(progress * 100)}%</div>
              <div className="bar"><i style={{ width: `${Math.min(progress, 1) * 100}%` }} /></div>
            </div>
            <div className="stat">
              <div className="sub">투입 인일 / 계획</div>
              <div className="v">{Math.round(actual)} <span style={{ fontSize: 15, color: actual > planned ? 'var(--red)' : 'var(--muted)' }}>/ {planned}</span></div>
              <div className="sub">작업범위 {scopes.length}개 합계</div>
            </div>
          </div>
          {last ? (
            <div>
              <div className="sub">최근 일보 · {koDate(last.date)} · 작업자 {workerTotal(last.workers)}명</div>
              <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>{last.lines.filter((l) => l.text).map((l, i) => <li key={i}>{l.text}</li>)}</ul>
            </div>
          ) : <div className="sub">아직 작성된 일보가 없습니다.</div>}
        </section>
      </div>
    </>
  );
}
