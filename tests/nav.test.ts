import { describe, expect, it } from 'vitest';
import { MAPAS_MODE, MODES, ordemDoHub } from '../src/ui/modes';
import { gameOfRoute, menuTopoHtml, navHtml, navItems } from '../src/ui/nav';

const TOPO = ['#/', '#/ranked', '#/1x1', '#/torneio', '#/ranking', '#/passe', '#/como-jogar'];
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
  ['agente', undefined],
  ['agente', 'livre'],
  ['habilidade', undefined],
  ['habilidade', 'livre'],
  ['arma', undefined],
  ['arma', 'livre'],
  ['frase', undefined],
  ['frase', 'livre'],
  ['ranking-do-dia', undefined],
  ['ranking-do-dia', 'livre'],
  ['flash', undefined],
  ['mapas', undefined],
  ['mapas', 'fotos'],
  ['mapas', 'diario'],
  ['mapas', 'chat'],
  ['duplas', undefined],
  ['perfil', 'fulano'],
  ['royale', undefined],
  ['passe', undefined],
];

describe('menu do topo: sempre igual', () => {
  it('mesmos itens em qualquer página: quatro listas e três links', () => {
    for (const [a, b] of ROTAS) expect(hrefs(a, b), String(a)).toEqual(TOPO);
    expect(navItems(undefined).map((i) => i.menu)).toEqual(['single', 'ranked', 'multi', 'stream', undefined, undefined, undefined]);
  });

  it('só uma seção marcada por vez; dentro de qualquer jogo é "Singleplayer"', () => {
    for (const [a, b] of ROTAS) expect(atual(a, b), `${a}/${b}`).toHaveLength(1);
    expect(atual(undefined)).toEqual(['#/']);
    for (const a of ['trivia', 'diaria', 'arquivo', 'jogador', 'top5', 'maior-ou-menor', 'linha-do-tempo', 'conexoes', 'trajetoria', 'agente', 'habilidade', 'arma', 'frase', 'ranking-do-dia', 'flash', 'mapas', 'estatisticas'])
      expect(atual(a)).toEqual(['#/']);
    expect(atual('ranking')).toEqual(['#/ranking']);
    expect(atual('ranked')).toEqual(['#/ranked']);
    expect(atual('ranked', 'ligas')).toEqual(['#/ranked']);
    expect(atual('duplas')).toEqual(['#/ranked']);
    expect(atual('perfil', 'fulano')).toEqual(['#/ranked']);
    expect(atual('1x1', 'K7M2QX')).toEqual(['#/1x1']);
    expect(atual('desafio', 'abc')).toEqual(['#/1x1']); // desafio por link da Trivia
    expect(atual('royale')).toEqual(['#/1x1']);
    expect(atual('streamer-vs-chat')).toEqual(['#/torneio']);
    expect(atual('stream')).toEqual(['#/torneio']);
    expect(atual('torneio')).toEqual(['#/torneio']);
    expect(atual('mapas', 'chat')).toEqual(['#/torneio']);
    expect(atual('passe')).toEqual(['#/passe']);
  });
});

describe('listas do menu do topo', () => {
  const lista = (id: string, nick?: string) =>
    navItems(undefined, undefined, { nick })
      .find((i) => i.menu === id)!
      .secoes!.flatMap((s) => s.itens);

  it('Singleplayer tem todos os jogos do hub, cada um uma vez', () => {
    const hrefsSingle = lista('single').map((i) => i.href);
    for (const m of [...MODES, MAPAS_MODE]) expect(hrefsSingle, m.id).toContain(('direto' in m && m.direto) || m.href);
    expect(new Set(hrefsSingle).size).toBe(hrefsSingle.length);
  });

  it('as diárias do menu vêm na mesma ordem dos cards da página inicial', () => {
    const diarias = navItems(undefined, undefined, {}).find((i) => i.menu === 'single')!.secoes![0].itens.map((i) => i.href);
    expect(diarias).toEqual(ordemDoHub().map((m) => m.direto ?? m.href));
  });

  it('nenhum destino aparece em duas listas', () => {
    const todos = ['single', 'ranked', 'multi', 'stream'].flatMap((id) => lista(id, 'fulano').map((i) => i.href));
    expect(new Set(todos).size).toBe(todos.length);
  });

  it('"Meu perfil" só aparece no Competitivo com conta', () => {
    expect(lista('ranked').map((i) => i.href)).not.toContain('#/perfil/fulano');
    expect(lista('ranked', 'fu lano').map((i) => i.href)).toContain('#/perfil/fu%20lano');
  });

  it('a lista marca a página atual e escapa o texto', () => {
    const html = menuTopoHtml([{ titulo: 'A & B', itens: [{ href: '#/top5', icon: '🏆', titulo: '<x>' }, { href: '#/flash', icon: '⚡', titulo: 'Flash', px: 'flash' }] }], '#/top5');
    expect(html).toContain('A &amp; B');
    expect(html).toContain('&lt;x&gt;');
    expect(html).toContain('href="#/top5" aria-current="page"');
    expect(html).not.toContain('href="#/flash" aria-current');
    expect(html).toContain('pixel/jogos/flash.png');
  });
});

describe('jogos do hub', () => {
  it('todo jogo do hub é reconhecido como jogo e marca "Singleplayer" no topo', () => {
    for (const m of [...MODES, MAPAS_MODE]) expect(gameOfRoute(m.href.replace('#/', '')), m.id).not.toBeNull();
    expect(navHtml('top5')).toMatch(/href="#\/" class="nav-grupo"[^>]*aria-current="page"/);
  });
});
