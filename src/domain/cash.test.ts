import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { cashMonth, parseCashBook, usageMonth, VAT_ACCOUNT, INCOME_ACCOUNT } from './cash';
import type { CashEntry, Site } from './types';

const site: Site = { id: 's', name: '현장', client: '', contractor: '', city: '', startDate: '2026-11-01', fixedStaff: [], holidays: [] };
const e = (p: Partial<CashEntry>): CashEntry => ({ id: Math.random().toString(), siteId: 's', date: '2026-11-13', account: '식대비', memo: '', income: 0, expense: 0, note: '', order: 0, ...p });

function book(): ArrayBuffer {
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet([
    ['2026년 11월 금전 출납부'], ['Project : 현장'], ['날 짜', '현 장', '계정과목', '적요', '수입', '지출', '차감'],
    ['', '', '2026년 10월이월금액 ', '', '', '', -2982902],
    ['11월1일', '', '식대비', '점심', '', 13400, 0],
    ['11월13일', '', '경 비 수 입', '기성입금', 9600000, '', 0],
    ['11월13일', '', '통관 관부과세', '부가세 ', '', 1536000, 0],
    ['11월13일', '', '여비교통비 ', '택시', '', 1000, 0],
    ['', '', '', '', '', '', 0],
    ['소  계', '', '', '', 9600000, 1550400],
  ]);
  XLSX.utils.book_append_sheet(wb, ws, '출납부(2026년11월)');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['다른 표']]), '집계표');
  return XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
}

describe('출납부', () => {
  it('기존 엑셀 출납부를 읽는다 (이월금액, 계정 이름 정리, 부가세 구분)', () => {
    const r = parseCashBook(book());
    expect(r.months).toHaveLength(1);
    const m = r.months[0];
    expect(m.month).toBe('2026-11');
    expect(m.opening).toBe(-2982902);
    expect(m.entries.map((x) => x.account)).toEqual(['식대비', INCOME_ACCOUNT, VAT_ACCOUNT, '여비교통비']);
  });
  it('잔액은 이월 + 수입 − 지출, 다음 달은 자동 이월', () => {
    const s = { ...site, cashOpenings: { '2026-11': -2982902 } };
    const all = [e({ income: 9600000, account: INCOME_ACCOUNT }), e({ expense: 1536000, account: VAT_ACCOUNT }), e({ expense: 3430000, account: '현지인인건비' }), e({ date: '2026-12-02', expense: 20000 })];
    const nov = cashMonth(s, all, '2026-11');
    expect(nov.closing).toBe(-2982902 + 9600000 - 1536000 - 3430000);
    expect(cashMonth(s, all, '2026-12').opening).toBe(nov.closing);
    const u = usageMonth(nov);
    expect([u.deposit, u.vat, u.net, u.spent, u.groups[1].value]).toEqual([9600000, 1536000, 8064000, 3430000, 3430000]);
  });
});
