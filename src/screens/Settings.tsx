import { useCallback, useEffect, useState } from 'react';
import { toast } from '../App';
import { refreshAccess, sb, siteRoleOf, useCloud, type Role } from '../store/cloud';
import { useDB } from '../store/repo';

type SR = 'manager' | 'editor' | 'viewer';
interface U { user_id: string; email: string; created_at: string; last_sign_in_at: string | null; role: Role | null; sites: Record<string, SR> }

const ROLE: Record<Role, string> = { owner: '소유자', manager: '법인장', staff: '직원' };
const SITE_ROLE: Record<SR, string> = { manager: '현장 관리 (금액 포함)', editor: '입력 (금액 제외)', viewer: '보기만 (금액 제외)' };
const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('ko-KR') : '-');

export function Settings() {
  const cloud = useCloud();
  const db = useDB();
  if (!cloud.session) return <div className="panel"><h1>설정</h1><p className="sub">로그인하면 사용자 권한을 관리할 수 있습니다.</p></div>;
  const mySites = db.sites.filter((s) => { const r = siteRoleOf(cloud, s.id); return r === 'owner' || r === 'manager'; });
  if (cloud.role !== 'owner' && !mySites.length) {
    return <div className="panel"><h1>설정</h1><p className="sub">내 권한: {ROLE[cloud.role!]}. 권한을 바꿀 수 있는 현장이 없습니다.</p></div>;
  }
  return <Members myId={cloud.session.user.id} isOwner={cloud.role === 'owner'} sites={mySites.map((s) => ({ id: s.id, name: s.name }))} />;
}

function Members({ myId, isOwner, sites }: { myId: string; isOwner: boolean; sites: { id: string; name: string }[] }) {
  const [list, setList] = useState<U[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmOut, setConfirmOut] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data, error } = await sb!.rpc('list_users');
    if (error) setErr(navigator.onLine ? error.message : '인터넷 연결이 필요합니다');
    else { setErr(null); setList(data as U[]); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const run = async (key: string, fn: string, args: Record<string, unknown>, done: string) => {
    setBusy(key);
    const { error } = await sb!.rpc(fn, args);
    setBusy(null);
    setConfirmOut(null);
    if (error) return toast(`바꾸지 못했습니다: ${error.message}`);
    toast(done);
    void load();
    void refreshAccess();
  };
  const setRole = (u: U, role: 'manager' | 'staff' | null) =>
    run(u.user_id, 'set_role', { target: u.user_id, new_role: role }, role ? `${u.email}: ${ROLE[role]}` : `${u.email}: 권한 회수`);
  const setSiteRole = (u: U, site: { id: string; name: string }, role: SR | null) =>
    run(u.user_id + site.id, 'set_site_role', { site: site.id, target: u.user_id, new_role: role }, `${u.email} · ${site.name}: ${role ? SITE_ROLE[role] : '권한 없음'}`);

  const others = (list ?? []).filter((u) => u.user_id !== myId && u.role !== 'owner');
  const waiting = others.filter((u) => !u.role);
  const members = others.filter((u) => u.role);

  const siteGrid = (u: U) => (
    <div className="site-roles">
      {sites.map((s) => (
        <label key={s.id} className="site-role">
          <span>{s.name}</span>
          <select value={u.sites?.[s.id] ?? ''} disabled={busy === u.user_id + s.id} onChange={(e) => void setSiteRole(u, s, (e.target.value || null) as SR | null)} aria-label={`${u.email} ${s.name} 권한`}>
            <option value="">권한 없음</option>
            <option value="manager">{SITE_ROLE.manager}</option>
            <option value="editor">{SITE_ROLE.editor}</option>
            <option value="viewer">{SITE_ROLE.viewer}</option>
          </select>
        </label>
      ))}
      {!sites.length && <p className="sub">등록된 현장이 없습니다.</p>}
    </div>
  );

  return (
    <>
      <div className="top"><h1>설정 · 사용자 권한</h1><button className="btn sm" onClick={() => void load()}>새로고침</button></div>
      <section className="panel">
        <h2>권한 주는 방법</h2>
        <ol className="sub steps">
          <li>상대에게 이 대시보드 주소를 보내고 <b>처음이면 가입</b>으로 가입하게 합니다.</li>
          {isOwner ? (
            <li>가입하면 아래 <b>권한 기다리는 사람</b>에 나타납니다. <b>법인장</b>은 현장을 직접 만들 수 있고, 자기가 만든 현장은 금액까지 모두 봅니다. <b>직원</b>은 아래에서 현장별로 권한을 줍니다.</li>
          ) : (
            <li>가입한 사람에게 내 현장의 권한을 고르면 됩니다.</li>
          )}
          <li>상대는 화면을 새로고침하면 바로 쓸 수 있습니다.</li>
        </ol>
        <p className="sub" style={{ margin: 0 }}>소유자는 모든 현장을 금액까지 봅니다. 법인장과 직원은 권한을 받은 현장만 보입니다.</p>
      </section>
      {err && <div className="panel"><p className="login-err">{err}</p></div>}
      {!list && !err && <p className="sub">불러오는 중…</p>}
      {list && isOwner && (
        <section className="panel">
          <h2>권한 기다리는 사람 {waiting.length ? `(${waiting.length})` : ''}</h2>
          {!waiting.length && <p className="sub">없습니다.</p>}
          {waiting.map((u) => (
            <div key={u.user_id} className="member-row">
              <div><b>{u.email}</b><div className="sub">가입 {day(u.created_at)}</div></div>
              <div className="row member-act">
                <button className="btn sm primary" disabled={busy === u.user_id} onClick={() => void setRole(u, 'manager')}>법인장으로</button>
                <button className="btn sm" disabled={busy === u.user_id} onClick={() => void setRole(u, 'staff')}>직원으로</button>
              </div>
            </div>
          ))}
        </section>
      )}
      {list && (
        <section className="panel">
          <h2>{isOwner ? '사용 중인 사람' : '내 현장 권한'}</h2>
          {!(isOwner ? members : others).length && <p className="sub">없습니다.</p>}
          {(isOwner ? members : others).map((u) => (
            <div key={u.user_id} className="member-block">
              <div className="member-row">
                <div><b>{u.email}</b>{u.role && <span className="pill" style={{ marginLeft: 8 }}>{ROLE[u.role]}</span>}<div className="sub">마지막 로그인 {day(u.last_sign_in_at)}</div></div>
                {isOwner && (
                  <div className="row member-act">
                    <select aria-label={`${u.email} 전체 권한`} value={u.role!} disabled={busy === u.user_id} onChange={(e) => void setRole(u, e.target.value as 'manager' | 'staff')}>
                      <option value="manager">법인장 (현장 만들기 가능)</option>
                      <option value="staff">직원</option>
                    </select>
                    {confirmOut === u.user_id ? (
                      <>
                        <button className="btn sm danger" onClick={() => void setRole(u, null)}>정말 회수</button>
                        <button className="btn sm" onClick={() => setConfirmOut(null)}>취소</button>
                      </>
                    ) : <button className="btn sm" onClick={() => setConfirmOut(u.user_id)}>모든 권한 회수</button>}
                  </div>
                )}
              </div>
              {siteGrid(u)}
            </div>
          ))}
        </section>
      )}
    </>
  );
}
