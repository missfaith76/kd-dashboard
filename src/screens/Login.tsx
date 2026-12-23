import { useState } from 'react';
import { resetPassword, setNewPassword, signIn, signUp, startTrial } from '../store/cloud';

type Mode = 'in' | 'up' | 'reset';

export function Login() {
  const [mode, setMode] = useState<Mode>('in');
  const [email, setEmail] = useState('');
  const [pw, setPw] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      if (mode === 'in') await signIn(email.trim(), pw);
      else if (mode === 'up') {
        if (pw.length < 8) throw new Error('비밀번호는 8자 이상으로 정해 주세요');
        const r = await signUp(email.trim(), pw);
        setMsg({ ok: true, text: r.needsConfirm ? '확인 메일을 보냈습니다. 메일의 링크를 누르면 바로 로그인됩니다.' : '가입되었습니다.' });
      } else {
        await resetPassword(email.trim());
        setMsg({ ok: true, text: '비밀번호를 다시 정하는 링크를 메일로 보냈습니다.' });
      }
    } catch (err) {
      setMsg({ ok: false, text: (err as Error).message || '실패했습니다' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="login">
      <form className="panel login-box" onSubmit={submit}>
        <h1>현장 대시보드</h1>
        <p className="sub">{mode === 'in' ? '로그인하면 PC와 휴대폰에서 같은 데이터를 봅니다.' : mode === 'up' ? '처음 가입한 계정이 소유자가 됩니다.' : '가입한 이메일로 재설정 링크를 보냅니다.'}</p>
        <label className="f">이메일<input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></label>
        {mode !== 'reset' && (
          <label className="f">비밀번호<input type="password" autoComplete={mode === 'up' ? 'new-password' : 'current-password'} required value={pw} onChange={(e) => setPw(e.target.value)} /></label>
        )}
        {msg && <p className={msg.ok ? 'login-ok' : 'login-err'} role="status">{msg.text}</p>}
        <button className="btn primary big" disabled={busy}>{busy ? '잠시만요…' : mode === 'in' ? '로그인' : mode === 'up' ? '가입하기' : '링크 보내기'}</button>
        <div className="row login-links">
          {mode !== 'in' && <button type="button" className="linkbtn" onClick={() => { setMode('in'); setMsg(null); }}>로그인으로</button>}
          {mode !== 'up' && <button type="button" className="linkbtn" onClick={() => { setMode('up'); setMsg(null); }}>처음이면 가입</button>}
          {mode !== 'reset' && <button type="button" className="linkbtn" onClick={() => { setMode('reset'); setMsg(null); }}>비밀번호를 잊었어요</button>}
        </div>
      </form>
      <button className="linkbtn trial" onClick={startTrial}>로그인 없이 체험해 보기 (이 기기에만 저장)</button>
    </div>
  );
}

export function NewPassword() {
  const [pw, setPw] = useState('');
  const [err, setErr] = useState<string | null>(null);
  return (
    <div className="login">
      <form className="panel login-box" onSubmit={async (e) => {
        e.preventDefault();
        if (pw.length < 8) return setErr('8자 이상으로 정해 주세요');
        try { await setNewPassword(pw); } catch (x) { setErr((x as Error).message); }
      }}>
        <h1>새 비밀번호</h1>
        <label className="f">새 비밀번호<input type="password" autoComplete="new-password" required value={pw} onChange={(e) => setPw(e.target.value)} /></label>
        {err && <p className="login-err" role="status">{err}</p>}
        <button className="btn primary big">저장</button>
      </form>
    </div>
  );
}

export function NoAccess({ email, onOut }: { email: string; onOut: () => void }) {
  return (
    <div className="login">
      <div className="panel login-box">
        <h1>아직 권한이 없습니다</h1>
        <p className="sub">{email} 계정은 가입되었지만, 소유자가 아직 권한을 주지 않았습니다. 소유자에게 권한을 요청하고, 받았다면 아래 버튼을 눌러 주세요.</p>
        <button className="btn primary" onClick={() => location.reload()}>권한 다시 확인</button>
        <button className="btn" onClick={onOut}>로그아웃</button>
      </div>
    </div>
  );
}
