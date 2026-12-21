// ⑨ 출납부: 금전 출납부 입력·월 집계·경비사용내역서·엑셀. 금액 정보라 소유자만 (로그인 연결 후 적용).
import { useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import { SaveBadge, toast } from '../App';
import {
  ACCOUNTS, ACCOUNT_NAMES, cashBookSheet, cashMonth, GENERAL, GROUPS, INCOME_ACCOUNT, monthOf, parseCashBook,
  sortEntries, usageMonth, usageSheet, type CashImport,
} from '../domain/cash';
import { fmtKzt, kzNow } from '../domain/rules';
import type { CashEntry, Site } from '../domain/types';
import { currentSite, uid, update, useDB } from '../store/repo';

type Tab = 'book' | 'accounts' | 'usage';
const num = (v: string) => Number(v.replace(/[\s,]/g, '')) || 0;
const koDay = (d: string) => `${Number(d.slice(5, 7))}월${d.slice(8, 10)}일`;

export function Cash() {
  const db = useDB();
  const site = currentSite(db)!;
  const [month, setMonth] = useState(kzNow().date.slice(0, 7));
  const [tab, setTab] = useState<Tab>('book');
  const all = db.cash.filter((e) => e.siteId === site.id);
  const cm = cashMonth(site, all, month);

  return (
    <>
      <header className="top">
        <div>
          <div className="sub">금전 출납부 · {site.name} · KZT</div>
          <h1>{month.replace('-', '년 ')}월 잔액 <span className={cm.closing < 0 ? 'st-over' : ''}>{fmtKzt(cm.closing)}</span></h1>
        </div>
        <div className="row" style={{ gap: 8, alignItems: 'center' }}>
          <input type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} aria-label="월 선택" />
          <SaveBadge />
        </div>
      </header>
      <div className="labor-cards" style={{ marginTop: 0, marginBottom: 12 }}>
        <div className="card"><div className="sub">전월 이월</div><div className="big-num">{fmtKzt(cm.opening)}</div></div>
        <div className="card"><div className="sub">수입</div><div className="big-num">{fmtKzt(cm.income)}</div></div>
        <div className="card"><div className="sub">지출</div><div className="big-num">{fmtKzt(cm.expense)}</div></div>
        <div className="card"><div className="sub">잔액 (차감)</div><div className={`big-num ${cm.closing < 0 ? 'st-over' : ''}`}>{fmtKzt(cm.closing)}</div></div>
      </div>
      <div className="row" style={{ alignItems: 'center', marginBottom: 12 }}>
        <div className="chips" role="tablist">
          {([['book', `출납부 ${cm.rows.length}건`], ['accounts', '계정별 집계'], ['usage', '경비사용내역서']] as [Tab, string][]).map(([t, l]) => (
            <button key={t} role="tab" aria-selected={tab === t} className={`chip ${tab === t ? 'on' : ''}`} onClick={() => setTab(t)}>{l}</button>
          ))}
        </div>
        <button className="btn" style={{ marginLeft: 'auto' }} onClick={() => exportBook(site, all, month)}>엑셀 내려받기</button>
      </div>
      {tab === 'book' && <Book site={site} month={month} cm={cm} />}
      {tab === 'accounts' && <Accounts cm={cm} />}
      {tab === 'usage' && <Usage site={site} all={all} month={month} />}
      <ImportBox site={site} hasData={all.length > 0} />
    </>
  );
}

function Book({ site, month, cm }: { site: Site; month: string; cm: ReturnType<typeof cashMonth> }) {
  const today = kzNow().date;
  const [f, setF] = useState({ date: monthOf(today) === month ? today : `${month}-01`, account: '식대비', memo: '', amount: '' });
  const [editId, setEditId] = useState<string | null>(null);
  const isIncome = f.account === INCOME_ACCOUNT;
  const memoRef = useRef<HTMLInputElement>(null);

  function add(e: React.FormEvent) {
    e.preventDefault();
    const amt = num(f.amount);
    if (!f.date.startsWith(month)) return toast(`${month.replace('-', '년 ')}월 날짜를 고르세요`);
    if (amt <= 0) return toast('금액을 0보다 크게 입력하세요');
    const entry: CashEntry = { id: uid(), siteId: site.id, date: f.date, account: f.account, memo: f.memo.trim(), income: isIncome ? amt : 0, expense: isIncome ? 0 : amt, note: '', order: Date.now() };
    update((d) => ({ ...d, cash: [...d.cash, entry] }));
    setF({ ...f, memo: '', amount: '' });
    memoRef.current?.focus();
  }
  const save = (id: string, patch: Partial<CashEntry>) => update((d) => ({ ...d, cash: d.cash.map((x) => (x.id === id ? { ...x, ...patch } : x)) }));
  const remove = (id: string) => { update((d) => ({ ...d, cash: d.cash.filter((x) => x.id !== id) })); setEditId(null); toast('지웠습니다'); };

  return (
    <>
      <form className="panel cash-add" onSubmit={add} aria-label="출납 입력">
        <label className="f">날짜<input type="date" value={f.date} min={`${month}-01`} max={`${month}-31`} onChange={(e) => setF({ ...f, date: e.target.value })} /></label>
        <label className="f">계정과목<select value={f.account} onChange={(e) => setF({ ...f, account: e.target.value })}>
          {ACCOUNTS.map(([a, d]) => <option key={a} value={a}>{a}{d ? ` · ${d}` : ''}</option>)}
        </select></label>
        <label className="f">적요<input ref={memoRef} value={f.memo} onChange={(e) => setF({ ...f, memo: e.target.value })} placeholder="예: 직원 식대, 아스케르 가불" /></label>
        <label className="f">{isIncome ? '수입' : '지출'} (KZT)<input inputMode="numeric" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} placeholder="0" /></label>
        <button className="btn primary">+ 추가</button>
      </form>
      <section className="panel tbl" style={{ padding: 0, minWidth: 0 }}>
        <table className="cash-tbl">
          <thead><tr><th>날짜</th><th>계정과목</th><th>적요</th><th className="n">수입</th><th className="n">지출</th><th className="n">차감</th><th /></tr></thead>
          <tbody>
            <tr className="sub"><td /><td colSpan={4}>전월 이월금액</td><td className="n">{fmtKzt(cm.opening)}</td><td /></tr>
            {cm.rows.map((e) => editId === e.id ? (
              <tr key={e.id} className="sel">
                <td><input type="date" defaultValue={e.date} min={`${month}-01`} max={`${month}-31`} onBlur={(x) => x.target.value && save(e.id, { date: x.target.value })} /></td>
                <td><select defaultValue={e.account} onChange={(x) => save(e.id, { account: x.target.value })}>{ACCOUNT_NAMES.map((a) => <option key={a}>{a}</option>)}{!ACCOUNT_NAMES.includes(e.account) && <option>{e.account}</option>}</select></td>
                <td><input defaultValue={e.memo} onBlur={(x) => save(e.id, { memo: x.target.value.trim() })} /></td>
                <td className="n"><input className="ts-in" defaultValue={e.income || ''} onBlur={(x) => save(e.id, { income: num(x.target.value) })} /></td>
                <td className="n"><input className="ts-in" defaultValue={e.expense || ''} onBlur={(x) => save(e.id, { expense: num(x.target.value) })} /></td>
                <td className="n">{fmtKzt(e.balance)}</td>
                <td style={{ whiteSpace: 'nowrap' }}><button className="btn sm" onClick={() => setEditId(null)}>완료</button> <button className="btn sm" onClick={() => remove(e.id)}>삭제</button></td>
              </tr>
            ) : (
              <tr key={e.id} onClick={() => setEditId(e.id)} style={{ cursor: 'pointer' }} title="눌러서 고치기">
                <td>{koDay(e.date)}</td><td>{e.account}</td><td style={{ whiteSpace: 'normal' }}>{e.memo}</td>
                <td className="n">{e.income ? fmtKzt(e.income) : ''}</td><td className="n">{e.expense ? fmtKzt(e.expense) : ''}</td>
                <td className={`n ${e.balance < 0 ? 'st-over' : ''}`}>{fmtKzt(e.balance)}</td><td />
              </tr>
            ))}
            <tr className="ts-sum"><td colSpan={3}>소 계</td><td className="n">{fmtKzt(cm.income)}</td><td className="n">{fmtKzt(cm.expense)}</td><td className="n">{fmtKzt(cm.closing)}</td><td /></tr>
          </tbody>
        </table>
      </section>
      <p className="sub">줄을 누르면 고치거나 지울 수 있습니다. 차감(잔액)은 전월 이월금액에서 수입을 더하고 지출을 뺀 누계입니다.</p>
    </>
  );
}

function Accounts({ cm }: { cm: ReturnType<typeof cashMonth> }) {
  return (
    <section className="panel tbl" style={{ padding: 0, minWidth: 0 }}>
      <table>
        <thead><tr><th>계정과목</th><th>내용</th><th className="n">지출금액</th><th className="n">비율</th></tr></thead>
        <tbody>
          {ACCOUNTS.filter(([a]) => a !== INCOME_ACCOUNT).map(([a, d]) => {
            const v = cm.byAccount.get(a)?.expense ?? 0;
            return (
              <tr key={a} className={v ? '' : 'missing'}>
                <td>{a}</td><td className="sub">{d}</td><td className="n">{v ? fmtKzt(v) : ''}</td>
                <td className="n">{v && cm.expense ? `${Math.round((v / cm.expense) * 1000) / 10}%` : ''}</td>
              </tr>
            );
          })}
          <tr><td>{INCOME_ACCOUNT}</td><td className="sub">현장경비외 (수입)</td><td className="n">{cm.income ? fmtKzt(cm.income) : ''}</td><td /></tr>
          <tr className="ts-sum"><td colSpan={2}>지출총금액</td><td className="n">{fmtKzt(cm.expense)}</td><td /></tr>
          <tr className="ts-sum"><td colSpan={2}>잔 액</td><td className="n">{fmtKzt(cm.closing)}</td><td /></tr>
        </tbody>
      </table>
    </section>
  );
}

function usageList(site: Site, all: CashEntry[], upTo: string, n = 12) {
  const months: string[] = [];
  const first = all.length ? [...all].sort(sortEntries)[0].date.slice(0, 7) : upTo;
  let m = upTo;
  for (let i = 0; i < n && m >= first; i++) {
    months.push(m);
    const [y, mm] = m.split('-').map(Number);
    m = mm === 1 ? `${y - 1}-12` : `${y}-${String(mm - 1).padStart(2, '0')}`;
  }
  return months.map((x) => usageMonth(cashMonth(site, all, x)));
}

function Usage({ site, all, month }: { site: Site; all: CashEntry[]; month: string }) {
  const list = usageList(site, all, month, 18);
  const sum = (f: (u: (typeof list)[number]) => number) => list.reduce((s, u) => s + f(u), 0);
  const rows: [string, (u: (typeof list)[number]) => number, boolean?][] = [
    ['입금', (u) => u.deposit], ['부가세', (u) => u.vat], ['입금 − 부가세', (u) => u.net, true], ['지출소계', (u) => u.spent, true],
    ...GROUPS.map((g, i) => [g.label, (u: (typeof list)[number]) => u.groups[i].value] as [string, (u: (typeof list)[number]) => number]),
    [GENERAL, (u) => u.general], ['잔액', (u) => u.balance, true],
  ];
  return (
    <>
      <section className="panel tbl" style={{ padding: 0, minWidth: 0 }}>
        <table className="cash-tbl">
          <thead><tr><th /><th className="n">소 계</th>{list.map((u) => <th key={u.month} className="n">{u.month.replace('-', '.')}월</th>)}</tr></thead>
          <tbody>
            {rows.map(([label, f, strong]) => (
              <tr key={label} className={strong ? 'ts-sum' : ''}>
                <td>{label}</td><td className="n">{fmtKzt(sum(f))}</td>
                {list.map((u) => <td key={u.month} className={`n ${f(u) < 0 ? 'st-over' : ''}`}>{f(u) ? fmtKzt(f(u)) : '-'}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <p className="sub">월별 잔액 = (입금 − 부가세) − 지출소계. 부가세는 계정과목 "{ACCOUNTS.find((a) => a[0].startsWith('부가세'))?.[0]}"로 적은 지출입니다. 최근 18개월까지 보여줍니다.</p>
    </>
  );
}

function ImportBox({ site, hasData }: { site: Site; hasData: boolean }) {
  const ref = useRef<HTMLInputElement>(null);
  const [res, setRes] = useState<CashImport | null>(null);
  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const r = parseCashBook(await file.arrayBuffer());
      if (!r.months.length) return toast('"출납부"로 시작하는 시트를 찾지 못했습니다');
      setRes(r);
    } catch {
      toast('엑셀 파일을 읽을 수 없습니다');
    }
  }
  function apply() {
    if (!res) return;
    const months = new Set(res.months.map((m) => m.month));
    update((d) => ({
      ...d,
      // 같은 달은 가져온 내용으로 바꾼다 (다른 달은 그대로)
      cash: [
        ...d.cash.filter((x) => x.siteId !== site.id || !months.has(monthOf(x.date))),
        ...res.months.flatMap((m) => m.entries.map((x) => ({ ...x, id: uid(), siteId: site.id }))),
      ],
      sites: d.sites.map((s) => s.id !== site.id ? s : {
        ...s, cashOpenings: { ...s.cashOpenings, ...Object.fromEntries(res.months.filter((m) => m.opening != null).map((m) => [m.month, m.opening!])) },
      }),
    }));
    toast(`출납부 ${res.months.length}개월, ${res.months.reduce((s, m) => s + m.entries.length, 0)}건을 가져왔습니다`);
    setRes(null);
  }
  return (
    <section className="panel" style={{ marginTop: 16 }}>
      <h2>기존 출납부 엑셀 가져오기</h2>
      <p className="sub">지금 쓰시는 출납보고서 파일을 그대로 올리면 "출납부(…월)" 시트들을 읽어 옵니다. 이월금액도 엑셀에 적힌 값 그대로 가져옵니다.</p>
      <div className="row"><button className="btn" onClick={() => ref.current?.click()}>엑셀 파일 선택</button></div>
      <input ref={ref} type="file" accept=".xlsx,.xls,.xlsb" hidden onChange={onFile} />
      {res && (
        <div className="note" role="alert">
          <b>{res.months.length}개월 · {res.months.reduce((s, m) => s + m.entries.length, 0)}건을 읽었습니다</b>
          <div className="sub">{res.months.map((m) => `${m.month.replace('-', '.')} (${m.entries.length}건)`).join(', ')}</div>
          {res.skipped.length > 0 && <div className="sub">건너뛴 시트: {res.skipped.join(' / ')}</div>}
          {hasData && <div className="sub">같은 달에 이미 적은 내용은 가져온 내용으로 바뀝니다. 다른 달은 그대로 둡니다.</div>}
          <div className="row"><button className="btn primary" onClick={apply}>가져오기</button><button className="btn" onClick={() => setRes(null)}>취소</button></div>
        </div>
      )}
    </section>
  );
}

function exportBook(site: Site, all: CashEntry[], month: string) {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, usageSheet(usageList(site, all, month, 18)), '경비사용내역서');
  XLSX.utils.book_append_sheet(wb, cashBookSheet(site, cashMonth(site, all, month)), `출납부(${month.slice(0, 4)}년${Number(month.slice(5))}월)`);
  try {
    XLSX.writeFile(wb, `출납보고서_${site.name.replace(/[^\p{L}\p{N}_-]+/gu, '_').replace(/^_+|_+$/g, "")}_${month}.xlsx`);
  } catch {
    toast('이 화면에서는 파일 내려받기가 막혀 있습니다');
  }
}
