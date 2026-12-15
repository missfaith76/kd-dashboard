// ⑧ 노무비 > 인일 요약: 작업일보에서 모은 인원을 날짜별 인일로 정리한다.
import { koDate, logWorkers } from '../domain/rules';
import { WORKER_LABEL, type WorkerKind } from '../domain/types';
import { currentSite, useDB } from '../store/repo';

const KINDS: WorkerKind[] = ['localSkilled', 'localHelper', 'korean'];
const STATUS = { draft: '작성 중', done: '작성 완료', sent: '전달 완료' } as const;

export function LaborSummary({ month }: { month: string }) {
  const db = useDB();
  const site = currentSite(db)!;
  const logs = db.logs
    .filter((l) => l.siteId === site.id && l.date.startsWith(month))
    .sort((a, b) => a.date.localeCompare(b.date));
  const staffOf = (l: (typeof logs)[number]) => l.staff.reduce((s, x) => s + x.count, 0);
  const extraOf = (l: (typeof logs)[number]) => (l.extraWorkers ?? []).reduce((s, x) => s + x.count, 0);
  const sum = (f: (l: (typeof logs)[number]) => number) => logs.reduce((s, l) => s + f(l), 0);
  const extraNames = [...new Set(logs.flatMap((l) => (l.extraWorkers ?? []).map((x) => x.role)))];

  return (
    <>
      <p className="sub">작업일보에 적은 인원(관리 인원 포함)을 날짜별로 모은 표입니다. 이 달 합계 {sum(logWorkers) + sum(staffOf)}인일.</p>

      <div className="labor-cards">
        <div className="card"><div className="sub">관리 인원</div><div className="big-num">{sum(staffOf)}<small> 인일</small></div></div>
        {KINDS.map((k) => (
          <div key={k} className="card"><div className="sub">{WORKER_LABEL[k]}</div><div className="big-num">{sum((l) => l.workers[k] || 0)}<small> 인일</small></div></div>
        ))}
        {extraNames.length > 0 && (
          <div className="card"><div className="sub">추가 작업자 ({extraNames.join(', ')})</div><div className="big-num">{sum(extraOf)}<small> 인일</small></div></div>
        )}
      </div>

      <section className="panel tbl" style={{ marginTop: 16, padding: 0, minWidth: 0 }} aria-label="날짜별 투입 인원">
        {logs.length === 0 ? (
          <p className="empty" style={{ padding: 20 }}>이 달에 작성한 작업일보가 없습니다.</p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>날짜</th><th style={{ textAlign: 'right' }}>관리 인원</th>
                {KINDS.map((k) => <th key={k} style={{ textAlign: 'right' }}>{WORKER_LABEL[k]}</th>)}
                <th style={{ textAlign: 'right' }}>추가 작업자</th><th style={{ textAlign: 'right' }}>작업자 합계</th><th>일보 상태</th>
              </tr>
            </thead>
            <tbody>
              {logs.map((l) => (
                <tr key={l.id}>
                  <td>{koDate(l.date)}</td><td style={{ textAlign: 'right' }}>{staffOf(l)}</td>
                  {KINDS.map((k) => <td key={k} style={{ textAlign: 'right' }}>{l.workers[k] || 0}</td>)}
                  <td style={{ textAlign: 'right' }} title={(l.extraWorkers ?? []).map((x) => `${x.role} ${x.count}명`).join(', ')}>{extraOf(l)}</td>
                  <td style={{ textAlign: 'right', fontWeight: 700 }}>{logWorkers(l)}</td>
                  <td className="sub">{STATUS[l.status]}</td>
                </tr>
              ))}
              <tr style={{ fontWeight: 700 }}>
                <td>합계 ({logs.length}일)</td><td style={{ textAlign: 'right' }}>{sum(staffOf)}</td>
                {KINDS.map((k) => <td key={k} style={{ textAlign: 'right' }}>{sum((l) => l.workers[k] || 0)}</td>)}
                <td style={{ textAlign: 'right' }}>{sum(extraOf)}</td><td style={{ textAlign: 'right' }}>{sum(logWorkers)}</td><td />
              </tr>
            </tbody>
          </table>
        )}
      </section>
    </>
  );
}
