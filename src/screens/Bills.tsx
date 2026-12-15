// ④ 기성: 회차별 기성 기록 + Р-1 완료작업확인서·청구서 엑셀 (등록한 양식 파일에 채움). 금액 정보라 소유자만.
import { useRef, useState } from 'react';
import { SaveBadge, toast } from '../App';
import { BILL_STATUS, billTotals, fillAct, fillInvoice, isLate, itemPrice, payDue, PAY_DAYS, VAT_RATE } from '../domain/billing';
import { INCOME_ACCOUNT, VAT_ACCOUNT } from '../domain/cash';
import { fmtKzt, kzNow } from '../domain/rules';
import type { Bill, BillItem, BillStatus, Site } from '../domain/types';
import { currentSite, getTemplate, putTemplate, uid, update, useDB } from '../store/repo';

const num = (v: string) => Number(v.replace(/[\s,]/g, '')) || 0;

function download(name: string, blob: Blob) {
  try {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  } catch {
    toast('이 화면에서는 파일 내려받기가 막혀 있습니다');
  }
}

export function Bills() {
  const db = useDB();
  const site = currentSite(db)!;
  const bills = db.bills.filter((b) => b.siteId === site.id).sort((a, b) => b.date.localeCompare(a.date) || b.number.localeCompare(a.number));
  const [selId, setSelId] = useState<string | null>(bills[0]?.id ?? null);
  const sel = bills.find((b) => b.id === selId) ?? null;
  const today = kzNow().date;
  const billed = bills.reduce((s, b) => s + billTotals(b).total, 0);
  const paid = bills.filter((b) => b.status === 'paid').reduce((s, b) => s + billTotals(b).total, 0);
  const late = bills.filter((b) => isLate(b, today));

  function addBill() {
    const prev = bills[0];
    const nextNo = prev ? String(Number(prev.number) + 1).padStart(prev.number.length, '0') : '00000000001';
    const b: Bill = {
      id: uid(), siteId: site.id, number: nextNo, date: today, contract: prev?.contract ?? '',
      items: prev ? prev.items.map((i) => ({ ...i })) : [{ name: '', unit: 'Усл', qty: 1, net: 0 }],
      vatRate: VAT_RATE, status: 'draft', submittedOn: null, paidOn: null, memo: '',
    };
    update((d) => ({ ...d, bills: [...d.bills, b] }));
    setSelId(b.id);
    toast(prev ? '지난 회차 내용을 복사해 새 기성을 만들었습니다. 금액만 고치세요' : '새 기성을 만들었습니다');
  }

  return (
    <>
      <header className="top">
        <div>
          <div className="sub">기성 · {site.name} · 부가세 {VAT_RATE}% 포함 금액</div>
          <h1>청구 누계 {fmtKzt(billed)} KZT</h1>
        </div>
        <SaveBadge />
      </header>
      {late.length > 0 && (
        <div className="cards" style={{ marginBottom: 12 }}>
          {late.map((b) => (
            <button key={b.id} className="card red" style={{ textAlign: 'left' }} onClick={() => setSelId(b.id)}>
              <b className="k">입금 지연</b>
              <div style={{ fontSize: 14 }}>№ {Number(b.number) || b.number} · 입금 예정 {payDue(b)} 지남 · {fmtKzt(billTotals(b).total)}</div>
            </button>
          ))}
        </div>
      )}
      <div className="labor-cards" style={{ marginTop: 0, marginBottom: 12 }}>
        <div className="card"><div className="sub">청구 누계</div><div className="big-num">{fmtKzt(billed)}</div></div>
        <div className="card"><div className="sub">입금 완료</div><div className="big-num">{fmtKzt(paid)}</div></div>
        <div className="card"><div className="sub">미입금</div><div className={`big-num ${billed - paid > 0 ? 'st-shipping' : ''}`}>{fmtKzt(billed - paid)}</div></div>
      </div>
      <div className="row" style={{ alignItems: 'flex-start' }}>
        <section className="panel tbl" style={{ flex: '2 1 360px', padding: 0, minWidth: 0 }}>
          <div className="row" style={{ padding: '12px 14px', alignItems: 'center' }}>
            <h2 style={{ margin: 0 }}>기성 회차</h2>
            <button className="btn primary" style={{ marginLeft: 'auto' }} onClick={addBill}>+ 새 기성</button>
          </div>
          {bills.length === 0 ? <p className="empty" style={{ padding: 20 }}>아직 기성이 없습니다. "+ 새 기성"을 누르세요.</p> : (
            <table>
              <thead><tr><th>번호</th><th>작성일</th><th className="n">금액</th><th>상태</th></tr></thead>
              <tbody>
                {bills.map((b) => (
                  <tr key={b.id} className={`${b.id === selId ? 'sel' : ''} ${isLate(b, today) ? 'over' : ''}`} onClick={() => setSelId(b.id)} style={{ cursor: 'pointer' }}>
                    <td>№ {Number(b.number) || b.number}</td><td>{b.date}</td><td className="n">{fmtKzt(billTotals(b).total)}</td>
                    <td className={b.status === 'paid' ? 'st-ok' : isLate(b, today) ? 'st-over' : ''}>{BILL_STATUS[b.status]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
        {sel ? <Editor key={sel.id} site={site} b={sel} /> : <aside className="panel" style={{ flex: '3 1 480px' }}><h2>기성을 고르세요</h2></aside>}
      </div>
      <Templates site={site} />
    </>
  );
}

function Editor({ site, b }: { site: Site; b: Bill }) {
  const db = useDB();
  const t = billTotals(b);
  const save = (patch: Partial<Bill>) => update((d) => ({ ...d, bills: d.bills.map((x) => (x.id === b.id ? { ...x, ...patch } : x)) }));
  const setItem = (i: number, patch: Partial<BillItem>) => save({ items: b.items.map((x, j) => (j === i ? { ...x, ...patch } : x)) });
  const today = kzNow().date;
  const [busy, setBusy] = useState(false);
  const [confirmDel, setConfirmDel] = useState(false);

  function setStatus(s: BillStatus) {
    const patch: Partial<Bill> = { status: s };
    if (s === 'submitted' && !b.submittedOn) patch.submittedOn = today;
    if (s === 'paid') patch.paidOn = b.paidOn ?? today;
    if (s !== 'paid') patch.paidOn = null;
    save(patch);
  }
  function toCash() {
    const vat = t.vat;
    const date = b.paidOn ?? today;
    update((d) => ({
      ...d,
      cash: [...d.cash,
        { id: uid(), siteId: site.id, date, account: INCOME_ACCOUNT, memo: `기성 입금 № ${Number(b.number) || b.number}`, income: t.total, expense: 0, note: '', order: Date.now() },
        { id: uid(), siteId: site.id, date, account: VAT_ACCOUNT, memo: `기성 부가세 № ${Number(b.number) || b.number}`, income: 0, expense: vat, note: '', order: Date.now() + 1 },
      ],
    }));
    toast('출납부에 기성 입금과 부가세를 적었습니다. 실제 입금액이 다르면 출납부에서 고치세요');
  }
  async function make(kind: 'act' | 'invoice') {
    if (b.items.some((i) => !i.name.trim() || i.net <= 0)) return toast('품목 이름과 단가를 모두 넣어 주세요');
    const tpl = await getTemplate(site.id, kind);
    if (!tpl) return toast(`아래 "양식 등록"에서 ${kind === 'act' ? 'Р-1 완료작업확인서' : '청구서'} 엑셀을 먼저 올려 주세요`);
    setBusy(true);
    try {
      const f = await (kind === 'act' ? fillAct : fillInvoice)(await tpl.arrayBuffer(), b);
      download(f.name, f.blob);
    } catch (e) {
      toast((e as Error).message || '엑셀을 만들지 못했습니다');
    } finally {
      setBusy(false);
    }
  }
  const tpl = site.billTemplates ?? {};
  const already = db.cash.some((c) => c.siteId === site.id && c.memo === `기성 입금 № ${Number(b.number) || b.number}`);

  return (
    <aside className="panel" style={{ flex: '3 1 480px', minWidth: 0 }} aria-label="기성 편집">
      <h2>기성 № {Number(b.number) || b.number}</h2>
      <div className="grid2">
        <label className="f">문서 번호 (Номер документа)<input defaultValue={b.number} onBlur={(e) => e.target.value.trim() && save({ number: e.target.value.trim() })} /></label>
        <label className="f">작성일 (Дата составления)<input type="date" value={b.date} onChange={(e) => e.target.value && save({ date: e.target.value })} /></label>
      </div>
      <label className="f">계약 (Договор)<input defaultValue={b.contract} placeholder="Договор № … от …г." onBlur={(e) => save({ contract: e.target.value.trim() })} /></label>
      <h3 style={{ margin: '14px 0 6px' }}>품목 (Наименование работ)</h3>
      <div className="bill-items">
        <div className="sub">이름</div><div className="sub">단위</div><div className="sub">수량</div><div className="sub">단가 (부가세 제외)</div><div className="sub">금액 (부가세 포함)</div><div />
        {b.items.map((it, i) => (
          <div key={i} style={{ display: 'contents' }}>
            <input defaultValue={it.name} aria-label="품목 이름" onBlur={(e) => setItem(i, { name: e.target.value.trim() })} />
            <input defaultValue={it.unit} aria-label="단위" onBlur={(e) => setItem(i, { unit: e.target.value.trim() })} />
            <input inputMode="decimal" defaultValue={it.qty} aria-label="수량" onBlur={(e) => setItem(i, { qty: num(e.target.value) })} />
            <input inputMode="numeric" defaultValue={it.net ? fmtKzt(it.net) : ''} key={`net-${it.net}`} aria-label="단가" onBlur={(e) => setItem(i, { net: num(e.target.value) })} />
            <div className="n" style={{ alignSelf: 'center' }}>{fmtKzt(it.qty * itemPrice(it.net, b.vatRate))}</div>
            <button className="btn sm" aria-label="품목 빼기" disabled={b.items.length === 1} onClick={() => save({ items: b.items.filter((_, j) => j !== i) })}>✕</button>
          </div>
        ))}
      </div>
      <button className="btn dashed" onClick={() => save({ items: [...b.items, { name: '', unit: 'Усл', qty: 1, net: 0 }] })}>+ 품목 추가</button>
      <div className="note" style={{ marginTop: 10 }}>
        합계 <b>{fmtKzt(t.total)} KZT</b> (부가세 {fmtKzt(t.vat)} 포함 · 공급가 {fmtKzt(t.net)})
      </div>

      <h3 style={{ margin: '14px 0 6px' }}>상태</h3>
      <div className="chips">
        {(Object.keys(BILL_STATUS) as BillStatus[]).map((s) => (
          <button key={s} className={`chip ${b.status === s ? 'on' : ''}`} aria-pressed={b.status === s} onClick={() => setStatus(s)}>{BILL_STATUS[s]}</button>
        ))}
      </div>
      <div className="grid2" style={{ marginTop: 8 }}>
        <label className="f">제출일<input type="date" value={b.submittedOn ?? ''} onChange={(e) => save({ submittedOn: e.target.value || null })} /></label>
        <label className="f">입금일<input type="date" value={b.paidOn ?? ''} onChange={(e) => save({ paidOn: e.target.value || null, status: e.target.value ? 'paid' : b.status === 'paid' ? 'approved' : b.status })} /></label>
      </div>
      {payDue(b) && b.status !== 'paid' && <p className={`sub ${isLate(b, today) ? 'st-over' : ''}`}>입금 예정일 {payDue(b)} (제출 후 {PAY_DAYS}일)</p>}
      {b.status === 'paid' && !already && <button className="btn" onClick={toCash}>출납부에 입금 기록하기 (경비 수입 + 부가세)</button>}

      <h3 style={{ margin: '14px 0 6px' }}>서류 내려받기</h3>
      <div className="row">
        <button className="btn primary" disabled={busy} onClick={() => make('act')}>Р-1 완료작업확인서 {tpl.act ? '' : '(양식 필요)'}</button>
        <button className="btn primary" disabled={busy} onClick={() => make('invoice')}>청구서 Счет на оплату {tpl.invoice ? '' : '(양식 필요)'}</button>
      </div>
      <p className="sub">등록한 양식 파일의 서식 그대로 번호·날짜·계약·품목·합계·금액(러시아어 글자)만 바꿔 넣습니다.</p>
      {confirmDel ? (
        <div className="note red" role="alert"><b>이 기성을 지울까요?</b>
          <div className="row"><button className="btn" onClick={() => update((d) => ({ ...d, bills: d.bills.filter((x) => x.id !== b.id) }))}>지우기</button><button className="btn" onClick={() => setConfirmDel(false)}>취소</button></div>
        </div>
      ) : <button className="btn" onClick={() => setConfirmDel(true)}>이 기성 지우기</button>}
    </aside>
  );
}

function Templates({ site }: { site: Site }) {
  const act = useRef<HTMLInputElement>(null);
  const inv = useRef<HTMLInputElement>(null);
  const tpl = site.billTemplates ?? {};
  async function onFile(kind: 'act' | 'invoice', e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    await putTemplate(site.id, kind, f);
    update((d) => ({ ...d, sites: d.sites.map((s) => (s.id === site.id ? { ...s, billTemplates: { ...s.billTemplates, [kind]: f.name } } : s)) }));
    toast('양식을 등록했습니다');
  }
  return (
    <section className="panel" style={{ marginTop: 16 }}>
      <h2>양식 등록 (현장마다 한 번)</h2>
      <p className="sub">지난달에 실제로 보낸 Р-1 완료작업확인서와 청구서 엑셀을 그대로 올려 두세요. 발주처·우리 회사·은행 정보와 서식은 이 파일에서 그대로 쓰고, 바뀌는 칸만 채웁니다.</p>
      <div className="grid2">
        <div><b>Р-1 완료작업확인서</b><div className="sub">{tpl.act ?? '등록 안 됨'}</div>
          <button className="btn" onClick={() => act.current?.click()}>{tpl.act ? '바꾸기' : '엑셀 올리기'}</button>
          <input ref={act} type="file" accept=".xlsx" hidden onChange={(e) => onFile('act', e)} /></div>
        <div><b>청구서 (Счет на оплату)</b><div className="sub">{tpl.invoice ?? '등록 안 됨'}</div>
          <button className="btn" onClick={() => inv.current?.click()}>{tpl.invoice ? '바꾸기' : '엑셀 올리기'}</button>
          <input ref={inv} type="file" accept=".xlsx" hidden onChange={(e) => onFile('invoice', e)} /></div>
      </div>
    </section>
  );
}
