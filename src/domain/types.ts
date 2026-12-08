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
