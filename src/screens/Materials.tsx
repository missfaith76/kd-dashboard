import { useState } from 'react';
import { SaveBadge, toast } from '../App';
import { averagePriceGap, fmtKzt, fmtPct, kzNow, priceDiff, priceState, shippingMissing, type PriceState } from '../domain/rules';
import type { Material } from '../domain/types';
import { currentSite, putPhoto, shrinkImage, uid, update, useDB } from '../store/repo';

type Filter = 'all' | PriceState | 'korea';
const LABEL: Record<PriceState, string> = { missing: '◻ 미입력', ok: '● 정상', over: '▲ 초과', shipping: '! 운송비', extra: '+ 견적 외' };

export function Materials() {
  const db = useDB();
  const site = currentSite(db)!;
  const all = db.materials.filter((m) => m.siteId === site.id);
  const [filter, setFilter] = useState<Filter>('all');
  const [q, setQ] = useState('');
  const [selId, setSelId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const pick = (id: string) => { setAdding(false); setSelId(id); };
  const extraCost = all.filter((m) => m.quotedPrice <= 0 && m.actualPrice != null).reduce((s, m) => s + m.actualPrice! * m.qty, 0);

  const count = (f: Filter) => all.filter((m) => match(m, f)).length;
  const rows = all
    .filter((m) => match(m, filter))
    .filter((m) => !q || `${m.name} ${m.spec}`.toLowerCase().includes(q.toLowerCase()));
  const gap = averagePriceGap(all);
  const sel = all.find((m) => m.id === selId) ?? null;

  const headline = gap == null ? '구매가를 입력하면 견적 대비 오차가 계산됩니다'
    : `실구매가가 견적보다 평균 ${fmtPct(gap).replace('+', '')} ${gap >= 0 ? '비쌉니다' : '쌉니다'}`;

  return (
    <>
      <header className="top">
        <div>
          <div className="sub">자재·단가 · 견적 단가 대비 실구매가 (KZT, 구매 금액 가중 평균)</div>
          <h1>{headline}</h1>
        </div>
        <SaveBadge />
      </header>
      {all.length === 0 ? (
        <div className="panel empty">
          <h2>자재가 없습니다</h2>
          <p className="sub">현장 정보에서 견적 엑셀을 가져오면 자재 목록과 견적 단가가 채워집니다. 한두 개라면 직접 추가해도 됩니다.</p>
          {adding ? <AddMaterial siteId={site.id} onDone={(id) => { setAdding(false); if (id) setSelId(id); }} /> : (
            <div className="row" style={{ justifyContent: 'center' }}>
              <a className="btn primary" href="#site">견적 가져오기</a>
              <button className="btn" onClick={() => setAdding(true)}>+ 자재 직접 추가</button>
            </div>
          )}
        </div>
      ) : (
        <>
          <div className="row" style={{ gap: 8, alignItems: 'center' }}>
            <div className="chips" role="group" aria-label="필터">
              {(['all', 'missing', 'over', 'shipping', 'korea', 'extra'] as Filter[]).map((f) => (
                <button key={f} className={`chip ${filter === f ? 'on' : ''}`} aria-pressed={filter === f} onClick={() => setFilter(f)}>
                  {{ all: '전체', missing: '구매가 미입력', over: '5% 초과', shipping: '운송비 누락', korea: '한국 조달', ok: '정상', extra: '견적 외' }[f]} {count(f)}
                </button>
              ))}
            </div>
            <input type="search" aria-label="자재 검색" placeholder="자재명·규격 검색" value={q} onChange={(e) => setQ(e.target.value)} style={{ marginLeft: 'auto' }} />
            <button className="btn primary" onClick={() => { setSelId(null); setAdding(true); }}>+ 자재 직접 추가</button>
          </div>
          <div className="row">
            <section className="panel tbl" style={{ flex: '3 1 520px', padding: 0, minWidth: 0 }} aria-label="자재 목록">
              <table>
                <thead><tr><th>상태</th><th>자재명 · 규격</th><th className="n">수량</th><th className="n">견적 단가</th><th className="n">실구매 단가</th><th className="n">차이</th><th>구매처</th></tr></thead>
                <tbody>
                  {rows.map((m) => {
                    const st = priceState(m);
                    const d = priceDiff(m);
                    return (
                      <tr key={m.id} className={`${st} ${m.id === selId ? 'sel' : ''}`} onClick={() => pick(m.id)} style={{ cursor: 'pointer' }}>
                        <td><button className={`st-${st}`} style={{ border: 0, background: 'none', padding: 0 }} onClick={() => pick(m.id)} aria-label={`${m.name} 선택`}>{LABEL[st]}</button></td>
                        <td>{m.name} {m.spec && <span className="sub">{m.spec}</span>}</td>
                        <td className="n">{m.qty.toLocaleString('ko-KR')} {m.unit}</td>
                        <td className="n">{m.quotedPrice > 0 ? fmtKzt(m.quotedPrice) : <span className="sub">견적 없음</span>}</td>
                        <td className="n">{m.actualPrice == null ? '—' : fmtKzt(m.actualPrice)}</td>
                        <td className={`n ${st === 'over' ? 'st-over' : ''}`}>{d == null ? '—' : fmtPct(d)}</td>
                        <td style={{ whiteSpace: 'normal' }}>{m.source === 'korea' ? <>한국<br /><small className="sub">운송비 {m.shippingInQuote ? '포함' : '미포함'}</small></> : '현지'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </section>
            {adding ? <AddMaterial siteId={site.id} onDone={(id) => { setAdding(false); if (id) setSelId(id); }} /> : sel ? <Editor key={sel.id} m={sel} siteId={site.id} onDeleted={() => setSelId(null)} /> : (
              <aside className="panel" style={{ flex: '2 1 280px' }}><h2>자재를 고르세요</h2><p className="sub">표에서 한 줄을 누르면 구매가를 입력할 수 있습니다.</p></aside>
            )}
          </div>
          {extraCost > 0 && <p className="note orange">견적에 없던 자재 구매: {fmtKzt(extraCost)} KZT (평균 오차 계산에는 빠지고 따로 모읍니다)</p>}
          <p className="sub">금액 정보는 소유자에게만 보이도록 설계되어 있습니다 (로그인 연결 후 적용).</p>
        </>
      )}
    </>
  );
}

function match(m: Material, f: Filter) {
  if (f === 'all') return true;
  if (f === 'korea') return m.source === 'korea';
  if (f === 'shipping') return shippingMissing(m);
  return priceState(m) === f;
}

function Editor({ m, siteId, onDeleted }: { m: Material; siteId: string; onDeleted: () => void }) {
  const [confirmDel, setConfirmDel] = useState(false);
  const [price, setPrice] = useState(m.actualPrice?.toString() ?? '');
  const [source, setSource] = useState(m.source);
  const [shipIn, setShipIn] = useState(m.shippingInQuote);
  const [ship, setShip] = useState(m.shippingCost?.toString() ?? '');
  const [on, setOn] = useState(m.boughtOn ?? kzNow().date);
  const p = Number(price.replace(/[\s,]/g, ''));
  const valid = price === '' || (Number.isFinite(p) && p > 0);
  const preview: Material = { ...m, actualPrice: price && valid ? p : null, source, shippingInQuote: shipIn };
  const d = priceDiff(preview);
  const odd = d != null && (d > 2 || d < -0.67); // 3배 이상 / 1/3 이하

  function save() {
    if (!valid) return toast('실구매 단가는 0보다 큰 숫자여야 합니다');
    update((db) => ({
      ...db,
      materials: db.materials.map((x) => x.id === m.id ? {
        ...x, actualPrice: price ? p : null, source, shippingInQuote: shipIn,
        shippingCost: ship ? Number(ship.replace(/[\s,]/g, '')) || 0 : null, boughtOn: price ? on : null,
      } : x),
    }));
    toast('저장했습니다');
  }
  async function receipt(f: File | undefined) {
    if (!f) return;
    const pid = uid();
    await putPhoto(pid, await shrinkImage(f, 1600));
    update((db) => ({
      ...db,
      photos: [...db.photos, { id: pid, siteId, date: on, scopeId: null, caption: `보관증 · ${m.name}` }],
      materials: db.materials.map((x) => (x.id === m.id ? { ...x, receiptPhotoId: pid } : x)),
    }));
    toast('보관증 사진을 저장했습니다');
  }

  return (
    <aside className="panel" style={{ flex: '2 1 280px' }} aria-label="구매가 입력">
      <h2>{m.name} {m.spec}</h2>
      <div className="grid2">
        <label className="f">견적 단가<input value={m.quotedPrice > 0 ? fmtKzt(m.quotedPrice) : '견적 없음'} readOnly style={{ background: 'var(--soft)' }} /></label>
        <label className="f">실구매 단가<input inputMode="numeric" value={price} onChange={(e) => setPrice(e.target.value)} aria-invalid={!valid} /></label>
        <label className="f">구매처<select value={source} onChange={(e) => setSource(e.target.value as Material['source'])}><option value="local">현지</option><option value="korea">한국</option></select></label>
        <label className="f">구매일<input type="date" value={on} max={kzNow().date} onChange={(e) => setOn(e.target.value)} /></label>
        {source === 'korea' && <>
          <label className="f">운송비 (KZT, 전체)<input inputMode="numeric" value={ship} onChange={(e) => setShip(e.target.value)} /></label>
          <label className="f">운송비 견적 포함<select value={shipIn ? 'y' : 'n'} onChange={(e) => setShipIn(e.target.value === 'y')}><option value="n">아니오</option><option value="y">예</option></select></label>
        </>}
      </div>
      {!valid && <div className="err">0보다 큰 숫자를 입력하세요</div>}
      {d != null && <div className={`note ${d > 0.05 ? 'red' : ''}`}>견적보다 {fmtPct(d)} ({m.qty.toLocaleString('ko-KR')}{m.unit} 기준 {d >= 0 ? '+' : ''}{fmtKzt((preview.actualPrice! - m.quotedPrice) * m.qty)} KZT)</div>}
      {odd && <div className="note orange">견적 단가와 차이가 매우 큽니다. 단위(개·박스·m)를 확인하세요.</div>}
      {source === 'korea' && !shipIn && <div className="note orange">한국 조달인데 운송비가 견적에 없습니다. 운송비만큼 원가가 늘어납니다.</div>}
      <label className="btn dashed" style={{ textAlign: 'center' }}>{m.receiptPhotoId ? '보관증 사진 바꾸기' : '보관증 사진 올리기'}
        <input type="file" accept="image/*" hidden onChange={(e) => receipt(e.target.files?.[0])} />
      </label>
      <button className="btn primary" onClick={save}>저장</button>
      {confirmDel ? (
        <div className="note red" role="alert">
          <b>{m.name}을(를) 목록에서 지울까요?</b>
          <div className="row">
            <button className="btn" onClick={() => { update((db) => ({ ...db, materials: db.materials.filter((x) => x.id !== m.id) })); onDeleted(); toast('자재를 지웠습니다'); }}>지우기</button>
            <button className="btn" onClick={() => setConfirmDel(false)}>취소</button>
          </div>
        </div>
      ) : <button className="btn" onClick={() => setConfirmDel(true)}>이 자재 지우기</button>}
    </aside>
  );
}

function AddMaterial({ siteId, onDone }: { siteId: string; onDone: (id: string | null) => void }) {
  const [f, setF] = useState({ name: '', spec: '', unit: '', qty: '', quoted: '', source: 'local' as Material['source'], shipIn: false });
  const [err, setErr] = useState<string | null>(null);
  const num = (v: string) => Number(v.replace(/[\s,]/g, ''));
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!f.name.trim()) return setErr('자재명을 입력하세요');
    if (!f.unit.trim()) return setErr('단위를 입력하세요 (예: m, 개, 박스)');
    const qty = num(f.qty);
    if (!(qty > 0)) return setErr('수량은 0보다 큰 숫자여야 합니다');
    const quoted = f.quoted.trim() ? num(f.quoted) : 0;
    if (!Number.isFinite(quoted) || quoted < 0) return setErr('견적 단가는 숫자로 입력하세요 (견적에 없던 자재면 비워 두세요)');
    const m: Material = {
      id: uid(), siteId, name: f.name.trim(), spec: f.spec.trim(), unit: f.unit.trim(), qty, quotedPrice: quoted,
      actualPrice: null, source: f.source, shippingCost: null, shippingInQuote: f.source === 'korea' ? f.shipIn : false, boughtOn: null, receiptPhotoId: null,
    };
    update((d) => ({ ...d, materials: [...d.materials, m] }));
    toast(`${m.name}을(를) 추가했습니다. 이어서 구매가를 넣으세요`);
    onDone(m.id);
  }
  return (
    <form className="panel" style={{ flex: '2 1 280px', textAlign: 'left' }} onSubmit={submit} aria-label="자재 직접 추가">
      <h2>자재 직접 추가</h2>
      <div className="grid2">
        <label className="f">자재명 *<input value={f.name} onChange={set('name')} placeholder="예: 전선관 CD" autoFocus /></label>
        <label className="f">규격<input value={f.spec} onChange={set('spec')} placeholder="예: 22mm" /></label>
        <label className="f">단위 *<input value={f.unit} onChange={set('unit')} placeholder="m, 개, 박스" /></label>
        <label className="f">수량 *<input inputMode="decimal" value={f.qty} onChange={set('qty')} /></label>
        <label className="f">견적 단가 (KZT)<input inputMode="numeric" value={f.quoted} onChange={set('quoted')} placeholder="견적에 없던 자재면 비움" /></label>
        <label className="f">구매처<select value={f.source} onChange={set('source')}><option value="local">현지</option><option value="korea">한국</option></select></label>
        {f.source === 'korea' && (
          <label className="f">운송비 견적 포함<select value={f.shipIn ? 'y' : 'n'} onChange={(e) => setF({ ...f, shipIn: e.target.value === 'y' })}><option value="n">아니오</option><option value="y">예</option></select></label>
        )}
      </div>
      {err && <p className="err">{err}</p>}
      <div className="row">
        <button className="btn primary">추가</button>
        <button type="button" className="btn" onClick={() => onDone(null)}>취소</button>
      </div>
    </form>
  );
}
