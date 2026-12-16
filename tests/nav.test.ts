import { describe, expect, it } from 'vitest';
import { MAPAS_MODE, MODES } from '../src/ui/modes';
import { gameOfRoute, navHtml, navItems } from '../src/ui/nav';

const TOPO = ['#/', '#/ranked', '#/passe', '#/ranking', '#/1x1', '#/torneio', '#/estatisticas', '#/como-jogar'];
const hrefs = (a?: string, b?: string) => navItems(a, b).map((i) => i.href);
const atual = (a?: string, b?: string) => navItems(a, b).filter((i) => i.current).map((i) => i.href);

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
  ['linha-do-tempo', undefined],
  ['linha-do-tempo', 'livre'],
  ['conexoes', undefined],
  ['conexoes', 'livre'],
  ['trajetoria', undefined],
  ['trajetoria', 'livre'],
  ['flash', undefined],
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
    for (const a of ['trivia', 'diaria', 'arquivo', 'jogador', 'top5', 'maior-ou-menor', 'linha-do-tempo', 'conexoes', 'trajetoria', 'flash', 'mapas']) expect(atual(a)).toEqual(['#/']);
    expect(atual('ranking')).toEqual(['#/ranking']);
    expect(atual('ranked')).toEqual(['#/ranked']);
    expect(atual('ranked', 'ligas')).toEqual(['#/ranked']);
    expect(atual('1x1', 'K7M2QX')).toEqual(['#/1x1']);
    expect(atual('desafio', 'abc')).toEqual(['#/1x1']); // desafio por link da Trivia
    expect(atual('streamer-vs-chat')).toEqual(['#/torneio']);
    expect(atual('stream')).toEqual(['#/torneio']);
    expect(atual('torneio')).toEqual(['#/torneio']);
    expect(atual('estatisticas')).toEqual(['#/estatisticas']);
  });
});

describe('jogos do hub', () => {
  it('todo jogo do hub é reconhecido como jogo e marca "Jogos" no topo', () => {
    for (const m of [...MODES, MAPAS_MODE]) expect(gameOfRoute(m.href.replace('#/', '')), m.id).not.toBeNull();
    expect(navHtml('top5')).toContain('href="#/" aria-label="Todos os jogos" aria-current="page"');
  });
});
