import { describe, expect, it } from 'vitest';
import { amountInWordsRu, billTotals, isLate, ruDateLong } from './billing';
import type { Bill } from './types';

const bill = (p: Partial<Bill>): Bill => ({ id: 'b', siteId: 's', number: '00000000004', date: '2026-11-26', contract: '', vatRate: 16, items: [{ name: 'x', unit: 'Усл', qty: 1, net: 9010000 }], status: 'draft', submittedOn: null, paidOn: null, memo: '', ...p });

describe('기성 서류', () => {
  it('샘플 청구서 금액과 러시아어 금액 표기', () => {
    const t = billTotals(bill({}));
    expect(t.total).toBe(10451600);
    expect(t.vat).toBe(1441600);
    expect(amountInWordsRu(10451600)).toBe('Десять миллионов четыреста пятьдесят одна тысяча шестьсот тенге 00 тиын');
    expect(amountInWordsRu(2001)).toBe('Две тысячи один тенге 00 тиын');
    expect(ruDateLong('2026-11-26')).toBe('26 ноября 2026 г.');
  });
  it('제출 후 10일이 지나도 입금 전이면 입금 지연', () => {
    expect(isLate(bill({ status: 'submitted', submittedOn: '2026-11-26' }), '2026-12-07')).toBe(true);
    expect(isLate(bill({ status: 'paid', submittedOn: '2026-11-26' }), '2026-12-07')).toBe(false);
  });
});
