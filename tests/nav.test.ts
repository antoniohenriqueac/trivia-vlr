import { describe, expect, it } from 'vitest';
import { MAPAS_MODE, MODES } from '../src/ui/modes';
import { gameOfRoute, navHtml, navItems, subnavHtml, subnavItems } from '../src/ui/nav';

const TOPO = ['#/', '#/ranked', '#/ranking', '#/1x1', '#/stream', '#/estatisticas', '#/como-jogar'];
const hrefs = (a?: string, b?: string) => navItems(a, b).map((i) => i.href);
const atual = (a?: string, b?: string) => navItems(a, b).filter((i) => i.current).map((i) => i.href);
const subAtual = (a?: string, b?: string) => subnavItems(a, b)?.items.filter((i) => i.current).map((i) => i.href);

const ROTAS: [string | undefined, string | undefined][] = [
  [undefined, undefined],
  ['ranking', undefined],
  ['ranked', undefined],
  ['ranked', 'ligas'],
  ['1x1', 'K7M2QX'],
  ['estatisticas', undefined],
  ['como-jogar', undefined],
  ['stream', undefined],
  ['trivia', undefined],
  ['diaria', undefined],
  ['ilimitado', undefined],
  ['categoria', 'x'],
  ['arquivo', undefined],
  ['desafio', 'abc'],
  ['jogador', 'livre'],
  ['top5', undefined],
  ['maior-ou-menor', 'livre'],
  ['mapas', undefined],
  ['mapas', 'fotos'],
  ['mapas', 'diario'],
  ['mapas', 'chat'],
];

describe('menu do topo: sempre igual', () => {
  it('mesmos itens em qualquer página, sem Mapas (Mapas é um jogo, fica no hub)', () => {
    for (const [a, b] of ROTAS) expect(hrefs(a, b), String(a)).toEqual(TOPO);
  });

  it('só uma seção marcada por vez; dentro de qualquer jogo é "Jogos"', () => {
    for (const [a, b] of ROTAS) expect(atual(a, b), `${a}/${b}`).toHaveLength(1);
    expect(atual(undefined)).toEqual(['#/']);
    for (const a of ['trivia', 'diaria', 'arquivo', 'jogador', 'top5', 'maior-ou-menor', 'mapas']) expect(atual(a)).toEqual(['#/']);
    expect(atual('ranking')).toEqual(['#/ranking']);
    expect(atual('ranked')).toEqual(['#/ranked']);
    expect(atual('ranked', 'ligas')).toEqual(['#/ranked']);
    expect(atual('1x1', 'K7M2QX')).toEqual(['#/1x1']);
    expect(atual('desafio', 'abc')).toEqual(['#/1x1']); // desafio por link da Trivia
    expect(atual('streamer-vs-chat')).toEqual(['#/stream']);
    expect(atual('estatisticas')).toEqual(['#/estatisticas']);
  });
});

describe('barra do Ranked', () => {
  it('Jogar e Ligas, separados do Ranking das diárias', () => {
    expect(subnavItems('ranked')?.items.map((i) => i.href)).toEqual(['#/ranked', '#/ranked/ligas']);
    expect(subAtual('ranked')).toEqual(['#/ranked']);
    expect(subAtual('ranked', 'discord')).toEqual(['#/ranked']);
    expect(subAtual('ranked', 'ligas')).toEqual(['#/ranked/ligas']);
  });
});

describe('barra do jogo (abaixo do topo)', () => {
  it('não aparece fora de um jogo nem no desafio por link', () => {
    for (const a of [undefined, 'ranking', '1x1', 'estatisticas', 'como-jogar', 'stream', 'desafio', 'nao-existe']) {
      expect(subnavItems(a)).toBeNull();
      expect(subnavHtml(a)).toBe('');
    }
  });

  it('Trivia: Início, Diária, Ilimitado e Arquivo', () => {
    expect(subnavItems('diaria')?.items.map((i) => i.href)).toEqual(['#/trivia', '#/diaria', '#/ilimitado', '#/arquivo']);
    expect(subAtual('trivia')).toEqual(['#/trivia']);
    expect(subAtual('categoria', 'x')).toEqual(['#/trivia']);
    expect(subAtual('ilimitado')).toEqual(['#/ilimitado']);
  });

  it('Jogador, Top 5 e Maior ou menor: Diário e Modo livre daquele jogo', () => {
    for (const base of ['jogador', 'top5', 'maior-ou-menor']) {
      expect(subnavItems(base)?.items.map((i) => i.href)).toEqual([`#/${base}`, `#/${base}/livre`]);
      expect(subAtual(base)).toEqual([`#/${base}`]);
      expect(subAtual(base, 'livre')).toEqual([`#/${base}/livre`]);
    }
  });

  it('Mapas: Jogar (escolha do jogo e as partidas), Diário e No chat', () => {
    expect(subnavItems('mapas')?.items.map((i) => i.href)).toEqual(['#/mapas', '#/mapas/diario', '#/mapas/chat']);
    for (const b of [undefined, 'fotos', 'callouts']) expect(subAtual('mapas', b)).toEqual(['#/mapas']);
    expect(subAtual('mapas', 'diario')).toEqual(['#/mapas/diario']);
    expect(subAtual('mapas', 'chat')).toEqual(['#/mapas/chat']);
  });

  it('todo jogo do hub tem barra própria e o html marca a página atual', () => {
    for (const m of [...MODES, MAPAS_MODE]) expect(gameOfRoute(m.href.replace('#/', '')), m.id).not.toBeNull();
    expect(subnavHtml('top5', 'livre')).toContain('href="#/top5/livre" aria-label="Top 5: modo livre" aria-current="page"');
    expect(subnavHtml('top5')).toContain('Top 5');
    expect(navHtml('top5')).toContain('href="#/" aria-label="Todos os jogos" aria-current="page"');
  });
});
