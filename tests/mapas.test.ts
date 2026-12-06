import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import dadosJson from '../server/data/mapas.json';
import publicoJson from '../src/data/mapas.json';
import locaisWiki from '../scripts/mapas/locais-wiki.json';
import calloutsOficiais from '../scripts/mapas/callouts-oficiais.json';
import {
  PONTOS_MAX_RODADA,
  RAIO_PERFEITO,
  RAIO_ZERO,
  RODADAS_MAPAS,
  apiParaNorm,
  centroRecorte,
  estadoMapas,
  lerPalpites,
  normalizarMapas,
  cliqueParaNorm,
  distancia,
  emptyMapas,
  gradeMapas,
  pontosPorDistancia,
  prng,
  rodadasAleatorias,
  rodadasDoDia,
  wikiParaNorm,
  type DadosMapas,
} from '../src/game/mapas';
import { emptyStore, loadStore } from '../src/game/storage';
import { shareMapasText } from '../src/game/share';

const dados = dadosJson as unknown as DadosMapas;

describe('mapas: pontuação por distância', () => {
  it('cheia até 15 px, zero a partir de 350 px', () => {
    expect(pontosPorDistancia(0)).toBe(1000);
    expect(pontosPorDistancia(RAIO_PERFEITO)).toBe(1000);
    expect(pontosPorDistancia(RAIO_ZERO)).toBe(0);
    expect(pontosPorDistancia(2000)).toBe(0);
    expect(pontosPorDistancia(Number.NaN)).toBe(0);
  });

  it('cai de forma contínua e monótona (1000·(1−t)²)', () => {
    expect(pontosPorDistancia(50)).toBe(Math.round(1000 * (1 - 35 / 335) ** 2));
    expect(pontosPorDistancia(100)).toBeGreaterThan(540);
    expect(pontosPorDistancia(100)).toBeLessThan(580);
    expect(pontosPorDistancia(349.9)).toBeLessThanOrEqual(1);
    let ant = PONTOS_MAX_RODADA;
    for (let d = 0; d <= 400; d += 0.5) {
      const p = pontosPorDistancia(d);
      expect(p).toBeLessThanOrEqual(ant);
      expect(ant - p).toBeLessThanOrEqual(6); // sem saltos
      ant = p;
    }
  });

  it('distância em px de minimapa (normalizado × 1024) e avaliação da rodada', () => {
    expect(distancia({ x: 0, y: 0 }, { x: 1, y: 0 })).toBe(1024);
    expect(distancia({ x: 0.5, y: 0.5 }, { x: 0.5 + 30 / 1024, y: 0.5 + 40 / 1024 })).toBeCloseTo(50, 6);
    expect(Math.round(distancia({ x: 0.5, y: 0.5 }, { x: 0.5 + 3 / 1024, y: 0.5 }))).toBe(3);
  });
});

describe('mapas: conversão de coordenadas', () => {
  it('wiki (origem embaixo-esquerda) → normalizado no topo-esquerda', () => {
    expect(wikiParaNorm([0, 0], 1024)).toEqual({ x: 0, y: 1 });
    expect(wikiParaNorm([1024, 1024], 1024)).toEqual({ x: 1, y: 0 });
    expect(wikiParaNorm([256, 768], 1024)).toEqual({ x: 0.25, y: 0.25 });
  });

  it('Corrode usa mapBounds 2048', () => {
    expect(wikiParaNorm([1024, 512], 2048)).toEqual({ x: 0.5, y: 0.75 });
    const corrode = locaisWiki.filter((l) => l.map === 'Corrode');
    expect(corrode.length).toBeGreaterThan(0);
    for (const l of corrode) expect(l.wiki.mapBounds).toBe(2048);
  });

  it('bate com o nx/ny de todos os 294 locais da wiki', () => {
    expect(locaisWiki).toHaveLength(294);
    for (const l of locaisWiki) {
      const p = wikiParaNorm(l.wiki.position as [number, number], l.wiki.mapBounds);
      expect(p.x).toBeCloseTo(l.nx, 4);
      expect(p.y).toBeCloseTo(l.ny, 4);
    }
  });

  it('valorant-api: X do minimapa vem do Y do jogo (transform da API)', () => {
    const t = { xMultiplier: 7e-5, yMultiplier: -7e-5, xScalarToAdd: 0.8, yScalarToAdd: 0.5 };
    const p = apiParaNorm({ x: 1000, y: -2000 }, t);
    expect(p.x).toBeCloseTo(-2000 * 7e-5 + 0.8, 10);
    expect(p.y).toBeCloseTo(1000 * -7e-5 + 0.5, 10);
  });

  it('clique → normalizado pelo tamanho RENDERIZADO (responsivo) e preso em 0..1', () => {
    const peq = { left: 10, top: 100, width: 300, height: 300 };
    const grd = { left: 50, top: 20, width: 900, height: 900 };
    expect(cliqueParaNorm(10 + 75, 100 + 150, peq)).toEqual({ x: 0.25, y: 0.5 });
    expect(cliqueParaNorm(50 + 225, 20 + 450, grd)).toEqual({ x: 0.25, y: 0.5 });
    expect(cliqueParaNorm(0, 0, peq)).toEqual({ x: 0, y: 0 });
    expect(cliqueParaNorm(9999, 9999, peq)).toEqual({ x: 1, y: 1 });
    expect(cliqueParaNorm(5, 5, { left: 0, top: 0, width: 0, height: 0 })).toEqual({ x: 0.5, y: 0.5 });
  });
});

describe('mapas: o que o servidor mostra (estadoMapas)', () => {
  const locais = dados.fotos.slice(0, 5);

  it('sem palpites: só a 1ª rodada, sem posição nem nome', () => {
    const v = estadoMapas(locais, 'foto', []);
    expect(v.ok).toBe(true);
    if (!v.ok) return;
    expect(v.view.atual).toEqual({ mapa: locais[0].mapa, foto: locais[0].foto });
    expect(JSON.stringify(v.view.atual)).not.toMatch(/"x"|"y"|nome/);
    expect(v.view.rodadas).toEqual([]);
    expect(v.view.done).toBe(false);
  });

  it('revela as rodadas respondidas com a posição e os pontos', () => {
    const certo: [number, number] = [locais[0].x, locais[0].y];
    const v = estadoMapas(locais, 'foto', [certo, null]);
    if (!v.ok) throw new Error(v.error);
    expect(v.view.rodadas[0]).toMatchObject({ nome: locais[0].nome, x: locais[0].x, y: locais[0].y, dist: 0, pontos: 1000 });
    expect(v.view.rodadas[1]).toMatchObject({ palpite: null, dist: null, pontos: 0 });
    expect(v.view.score).toBe(1000);
    expect(v.view.atual?.foto).toBe(locais[2].foto);
  });

  it('variante só o nome manda o nome do callout, nunca foto/posição', () => {
    const cs = dados.callouts.slice(0, 5);
    const v = estadoMapas(cs, 'nome', []);
    if (!v.ok) throw new Error(v.error);
    expect(v.view.atual).toEqual({ mapa: cs[0].mapa, nome: cs[0].nome });
  });

  it('fim da partida e validação dos palpites', () => {
    const v = estadoMapas(locais, 'foto', locais.map((l) => [l.x, l.y]));
    if (!v.ok) throw new Error(v.error);
    expect(v.view.done).toBe(true);
    expect(v.view.atual).toBeNull();
    expect(v.view.score).toBe(5000);
    expect(normalizarMapas(v.view.score)).toBe(1000);
    expect(normalizarMapas(2345)).toBe(469);
    expect(lerPalpites('x', 5)).toBe('palpites inválidos');
    expect(lerPalpites([[0, 0], [0, 0], [0, 0], [0, 0], [0, 0], [0, 0]], 5)).toBe('palpites demais');
    expect(lerPalpites([[1.2, 0]], 5)).toBe('palpite fora do minimapa');
    expect(lerPalpites([[0.1, 'a']], 5)).toBe('palpite inválido');
    expect(lerPalpites([[0.123456, 0.5], null], 5)).toEqual([[0.1235, 0.5], null]);
  });

  it('recorte do Difícil: estável por foto e longe das bordas', () => {
    const a = centroRecorte('mapas/f/abc.webp');
    expect(centroRecorte('mapas/f/abc.webp')).toEqual(a);
    expect(a.x).toBeGreaterThanOrEqual(0.25);
    expect(a.x).toBeLessThanOrEqual(0.75);
  });
});

describe('mapas: dados (gabarito em server/data, só a lista de mapas no site)', () => {
  it('o JSON do site não tem posições, fotos nem callouts', () => {
    const raw = readFileSync('src/data/mapas.json', 'utf8');
    expect(Object.keys(publicoJson).sort()).toEqual(['_fonte', 'mapas']);
    expect(raw).not.toMatch(/"x"|"y"|webp|"fotos"|"callouts"/);
    expect(publicoJson.mapas).toHaveLength(13);
  });

  it('fotos com nome neutro (o arquivo não entrega o lugar)', () => {
    for (const f of dados.fotos) expect(f.foto).toMatch(/^mapas\/f\/[0-9a-f]{16}\.webp$/);
    expect(existsSync('public/mapas/fotos')).toBe(false);
  });

  it('13 mapas, 294 fotos e um callout por nome oficial', () => {
    expect(dados.mapas).toHaveLength(13);
    expect(dados.fotos).toHaveLength(294);
    expect(dados.callouts.length).toBeGreaterThanOrEqual(280);
    expect(new Set(dados.fotos.map((f) => f.id)).size).toBe(dados.fotos.length);
    expect(new Set(dados.callouts.map((c) => c.id)).size).toBe(dados.callouts.length);
  });

  it('posições em 0..1 e iguais às da wiki (fotos)', () => {
    const porId = new Map(locaisWiki.map((l) => [l.id, l]));
    for (const f of dados.fotos) {
      const w = porId.get(f.id)!;
      expect(w, f.id).toBeTruthy();
      expect(Math.abs(f.x - w.nx)).toBeLessThan(1e-4);
      expect(Math.abs(f.y - w.ny)).toBeLessThan(1e-4);
    }
    for (const c of dados.callouts) {
      expect(c.x).toBeGreaterThanOrEqual(0);
      expect(c.x).toBeLessThanOrEqual(1);
      expect(c.y).toBeGreaterThanOrEqual(0);
      expect(c.y).toBeLessThanOrEqual(1);
    }
  });

  it('callouts usam o nome oficial da API e a posição da wiki quando o nome existe lá', () => {
    for (const m of calloutsOficiais) {
      const mapa = dados.mapas.find((x) => x.nome === m.map)!;
      const nomes = new Set(m.callouts.map((c) => `${c.superRegion} ${c.region}`));
      for (const c of dados.callouts.filter((x) => x.mapa === mapa.id)) {
        expect(nomes.has(c.nome), `${m.map}: ${c.nome}`).toBe(true);
        const w = locaisWiki.find((l) => l.map === m.map && l.title === c.nome);
        expect(c.fonte).toBe(w ? 'wiki' : 'api');
        if (w) expect(Math.abs(c.x - w.nx) + Math.abs(c.y - w.ny)).toBeLessThan(2e-4);
      }
    }
  });

  it('toda foto e minimapa existem em public/ (cópia própria, sem hotlink)', () => {
    for (const m of dados.mapas) expect(existsSync(`public/${m.minimapa}`), m.minimapa).toBe(true);
    for (const f of dados.fotos) expect(existsSync(`public/${f.foto}`), f.foto).toBe(true);
    expect(readdirSync('public/mapas/f')).toHaveLength(dados.fotos.length);
    expect(readFileSync('server/data/mapas.json', 'utf8')).not.toMatch(/https?:\/\//);
  });

  it('nenhum código de runtime aponta para a wiki, o fandom ou o CDN da valorant-api', () => {
    const walk = (d: string): string[] =>
      readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(`${d}/${e.name}`) : [`${d}/${e.name}`]));
    for (const f of walk('src')) {
      const txt = readFileSync(f, 'utf8');
      for (const proibido of ['wiki.playvalorant.com/en-us/images', 'static.wikia', 'fandom.com', 'media.valorant-api.com'])
        expect(txt.includes(proibido), `${f}: ${proibido}`).toBe(false);
    }
  });
});

describe('mapas: sorteio das rodadas', () => {
  it('diário: determinístico, 5 rodadas de mapas diferentes, muda com o dia', () => {
    const a = rodadasDoDia('2026-12-06', dados.fotos);
    const b = rodadasDoDia('2026-12-06', dados.fotos);
    const c = rodadasDoDia('2026-12-07', dados.fotos);
    expect(a.map((x) => x.id)).toEqual(b.map((x) => x.id));
    expect(a).toHaveLength(RODADAS_MAPAS);
    expect(new Set(a.map((x) => x.mapa)).size).toBe(RODADAS_MAPAS);
    expect(a.map((x) => x.id)).not.toEqual(c.map((x) => x.id));
    expect(a.every((x) => 'foto' in x)).toBe(true);
  });

  it('solo: mapas variados, evita os recentes, reprodutível com a mesma semente', () => {
    const rand = prng(42);
    expect(rodadasAleatorias(dados.fotos, 5, [], prng(7)).map((x) => x.id)).toEqual(rodadasAleatorias(dados.fotos, 5, [], prng(7)).map((x) => x.id));
    const recentes = dados.fotos.slice(0, 100).map((f) => f.id);
    const r = rodadasAleatorias(dados.fotos, 5, recentes, rand);
    expect(r).toHaveLength(5);
    expect(new Set(r.map((x) => x.mapa)).size).toBe(5);
    expect(r.some((x) => recentes.includes(x.id))).toBe(false);
    const n = rodadasAleatorias(dados.callouts, 5, [], rand);
    expect(new Set(n.map((x) => x.mapa)).size).toBe(5);
  });
});

describe('mapas: estado salvo e compartilhamento', () => {
  it('estado da 1ª versão (só local) é convertido para palpites [x, y]', () => {
    const antigo = emptyStore() as unknown as Record<string, unknown>;
    antigo.mapas = {
      dailies: { '2026-12-05': { key: '2026-12-05', rodadas: [{ id: 'a', palpite: { x: 0.1, y: 0.2 }, dist: 3, pontos: 1000 }], score: 1000, finishedAt: 5 } },
      daily: { key: '2026-12-06', rodadas: [{ id: 'b', palpite: { x: 0.3, y: 0.4 } }, { id: 'c', palpite: null }] },
      recentes: ['a'],
      soloJogadas: 2,
      soloRecorde: 3000,
    };
    const m = loadStore({ getItem: () => JSON.stringify(antigo) }).mapas;
    expect(m.daily).toEqual({ key: '2026-12-06', palpites: [[0.3, 0.4], null] });
    expect(m.dailies['2026-12-05']).toMatchObject({ palpites: [[0.1, 0.2]], rodadas: [], score: 1000 });
    expect(m.soloRecorde).toBe(3000);
    expect('recentes' in m).toBe(false);
  });

  it('store antigo (sem mapas) carrega com o estado vazio', () => {
    const antigo = emptyStore() as unknown as Record<string, unknown>;
    delete antigo.mapas;
    const store = loadStore({ getItem: () => JSON.stringify(antigo) });
    expect(store.mapas).toEqual(emptyMapas());
  });

  it('card sem spoiler', () => {
    const rs = [1000, 700, 300, 0, 950].map((pontos) => ({ pontos }));
    expect(gradeMapas(rs)).toBe('🟩🟨🟧🟥🟩');
    const t = shareMapasText({ key: '2026-12-06', score: 2950, max: 5000, grid: gradeMapas(rs) });
    expect(t).toContain('Mapas #6');
    expect(t).toContain('#/mapas/diario');
    expect(t).not.toMatch(/Main|Site|Spawn/);
  });
});
