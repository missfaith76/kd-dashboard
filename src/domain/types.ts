// 데이터 정의: docs/00-결정사항-총정리.md 3장

export type WorkerKind = 'localSkilled' | 'localHelper' | 'korean';
export const WORKER_LABEL: Record<WorkerKind, string> = {
  localSkilled: '현지 기능공',
  localHelper: '현지 보조공',
  korean: '한국인',
};

export const DEFAULT_ROLES = [
  '현장소장&법인장',
  '공사부장',
  '매니저',
  '현장통역',
  '운전기사&자재담당',
  '엔지니어',
];

export interface RoleCount {
  role: string;
  count: number;
}

export interface Site {
  id: string;
  name: string;
  client: string; // 발주처
  contractor: string; // 원청
  city: string;
  startDate: string; // YYYY-MM-DD
  fixedStaff: RoleCount[];
  holidays: string[]; // 휴무일 YYYY-MM-DD
  /** 출납부 월초 이월금액을 직접 정한 달 (가져온 엑셀 값 등). 없으면 전월 잔액을 이어받음 */
  cashOpenings?: Record<string, number>;
  /** 등록한 기성 양식 파일 이름 (파일은 IndexedDB) */
  billTemplates?: { act?: string; invoice?: string };
}

export interface Scope {
  id: string;
  siteId: string;
  location: string; // 위치
  workType: string; // 공종
  worker: WorkerKind; // 직종
  plannedPeople: number;
  plannedDays: number;
}

export interface WorkLine {
  scopeId: string | null;
  text: string; // 위치+작업
  people: number | null; // 이 작업에 배정한 작업자 수 (비우면 작업자 합계를 범위가 있는 줄에 똑같이 나눔)
}

export type DailyStatus = 'draft' | 'done' | 'sent';

export interface DailyLog {
  id: string; // `${siteId}:${date}` (현장·날짜당 하나)
  siteId: string;
  date: string;
  staff: RoleCount[];
  workers: Record<WorkerKind, number>;
  /** 기본 3직종 외에 그날 추가한 작업자 (예: 용접 기능공). 작업자 합계에 들어간다. */
  extraWorkers?: RoleCount[];
  lines: WorkLine[];
  /** 이름으로 체크한 출근자 (작업자 id). 있으면 작업자 수를 이 명단에서 자동 계산 */
  present?: string[];
  /** 야간 근무자 (작업자 id) */
  night?: string[];
  tomorrow: string[];
  photoIds: string[];
  status: DailyStatus;
  updatedAt: string;
}

export type Source = 'local' | 'korea';

export interface Material {
  id: string;
  siteId: string;
  name: string;
  spec: string;
  unit: string;
  qty: number;
  quotedPrice: number; // KZT
  actualPrice: number | null;
  source: Source;
  shippingCost: number | null;
  shippingInQuote: boolean;
  boughtOn: string | null;
  receiptPhotoId: string | null;
}

export interface PhotoMeta {
  id: string;
  siteId: string;
  date: string;
  scopeId: string | null;
  caption: string;
}

/** 노무비 명세서용 작업자 명단 (현장별) */
export interface Worker {
  id: string;
  siteId: string;
  name: string; // 이름 (한국어 표기)
  nameRu: string; // ИМЯ
  kind: WorkerKind;
  monthlyWage: number; // 월급 (기준), KZT
  leftOn: string | null; // 퇴사일
}

/** 한 사람의 그달 수동 항목 */
export interface PayRow {
  overtime: number; // 초과수당(야간) 금액
  fixedPay: number; // 출근과 관계없는 고정 지급액
  advance: number; // 통장급여 (аванс)
  daysOverride: number | null; // 출근일 직접 수정
}

/** 월별 노무비 명세서 */
export interface Timesheet {
  id: string; // `${siteId}:${YYYY-MM}`
  siteId: string;
  month: string; // YYYY-MM
  baseDays: number; // 기준일수 (기본: 그 달 일수)
  rows: Record<string, PayRow>; // workerId → 항목
}

/** 출납부 한 줄 */
export interface CashEntry {
  id: string;
  siteId: string;
  date: string; // YYYY-MM-DD
  account: string; // 계정과목
  memo: string; // 적요
  income: number; // 수입
  expense: number; // 지출
  note: string; // 비고
  order: number; // 같은 날 안의 순서
}

export interface BillItem {
  name: string; // Наименование работ
  unit: string; // Ед. (예: Усл)
  qty: number;
  net: number; // 부가세 제외 단가
}
export type BillStatus = 'draft' | 'submitted' | 'approved' | 'paid';
/** 기성 1회 (Р-1 완료작업확인서 + 청구서) */
export interface Bill {
  id: string;
  siteId: string;
  number: string; // 문서 번호 (예: 00000000004)
  date: string; // 작성일
  contract: string; // 계약 (예: Договор № … от …)
  items: BillItem[];
  vatRate: number;
  status: BillStatus;
  submittedOn: string | null;
  paidOn: string | null;
  memo: string;
}
