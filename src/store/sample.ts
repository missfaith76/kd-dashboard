// 검수용 예시 데이터: 실제 데이터 없이 화면을 둘러볼 수 있게 한다.
import { addDays, isWorkday, kzNow } from '../domain/rules';
import type { Bill, CashEntry, DailyLog, Material, Scope, Timesheet, Worker } from '../domain/types';
import { newSite, uid, update } from './repo';

export function loadSample(now = new Date()) {
  const today = kzNow(now).date;
  const site = newSite({ name: '[예시] 알마티 물류센터 CCTV·출입통제', client: '예시 발주처', contractor: '예시 원청', city: '알마티', startDate: addDays(today, -20) });
  const sc = (location: string, workType: string, worker: Scope['worker'], plannedPeople: number, plannedDays: number): Scope =>
    ({ id: uid(), siteId: site.id, location, workType, worker, plannedPeople, plannedDays });
  const scopes = [
    sc('지하 1층 전기실', '배관', 'localSkilled', 4, 6),
    sc('1층 물류동', '배선', 'localHelper', 3, 8),
    sc('2층 사무동', '배선', 'localSkilled', 2, 5),
    sc('서버실', '기타(랙 설치)', 'korean', 1, 4),
  ];
  const m = (name: string, spec: string, unit: string, qty: number, quotedPrice: number, actualPrice: number | null, source: Material['source'] = 'local', shippingCost: number | null = null, shippingInQuote = false): Material =>
    ({ id: uid(), siteId: site.id, name, spec, unit, qty, quotedPrice, actualPrice, source, shippingCost, shippingInQuote, boughtOn: actualPrice ? addDays(today, -15) : null, receiptPhotoId: null });
  const materials = [
    m('전선관 CD', '22mm', 'm', 600, 210, 225),
    m('케이블 트레이', '300×100', 'm', 120, 4800, 4900),
    m('UTP 케이블', 'CAT6 305m', '박스', 40, 38000, 36500, 'korea', 180000, false),
    m('CCTV 카메라', '4MP 돔', '대', 32, 52000, 58000),
    m('NVR', '32채널', '대', 1, 420000, null, 'korea'),
    m('출입통제 리더기', 'RF카드', '대', 12, 61000, null),
  ];
  const wk = (name: string, nameRu: string, kind: Worker['kind'], monthlyWage: number): Worker => ({ id: uid(), siteId: site.id, name, nameRu, kind, monthlyWage, leftOn: null });
  const workers = [
    wk('다니야르', 'Данияр', 'localSkilled', 450000), wk('루슬란', 'Руслан', 'localSkilled', 400000), wk('티무르', 'Тимур', 'localSkilled', 600000),
    wk('세릭', 'Серик', 'localHelper', 300000), wk('아이도스', 'Айдос', 'localHelper', 300000), wk('김현수', '', 'korean', 0),
  ];
  const logs: DailyLog[] = [];
  const lines = [
    ['지하 1층 전기실 전선관 배관', 0], ['지하 1층 전기실 전선관 배관', 0], ['1층 물류동 UTP 포설', 1], ['1층 물류동 UTP 포설', 1],
    ['1층 물류동 UTP 포설', 1], ['2층 사무동 CCTV 배선', 2], ['서버실 랙 설치', 3], ['2층 사무동 CCTV 배선', 2],
  ] as const;
  let k = 0;
  for (let i = 12; i >= 1; i--) {
    const date = addDays(today, -i);
    if (!isWorkday(site, date)) continue;
    const [text, si] = lines[k % lines.length];
    const next = lines[(k + 1) % lines.length][0];
    k++;
    logs.push({
      id: `${site.id}:${date}`, siteId: site.id, date, staff: site.fixedStaff,
      workers: { localSkilled: 3, localHelper: 2, korean: 1 },
      present: workers.map((w) => w.id), night: k % 4 === 0 ? [workers[0].id] : [],
      lines: [{ scopeId: scopes[si].id, text, people: null }],
      tomorrow: [next], photoIds: [], status: i > 2 ? 'sent' : 'done', updatedAt: new Date().toISOString(),
    });
  }
  const month = today.slice(0, 7);
  const sheet: Timesheet = {
    id: `${site.id}:${month}`, siteId: site.id, month, baseDays: 31,
    rows: { [workers[0].id]: { overtime: 20000, fixedPay: 0, advance: 150000, daysOverride: null }, [workers[2].id]: { overtime: 0, fixedPay: 0, advance: 200000, daysOverride: null }, [workers[5].id]: { overtime: 0, fixedPay: 250000, advance: 0, daysOverride: null } },
  };
  const ce = (day: number, account: string, memo: string, expense: number, income = 0): CashEntry =>
    ({ id: uid(), siteId: site.id, date: addDays(`${month}-01`, day - 1), account, memo, income, expense, note: '', order: day });
  const cash = [
    ce(1, '식대비', '직원 식대', 20000), ce(2, '차량관리비', '택시', 4100), ce(3, '복지후생비', '부식', 10484),
    ce(4, '경 비 수 입', '기성 입금', 0, 9600000), ce(4, '부가세(기성)', '기성 부가세', 1536000), ce(5, '현지인인건비', '다니야르 가불', 100000),
    ce(6, '숙소관리비', '숙소 월세', 400000), ce(8, '자재비', '드라이버, 비스', 15709), ce(9, '티켓비용', '항공권', 61086),
  ].filter((x) => x.date <= today);
  const bill = (n: number, date: string, net: number, status: Bill['status'], submittedOn: string | null, paidOn: string | null): Bill => ({
    id: uid(), siteId: site.id, number: String(n).padStart(11, '0'), date, contract: 'Договор № 예시-01/2026 от 01.08.2026г.', vatRate: 16,
    items: [{ name: 'Монтаж системы видеонаблюдения и СКУД', unit: 'Усл', qty: 1, net }], status, submittedOn, paidOn, memo: '',
  });
  const bills = [bill(1, addDays(today, -50), 7400000, 'paid', addDays(today, -50), addDays(today, -40)), bill(2, addDays(today, -19), 8000000, 'submitted', addDays(today, -19), null)];
  const s2 = { ...site, cashOpenings: { [month]: -1930595 } };
  update((d) => ({
    ...d, cash: [...d.cash, ...cash], bills: [...d.bills, ...bills], sites: [...d.sites, s2], currentSiteId: site.id, scopes: [...d.scopes, ...scopes], materials: [...d.materials, ...materials], logs: [...d.logs, ...logs],
    workers: [...d.workers, ...workers], timesheets: [...d.timesheets, sheet],
  }));
}
