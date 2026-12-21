// ⑧ 노무비 명세서 (ТАБЕЛЬ): 사용자 엑셀 샘플(2026-12, 코스타나이 기아 현장)을 본뜸.
// 출근 체크는 작업일보와 같은 기록을 쓴다. 금액은 소유자만 (로그인 연결 후 적용).
import { Fragment, useState } from 'react';
import * as XLSX from 'xlsx';
import { SaveBadge, toast } from '../App';
import { cashAdvances, daysInMonth, EMPTY_PAY, fmtKzt, isWeekend, kzNow, payLines, type PayLine } from '../domain/rules';
import { WORKER_LABEL, type PayRow, type Site, type Timesheet, type Worker, type WorkerKind } from '../domain/types';
import { setAttendance } from '../store/attendance';
import { currentSite, uid, update, useDB } from '../store/repo';
import { LaborSummary } from './LaborSummary';

type Tab = 'sheet' | 'roster' | 'summary';
const num = (v: string) => Number(v.replace(/[\s,]/g, '')) || 0;

export function Labor() {
  const db = useDB();
  const site = currentSite(db)!;
  const [month, setMonth] = useState(kzNow().date.slice(0, 7));
  const workers = db.workers.filter((w) => w.siteId === site.id);
  const [tab, setTab] = useState<Tab>(workers.length ? 'sheet' : 'roster');
  const sheet = db.timesheets.find((t) => t.id === `${site.id}:${month}`);
  const logs = db.logs.filter((l) => l.siteId === site.id);
  const lines = payLines(month, workers, logs, sheet, cashAdvances(month, workers, db.cash.filter((c) => c.siteId === site.id)));
  const base = sheet?.baseDays || daysInMonth(month);

  return (
    <>
      <header className="top">
        <div>
          <div className="sub">노무비 명세서 (ТАБЕЛЬ) · {site.name}</div>
          <h1>{month.replace('-', '년 ')}월 노무비 {fmtKzt(lines.reduce((s, l) => s + l.total, 0))} KZT</h1>
        </div>
        <div className="row" style={{ gap: 8, alignItems: 'center' }}>
          <input type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} aria-label="월 선택" />
          <SaveBadge />
        </div>
      </header>
      <div className="chips" role="tablist" style={{ marginBottom: 12 }}>
        {([['sheet', '명세서'], ['roster', `작업자 명단 ${workers.length}명`], ['summary', '인일 요약']] as [Tab, string][]).map(([t, l]) => (
          <button key={t} role="tab" aria-selected={tab === t} className={`chip ${tab === t ? 'on' : ''}`} onClick={() => setTab(t)}>{l}</button>
        ))}
      </div>
      {tab === 'sheet' && <Sheet site={site} month={month} base={base} sheet={sheet} lines={lines} onRoster={() => setTab('roster')} />}
      {tab === 'roster' && <Roster site={site} workers={workers} />}
      {tab === 'summary' && <LaborSummary month={month} />}
    </>
  );
}

function saveSheet(site: Site, month: string, fn: (t: Timesheet) => Timesheet) {
  update((d) => {
    const id = `${site.id}:${month}`;
    const cur = d.timesheets.find((t) => t.id === id) ?? { id, siteId: site.id, month, baseDays: daysInMonth(month), rows: {} };
    const next = fn(cur);
    return { ...d, timesheets: d.timesheets.some((t) => t.id === id) ? d.timesheets.map((t) => (t.id === id ? next : t)) : [...d.timesheets, next] };
  });
}
const setPay = (site: Site, month: string, wid: string, patch: Partial<PayRow>) =>
  saveSheet(site, month, (t) => ({ ...t, rows: { ...t.rows, [wid]: { ...EMPTY_PAY, ...t.rows[wid], ...patch } } }));

function Sheet({ site, month, base, sheet, lines, onRoster }: { site: Site; month: string; base: number; sheet?: Timesheet; lines: PayLine[]; onRoster: () => void }) {
  const n = daysInMonth(month);
  const dates = Array.from({ length: n }, (_, i) => i + 1);
  const ymd = (d: number) => `${month}-${String(d).padStart(2, '0')}`;
  const today = kzNow().date;
  const T = (f: (l: PayLine) => number) => lines.reduce((s, l) => s + f(l), 0);

  if (lines.length === 0) {
    return (
      <div className="panel empty">
        <h2>이 달 명세서에 나올 작업자가 없습니다</h2>
        <p className="sub">작업자 명단에 이름과 월급을 등록하면 명세서가 만들어집니다.</p>
        <button className="btn primary" onClick={onRoster}>작업자 명단 등록</button>
      </div>
    );
  }
  const cell = (l: PayLine, d: number, which: 'day' | 'night') => {
    const on = (which === 'day' ? l.day : l.night).has(d);
    const future = ymd(d) > today;
    return (
      <td key={d} className={`ts-c ${isWeekend(ymd(d)) ? 'we' : ''}`}>
        <button className={`ts-b ${on ? 'on' : ''}`} disabled={future} aria-pressed={on}
          aria-label={`${l.worker.name} ${d}일 ${which === 'day' ? '낮' : '야간'}`}
          onClick={() => setAttendance(site, ymd(d), l.worker.id, which, !on)}>{on ? '1' : ''}</button>
      </td>
    );
  };
  const money = (l: PayLine, k: 'overtime' | 'advance' | 'fixedPay', v: number) => (
    <input className="ts-in" inputMode="numeric" defaultValue={v ? fmtKzt(v) : ''} key={`${l.worker.id}-${k}-${v}`}
      aria-label={`${l.worker.name} ${k}`} onBlur={(e) => { const x = num(e.target.value); if (x !== v) setPay(site, month, l.worker.id, { [k]: x }); }} />
  );

  return (
    <>
      <div className="row" style={{ alignItems: 'center', gap: 10, marginBottom: 10 }}>
        <label className="inl" style={{ gap: 6 }}>기준일수
          <input type="number" min={1} max={31} value={base} style={{ width: 70 }}
            onChange={(e) => saveSheet(site, month, (t) => ({ ...t, baseDays: Math.max(1, Math.min(31, +e.target.value || n)) }))} />일
        </label>
        <span className="sub">칸을 누르면 출근(1)이 체크되고, 그날 작업일보에도 같이 반영됩니다. 노란 칸은 토·일입니다.</span>
        <button className="btn" style={{ marginLeft: 'auto' }} onClick={() => exportXlsx(site, month, base, lines)}>엑셀 내려받기</button>
      </div>
      <section className="panel tbl ts-wrap" style={{ padding: 0, minWidth: 0 }}>
        <table className="ts">
          <thead>
            <tr>
              <th rowSpan={2}>NO</th><th rowSpan={2} className="ts-name">이름 / ИМЯ</th><th rowSpan={2}></th>
              <th colSpan={n}>출력 사항 (дни месяца)</th>
              <th rowSpan={2}>출력</th><th rowSpan={2}>월급<br />(기준)</th><th rowSpan={2}>소계<br />(일할)</th><th rowSpan={2}>초과수당<br />(야간)</th>
              <th rowSpan={2}>고정<br />지급</th><th rowSpan={2}>노무비 총계<br />(СУММА)</th><th rowSpan={2}>통장급여<br />(аванс)</th><th rowSpan={2}>실수령</th><th rowSpan={2}>출근일</th>
            </tr>
            <tr>{dates.map((d) => <th key={d} className={`ts-d ${isWeekend(ymd(d)) ? 'we' : ''}`}>{d}</th>)}</tr>
          </thead>
          <tbody>
            {lines.map((l, i) => (
              <Fragment key={l.worker.id}>
                <tr key={`${l.worker.id}-d`} className="ts-day">
                  <td rowSpan={2}>{i + 1}</td>
                  <td rowSpan={2} className="ts-name"><b>{l.worker.name}</b>{l.worker.leftOn && <span className="st-over"> 퇴사</span>}<br /><small className="sub">{l.worker.nameRu}</small></td>
                  <td className="ts-k">낮</td>
                  {dates.map((d) => cell(l, d, 'day'))}
                  <td rowSpan={2} className="n">
                    <input className="ts-in sm" inputMode="decimal" key={`${l.worker.id}-days-${l.days}`} defaultValue={l.days}
                      title="체크한 날 수로 자동 계산. 고치면 이 숫자로 계산합니다" aria-label={`${l.worker.name} 출근일`}
                      onBlur={(e) => {
                        const v = e.target.value.trim();
                        const auto = l.day.size;
                        const x = v === '' ? null : Number(v);
                        setPay(site, month, l.worker.id, { daysOverride: x == null || !Number.isFinite(x) || x === auto ? null : x });
                      }} />
                    {sheet?.rows[l.worker.id]?.daysOverride != null && <div className="sub" style={{ fontSize: 11 }}>수정됨 (체크 {l.day.size})</div>}
                  </td>
                  <td rowSpan={2} className="n" style={{ color: 'var(--primary)', fontWeight: 700 }}>{fmtKzt(l.worker.monthlyWage)}</td>
                  <td rowSpan={2} className="n">{fmtKzt(l.subtotal)}</td>
                  <td rowSpan={2} className="n">{money(l, 'overtime', l.overtime)}</td>
                  <td rowSpan={2} className="n">{money(l, 'fixedPay', l.fixedPay)}</td>
                  <td rowSpan={2} className="n"><b>{fmtKzt(l.total)}</b></td>
                  <td rowSpan={2} className="n">{money(l, 'advance', l.advanceManual)}
                    {l.advanceCash > 0 && <div className="sub" style={{ fontSize: 11 }} title="출납부 현지인인건비 중 적요에 이름과 '가불'이 들어간 지출">+ 출납부 가불 {fmtKzt(l.advanceCash)}</div>}
                  </td>
                  <td rowSpan={2} className={`n ${l.net < 0 ? 'st-over' : ''}`}><b>{fmtKzt(l.net)}</b></td>
                  <td rowSpan={2} className="n st-over">{l.days}일/{base}일</td>
                </tr>
                <tr key={`${l.worker.id}-n`} className="ts-night">
                  <td className="ts-k">야간</td>
                  {dates.map((d) => cell(l, d, 'night'))}
                </tr>
              </Fragment>
            ))}
            <tr className="ts-sum">
              <td colSpan={3}>합계</td>
              {dates.map((d) => <td key={d} className={`ts-c ${isWeekend(ymd(d)) ? 'we' : ''}`}>{lines.filter((l) => l.day.has(d)).length || ''}</td>)}
              <td className="n">{T((l) => l.days)}</td><td /><td className="n">{fmtKzt(T((l) => l.subtotal))}</td>
              <td className="n">{fmtKzt(T((l) => l.overtime))}</td><td className="n">{fmtKzt(T((l) => l.fixedPay))}</td>
              <td className="n">{fmtKzt(T((l) => l.total))}</td><td className="n">{fmtKzt(T((l) => l.advance))}</td>
              <td className="n">{fmtKzt(T((l) => l.net))}</td><td />
            </tr>
          </tbody>
        </table>
      </section>
      <div className="labor-cards">
        <div className="card"><div className="sub">지급총액 (노무비 총계)</div><div className="big-num">{fmtKzt(T((l) => l.total))}</div></div>
        <div className="card"><div className="sub">통장급여 (аванс)</div><div className="big-num">{fmtKzt(T((l) => l.advance))}</div></div>
        <div className="card"><div className="sub">실수령 합계</div><div className="big-num">{fmtKzt(T((l) => l.net))}</div></div>
      </div>
      <p className="sub">소계(일할) = 월급 × 출근일 ÷ 기준일수. 실수령 = 노무비 총계 − 통장급여. 통장급여 = 직접 입력 + ⑨ 출납부에서 적요에 이름과 "가불"을 넣은 현지인인건비 지출. 금액 칸은 입력 후 다른 곳을 누르면 저장됩니다.</p>
    </>
  );
}

function Roster({ site, workers }: { site: Site; workers: Worker[] }) {
  const empty = { name: '', nameRu: '', kind: 'localSkilled' as WorkerKind, wage: '' };
  const [f, setF] = useState(empty);
  const save = (id: string, patch: Partial<Worker>) => update((d) => ({ ...d, workers: d.workers.map((w) => (w.id === id ? { ...w, ...patch } : w)) }));
  function add(e: React.FormEvent) {
    e.preventDefault();
    if (!f.name.trim()) return toast('이름을 입력하세요');
    const w: Worker = { id: uid(), siteId: site.id, name: f.name.trim(), nameRu: f.nameRu.trim(), kind: f.kind, monthlyWage: num(f.wage), leftOn: null };
    update((d) => ({ ...d, workers: [...d.workers, w] }));
    setF({ ...empty, kind: f.kind });
    toast(`${w.name}을(를) 명단에 추가했습니다`);
  }
  return (
    <>
      <form className="panel" onSubmit={add} aria-label="작업자 추가">
        <h2>작업자 추가</h2>
        <div className="roster-add">
          <label className="f">이름 *<input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="예: 벡슐탄" /></label>
          <label className="f">ИМЯ (러시아어)<input value={f.nameRu} onChange={(e) => setF({ ...f, nameRu: e.target.value })} placeholder="Бекжан" /></label>
          <label className="f">직종<select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as WorkerKind })}>
            {(Object.keys(WORKER_LABEL) as WorkerKind[]).map((k) => <option key={k} value={k}>{WORKER_LABEL[k]}</option>)}
          </select></label>
          <label className="f">월급 (KZT)<input inputMode="numeric" value={f.wage} onChange={(e) => setF({ ...f, wage: e.target.value })} placeholder="450,000" /></label>
          <button className="btn primary" style={{ alignSelf: 'end' }}>+ 추가</button>
        </div>
        <p className="sub">월급 0으로 두고 명세서의 "고정 지급" 칸에 금액을 넣으면 출근과 관계없이 주는 돈(예: 부가티 250,000)도 처리됩니다.</p>
      </form>
      <section className="panel tbl" style={{ padding: 0, minWidth: 0 }}>
        {workers.length === 0 ? <p className="empty" style={{ padding: 20 }}>등록된 작업자가 없습니다.</p> : (
          <table>
            <thead><tr><th>이름</th><th>ИМЯ</th><th>직종</th><th className="n">월급 (기준)</th><th>퇴사일</th></tr></thead>
            <tbody>
              {workers.map((w) => (
                <tr key={w.id} className={w.leftOn ? 'missing' : ''}>
                  <td><input defaultValue={w.name} aria-label="이름" onBlur={(e) => e.target.value.trim() && save(w.id, { name: e.target.value.trim() })} /></td>
                  <td><input defaultValue={w.nameRu} aria-label="ИМЯ" onBlur={(e) => save(w.id, { nameRu: e.target.value.trim() })} /></td>
                  <td><select value={w.kind} aria-label="직종" onChange={(e) => save(w.id, { kind: e.target.value as WorkerKind })}>
                    {(Object.keys(WORKER_LABEL) as WorkerKind[]).map((k) => <option key={k} value={k}>{WORKER_LABEL[k]}</option>)}
                  </select></td>
                  <td className="n"><input className="ts-in" inputMode="numeric" key={w.monthlyWage} defaultValue={fmtKzt(w.monthlyWage)} aria-label="월급" onBlur={(e) => save(w.id, { monthlyWage: num(e.target.value) })} /></td>
                  <td><input type="date" value={w.leftOn ?? ''} aria-label="퇴사일" onChange={(e) => save(w.id, { leftOn: e.target.value || null })} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
      <p className="sub">퇴사일을 넣으면 그 다음 달부터 명세서와 일보 체크 목록에서 빠집니다. 퇴사한 달 명세서에는 "퇴사"로 표시됩니다.</p>
    </>
  );
}

/** 사용자 샘플과 같은 배치의 엑셀 (색·테두리는 SheetJS 무료판 한계로 빠짐) */
function exportXlsx(site: Site, month: string, base: number, lines: PayLine[]) {
  const n = daysInMonth(month);
  const [y, m] = month.split('-');
  const dates = Array.from({ length: n }, (_, i) => i + 1);
  const head = ['NO', '이름', 'ИМЯ', '', ...dates, '출력', '월급(기준)', '소계(일할)', '초과수당(야간)', '고정지급', '노무비 총계(СУММА)', '통장급여(аванс)', '실수령', '출근일'];
  const aoa: (string | number)[][] = [
    [`현장명 : ${site.name}`, '', '', '', `${y}년${Number(m)}월 노무비 명세서 (ТАБЕЛЬ)`],
    [`기간 : 01.${m}.${y} ~ ${n}.${m}.${y}`, '', '', '', '', '', '', '', '', '', `기준일수 ${base}`],
    head,
  ];
  lines.forEach((l, i) => {
    aoa.push([i + 1, l.worker.name + (l.worker.leftOn ? ' (퇴사)' : ''), l.worker.nameRu, '낮', ...dates.map((d) => (l.day.has(d) ? 1 : '')),
      l.days, l.worker.monthlyWage, l.subtotal, l.overtime, l.fixedPay, l.total, l.advance, l.net, `${l.days}일/${base}일`]);
    aoa.push(['', '', '', '야간', ...dates.map((d) => (l.night.has(d) ? 1 : '')), l.night.size || '']);
  });
  const T = (f: (l: PayLine) => number) => lines.reduce((s, l) => s + f(l), 0);
  aoa.push(['합계', '', '', '', ...dates.map((d) => lines.filter((l) => l.day.has(d)).length || ''), T((l) => l.days), '', T((l) => l.subtotal), T((l) => l.overtime), T((l) => l.fixedPay), T((l) => l.total), T((l) => l.advance), T((l) => l.net)]);
  aoa.push([]);
  aoa.push(['', '', '', '', '지급총액', '', '', '', T((l) => l.total)]);
  aoa.push(['', '', '', '', '통장급여(аванс)', '', '', '', T((l) => l.advance)]);
  aoa.push(['', '', '', '', '실제지급총액', '', '', '', T((l) => l.net)]);
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!cols'] = [{ wch: 4 }, { wch: 12 }, { wch: 14 }, { wch: 5 }, ...dates.map(() => ({ wch: 3 })), { wch: 6 }, { wch: 11 }, { wch: 11 }, { wch: 11 }, { wch: 10 }, { wch: 13 }, { wch: 12 }, { wch: 11 }, { wch: 9 }];
  const merges: XLSX.Range[] = [];
  lines.forEach((_, i) => {
    const r = 3 + i * 2;
    for (const c of [0, 1, 2]) merges.push({ s: { r, c }, e: { r: r + 1, c } });
    for (let c = 4 + n + 1; c < head.length; c++) merges.push({ s: { r, c }, e: { r: r + 1, c } });
  });
  ws['!merges'] = merges;
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, `${Number(m)}월`);
  try {
    XLSX.writeFile(wb, `노무비명세서_${site.name.replace(/[^\p{L}\p{N}_-]+/gu, "_").replace(/^_+|_+$/g, "")}_${month}.xlsx`);
  } catch {
    toast('이 화면에서는 파일 내려받기가 막혀 있습니다');
  }
}

