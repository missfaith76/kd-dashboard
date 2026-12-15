// ④ 기성: 카자흐스탄 법정 양식 Р-1 완료작업확인서(Акт выполненных работ) + 청구서(Счет на оплату).
// 양식은 사용자가 쓰던 엑셀 파일을 현장마다 한 번 등록해 두고, 그 파일의 칸만 채워서 내려받는다
// (회사 정보·은행 정보·서식을 코드에 넣지 않기 위해).
import type { Bill } from './types';

export const VAT_RATE = 16;
export const PAY_DAYS = 10; // 제출 후 입금까지 보통 10일
export const BILL_STATUS = { draft: '작성 중', submitted: '제출', approved: '승인', paid: '입금 완료' } as const;

export const itemPrice = (net: number, vat = VAT_RATE) => Math.round(net * (1 + vat / 100) * 100) / 100;
export function billTotals(b: Pick<Bill, 'items' | 'vatRate'>) {
  const total = b.items.reduce((s, i) => s + i.qty * itemPrice(i.net, b.vatRate), 0);
  const vat = Math.round((total * b.vatRate) / (100 + b.vatRate));
  return { total: Math.round(total * 100) / 100, vat, net: Math.round(total * 100) / 100 - vat };
}
export function payDue(b: Bill): string | null {
  if (!b.submittedOn) return null;
  const d = new Date(`${b.submittedOn}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + PAY_DAYS);
  return d.toISOString().slice(0, 10);
}
export const isLate = (b: Bill, today: string) => b.status !== 'paid' && !!payDue(b) && payDue(b)! < today;

// ---------- 러시아어 금액 표기 ----------
const ONES = ['', 'один', 'два', 'три', 'четыре', 'пять', 'шесть', 'семь', 'восемь', 'девять'];
const ONES_F = ['', 'одна', 'две', 'три', 'четыре', 'пять', 'шесть', 'семь', 'восемь', 'девять'];
const TEENS = ['десять', 'одиннадцать', 'двенадцать', 'тринадцать', 'четырнадцать', 'пятнадцать', 'шестнадцать', 'семнадцать', 'восемнадцать', 'девятнадцать'];
const TENS = ['', '', 'двадцать', 'тридцать', 'сорок', 'пятьдесят', 'шестьдесят', 'семьдесят', 'восемьдесят', 'девяносто'];
const HUND = ['', 'сто', 'двести', 'триста', 'четыреста', 'пятьсот', 'шестьсот', 'семьсот', 'восемьсот', 'девятьсот'];
const plural = (n: number, [one, few, many]: [string, string, string]) => {
  const t = n % 100, u = n % 10;
  if (t >= 11 && t <= 14) return many;
  return u === 1 ? one : u >= 2 && u <= 4 ? few : many;
};
function triad(n: number, fem: boolean): string[] {
  const out = [HUND[Math.floor(n / 100)]];
  const r = n % 100;
  if (r >= 10 && r < 20) out.push(TEENS[r - 10]);
  else out.push(TENS[Math.floor(r / 10)], (fem ? ONES_F : ONES)[r % 10]);
  return out.filter(Boolean);
}
/** 10451600 → "Десять миллионов четыреста пятьдесят одна тысяча шестьсот тенге 00 тиын" */
export function amountInWordsRu(amount: number): string {
  const whole = Math.floor(amount);
  const tiyn = Math.round((amount - whole) * 100);
  const scales: [string, string, string, boolean][] = [
    ['', '', '', false], ['тысяча', 'тысячи', 'тысяч', true], ['миллион', 'миллиона', 'миллионов', false], ['миллиард', 'миллиарда', 'миллиардов', false],
  ];
  let n = whole, i = 0;
  const parts: string[] = [];
  while (n > 0) {
    const t = n % 1000;
    if (t) {
      const [one, few, many, fem] = scales[i];
      const w = triad(t, fem);
      if (i > 0) w.push(plural(t, [one, few, many]));
      parts.unshift(w.join(' '));
    }
    n = Math.floor(n / 1000);
    i++;
  }
  const s = `${parts.length ? parts.join(' ') : 'ноль'} тенге ${String(tiyn).padStart(2, '0')} тиын`;
  return s.charAt(0).toUpperCase() + s.slice(1);
}

const MONTHS_GEN = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
export const ruDate = (d: string) => `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}`;
export const ruDateLong = (d: string) => `${Number(d.slice(8, 10))} ${MONTHS_GEN[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)} г.`;
const fmtRu = (n: number) => n.toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).replace(/ /g, ' ');

// ---------- 등록한 양식 파일 채우기 (ExcelJS: 서식 유지) ----------
type WB = import('exceljs').Workbook;
type WS = import('exceljs').Worksheet;

async function load(buf: ArrayBuffer): Promise<WB> {
  const { default: ExcelJS } = await import('exceljs');
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf);
  return wb;
}
/** 시트에서 글자로 칸 찾기 */
function find(ws: WS, test: (s: string) => boolean): { row: number; col: number } | null {
  let hit: { row: number; col: number } | null = null;
  ws.eachRow((r, rn) => r.eachCell((c, cn) => { if (!hit && typeof c.value === 'string' && test(c.value)) hit = { row: rn, col: cn }; }));
  return hit;
}
const colL = (n: number) => { let s = ''; while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; };

/** 품목 줄(첫 줄 = itemRow)을 품목 수만큼 복사한다. 반환: 마지막 품목 줄 번호 */
function growItems(ws: WS, itemRow: number, count: number): number {
  if (count <= 1) return itemRow;
  // 품목 줄의 병합 칸(예: C20:N20)을 기억해 두었다가 새 줄에도 똑같이 병합한다 (ExcelJS는 병합을 복사하지 않음)
  const merges = ((ws.model as { merges?: string[] }).merges ?? [])
    .map((m) => m.match(/^([A-Z]+)(\d+):([A-Z]+)(\d+)$/))
    .filter((m): m is RegExpMatchArray => !!m && Number(m[2]) === itemRow && Number(m[4]) === itemRow)
    .map((m) => [m[1], m[3]] as const);
  ws.duplicateRow(itemRow, count - 1, true);
  for (let r = itemRow + 1; r < itemRow + count; r++) {
    for (const [a, b] of merges) {
      try { ws.unMergeCells(`${a}${r}:${b}${r}`); } catch { /* 병합 없음 */ }
      ws.mergeCells(`${a}${r}:${b}${r}`);
    }
  }
  return itemRow + count - 1;
}

export interface FilledFile { name: string; blob: Blob }

export async function fillAct(tpl: ArrayBuffer, b: Bill): Promise<FilledFile> {
  const wb = await load(tpl);
  const ws = wb.worksheets[0];
  const head = find(ws, (s) => s.replace(/\s+/g, ' ').includes('АКТ ВЫПОЛНЕННЫХ РАБОТ'));
  const no = find(ws, (s) => /^Номер по порядку$/.test(s.replace(/\s+/g, ' ').trim()));
  if (!head || !no) throw new Error('Р-1 양식에서 "АКТ ВЫПОЛНЕННЫХ РАБОТ" 또는 표 머리글을 찾지 못했습니다');
  // 머리글 다음 다음 줄(1,2,3… 번호 줄) 다음이 첫 품목 줄
  const itemRow = no.row + 3;
  const cols = { no: 1, name: 3, date: 15, unit: 29, qty: 32, price: 36, sum: 40, vat: 45 };
  // 번호/날짜 칸: 머리글 줄에서 "Номер документа", "Дата составления" 아래
  const numH = find(ws, (s) => s.replace(/\s+/g, ' ').startsWith('Номер документа'));
  const dateH = find(ws, (s) => s.replace(/\s+/g, ' ').startsWith('Дата составления'));
  if (numH) ws.getCell(head.row, numH.col).value = b.number;
  if (dateH) ws.getCell(head.row, dateH.col).value = ruDate(b.date);
  const contract = find(ws, (s) => s.startsWith('Договор №'));
  if (contract) ws.getCell(contract.row, contract.col).value = b.contract;
  const last = growItems(ws, itemRow, b.items.length);
  b.items.forEach((it, i) => {
    const r = itemRow + i;
    const price = itemPrice(it.net, b.vatRate);
    ws.getCell(r, cols.no).value = i + 1;
    ws.getCell(r, cols.name).value = it.name;
    ws.getCell(r, cols.unit).value = it.unit;
    ws.getCell(r, cols.qty).value = it.qty;
    ws.getCell(r, cols.price).value = { formula: `${it.net}*(1+${b.vatRate}%)`, result: price };
    ws.getCell(r, cols.sum).value = { formula: `${colL(cols.qty)}${r}*${colL(cols.price)}${r}`, result: it.qty * price };
    ws.getCell(r, cols.vat).value = { formula: `ROUND(${colL(cols.sum)}${r}*${b.vatRate}/${100 + b.vatRate},0)`, result: Math.round((it.qty * price * b.vatRate) / (100 + b.vatRate)) };
  });
  const tot = last + 1;
  const t = billTotals(b);
  const rng = (c: number) => `${colL(c)}${itemRow}:${colL(c)}${last}`;
  ws.getCell(tot, cols.qty).value = { formula: `SUM(${rng(cols.qty)})`, result: b.items.reduce((s, i) => s + i.qty, 0) };
  ws.getCell(tot, cols.sum).value = { formula: `SUM(${rng(cols.sum)})`, result: t.total };
  ws.getCell(tot, cols.vat).value = { formula: `SUM(${rng(cols.vat)})`, result: b.items.reduce((s, i) => s + Math.round((i.qty * itemPrice(i.net, b.vatRate) * b.vatRate) / (100 + b.vatRate)), 0) };
  const sign = find(ws, (s) => s.startsWith('Дата подписания'));
  if (sign) {
    // 서명일 칸: 같은 줄에서 날짜 형식(dd.mm.yyyy)인 칸
    ws.getRow(sign.row).eachCell((c) => { if (typeof c.value === 'string' && /^\d{2}\.\d{2}\.\d{4}$/.test(c.value)) c.value = ruDate(b.date); });
  }
  const out = await wb.xlsx.writeBuffer();
  return { name: `акт выполненных работ № ${b.number} от ${ruDate(b.date)}.xlsx`, blob: new Blob([out]) };
}

export async function fillInvoice(tpl: ArrayBuffer, b: Bill): Promise<FilledFile> {
  const wb = await load(tpl);
  const ws = wb.worksheets[0];
  const title = find(ws, (s) => s.startsWith('Счет на оплату'));
  const hdr = find(ws, (s) => s.trim() === 'Наименование');
  if (!title || !hdr) throw new Error('청구서 양식에서 "Счет на оплату" 또는 품목 머리글을 찾지 못했습니다');
  const inv = String(Number(b.number) || b.number);
  ws.getCell(title.row, title.col).value = `Счет на оплату № ${inv} от ${ruDateLong(b.date)}`;
  const contract = find(ws, (s) => s.startsWith('Договор №'));
  if (contract) ws.getCell(contract.row, contract.col).value = b.contract;
  const itemRow = hdr.row + 1;
  const cols = { no: 2, code: 4, name: 9, qty: 20, unit: 24, price: 27, sum: 33 };
  const last = growItems(ws, itemRow, b.items.length);
  b.items.forEach((it, i) => {
    const r = itemRow + i;
    const price = itemPrice(it.net, b.vatRate);
    ws.getCell(r, cols.no).value = String(i + 1);
    ws.getCell(r, cols.code).value = `${String(i + 1).padStart(10, '0')} `;
    ws.getCell(r, cols.name).value = it.name;
    ws.getCell(r, cols.qty).value = it.qty;
    ws.getCell(r, cols.unit).value = it.unit;
    ws.getCell(r, cols.price).value = { formula: `${it.net}*(1+${b.vatRate}%)`, result: price };
    ws.getCell(r, cols.sum).value = { formula: `${colL(cols.qty)}${r}*${colL(cols.price)}${r}`, result: it.qty * price };
  });
  const t = billTotals(b);
  const itog = find(ws, (s) => s.trim() === 'Итого:');
  const vatL = find(ws, (s) => s.trim().startsWith('В том числе НДС'));
  if (itog) ws.getCell(itog.row, cols.sum).value = { formula: `SUM(${colL(cols.sum)}${itemRow}:${colL(cols.sum)}${last})`, result: t.total };
  if (itog && vatL) ws.getCell(vatL.row, cols.sum).value = { formula: `ROUND(${colL(cols.sum)}${itog.row}*${b.vatRate}/${100 + b.vatRate},2)`, result: Math.round((t.total * b.vatRate * 100) / (100 + b.vatRate)) / 100 };
  const cnt = find(ws, (s) => s.startsWith('Всего наименований'));
  if (cnt) ws.getCell(cnt.row, cnt.col).value = `Всего наименований ${b.items.length}, на сумму ${fmtRu(t.total)} KZT`;
  const words = find(ws, (s) => s.startsWith('Всего к оплате'));
  if (words) ws.getCell(words.row, words.col).value = `Всего к оплате: ${amountInWordsRu(t.total)}`;
  // 내부 원가 시트가 청구 합계를 참조하면 새 합계 칸으로 맞춘다
  for (const other of wb.worksheets.slice(1)) {
    other.eachRow((r) => r.eachCell((c) => {
      const v = c.value as { formula?: string } | null;
      if (v && typeof v === 'object' && v.formula && itog && /!AG\d+/.test(v.formula)) c.value = { formula: v.formula.replace(/!AG\d+/, `!${colL(cols.sum)}${itog.row}`), result: t.total };
    }));
  }
  const out = await wb.xlsx.writeBuffer();
  return { name: `Счет на оплату № ${inv} от ${ruDate(b.date)}.xlsx`, blob: new Blob([out]) };
}
