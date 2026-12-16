import { describe, expect, it } from 'vitest';
import { chavesFeitas, juntarNovidades, temPonto } from '../src/ui/passe-ponto';

const m = (id: string, done: boolean) => ({ id, text: id, n: 1, progress: done ? 1 : 0, done, points: 10 });
const p = {
  daily: { date: '2026-12-16', endsIn: 0, missions: [m('a', true), m('b', false)] },
  weekly: { from: '2026-12-14', to: '2026-12-20', endsIn: 0, missions: [m('w', true)] },
};

describe('pontinho do passe no menu', () => {
  it('chaves só das missões completas, com o dia ou a semana', () => {
    expect(chavesFeitas(p)).toEqual(['d:2026-12-16:a', 's:2026-12-14:w']);
  });
  it('acende com missão completa não vista e apaga depois de ver', () => {
    expect(temPonto(p, [])).toBe(true);
    expect(temPonto(p, ['d:2026-12-16:a'])).toBe(true);
    expect(temPonto(p, chavesFeitas(p))).toBe(false);
    // a mesma missão em outro dia acende de novo
    expect(temPonto({ ...p, daily: { ...p.daily, date: '2026-12-17' } }, chavesFeitas(p))).toBe(true);
    expect(temPonto({ ...p, daily: { ...p.daily, missions: [m('a', false)] }, weekly: { ...p.weekly, missions: [] } }, [])).toBe(false);
  });
  it('guarda as novidades sem repetir prêmio', () => {
    const j = juntarNovidades({ earned: [{ text: 'x', points: 10 }], unlocked: ['px:1'] }, { earned: [{ text: 'y', points: 10 }], unlocked: ['px:1', 'px:2'] });
    expect(j.earned).toHaveLength(2);
    expect(j.unlocked).toEqual(['px:1', 'px:2']);
  });
});
