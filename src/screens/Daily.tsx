import { useEffect, useMemo, useState } from 'react';
import { SaveBadge, toast } from '../App';
import { activeIn, addDays, koDate, kzNow, logWorkers, messengerText } from '../domain/rules';
import type { DailyLog, RoleCount, WorkerKind } from '../domain/types';
import { WORKER_LABEL } from '../domain/types';
import { setAttendance } from '../store/attendance';
import { currentSite, deletePhoto, getPhoto, putPhoto, shrinkImage, uid, update, useDB } from '../store/repo';

const KINDS: WorkerKind[] = ['localSkilled', 'localHelper', 'korean'];

export function Daily() {
  const db = useDB();
  const site = currentSite(db)!;
  const today = kzNow().date;
  const [date, setDate] = useState(today);
  const scopes = db.scopes.filter((s) => s.siteId === site.id);
  const id = `${site.id}:${date}`;
  const saved = db.logs.find((l) => l.id === id);

  // 새 일보: 고정 인원, 직전 일보의 작업자 수, 직전 일보의 명일 계획으로 미리 채움
  const fresh = useMemo<DailyLog>(() => {
    const prev = db.logs.filter((l) => l.siteId === site.id && l.date < date).sort((a, b) => b.date.localeCompare(a.date))[0];
    return {
      id, siteId: site.id, date,
      staff: [
        ...site.fixedStaff.map((s) => ({ ...s })),
        // 전날 일보에서 추가했던 역할은 다음 날에도 이어서 보여준다
        ...(prev?.staff ?? []).filter((x) => !site.fixedStaff.some((f) => f.role === x.role)).map((x) => ({ ...x })),
      ],
      workers: prev ? { ...prev.workers } : { localSkilled: 0, localHelper: 0, korean: 0 },
      extraWorkers: (prev?.extraWorkers ?? []).map((x) => ({ ...x })),
      lines: (prev?.tomorrow.length ? prev.tomorrow : ['']).map((text) => ({ scopeId: null, text, people: null })),
      tomorrow: [''], photoIds: [], status: 'draft', updatedAt: '',
    };
  }, [id, date, site, db.logs]);
  const log = saved ?? fresh;

  const save = (patch: Partial<DailyLog> | ((cur: DailyLog) => Partial<DailyLog>)) =>
    update((d) => {
      const cur = d.logs.find((l) => l.id === id) ?? log;
      const next = { ...cur, ...(typeof patch === 'function' ? patch(cur) : patch), updatedAt: new Date().toISOString() };
      return { ...d, logs: d.logs.some((l) => l.id === id) ? d.logs.map((l) => (l.id === id ? next : l)) : [...d.logs, next] };
    });

  const text = messengerText(log);
  const total = logWorkers(log);
  const extras = log.extraWorkers ?? [];
  const [newName, setNewName] = useState('');
  const [newKind, setNewKind] = useState<'staff' | 'worker'>('worker');
  const clamp = (v: number) => Math.max(0, Math.min(100, v || 0));
  const setStaff = (i: number, v: number) => save({ staff: log.staff.map((x, j) => (j === i ? { ...x, count: clamp(v) } : x)) });
  const setExtra = (i: number, v: number) => save({ extraWorkers: extras.map((x, j) => (j === i ? { ...x, count: clamp(v) } : x)) });
  function addRole(e: React.FormEvent) {
    e.preventDefault();
    const name = newName.trim();
    if (!name) return toast('추가할 역할 이름을 적어 주세요');
    const taken = [...log.staff.map((x) => x.role), ...extras.map((x) => x.role), ...KINDS.map((k) => WORKER_LABEL[k])];
    if (taken.includes(name)) return toast('이미 있는 이름입니다. 숫자만 바꿔 주세요');
    const row: RoleCount = { role: name, count: 1 };
    if (newKind === 'staff') save({ staff: [...log.staff, row] });
    else save({ extraWorkers: [...extras, row] });
    setNewName('');
    toast(`${name} 1명을 추가했습니다`);
  }
  const fixedRoles = new Set(site.fixedStaff.map((f) => f.role));
  // 노무비 명세서 명단: 이름에 체크하면 출근 기록과 작업자 수가 같이 바뀐다
  const roster = db.workers.filter((w) => w.siteId === site.id && activeIn(w, date.slice(0, 7)) && (!w.leftOn || w.leftOn >= date));
  const present = new Set(log.present ?? []);
  const nightSet = new Set(log.night ?? []);
  const byName = present.size > 0;
  const assigned = log.lines.reduce((s, l) => s + (l.people ?? 0), 0);
  const setWorker = (k: WorkerKind, v: number) => save({ workers: { ...log.workers, [k]: Math.max(0, Math.min(100, v || 0)) } });

  async function copyAndSave() {
    if (!log.lines.some((l) => l.text.trim())) return toast('작업내용을 한 줄 이상 적어 주세요');
    save({ status: log.status === 'draft' ? 'done' : log.status });
    try {
      await navigator.clipboard.writeText(text);
      toast('저장하고 메신저용 텍스트를 복사했습니다');
    } catch {
      toast('저장했습니다. 이 브라우저는 자동 복사를 막아서 텍스트를 직접 선택해 복사하세요');
    }
  }

  async function addPhotos(files: FileList | null) {
    if (!files?.length) return;
    const ids: string[] = [];
    for (const f of Array.from(files)) {
      try {
        const pid = uid();
        await putPhoto(pid, await shrinkImage(f));
        ids.push(pid);
        update((d) => ({ ...d, photos: [...d.photos, { id: pid, siteId: site.id, date, scopeId: null, caption: '' }] }));
      } catch {
        toast(`${f.name}: 사진을 읽지 못했습니다`);
      }
    }
    if (ids.length) save((cur) => ({ photoIds: [...cur.photoIds, ...ids] }));
  }
  function removePhoto(pid: string) {
    deletePhoto(pid);
    save((cur) => ({ photoIds: cur.photoIds.filter((x) => x !== pid) }));
    update((d) => ({ ...d, photos: d.photos.filter((p) => p.id !== pid) }));
  }

  const statusLabel = { draft: '작성 중 (자동 저장)', done: '작성 완료', sent: '전달 완료' }[log.status];

  return (
    <>
      <header className="top">
        <div>
          <div className="sub">작업일보 · {saved ? statusLabel : '새 일보'}</div>
          <h1>{koDate(date)} 작업일보</h1>
        </div>
        <div className="row" style={{ gap: 8, alignItems: 'center' }}>
          <button className="btn" onClick={() => setDate(addDays(date, -1))} aria-label="전날">‹</button>
          <input type="date" value={date} max={today} onChange={(e) => e.target.value && e.target.value <= today && setDate(e.target.value)} aria-label="날짜" />
          <button className="btn" onClick={() => setDate(addDays(date, 1))} disabled={date >= today} aria-label="다음날">›</button>
          <SaveBadge />
        </div>
      </header>

      <div className="row">
        <div className="grow" style={{ flex: '3 1 460px', display: 'flex', flexDirection: 'column', gap: 16 }}>
          <section className="panel" aria-label="투입인원">
            <h2>투입인원</h2>
            <details open={log.staff.some((x) => !fixedRoles.has(x.role)) || undefined}>
              <summary style={{ cursor: 'pointer' }}>관리 인원 {log.staff.reduce((s, x) => s + x.count, 0)}명 (현장 정보의 고정 인원에서 채움 · 바뀐 날만 고치세요)</summary>
              <div className="grid3" style={{ marginTop: 10 }}>
                {log.staff.map((s, i) => (
                  <div key={s.role} className="inl">
                    <label htmlFor={`staff-${i}`}>{s.role}</label>
                    <span className="row" style={{ gap: 4, flexWrap: 'nowrap' }}>
                      <input id={`staff-${i}`} type="number" min={0} max={100} value={s.count} onChange={(e) => setStaff(i, +e.target.value)} />
                      {!fixedRoles.has(s.role) && <button type="button" className="btn" aria-label={`${s.role} 빼기`} onClick={() => save({ staff: log.staff.filter((_, j) => j !== i) })}>✕</button>}
                    </span>
                  </div>
                ))}
              </div>
            </details>
            <div className="grid3 pc-only" style={{ borderTop: '1px solid #eee', paddingTop: 12 }}>
              {KINDS.map((k) => (
                <label key={k} className="inl">{WORKER_LABEL[k]}
                  <input type="number" min={0} max={100} value={log.workers[k]} readOnly={byName} title={byName ? '이름 체크로 자동 계산됩니다' : undefined} style={byName ? { background: 'var(--soft)' } : undefined} onChange={(e) => setWorker(k, +e.target.value)} />
                </label>
              ))}
              {extras.map((x, i) => (
                <div key={x.role} className="inl">
                  <label htmlFor={`extra-${i}`}>{x.role}</label>
                  <span className="row" style={{ gap: 4, flexWrap: 'nowrap' }}>
                    <input id={`extra-${i}`} type="number" min={0} max={100} value={x.count} onChange={(e) => setExtra(i, +e.target.value)} />
                    <button type="button" className="btn" aria-label={`${x.role} 빼기`} onClick={() => save({ extraWorkers: extras.filter((_, j) => j !== i) })}>✕</button>
                  </span>
                </div>
              ))}
            </div>
            <div className="m-only" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {KINDS.map((k) => (
                <div key={k} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>{WORKER_LABEL[k]}
                  <div className="stepper">
                    <button type="button" aria-label={`${WORKER_LABEL[k]} 빼기`} disabled={byName} onClick={() => setWorker(k, log.workers[k] - 1)}>−</button>
                    <b>{log.workers[k]}</b>
                    <button type="button" aria-label={`${WORKER_LABEL[k]} 더하기`} disabled={byName} onClick={() => setWorker(k, log.workers[k] + 1)}>+</button>
                  </div>
                </div>
              ))}
              {extras.map((x, i) => (
                <div key={x.role} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>{x.role}
                  <div className="stepper">
                    <button type="button" aria-label={`${x.role} 빼기`} onClick={() => (x.count <= 1 ? save({ extraWorkers: extras.filter((_, j) => j !== i) }) : setExtra(i, x.count - 1))}>−</button>
                    <b>{x.count}</b>
                    <button type="button" aria-label={`${x.role} 더하기`} onClick={() => setExtra(i, x.count + 1)}>+</button>
                  </div>
                </div>
              ))}
            </div>
            {roster.length > 0 ? (
              <details className="roster" open>
                <summary>이름으로 체크 · 출근 {present.size} / {roster.length}명{byName ? ' (작업자 수 자동)' : ''}</summary>
                <div className="roster-grid">
                  {roster.map((w) => (
                    <div key={w.id} className={`roster-row ${present.has(w.id) ? 'on' : ''}`}>
                      <label title={WORKER_LABEL[w.kind]}><input type="checkbox" checked={present.has(w.id)} onChange={(e) => setAttendance(site, date, w.id, 'day', e.target.checked, log)} /> <span className="rn">{w.name}<small className="sub">{WORKER_LABEL[w.kind]}</small></span></label>
                      <label className="sub"><input type="checkbox" checked={nightSet.has(w.id)} onChange={(e) => setAttendance(site, date, w.id, 'night', e.target.checked, log)} /> 야간</label>
                    </div>
                  ))}
                </div>
              </details>
            ) : (
              <p className="sub">⑧ 노무비 명세서에 작업자 명단을 등록하면 여기서 이름으로 출근 체크를 할 수 있습니다.</p>
            )}
            <form className="addrole" onSubmit={addRole}>
              <input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="추가할 인원 (예: 용접 기능공, 통역 2)" aria-label="추가할 인원 이름" />
              <select value={newKind} onChange={(e) => setNewKind(e.target.value as 'staff' | 'worker')} aria-label="구분">
                <option value="worker">작업자로 (합계에 포함)</option>
                <option value="staff">관리 인원으로 (통역·감독 등)</option>
              </select>
              <button className="btn">+ 추가</button>
            </form>
            <div style={{ textAlign: 'right', fontWeight: 700 }}>작업자 합계 {total}명</div>
          </section>

          <section className="panel" aria-label="작업내용">
            <h2>작업내용</h2>
            <div className="sub">작업범위를 고르면 인력 실적이 그 범위에 쌓입니다. 인원을 비우면 작업자를 범위가 있는 줄에 똑같이 나눕니다. {assigned > 0 && <b style={{ color: assigned > total ? 'var(--red)' : undefined }}>배정 {assigned} / {total}명</b>}</div>
            {log.lines.map((l, i) => {
              const set = (p: Partial<typeof l>) => save({ lines: log.lines.map((x, j) => (j === i ? { ...x, ...p } : x)) });
              return (
                <div key={i} className="wline">
                  <select aria-label={`작업범위 ${i + 1}`} value={l.scopeId ?? ''} onChange={(e) => set({ scopeId: e.target.value || null })}>
                    <option value="">작업범위 선택</option>
                    {scopes.map((s) => <option key={s.id} value={s.id}>{s.location} · {s.workType}</option>)}
                  </select>
                  <input aria-label={`작업내용 ${i + 1}`} value={l.text} placeholder="위치 + 작업 (예: 3층 전등배관 작업)" onChange={(e) => set({ text: e.target.value })} />
                  <input aria-label={`인원 ${i + 1}`} type="number" min={0} placeholder="인원" value={l.people ?? ''} onChange={(e) => set({ people: e.target.value === '' ? null : Math.max(0, +e.target.value) })} />
                  <button type="button" className="btn" aria-label={`${i + 1}행 삭제`} onClick={() => save({ lines: log.lines.filter((_, j) => j !== i) })}>×</button>
                </div>
              );
            })}
            <button type="button" className="btn dashed" style={{ alignSelf: 'flex-start' }} onClick={() => save({ lines: [...log.lines, { scopeId: null, text: '', people: null }] })}>+ 작업 추가</button>
          </section>

          <section className="panel" aria-label="명일작업 계획">
            <h2>명일작업 계획</h2>
            <textarea rows={3} value={log.tomorrow.join('\n')} placeholder="한 줄에 하나씩" onChange={(e) => save({ tomorrow: e.target.value.split('\n') })} />
          </section>

          <section className="panel" aria-label="사진">
            <h2>사진 ({log.photoIds.length}장)</h2>
            <div className="photos">
              {log.photoIds.map((pid) => <Photo key={pid} id={pid} onRemove={() => removePhoto(pid)} />)}
            </div>
            <label className="btn" style={{ textAlign: 'center' }}>사진 찍기 / 고르기
              <input type="file" accept="image/*" multiple hidden onChange={(e) => { addPhotos(e.target.files); e.target.value = ''; }} />
            </label>
          </section>
        </div>

        <aside className="panel" style={{ flex: '2 1 300px', position: 'sticky', top: 16 }} aria-label="메신저용 텍스트">
          <h2>메신저용 텍스트</h2>
          <pre className="msg">{text}</pre>
          <button className="btn primary big pc-only" onClick={copyAndSave}>저장하고 텍스트 복사</button>
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="btn" style={{ flex: 1 }} disabled={log.status !== 'done'} onClick={() => { save({ status: 'sent' }); toast('전달 완료로 표시했습니다'); }}>전달 완료 표시</button>
          </div>
        </aside>
      </div>

      <div className="sticky-foot">
        <button className="btn primary" onClick={copyAndSave}>저장하고 복사</button>
      </div>
    </>
  );
}

function Photo({ id, onRemove }: { id: string; onRemove: () => void }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let u: string | null = null;
    getPhoto(id).then((b) => { if (b) { u = URL.createObjectURL(b); setUrl(u); } });
    return () => { if (u) URL.revokeObjectURL(u); };
  }, [id]);
  return (
    <figure>
      {url && <img src={url} alt="현장 사진" />}
      <button type="button" aria-label="사진 삭제" onClick={onRemove}>×</button>
    </figure>
  );
}
