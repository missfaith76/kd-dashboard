// 현장 바꾸기: 데이터는 현장별로 따로 저장되고, 화면은 고른 현장 하나만 보여준다.
import { toast } from '../App';
import { update, useDB } from '../store/repo';
import { canCreateSite, useCloud } from '../store/cloud';

const NEW = '__new__';

export function SiteSwitcher({ className }: { className?: string }) {
  const db = useDB();
  const mayCreate = canCreateSite(useCloud());
  if (db.sites.length === 0) return null;
  const onChange = (v: string) => {
    if (v === NEW) {
      update((d) => ({ ...d, currentSiteId: null }));
      location.hash = 'site';
      return;
    }
    update((d) => ({ ...d, currentSiteId: v }));
    toast(`${db.sites.find((s) => s.id === v)?.name ?? ''} 현장으로 바꿨습니다`);
  };
  return (
    <label className={`switcher ${className ?? ''}`}>
      <span className="sr">현재 현장</span>
      <select value={db.currentSiteId ?? NEW} onChange={(e) => onChange(e.target.value)} aria-label="현재 현장 바꾸기">
        {db.currentSiteId == null && <option value={NEW}>새 현장 등록 중…</option>}
        {db.sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        {db.currentSiteId != null && mayCreate && <option value={NEW}>+ 새 현장 추가</option>}
      </select>
    </label>
  );
}
