import { describe, expect, it } from 'vitest';
import { diff, emptyDB } from './repo';

describe('diff (클라우드로 올릴 변경 찾기)', () => {
  it('새로 생긴 것, 바뀐 것, 지운 것만 찾는다', () => {
    const a = emptyDB();
    const s1 = { id: 's1', name: 'A' } as never, s2 = { id: 's2', name: 'B' } as never;
    a.sites = [s1, s2];
    const b = { ...a, sites: [{ ...(s1 as object), name: 'A2' } as never, { id: 's3', name: 'C' } as never] };
    const ch = diff(a, b);
    expect(ch.map((c) => `${c.kind}:${c.id}:${c.deleted}`).sort()).toEqual(['sites:s1:false', 'sites:s2:true', 'sites:s3:false']);
  });
  it('그대로인 기록은 올리지 않는다', () => {
    const a = emptyDB();
    a.sites = [{ id: 's1' } as never];
    expect(diff(a, { ...a, currentSiteId: 's1' })).toEqual([]);
  });
  it('공종 목록은 settings 로', () => {
    const a = emptyDB();
    expect(diff(a, { ...a, workTypes: ['배관'] })).toEqual([{ kind: 'settings', id: 'workTypes', data: ['배관'], deleted: false }]);
  });
});
