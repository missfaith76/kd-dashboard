import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { actualPersonDays, averagePriceGap, koDate, messengerText, priceState, scopeLabor, warnings, kzNow, logWorkers } from './rules';
import { parseQuote, quoteTemplate } from './quoteImport';
import type { DailyLog, Material, Scope, Site } from './types';

const site: Site = { id: 's', name: '현장', client: '', contractor: '', city: '', startDate: '2026-12-01', fixedStaff: [], holidays: [] };
const mat = (p: Partial<Material>): Material => ({
  id: 'm', siteId: 's', name: '트레이', spec: '', unit: 'm', qty: 10, quotedPrice: 100, actualPrice: null,
  source: 'local', shippingCost: null, shippingInQuote: false, boughtOn: null, receiptPhotoId: null, ...p,
});
const log = (p: Partial<DailyLog>): DailyLog => ({
  id: 's:2026-12-07', siteId: 's', date: '2026-12-07', staff: [], workers: { localSkilled: 0, localHelper: 0, korean: 0 },
  lines: [], tomorrow: [], photoIds: [], status: 'done', updatedAt: '', ...p,
});

describe('날짜', () => {
  it('메신저 일보 날짜 표기', () => expect(koDate('2026-12-07')).toBe('2026년 12월07일(월)'));
  it('카자흐스탄 시각은 UTC+5', () => expect(kzNow(new Date('2026-12-07T04:30:00Z'))).toEqual({ date: '2026-12-07', hour: 9 }));
});

describe('메신저 텍스트', () => {
  it('샘플 형식과 같은 순서', () => {
    const t = messengerText(log({
      staff: [{ role: '현장소장&법인장', count: 1 }, { role: '매니저', count: 0 }],
      workers: { localSkilled: 8, localHelper: 4, korean: 2 },
      lines: [{ scopeId: null, text: '지하층 케이블 트레이 설치작업', people: null }],
      tomorrow: ['케이블 트레이 설치작업'],
    }));
    expect(t).toBe('2026년 12월07일(월)작업일보\n[ 투입인원 ]\n현장소장&법인장 : 1명\n작업자: 14명\n\n[작업내용]\n-. 지하층 케이블 트레이 설치작업\n\n[ 명일작업 계획]\n-. 케이블 트레이 설치작업');
  });
});

describe('단가 상태', () => {
  it('미입력', () => expect(priceState(mat({}))).toBe('missing'));
  it('5% 이내 정상', () => expect(priceState(mat({ actualPrice: 105 }))).toBe('ok'));
  it('5% 초과', () => expect(priceState(mat({ actualPrice: 106 }))).toBe('over'));
  it('한국 조달 + 운송비 미포함', () => expect(priceState(mat({ actualPrice: 100, source: 'korea' }))).toBe('shipping'));
  it('가중 평균 오차', () => expect(averagePriceGap([mat({ actualPrice: 110 }), mat({ qty: 30, actualPrice: 100 }), mat({})])).toBeCloseTo(0.025));
});

describe('인력', () => {
  const scopes: Scope[] = [
    { id: 'a', siteId: 's', location: '지하층', workType: '배관', worker: 'localSkilled', plannedPeople: 2, plannedDays: 5 },
    { id: 'b', siteId: 's', location: '3층', workType: '배선', worker: 'localHelper', plannedPeople: 1, plannedDays: 2 },
  ];
  const w = { localSkilled: 6, localHelper: 0, korean: 0 };
  it('배정 인원 우선, 나머지는 균등', () => {
    const m = actualPersonDays([log({ workers: w, lines: [{ scopeId: 'a', text: '', people: 4 }, { scopeId: 'b', text: '', people: null }] })]);
    expect(m.get('a')).toBe(4);
    expect(m.get('b')).toBe(2);
  });
  it('작성 중 일보는 제외', () => {
    expect(actualPersonDays([log({ status: 'draft', workers: w, lines: [{ scopeId: 'a', text: '', people: null }] })]).size).toBe(0);
  });
  it('10% 초과 판정', () => {
    const logs = [1, 2, 3].map((d) => log({ id: `s:${d}`, date: `2026-12-0${d}`, workers: w, lines: [{ scopeId: 'a', text: '', people: 4 }] }));
    const r = scopeLabor(scopes, logs).find((x) => x.scope.id === 'a')!;
    expect(r.actual).toBe(12);
    expect(r.over).toBe(true);
  });
});

describe('일보 미작성 경고', () => {
  it('월요일 09:00 이후 없으면 경고', () => {
    expect(warnings(site, [], [], [], new Date('2026-12-07T04:00:00Z')).map((x) => x.kind)).toContain('noLog');
  });
  it('09:00 전에는 경고 없음', () => {
    expect(warnings(site, [], [], [], new Date('2026-12-07T03:59:00Z'))).toHaveLength(0);
  });
  it('일요일·휴무일은 경고 없음', () => {
    expect(warnings(site, [], [], [], new Date('2026-12-06T06:00:00Z'))).toHaveLength(0);
    expect(warnings({ ...site, holidays: ['2026-12-07'] }, [], [], [], new Date('2026-12-07T06:00:00Z'))).toHaveLength(0);
  });
});

describe('견적 가져오기', () => {
  const buf = (wb: XLSX.WorkBook) => XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
  it('양식 예시는 통과', () => {
    const r = parseQuote(buf(quoteTemplate()), ['배관', '배선']);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.materials).toHaveLength(2);
      expect(r.materials[1]).toMatchObject({ source: 'korea', shippingInQuote: false });
      expect(r.scopes[0]).toMatchObject({ worker: 'localSkilled', plannedPeople: 4 });
    }
  });
  it('하나라도 틀리면 전부 거절하고 행·열을 알려줌', () => {
    const wb = quoteTemplate();
    XLSX.utils.sheet_add_aoa(wb.Sheets['자재'], [['전선관', '22mm', 'm', '많이', 210, '현지', '']], { origin: 'A4' });
    const r = parseQuote(buf(wb), ['배관', '배선']);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors[0]).toMatchObject({ sheet: '자재', row: 4, col: '수량' });
  });
  it('시트가 없으면 거절', () => {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['x']]), 'Sheet1');
    expect(parseQuote(buf(wb), []).ok).toBe(false);
  });
});

describe('추가 인원', () => {
  it('추가 작업자는 작업자 합계에 들어가고, 추가 관리 인원은 역할 줄로 나온다', () => {
    const log = {
      id: 's:2026-12-07', siteId: 's', date: '2026-12-07',
      staff: [{ role: '현장통역', count: 1 }, { role: '통역 2', count: 1 }],
      workers: { localSkilled: 3, localHelper: 2, korean: 1 },
      extraWorkers: [{ role: '용접 기능공', count: 2 }],
      lines: [{ scopeId: null, text: '1층 배관', people: null }], tomorrow: [], photoIds: [], status: 'done' as const, updatedAt: '',
    };
    expect(logWorkers(log)).toBe(8);
    const t = messengerText(log);
    expect(t).toContain('통역 2 : 1명');
    expect(t).toContain('작업자: 8명');
  });
  it('예전 일보(추가 작업자 없음)도 그대로 계산된다', () => {
    expect(logWorkers({ workers: { localSkilled: 1, localHelper: 1, korean: 0 } })).toBe(2);
  });
});

describe('견적 외 자재', () => {
  const base: Material = { id: 'x', siteId: 's', name: '앵커', spec: '', unit: '개', qty: 10, quotedPrice: 0, actualPrice: 500, source: 'local', shippingCost: null, shippingInQuote: false, boughtOn: null, receiptPhotoId: null };
  it('견적 단가 0이면 견적 외 상태이고 평균 오차에서 빠진다', () => {
    expect(priceState(base)).toBe('extra');
    expect(averagePriceGap([base, { ...base, id: 'y', quotedPrice: 100, actualPrice: 110 }])).toBeCloseTo(0.1);
  });
});
