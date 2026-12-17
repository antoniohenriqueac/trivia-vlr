import { describe, expect, it } from 'vitest';
import { FUNDADOR_ATE } from '../src/game/temporada';
import type { RankedMe } from '../src/online/ranked';
import { chamadaHtml } from '../src/ui/ranked-chamada';

const base = {
  placement: { played: 0, total: 3, done: false },
  league: null,
  division: null,
  rating: null,
  form: [],
} as unknown as RankedMe;
const com = (o: Partial<RankedMe>) => ({ ...base, ...o }) as RankedMe;
const ANTES = FUNDADOR_ATE - 86_400_000;
const DEPOIS = FUNDADOR_ATE + 1;

describe('chamada do topo do Competitivo', () => {
  it('colocação do zero: ganhe o elo em 3 partidas, 1ª partida e selo Fundador até a data', () => {
    const h = chamadaHtml(base, { buscando: false, agora: ANTES });
    expect(h).toContain('Ganhe o seu elo em 3 partidas');
    expect(h).toContain('Jogar a 1ª partida');
    expect(h).toContain('Fundador');
    expect(h).not.toContain('você está aqui');
    expect(chamadaHtml(base, { buscando: false, agora: DEPOIS })).not.toContain('Fundador');
  });

  it('no meio da colocação conta o que falta', () => {
    const h = chamadaHtml(com({ placement: { played: 2, total: 3, done: false }, form: ['win', 'loss'] } as Partial<RankedMe>), { buscando: false, agora: ANTES });
    expect(h).toContain('Falta 1 partida para o seu elo');
    expect(h).toContain('Jogar a 3ª partida');
  });

  it('com elo: escada com a liga atual e quanto falta', () => {
    const h = chamadaHtml(com({ league: 3, division: 1, rating: { value: 1103 } } as Partial<RankedMe>), { buscando: false, agora: ANTES });
    expect(h).toContain('aria-current="step"');
    expect(h).toContain('você está aqui');
    expect(h).toContain('Faltam <b>17</b> de rating para o <b>Ouro II</b>');
    expect(h.match(/rkch-passou/g)).toHaveLength(3);
    expect(h.match(/rkch-acima/g)).toHaveLength(5);
    expect(h).toContain('Buscar partida');
    expect(h.match(/href="#\/ranked\/ligas\/[a-z]+"/g)).toHaveLength(9);
    expect(h).toContain('href="#/ranked/ligas/radiante"');
  });

  it('no Radiante não tem "faltam"; procurando, sem botão', () => {
    const h = chamadaHtml(com({ league: 8, division: 1, rating: { value: 1700 } } as Partial<RankedMe>), { buscando: true, agora: ANTES });
    expect(h).toContain('topo da escada');
    expect(h).not.toContain('data-rk-chamar');
    expect(h).toContain('Procurando adversário');
  });
});
