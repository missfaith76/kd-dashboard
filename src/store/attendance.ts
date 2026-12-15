// 출근 체크: 작업일보와 노무비 명세서가 같은 기록(일보의 present/night)을 쓴다.
import { countsFromPresent } from '../domain/rules';
import type { DailyLog, Site } from '../domain/types';
import { update } from './repo';

/** 일보가 아직 없는 날짜에 명세서에서 체크하면 "작성 중" 일보를 만든다 */
export function blankLog(site: Site, date: string): DailyLog {
  return {
    id: `${site.id}:${date}`, siteId: site.id, date,
    staff: site.fixedStaff.map((s) => ({ ...s })),
    workers: { localSkilled: 0, localHelper: 0, korean: 0 }, extraWorkers: [],
    lines: [], present: [], night: [], tomorrow: [], photoIds: [], status: 'draft', updatedAt: '',
  };
}

export function setAttendance(site: Site, date: string, workerId: string, which: 'day' | 'night', on: boolean, base?: DailyLog) {
  update((d) => {
    const id = `${site.id}:${date}`;
    const cur = d.logs.find((l) => l.id === id) ?? base ?? blankLog(site, date);
    const key = which === 'day' ? 'present' : 'night';
    const list = new Set(cur[key] ?? []);
    if (on) list.add(workerId); else list.delete(workerId);
    const next: DailyLog = { ...cur, [key]: [...list], updatedAt: new Date().toISOString() };
    // 이름 체크를 쓰는 날은 직종별 작업자 수를 명단에서 다시 센다
    if (which === 'day') {
      const siteWorkers = d.workers.filter((w) => w.siteId === site.id);
      next.workers = countsFromPresent(next.present ?? [], siteWorkers);
    }
    return { ...d, logs: d.logs.some((l) => l.id === id) ? d.logs.map((l) => (l.id === id ? next : l)) : [...d.logs, next] };
  });
}
