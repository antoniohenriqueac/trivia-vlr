import { describe, expect, it } from 'vitest';
import { MODES } from '../src/ui/modes';
import { gameOfRoute, navHtml, navItems } from '../src/ui/nav';

const hrefs = (a?: string, b?: string) => navItems(a, b).map((i) => i.href);

describe('menu do topo (hub de jogos)', () => {
  it('fora de um jogo mostra só o geral', () => {
    for (const a of [undefined, 'ranking', '1x1', 'estatisticas', 'como-jogar', 'nao-existe']) {
      expect(hrefs(a)).toEqual(['#/', '#/ranking', '#/1x1', '#/mapas', '#/stream', '#/estatisticas', '#/como-jogar']);
    }
    expect(gameOfRoute('1x1')).toBeNull();
    expect(navItems('1x1', 'K7M2QX').find((i) => i.current)?.href).toBe('#/1x1');
    expect(navItems('ranking').find((i) => i.current)?.href).toBe('#/ranking');
    expect(navItems(undefined).find((i) => i.current)?.href).toBe('#/');
    expect(navItems('estatisticas').find((i) => i.current)?.href).toBe('#/estatisticas');
  });

  it('dentro da Trivia mostra só os links da Trivia', () => {
    for (const a of ['trivia', 'diaria', 'ilimitado', 'categoria', 'arquivo', 'desafio']) {
      expect(gameOfRoute(a)).toBe('trivia');
      const h = hrefs(a);
      expect(h[0]).toBe('#/');
      expect(h).toEqual(expect.arrayContaining(['#/trivia', '#/diaria', '#/ilimitado', '#/1x1', '#/arquivo']));
      expect(h.some((x) => /jogador|top5|maior/.test(x))).toBe(false);
      expect(navItems(a).filter((i) => i.current)).toHaveLength(1);
    }
  });

  it('o desafio por link (Trivia) marca o 1x1 como página atual', () => {
    expect(navItems('desafio', 'abc').find((i) => i.current)?.href).toBe('#/1x1');
  });

  it('nos outros jogos mostra só Diário e Modo livre daquele jogo', () => {
    for (const base of ['jogador', 'top5', 'maior-ou-menor']) {
      expect(hrefs(base)).toEqual(['#/', `#/${base}`, `#/${base}/livre`, '#/ranking', '#/1x1', '#/mapas', '#/stream', '#/estatisticas', '#/como-jogar']);
      expect(navItems(base).find((i) => i.current)?.href).toBe(`#/${base}`);
      expect(navItems(base, 'livre').find((i) => i.current)?.href).toBe(`#/${base}/livre`);
    }
  });

  it('todo jogo do hub tem menu próprio e o html marca a página atual', () => {
    for (const m of MODES) expect(gameOfRoute(m.href.replace('#/', '')), m.id).not.toBeNull();
    expect(navHtml('top5', 'livre')).toContain('href="#/top5/livre" aria-label="Top 5: modo livre" aria-current="page"');
  });
});
