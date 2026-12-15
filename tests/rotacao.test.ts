import { describe, expect, it } from 'vitest';
import { addDays } from '../src/game/daily';
import { MAPAS_NA_ROTACAO, ROTACAO_INICIO, TROCAS_POR_SEMANA, proximaTroca, rodaDeMapas, rotacaoDaSemana } from '../src/game/rotacao';
import { rotacaoHtml } from '../src/ui/ranked-rotacao';

const IDS = ['abyss', 'ascent', 'bind', 'breeze', 'corrode', 'fracture', 'haven', 'icebox', 'lotus', 'pearl', 'split', 'sunset', 'kay'];
const semana = (n: number) => addDays(ROTACAO_INICIO, 7 * n);

describe('rotação de mapas do competitivo', () => {
  it('antes da estreia não há rotação', () => {
    expect(rotacaoDaSemana(addDays(ROTACAO_INICIO, -7), IDS)).toBeNull();
    expect(rotacaoDaSemana(ROTACAO_INICIO, IDS)).toHaveLength(MAPAS_NA_ROTACAO);
  });

  it('com mapas de menos não roda', () => {
    expect(rotacaoDaSemana(ROTACAO_INICIO, IDS.slice(0, MAPAS_NA_ROTACAO))).toBeNull();
  });

  it('a semana tem sempre 7 mapas, na ordem da lista, e não depende da ordem em que os ids chegam', () => {
    for (let n = 0; n < 30; n++) {
      const r = rotacaoDaSemana(semana(n), IDS)!;
      expect(r).toHaveLength(MAPAS_NA_ROTACAO);
      expect(r).toEqual(IDS.filter((id) => r.includes(id)));
      expect([...rotacaoDaSemana(semana(n), [...IDS].reverse())!].sort()).toEqual([...r].sort());
    }
    expect(rodaDeMapas(IDS)).toEqual(rodaDeMapas([...IDS].reverse()));
  });

  it('a cada virada saem 2 e entram 2', () => {
    for (let n = 0; n < 30; n++) {
      const [a, b] = [rotacaoDaSemana(semana(n), IDS)!, rotacaoDaSemana(semana(n + 1), IDS)!];
      const t = proximaTroca(semana(n), IDS);
      expect(t.mapas).toEqual(b);
      expect(t.entram).toEqual(b.filter((id) => !a.includes(id)));
      expect(t.saem).toEqual(a.filter((id) => !b.includes(id)));
      expect(t.entram).toHaveLength(TROCAS_POR_SEMANA);
      expect(t.saem).toHaveLength(TROCAS_POR_SEMANA);
    }
  });

  it('em 13 semanas todo mapa fica o mesmo número de semanas dentro', () => {
    const vezes = new Map<string, number>();
    for (let n = 0; n < IDS.length; n++) for (const id of rotacaoDaSemana(semana(n), IDS)!) vezes.set(id, (vezes.get(id) ?? 0) + 1);
    expect([...vezes.values()]).toEqual(IDS.map(() => MAPAS_NA_ROTACAO));
  });

  it('na semana antes da estreia, a troca diz só o que fica de fora', () => {
    const t = proximaTroca(addDays(ROTACAO_INICIO, -7), IDS);
    expect(t.mapas).toHaveLength(MAPAS_NA_ROTACAO);
    expect(t.entram).toEqual([]);
    expect(t.saem).toHaveLength(IDS.length - MAPAS_NA_ROTACAO);
  });
});

describe('bloco "Mapas da semana"', () => {
  const next = { at: Date.parse('2026-12-28T03:00:00Z'), maps: ['Bind', 'Haven'], in: ['Haven'], out: ['Split'] };
  it('sem dados não mostra nada', () => {
    expect(rotacaoHtml(undefined)).toBe('');
    expect(rotacaoHtml({ since: ROTACAO_INICIO, total: 13, maps: null, out: [], next: null })).toBe('');
  });
  it('antes da estreia avisa o que vem na virada', () => {
    const h = rotacaoHtml({ since: ROTACAO_INICIO, total: 13, maps: null, out: [], next: { ...next, in: [] } });
    expect(h).toContain('a partir de 28/12');
    expect(h).toContain('<li>Haven</li>');
  });
  it('com rotação mostra os mapas, os de fora e a troca, escapando os nomes', () => {
    const h = rotacaoHtml({ since: ROTACAO_INICIO, total: 13, maps: ['Bind', '<b>x'], out: ['Pearl'], next });
    expect(h).toContain('2 de 13');
    expect(h).toContain('&lt;b&gt;x');
    expect(h).toContain('Fora nesta semana (1)');
    expect(h).toContain('entra <b>Haven</b>; sai <b>Split</b>');
  });
});
