// 견적 엑셀 가져오기: 구조 설계서 5-A. 하나라도 틀리면 아무것도 저장하지 않는다.
import * as XLSX from 'xlsx';
import type { Material, Scope, WorkerKind } from './types';

export const MAT_SHEET = '자재';
export const SCOPE_SHEET = '작업범위';
export const MAT_COLS = ['자재명', '규격', '단위', '수량', '견적 단가(KZT)', '구매 예정처(현지/한국)', '운송비 견적 포함(예/아니오)'];
export const SCOPE_COLS = ['위치', '공종', '직종(현지 기능공/현지 보조공/한국인)', '계획 인원', '계획 일수'];

const WORKER_BY_LABEL: Record<string, WorkerKind> = {
  '현지 기능공': 'localSkilled',
  '현지인 기능공': 'localSkilled',
  '현지 보조공': 'localHelper',
  '현지인 보조공': 'localHelper',
  한국인: 'korean',
};

export interface ImportError {
  sheet: string;
  row: number; // 엑셀 행 번호 (머리글 = 1)
  col: string; // 열 이름
  msg: string;
}

export type ImportResult =
  | { ok: true; materials: Omit<Material, 'id' | 'siteId'>[]; scopes: Omit<Scope, 'id' | 'siteId'>[] }
  | { ok: false; errors: ImportError[] };

type Row = unknown[];

function rows(wb: XLSX.WorkBook, name: string): Row[] | null {
  const ws = wb.Sheets[name];
  if (!ws) return null;
  return XLSX.utils.sheet_to_json<Row>(ws, { header: 1, blankrows: false, defval: '' });
}

const str = (v: unknown) => String(v ?? '').trim();
function num(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  const s = str(v).replace(/[\s,]/g, '');
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

export function parseQuote(data: ArrayBuffer, workTypes: string[]): ImportResult {
  let wb: XLSX.WorkBook;
  try {
    wb = XLSX.read(data, { type: 'array' });
  } catch {
    return { ok: false, errors: [{ sheet: '-', row: 0, col: '-', msg: '엑셀 파일을 읽을 수 없습니다' }] };
  }
  const errors: ImportError[] = [];
  const materials: Omit<Material, 'id' | 'siteId'>[] = [];
  const scopes: Omit<Scope, 'id' | 'siteId'>[] = [];

  const mr = rows(wb, MAT_SHEET);
  const sr = rows(wb, SCOPE_SHEET);
  if (!mr) errors.push({ sheet: MAT_SHEET, row: 0, col: '-', msg: `"${MAT_SHEET}" 시트가 없습니다. 양식을 내려받아 쓰세요` });
  if (!sr) errors.push({ sheet: SCOPE_SHEET, row: 0, col: '-', msg: `"${SCOPE_SHEET}" 시트가 없습니다. 양식을 내려받아 쓰세요` });
  if (!mr || !sr) return { ok: false, errors };

  mr.slice(1).forEach((r, i) => {
    const row = i + 2;
    const e = (c: number, msg: string) => errors.push({ sheet: MAT_SHEET, row, col: MAT_COLS[c], msg });
    const name = str(r[0]);
    if (!name) return e(0, '비어 있음');
    const qty = num(r[3]);
    const price = num(r[4]);
    const src = str(r[5]);
    const ship = str(r[6]);
    if (qty == null || qty <= 0) e(3, '0보다 큰 숫자여야 함');
    if (price == null || price <= 0) e(4, '0보다 큰 숫자여야 함');
    if (!['현지', '한국'].includes(src)) e(5, '"현지" 또는 "한국"');
    if (src === '한국' && !['예', '아니오'].includes(ship)) e(6, '한국 조달이면 "예" 또는 "아니오"');
    materials.push({
      name,
      spec: str(r[1]),
      unit: str(r[2]),
      qty: qty ?? 0,
      quotedPrice: price ?? 0,
      actualPrice: null,
      source: src === '한국' ? 'korea' : 'local',
      shippingCost: null,
      shippingInQuote: ship === '예',
      boughtOn: null,
      receiptPhotoId: null,
    });
  });

  sr.slice(1).forEach((r, i) => {
    const row = i + 2;
    const e = (c: number, msg: string) => errors.push({ sheet: SCOPE_SHEET, row, col: SCOPE_COLS[c], msg });
    const location = str(r[0]);
    if (!location) return e(0, '비어 있음');
    const workType = str(r[1]);
    const worker = WORKER_BY_LABEL[str(r[2])];
    const people = num(r[3]);
    const days = num(r[4]);
    if (!workType) e(1, '비어 있음');
    else if (!workTypes.includes(workType) && workType !== '기타' && !workType.startsWith('기타')) e(1, `목록에 없음 (${workTypes.join(', ')}, 기타)`);
    if (!worker) e(2, '현지 기능공 / 현지 보조공 / 한국인 중 하나');
    if (people == null || people <= 0 || people > 100) e(3, '1~100 사이 숫자');
    if (days == null || days <= 0) e(4, '0보다 큰 숫자');
    scopes.push({ location, workType, worker: worker ?? 'localSkilled', plannedPeople: people ?? 0, plannedDays: days ?? 0 });
  });

  if (!materials.length && !errors.some((x) => x.sheet === MAT_SHEET)) errors.push({ sheet: MAT_SHEET, row: 2, col: '-', msg: '자재가 한 줄도 없습니다' });
  if (!scopes.length && !errors.some((x) => x.sheet === SCOPE_SHEET)) errors.push({ sheet: SCOPE_SHEET, row: 2, col: '-', msg: '작업범위가 한 줄도 없습니다' });
  return errors.length ? { ok: false, errors } : { ok: true, materials, scopes };
}

/** 내려받을 빈 양식 (예시 한 줄씩) */
export function quoteTemplate(): XLSX.WorkBook {
  const wb = XLSX.utils.book_new();
  const m = XLSX.utils.aoa_to_sheet([MAT_COLS, ['케이블 트레이', '300×100', 'm', 120, 4800, '현지', ''], ['UTP CAT6', '305m', '박스', 40, 38000, '한국', '아니오']]);
  const s = XLSX.utils.aoa_to_sheet([SCOPE_COLS, ['지하층', '배관', '현지 기능공', 4, 10], ['3층', '배선', '현지 보조공', 3, 8]]);
  m['!cols'] = MAT_COLS.map(() => ({ wch: 18 }));
  s['!cols'] = SCOPE_COLS.map(() => ({ wch: 22 }));
  XLSX.utils.book_append_sheet(wb, m, MAT_SHEET);
  XLSX.utils.book_append_sheet(wb, s, SCOPE_SHEET);
  return wb;
}
