// ⑧ 노무비 사용 내역서 (뼈대): 작업일보에서 모은 인원을 월별·날짜별 인일로 정리한다.
// 금액(직종별 일당 × 인일)과 엑셀 양식은 사용자 샘플을 받은 뒤 추가한다.
import { useState } from 'react';
import { SaveBadge } from '../App';
import { koDate, kzNow, logWorkers } from '../domain/rules';
import { WORKER_LABEL, type WorkerKind } from '../domain/types';
import { currentSite, useDB } from '../store/repo';

const KINDS: WorkerKind[] = ['localSkilled', 'localHelper', 'korean'];
const STATUS = { draft: '작성 중', done: '작성 완료', sent: '전달 완료' } as const;

export function Labor() {
  const db = useDB();
  const site = currentSite(db)!;
  const [month, setMonth] = useState(kzNow().date.slice(0, 7));
  const logs = db.logs
    .filter((l) => l.siteId === site.id && l.date.startsWith(month))
    .sort((a, b) => a.date.localeCompare(b.date));
  const staffOf = (l: (typeof logs)[number]) => l.staff.reduce((s, x) => s + x.count, 0);
  const extraOf = (l: (typeof logs)[number]) => (l.extraWorkers ?? []).reduce((s, x) => s + x.count, 0);
  const sum = (f: (l: (typeof logs)[number]) => number) => logs.reduce((s, l) => s + f(l), 0);
  const extraNames = [...new Set(logs.flatMap((l) => (l.extraWorkers ?? []).map((x) => x.role)))];

  return (
    <>
      <header className="top">
        <div>
          <div className="sub">노무비 사용 내역서 · {site.name}</div>
          <h1>{month.replace('-', '년 ')}월 투입 인일 {sum(logWorkers) + sum(staffOf)}인일</h1>
        </div>
        <div className="row" style={{ gap: 8, alignItems: 'center' }}>
          <input type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} aria-label="월 선택" />
          <SaveBadge />
        </div>
      </header>

      <div className="note">
        작업일보에 적은 인원을 그대로 모은 화면입니다. 직종별 일당을 넣어 <b>금액</b>을 계산하는 부분과 <b>엑셀 내려받기</b>는
        실제로 쓰시는 노무비 내역서 양식을 받은 뒤 그 모양대로 만들 예정입니다.
      </div>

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
