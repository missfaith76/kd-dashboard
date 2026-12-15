// 계산 규칙: docs/00-결정사항-총정리.md 4장 (상태와 경고)
import type { DailyLog, Material, PayRow, Scope, Site, Timesheet, Worker, WorkerKind } from './types';

export const PRICE_TOLERANCE = 0.05; // 단가 초과 +5%
export const LABOR_TOLERANCE = 0.1; // 인력 초과 +10%
export const LOG_DEADLINE_HOUR = 9; // 일보 미작성 경고 09:00
export const KZ_UTC_OFFSET_HOURS = 5; // 카자흐스탄 단일 시간대 (UTC+5)

const WEEKDAY = ['일', '월', '화', '수', '목', '금', '토'];

/** 카자흐스탄 현지 시각 기준 날짜(YYYY-MM-DD)와 시(hour) */
export function kzNow(now: Date = new Date()): { date: string; hour: number } {
  const t = new Date(now.getTime() + KZ_UTC_OFFSET_HOURS * 3600_000);
  const date = t.toISOString().slice(0, 10);
  return { date, hour: t.getUTCHours() };
}

function parseYmd(d: string) {
  const [y, m, day] = d.split('-').map(Number);
  return { y, m, day, dow: new Date(Date.UTC(y, m - 1, day)).getUTCDay() };
}

/** "2026년 12월07일(월)" — 실제 메신저 일보 표기 */
export function koDate(d: string): string {
  const { y, m, day, dow } = parseYmd(d);
  return `${y}년 ${m}월${String(day).padStart(2, '0')}일(${WEEKDAY[dow]})`;
}

export function addDays(d: string, n: number): string {
  const { y, m, day } = parseYmd(d);
  return new Date(Date.UTC(y, m - 1, day + n)).toISOString().slice(0, 10);
}

/** 근무일: 월~토, 휴무일 제외 */
export function isWorkday(site: Site, d: string): boolean {
  return parseYmd(d).dow !== 0 && !site.holidays.includes(d);
}

export function workerTotal(w: Record<WorkerKind, number>): number {
  return (w.localSkilled || 0) + (w.localHelper || 0) + (w.korean || 0);
}

/** 일보 하나의 작업자 합계: 기본 3직종 + 추가 작업자 */
export function logWorkers(log: Pick<DailyLog, 'workers' | 'extraWorkers'>): number {
  return workerTotal(log.workers) + (log.extraWorkers ?? []).reduce((s, x) => s + (x.count || 0), 0);
}

export function messengerText(log: DailyLog): string {
  const lines: string[] = [`${koDate(log.date)}작업일보`, '[ 투입인원 ]'];
  for (const s of log.staff) if (s.count > 0) lines.push(`${s.role} : ${s.count}명`);
  lines.push(`작업자: ${logWorkers(log)}명`, '', '[작업내용]');
  for (const l of log.lines) if (l.text.trim()) lines.push(`-. ${l.text.trim()}`);
  lines.push('', '[ 명일작업 계획]');
  for (const t of log.tomorrow) if (t.trim()) lines.push(`-. ${t.trim()}`);
  return lines.join('\n');
}

// ---------- 자재 단가 ----------
/** extra = 견적에 없던 자재 (견적 단가 0): 그대로 숨은 원가 */
export type PriceState = 'missing' | 'ok' | 'over' | 'shipping' | 'extra';

export function priceDiff(m: Material): number | null {
  if (m.actualPrice == null || m.quotedPrice <= 0) return null;
  return (m.actualPrice - m.quotedPrice) / m.quotedPrice;
}

export function shippingMissing(m: Material): boolean {
  return m.source === 'korea' && !m.shippingInQuote;
}

/** 표에 보이는 대표 상태: 미입력 → 초과 → 운송비 누락 → 정상 */
export function priceState(m: Material): PriceState {
  if (m.quotedPrice <= 0) return 'extra';
  const d = priceDiff(m);
  if (d == null) return 'missing';
  if (d > PRICE_TOLERANCE) return 'over';
  if (shippingMissing(m)) return 'shipping';
  return 'ok';
}

/** 구매 금액 가중 평균 오차 (구매가 입력된 품목만) */
export function averagePriceGap(ms: Material[]): number | null {
  let quoted = 0;
  let actual = 0;
  for (const m of ms) {
    if (m.actualPrice == null || m.quotedPrice <= 0) continue;
    quoted += m.quotedPrice * m.qty;
    actual += m.actualPrice * m.qty;
  }
  return quoted > 0 ? (actual - quoted) / quoted : null;
}

// ---------- 인력 ----------
/** 작업범위별 실제 인일. 줄에 인원이 없으면 작업자 합계를 범위가 지정된 줄에 똑같이 나눈다. */
export function actualPersonDays(logs: DailyLog[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const log of logs) {
    if (log.status === 'draft') continue;
    const scoped = log.lines.filter((l) => l.scopeId);
    if (!scoped.length) continue;
    const assigned = scoped.reduce((s, l) => s + (l.people ?? 0), 0);
    const unassigned = scoped.filter((l) => l.people == null);
    const rest = Math.max(logWorkers(log) - assigned, 0);
    const share = unassigned.length ? rest / unassigned.length : 0;
    for (const l of scoped) {
      const v = l.people ?? share;
      out.set(l.scopeId!, (out.get(l.scopeId!) ?? 0) + v);
    }
  }
  return out;
}

export interface ScopeLabor {
  scope: Scope;
  planned: number;
  actual: number;
  diff: number | null; // (실제-계획)/계획
  over: boolean;
}

export function scopeLabor(scopes: Scope[], logs: DailyLog[]): ScopeLabor[] {
  const act = actualPersonDays(logs);
  return scopes.map((scope) => {
    const planned = scope.plannedPeople * scope.plannedDays;
    const actual = Math.round((act.get(scope.id) ?? 0) * 10) / 10;
    const diff = planned > 0 ? (actual - planned) / planned : null;
    return { scope, planned, actual, diff, over: diff != null && diff > LABOR_TOLERANCE };
  });
}

// ---------- 오늘 화면 경고 ----------
export interface Warning {
  kind: 'noLog' | 'labor' | 'price' | 'shipping';
  title: string;
  detail: string;
  target: 'daily' | 'materials' | 'site';
}

export function warnings(
  site: Site,
  logs: DailyLog[],
  materials: Material[],
  scopes: Scope[],
  now: Date = new Date(),
): Warning[] {
  const out: Warning[] = [];
  const { date, hour } = kzNow(now);
  const today = logs.find((l) => l.date === date);
  if (isWorkday(site, date) && hour >= LOG_DEADLINE_HOUR && (!today || today.status === 'draft')) {
    out.push({ kind: 'noLog', title: '일보 미작성', detail: `${LOG_DEADLINE_HOUR}:00 지남 → 작성하기`, target: 'daily' });
  }
  for (const s of scopeLabor(scopes, logs).filter((x) => x.over)) {
    out.push({
      kind: 'labor',
      title: '인력 초과',
      detail: `${s.scope.location} ${s.scope.workType} +${Math.round(s.diff! * 100)}% (계획 ${s.planned} · 실제 ${s.actual}인일)`,
      target: 'site',
    });
  }
  const over = materials.filter((m) => priceState(m) === 'over');
  if (over.length) out.push({ kind: 'price', title: '단가 초과', detail: `자재 ${over.length}품목 · ${over[0].name} 외`, target: 'materials' });
  const ship = materials.filter(shippingMissing);
  if (ship.length) out.push({ kind: 'shipping', title: '운송비 누락', detail: `한국 조달 ${ship.length}품목 · 견적 미포함`, target: 'materials' });
  return out;
}

export function fmtKzt(n: number): string {
  return Math.round(n).toLocaleString('ko-KR');
}
export function fmtPct(x: number): string {
  const v = Math.round(x * 1000) / 10;
  return `${v > 0 ? '+' : ''}${v}%`;
}

// ---------- 노무비 명세서 (ТАБЕЛЬ) ----------
export const daysInMonth = (month: string) => {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
};
/** 토·일 (명세서의 노란 칸) */
export const isWeekend = (date: string) => {
  const w = new Date(`${date}T00:00:00Z`).getUTCDay();
  return w === 0 || w === 6;
};
export const EMPTY_PAY: PayRow = { overtime: 0, fixedPay: 0, advance: 0, daysOverride: null };

/** 이름 체크가 있으면 작업자 수를 명단에서 다시 센다 (추가 작업자는 그대로) */
export function countsFromPresent(present: string[], workers: Worker[]): Record<WorkerKind, number> {
  const c: Record<WorkerKind, number> = { localSkilled: 0, localHelper: 0, korean: 0 };
  for (const id of present) {
    const w = workers.find((x) => x.id === id);
    if (w) c[w.kind] += 1;
  }
  return c;
}

/** 그달에 명세서에 나올 사람: 퇴사일이 그달 1일 이후거나 없는 사람 */
export const activeIn = (w: Worker, month: string) => !w.leftOn || w.leftOn >= `${month}-01`;

export interface PayLine {
  worker: Worker;
  day: Set<number>; // 출근한 날짜(일)
  night: Set<number>;
  days: number; // 출근일 (수정값 우선)
  subtotal: number; // 소계(일할) = 월급 × 출근일 ÷ 기준일수
  overtime: number;
  fixedPay: number;
  total: number; // 노무비 총계
  advance: number; // 통장급여 = 직접 입력 + 출납부 가불
  advanceManual: number;
  advanceCash: number;
  net: number; // 실수령 = 총계 − 통장급여
}

/** 출납부의 "현지인인건비 · ○○ 가불" 지출을 사람별로 합친다 (적요에 이름과 "가불"이 들어간 줄) */
export function cashAdvances(month: string, workers: Worker[], cash: { date: string; account: string; memo: string; expense: number }[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const c of cash) {
    if (!c.date.startsWith(month) || c.account !== '현지인인건비' || !c.memo.includes('가불')) continue;
    const w = workers.find((x) => x.name && c.memo.includes(x.name));
    if (w) out[w.id] = (out[w.id] ?? 0) + c.expense;
  }
  return out;
}

export function payLines(month: string, workers: Worker[], logs: DailyLog[], sheet: Timesheet | undefined, cashAdv: Record<string, number> = {}): PayLine[] {
  const base = sheet?.baseDays || daysInMonth(month);
  const mlogs = logs.filter((l) => l.date.startsWith(month));
  return workers.filter((w) => activeIn(w, month)).map((worker) => {
    const day = new Set<number>();
    const night = new Set<number>();
    for (const l of mlogs) {
      const d = Number(l.date.slice(8, 10));
      if (l.present?.includes(worker.id)) day.add(d);
      if (l.night?.includes(worker.id)) night.add(d);
    }
    const r = { ...EMPTY_PAY, ...sheet?.rows[worker.id] };
    const days = r.daysOverride ?? day.size;
    const subtotal = Math.round((worker.monthlyWage * days) / base);
    const total = subtotal + r.overtime + r.fixedPay;
    const fromCash = cashAdv[worker.id] ?? 0;
    const advance = r.advance + fromCash;
    return { worker, day, night, days, subtotal, overtime: r.overtime, fixedPay: r.fixedPay, total, advance, advanceManual: r.advance, advanceCash: fromCash, net: total - advance };
  });
}
