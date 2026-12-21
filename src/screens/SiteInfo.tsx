// ⑤ 현장 정보: 현장 등록, 고정 관리 인원, 휴무일, 견적 엑셀 가져오기, 작업범위별 계획 대비 실적, 백업.
import { useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import { toast, SaveBadge, Account } from '../App';
import { useCloud } from '../store/cloud';
import { parseQuote, quoteTemplate, type ImportResult } from '../domain/quoteImport';
import { fmtPct, scopeLabor } from '../domain/rules';
import { WORKER_LABEL, type Site } from '../domain/types';
import { currentSite, exportJson, importJson, newSite, uid, update, useDB } from '../store/repo';

type SiteForm = Pick<Site, 'name' | 'client' | 'contractor' | 'city' | 'startDate'>;

function SiteFormPanel({ initial, onSave, onCancel }: { initial: SiteForm; onSave: (f: SiteForm) => void; onCancel?: () => void }) {
  const [f, setF] = useState(initial);
  const [err, setErr] = useState<string | null>(null);
  const set = (k: keyof SiteForm) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!f.name.trim()) return setErr('현장명을 입력하세요');
    if (!f.startDate) return setErr('착공일을 입력하세요');
    onSave({ ...f, name: f.name.trim() });
  };
  return (
    <form className="panel" onSubmit={submit}>
      <div className="grid2">
        <label className="f">현장명 *<input value={f.name} onChange={set('name')} placeholder="예: 알마티 물류센터 CCTV" /></label>
        <label className="f">착공일 *<input type="date" value={f.startDate} onChange={set('startDate')} /></label>
        <label className="f">발주처<input value={f.client} onChange={set('client')} /></label>
        <label className="f">원청<input value={f.contractor} onChange={set('contractor')} /></label>
        <label className="f">도시<input value={f.city} onChange={set('city')} placeholder="예: 알마티" /></label>
      </div>
      {err && <p className="err">{err}</p>}
      <div className="row">
        <button className="btn primary">저장</button>
        {onCancel && <button type="button" className="btn" onClick={onCancel}>취소</button>}
      </div>
    </form>
  );
}

function QuoteImport({ site }: { site: Site }) {
  const db = useDB();
  const fileRef = useRef<HTMLInputElement>(null);
  const [res, setRes] = useState<ImportResult | null>(null);
  const [fileName, setFileName] = useState('');
  const hasData = db.materials.some((m) => m.siteId === site.id) || db.scopes.some((s) => s.siteId === site.id);

  const onFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setFileName(file.name);
    setRes(parseQuote(await file.arrayBuffer(), db.workTypes));
  };

  const apply = (mode: 'replace' | 'add') => {
    if (!res?.ok) return;
    const usedScopeIds = new Set(db.logs.filter((l) => l.siteId === site.id).flatMap((l) => l.lines.map((x) => x.scopeId)));
    update((d) => {
      const keepScopes = mode === 'add' ? d.scopes : d.scopes.filter((s) => s.siteId !== site.id || usedScopeIds.has(s.id));
      const keepMats = mode === 'add' ? d.materials : d.materials.filter((m) => m.siteId !== site.id || m.actualPrice != null);
      return {
        ...d,
        scopes: [...keepScopes, ...res.scopes.map((s) => ({ ...s, id: uid(), siteId: site.id }))],
        materials: [...keepMats, ...res.materials.map((m) => ({ ...m, id: uid(), siteId: site.id }))],
      };
    });
    toast(`가져오기 완료: 자재 ${res.materials.length}건, 작업범위 ${res.scopes.length}건`);
    setRes(null);
  };

  return (
    <section className="panel">
      <h2>견적 엑셀 가져오기</h2>
      <p className="sub">견적서는 지금처럼 엑셀로 쓰고, 자재 견적 단가와 작업범위별 계획 인원·일수만 이 양식에 붙여 넣어 가져옵니다. 한 칸이라도 틀리면 아무것도 저장하지 않습니다.</p>
      <div className="row">
        <button className="btn" onClick={() => XLSX.writeFile(quoteTemplate(), '견적_가져오기_양식.xlsx')}>양식 내려받기</button>
        <button className="btn primary" onClick={() => fileRef.current?.click()}>엑셀 파일 선택</button>
        <input ref={fileRef} type="file" accept=".xlsx,.xls" hidden onChange={onFile} />
      </div>
      {res && !res.ok && (
        <div className="note" role="alert">
          <b>{fileName}: 고칠 곳 {res.errors.length}개 (아무것도 저장하지 않았습니다)</b>
          <table className="tbl">
            <thead><tr><th>시트</th><th>행</th><th>열</th><th>내용</th></tr></thead>
            <tbody>
              {res.errors.slice(0, 50).map((e, i) => (
                <tr key={i}><td>{e.sheet}</td><td>{e.row || '-'}</td><td>{e.col}</td><td>{e.msg}</td></tr>
              ))}
            </tbody>
          </table>
          {res.errors.length > 50 && <p className="sub">외 {res.errors.length - 50}개</p>}
        </div>
      )}
      {res && res.ok && (
        <div className="note">
          <b>{fileName}: 자재 {res.materials.length}건, 작업범위 {res.scopes.length}건을 읽었습니다.</b>
          {hasData ? (
            <>
              <p className="sub">이 현장에 이미 가져온 데이터가 있습니다. 바꾸기를 고르면 구매가를 입력한 자재와 일보에 쓰인 작업범위는 남기고 나머지를 새 파일로 바꿉니다.</p>
              <div className="row">
                <button className="btn primary" onClick={() => apply('replace')}>바꾸기</button>
                <button className="btn" onClick={() => apply('add')}>추가하기</button>
                <button className="btn" onClick={() => setRes(null)}>취소</button>
              </div>
            </>
          ) : (
            <div className="row">
              <button className="btn primary" onClick={() => apply('add')}>저장</button>
              <button className="btn" onClick={() => setRes(null)}>취소</button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

function FixedStaff({ site }: { site: Site }) {
  const [role, setRole] = useState('');
  const save = (fixedStaff: Site['fixedStaff']) =>
    update((d) => ({ ...d, sites: d.sites.map((s) => (s.id === site.id ? { ...s, fixedStaff } : s)) }));
  return (
    <section className="panel">
      <h2>고정 관리 인원</h2>
      <p className="sub">새 일보에 이 인원이 미리 채워집니다. 0명이면 일보 텍스트에 나오지 않습니다.</p>
      <div className="staff-list">
        {site.fixedStaff.map((r, i) => (
          <div key={r.role} className="staff-row">
            <label htmlFor={`fs-${i}`}>{r.role}</label>
            <span className="num-unit">
              <input id={`fs-${i}`} type="number" min={0} value={r.count}
                onChange={(e) => save(site.fixedStaff.map((x, j) => (j === i ? { ...x, count: Math.max(0, Number(e.target.value) || 0) } : x)))} />명
            </span>
            <button className="btn sm" aria-label={`${r.role} 삭제`} onClick={() => save(site.fixedStaff.filter((_, j) => j !== i))}>삭제</button>
          </div>
        ))}
      </div>
      <form className="add-line" onSubmit={(e) => {
        e.preventDefault();
        const r = role.trim();
        if (!r || site.fixedStaff.some((x) => x.role === r)) return toast(r ? '이미 있는 역할입니다' : '역할 이름을 입력하세요');
        save([...site.fixedStaff, { role: r, count: 1 }]);
        setRole('');
      }}>
        <input value={role} onChange={(e) => setRole(e.target.value)} placeholder="역할 추가 (예: 안전관리자)" aria-label="추가할 역할" />
        <button className="btn">추가</button>
      </form>
    </section>
  );
}

function Holidays({ site }: { site: Site }) {
  const [day, setDay] = useState('');
  const save = (holidays: string[]) =>
    update((d) => ({ ...d, sites: d.sites.map((s) => (s.id === site.id ? { ...s, holidays } : s)) }));
  return (
    <section className="panel">
      <h2>휴무일</h2>
      <p className="sub">근무일은 월~토입니다. 공휴일 등 쉬는 날을 넣으면 그날은 일보 미작성 경고가 나오지 않습니다.</p>
      <div className="chips">
        {[...site.holidays].sort().map((h) => (
          <button key={h} className="chip" onClick={() => save(site.holidays.filter((x) => x !== h))} title="눌러서 삭제">{h} ✕</button>
        ))}
        {site.holidays.length === 0 && <span className="sub">등록된 휴무일 없음</span>}
      </div>
      <div className="add-line">
        <input type="date" value={day} onChange={(e) => setDay(e.target.value)} aria-label="휴무일 날짜" />
        <button className="btn" disabled={!day} onClick={() => { if (!site.holidays.includes(day)) save([...site.holidays, day]); setDay(''); }}>추가</button>
      </div>
    </section>
  );
}

function ScopeTable({ site }: { site: Site }) {
  const db = useDB();
  const rows = scopeLabor(db.scopes.filter((s) => s.siteId === site.id), db.logs.filter((l) => l.siteId === site.id));
  return (
    <section className="panel">
      <h2>작업범위별 계획 대비 실적 (인일)</h2>
      {rows.length === 0 ? (
        <p className="empty">작업범위가 없습니다. 견적 엑셀을 가져오세요.</p>
      ) : (
        <table className="tbl">
          <thead><tr><th>위치</th><th>공종</th><th>직종</th><th>계획 (인원×일수)</th><th>실적</th><th>차이</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.scope.id} className={r.over ? 'over' : ''}>
                <td>{r.scope.location}</td><td>{r.scope.workType}</td><td>{WORKER_LABEL[r.scope.worker]}</td>
                <td>{r.planned} ({r.scope.plannedPeople}×{r.scope.plannedDays})</td><td>{r.actual}</td>
                <td>{r.diff == null || r.actual === 0 ? '-' : fmtPct(r.diff)}{r.over ? ' 초과' : ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

function Backup() {
  const signedIn = !!useCloud().session;
  const fileRef = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<File | null>(null);
  const download = () => {
    const blob = new Blob([exportJson()], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `현장대시보드_백업_${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };
  const restore = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (f) setPending(f);
  };
  const confirmRestore = async () => {
    const f = pending;
    setPending(null);
    if (!f) return;
    try { importJson(await f.text()); toast('백업을 불러왔습니다'); } catch (err) { toast((err as Error).message || '불러오기 실패'); }
  };
  return (
    <section className="panel">
      <h2>{signedIn ? '백업' : '백업 (체험 모드)'}</h2>
      <p className="sub">{signedIn ? '데이터는 클라우드에 저장됩니다. 따로 보관하고 싶을 때 백업 파일을 내려받으세요. 사진은 백업 파일에 들어가지 않습니다.' : '지금은 이 브라우저에만 저장됩니다. 가끔 백업 파일을 내려받아 두세요. 사진은 백업 파일에 들어가지 않습니다.'}</p>
      <div className="row">
        <button className="btn" onClick={download}>백업 내려받기</button>
        <button className="btn" onClick={() => fileRef.current?.click()}>백업 불러오기</button>
        <input ref={fileRef} type="file" accept=".json,application/json" hidden onChange={restore} />
      </div>
      {pending && (
        <div className="note" role="alert">
          <b>지금 이 기기의 데이터를 "{pending.name}" 내용으로 바꿉니다. 계속할까요?</b>
          <div className="row">
            <button className="btn primary" onClick={confirmRestore}>바꾸기</button>
            <button className="btn" onClick={() => setPending(null)}>취소</button>
          </div>
        </div>
      )}
    </section>
  );
}

export function SiteInfo() {
  const db = useDB();
  const site = currentSite(db);
  const [editing, setEditing] = useState(false);

  if (!site) {
    return (
      <>
        <div className="top"><h1>{db.sites.length ? '새 현장 추가' : '현장 등록'}</h1><SaveBadge /></div>
        {db.sites.length > 0 && <p className="sub">등록하면 이 현장으로 바뀝니다. 다른 현장 데이터는 그대로 있고, 메뉴 위 현장 이름에서 언제든 바꿀 수 있습니다.</p>}
        <SiteFormPanel
          initial={{ name: '', client: '', contractor: '', city: '', startDate: new Date().toISOString().slice(0, 10) }}
          onCancel={db.sites.length ? () => { update((d) => ({ ...d, currentSiteId: d.sites[d.sites.length - 1].id })); location.hash = 'today'; } : undefined}
          onSave={(f) => {
            const s = newSite(f);
            update((d) => ({ ...d, sites: [...d.sites, s], currentSiteId: s.id }));
            toast('현장을 등록했습니다. 이제 견적 엑셀을 가져오세요');
          }}
        />
        <Backup />
      </>
    );
  }

  return (
    <>
      <div className="top"><h1>현장 정보</h1><SaveBadge /></div>
      {editing ? (
        <SiteFormPanel
          initial={site}
          onCancel={() => setEditing(false)}
          onSave={(f) => {
            update((d) => ({ ...d, sites: d.sites.map((s) => (s.id === site.id ? { ...s, ...f } : s)) }));
            setEditing(false);
          }}
        />
      ) : (
        <section className="panel">
          <div className="row">
            <div className="grow">
              <h2>{site.name}</h2>
              <p className="sub">{[site.client && `발주처 ${site.client}`, site.contractor && `원청 ${site.contractor}`, site.city, `착공 ${site.startDate}`].filter(Boolean).join(' · ')}</p>
            </div>
            <button className="btn" onClick={() => setEditing(true)}>수정</button>
          </div>
        </section>
      )}
      <QuoteImport site={site} />
      <ScopeTable site={site} />
      <div className="grid2">
        <FixedStaff site={site} />
        <Holidays site={site} />
      </div>
      <Backup />
      <Account className="m-only panel acct-m" />
    </>
  );
}
