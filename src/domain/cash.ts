// 출납부 (금전 출납부): 사용자 엑셀 "KD출납보고서 – 코스타나이"를 본뜸.
// 한 줄 = 날짜·계정과목·적요·수입·지출. 차감(잔액)은 전월 이월 + 수입 − 지출 누계.
import * as XLSX from 'xlsx';
import type { CashEntry, Site } from './types';

export const INCOME_ACCOUNT = '경 비 수 입';
export const VAT_ACCOUNT = '부가세(기성)';

/** 목차 순서 그대로 (샘플 출납부 하단 "목차") */
export const ACCOUNTS: [string, string][] = [
  ['현지인인건비', '급여, 가불등'],
  ['한국인 인건비', '급여,체재비,야간수당외'],
  ['복지후생비', '숙소부식, 기타'],
  ['안전관리비', '병원비, 약값등'],
  ['기타간접비', '음료수(근로자),영수증무'],
  ['자재비', '가스,공구,비스, 잡자재등'],
  ['사무용품비', '종이,잉크,커피,화장지등'],
  ['통신비', '전화카드등'],
  ['여비교통비', '교통비'],
  ['번역/수수료', ''],
  ['식대비', '식권외'],
  ['직원식대', ''],
  ['차량관리비', '주유비외'],
  ['써티비용', '세관 검수비'],
  ['공구구매', '공구구매 및 수리비'],
  ['비자비용', '취업비자 공증료'],
  ['숙소관리비', '숙소 공과등,월세'],
  ['장비대/운임료', '장비비,화물차비'],
  ['검사비', '전기실 검사비용'],
  ['티켓비용', '항공사 티겟예매'],
  ['임대료', '장비임대료'],
  ['가수금', '법인장 개인지출'],
  ['공과금', '회사 세금외'],
  ['한국인급여환전', '한국인 급여 환전용'],
  ['통관 관부과세', '수입자재 관부과세'],
  ['회사설립비', '회사 설립비용외'],
  ['컨테이너구매', ''],
  [VAT_ACCOUNT, '기성 입금분 부가세 납부'],
  [INCOME_ACCOUNT, '현장경비외 (수입)'],
];
export const ACCOUNT_NAMES = ACCOUNTS.map((a) => a[0]);

/** 경비사용내역서의 묶음 (샘플 1번 시트) */
export const GROUPS: { label: string; accounts: string[] }[] = [
  { label: '급여 (ko)', accounts: ['한국인 인건비', '한국인급여환전'] },
  { label: '급여 (kz)', accounts: ['현지인인건비'] },
  { label: '숙소', accounts: ['숙소관리비'] },
];
export const GENERAL = '일반경비';

const norm = (s: string) => s.replace(/\s+/g, ' ').trim();
/** "여비교통비 " 같은 공백 차이를 목록 이름으로 맞춘다 */
export function canonAccount(raw: string): string {
  const r = norm(raw);
  const hit = ACCOUNT_NAMES.find((a) => a.replace(/\s/g, '') === r.replace(/\s/g, ''));
  return hit ?? r;
}

export const monthOf = (date: string) => date.slice(0, 7);
export const prevMonth = (m: string) => {
  const [y, mm] = m.split('-').map(Number);
  return mm === 1 ? `${y - 1}-12` : `${y}-${String(mm - 1).padStart(2, '0')}`;
};

/** 월초 이월금액: 가져온 출납부에 적힌 이월금액이 있으면 그 값, 없으면 전월 말 잔액 */
export function opening(site: Site, entries: CashEntry[], month: string): number {
  const fixed = site.cashOpenings ?? {};
  // 가장 가까운 과거의 고정 이월금액에서 출발해 그 뒤 거래를 더한다
  const anchors = Object.keys(fixed).filter((m) => m <= month).sort();
  const from = anchors[anchors.length - 1];
  const start = from ? fixed[from] : 0;
  const after = entries.filter((e) => (from ? monthOf(e.date) >= from : true) && monthOf(e.date) < month);
  return start + after.reduce((s, e) => s + e.income - e.expense, 0);
}

export interface CashMonth {
  month: string;
  opening: number;
  rows: (CashEntry & { balance: number })[];
  income: number;
  expense: number;
  closing: number;
  byAccount: Map<string, { income: number; expense: number }>;
}

export const sortEntries = (a: CashEntry, b: CashEntry) => a.date.localeCompare(b.date) || a.order - b.order;

export function cashMonth(site: Site, all: CashEntry[], month: string): CashMonth {
  const open = opening(site, all, month);
  let bal = open;
  const rows = all.filter((e) => monthOf(e.date) === month).sort(sortEntries).map((e) => ({ ...e, balance: (bal += e.income - e.expense) }));
  const byAccount = new Map<string, { income: number; expense: number }>();
  for (const e of rows) {
    const a = byAccount.get(e.account) ?? { income: 0, expense: 0 };
    a.income += e.income;
    a.expense += e.expense;
    byAccount.set(e.account, a);
  }
  const income = rows.reduce((s, e) => s + e.income, 0);
  const expense = rows.reduce((s, e) => s + e.expense, 0);
  return { month, opening: open, rows, income, expense, closing: open + income - expense, byAccount };
}

/** 경비사용내역서 한 달: 입금, 부가세, 입금−부가세, 지출소계(부가세 제외), 묶음별, 잔액 */
export function usageMonth(cm: CashMonth) {
  const exp = (accs: string[]) => accs.reduce((s, a) => s + (cm.byAccount.get(a)?.expense ?? 0), 0);
  const vat = exp([VAT_ACCOUNT]);
  const deposit = cm.income;
  const grouped = new Set([...GROUPS.flatMap((g) => g.accounts), VAT_ACCOUNT]);
  const general = [...cm.byAccount.entries()].filter(([a]) => !grouped.has(a)).reduce((s, [, v]) => s + v.expense, 0);
  const groups = GROUPS.map((g) => ({ label: g.label, value: exp(g.accounts) }));
  const spent = groups.reduce((s, g) => s + g.value, 0) + general;
  return { month: cm.month, deposit, vat, net: deposit - vat, spent, groups, general, balance: deposit - vat - spent };
}

// ---------- 기존 출납부 엑셀 가져오기 ----------
export interface ImportedMonth { month: string; opening: number | null; entries: Omit<CashEntry, 'id' | 'siteId'>[] }
export interface CashImport { months: ImportedMonth[]; skipped: string[] }

const toNum = (v: unknown): number => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
  const n = Number(String(v ?? '').replace(/[\s,]/g, ''));
  return Number.isFinite(n) ? n : 0;
};

/** 시트 이름이 "출납부"로 시작하고 1행이 "YYYY년 MM월 금전 출납부"인 시트를 모두 읽는다 */
export function parseCashBook(data: ArrayBuffer): CashImport {
  const wb = XLSX.read(data, { type: 'array' });
  const months: ImportedMonth[] = [];
  const skipped: string[] = [];
  for (const name of wb.SheetNames) {
    if (!name.replace(/\s/g, '').startsWith('출납부')) continue;
    if (/\(\d\)\s*$/.test(name)) { skipped.push(`${name}: 복사본 시트라 건너뜀`); continue; }
    const rows = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[name], { header: 1, defval: '', blankrows: true });
    const title = String(rows[0]?.[0] ?? '');
    const m = title.match(/(\d{4})\s*년\s*(\d{1,2})\s*월/);
    if (!m) { skipped.push(`${name}: 1행에서 연·월을 찾지 못함`); continue; }
    const year = Number(m[1]);
    const month = `${year}-${m[2].padStart(2, '0')}`;
    if (months.some((x) => x.month === month)) { skipped.push(`${name}: ${month} 이미 읽음 (중복 시트)`); continue; }
    let openingVal: number | null = null;
    const entries: ImportedMonth['entries'] = [];
    for (let i = 3; i < rows.length; i++) {
      const r = rows[i] ?? [];
      const c0 = String(r[0] ?? '').trim();
      if (c0.replace(/\s/g, '') === '소계' || c0.replace(/\s/g, '') === '목차') break;
      const acc = String(r[2] ?? '');
      if (acc.includes('이월금액')) { openingVal = toNum(r[6]); continue; }
      const income = toNum(r[4]);
      const expense = toNum(r[5]);
      if (!income && !expense) continue; // 빈 줄, 금액 없는 메모 줄
      const dm = c0.match(/(\d{1,2})\s*월\s*(\d{1,2})\s*일/);
      const day = dm ? Number(dm[2]) : 1;
      const mon = dm ? Number(dm[1]) : Number(m[2]);
      const y = dm && mon > Number(m[2]) + 1 ? year - 1 : year; // 전년 12월 날짜가 섞인 경우
      const memo = String(r[3] ?? '').trim();
      let account = income && !expense && !acc.trim() ? INCOME_ACCOUNT : canonAccount(acc || (income ? INCOME_ACCOUNT : '기타간접비'));
      if (expense && memo.includes('부가세')) account = VAT_ACCOUNT; // 기성 입금분 부가세 납부
      entries.push({
        date: `${y}-${String(mon).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
        account, memo, income, expense, note: String(r[7] ?? '').trim(), order: i,
      });
    }
    months.push({ month, opening: openingVal, entries });
  }
  months.sort((a, b) => a.month.localeCompare(b.month));
  return { months, skipped };
}

// ---------- 엑셀 내려받기 (샘플 배치) ----------
const koMD = (d: string) => `${Number(d.slice(5, 7))}월${d.slice(8, 10)}일`;

export function cashBookSheet(site: Site, cm: CashMonth): XLSX.WorkSheet {
  const [y, m] = cm.month.split('-');
  const [py, pm] = prevMonth(cm.month).split('-');
  const aoa: (string | number)[][] = [
    [`${y}년 ${Number(m)}월 금전 출납부`],
    [`Project : ${site.name}`, '', '', '', '', '', '  Currency[KZT]'],
    ['날 짜', '현 장', '계   정   과   목', '적   요', '수입', '지출', '차감', '비고'],
    ['', '', `${py}년 ${Number(pm)}월이월금액`, '', '', '', cm.opening],
    ...cm.rows.map((e) => [koMD(e.date), '', e.account, e.memo, e.income || '', e.expense || '', e.balance, e.note]),
    ['소  계', '', '', '', cm.income, cm.expense, cm.closing],
    [],
    [`${y}년 ${Number(m)}월 금전 출납부`],
    ['목    차', '', '', '', '', '지출금액'],
    ...ACCOUNTS.filter(([a]) => a !== INCOME_ACCOUNT).map(([a, d]) => ['', '', a, d, '', cm.byAccount.get(a)?.expense || '']),
    ['', '', INCOME_ACCOUNT, '현장경비외', cm.income || ''],
    [],
    ['', '', '지출총금액', '', '', cm.expense],
    ['', '', '잔   액', '', '', '', cm.closing],
  ];
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!cols'] = [{ wch: 9 }, { wch: 6 }, { wch: 16 }, { wch: 28 }, { wch: 12 }, { wch: 12 }, { wch: 13 }, { wch: 12 }];
  return ws;
}

export function usageSheet(list: ReturnType<typeof usageMonth>[]): XLSX.WorkSheet {
  const lab = (m: string) => `${m.slice(0, 4)}.${m.slice(5, 7)}월`;
  const sum = (f: (u: ReturnType<typeof usageMonth>) => number) => list.reduce((s, u) => s + f(u), 0);
  const row = (label: string, f: (u: ReturnType<typeof usageMonth>) => number) => [label, sum(f), ...list.map(f)];
  const aoa: (string | number)[][] = [
    ['경비사용내역서'],
    ['', '소 계', ...list.map((u) => lab(u.month))],
    row('입금', (u) => u.deposit),
    row('부가세', (u) => u.vat),
    row('입금−부가세', (u) => u.net),
    row('지출소계', (u) => u.spent),
    ...GROUPS.map((g, i) => row(g.label, (u) => u.groups[i].value)),
    row(GENERAL, (u) => u.general),
    row('잔액', (u) => u.balance),
  ];
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!cols'] = [{ wch: 12 }, { wch: 13 }, ...list.map(() => ({ wch: 12 }))];
  return ws;
}
