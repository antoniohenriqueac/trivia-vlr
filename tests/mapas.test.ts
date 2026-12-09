import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import dadosJson from '../server/data/mapas.json';
import publicoJson from '../src/data/mapas.json';
import locaisWiki from '../scripts/mapas/locais-wiki.json';
import calloutsOficiais from '../scripts/mapas/callouts-oficiais.json';
import nomesPtJson from '../scripts/mapas/nomes-pt-BR.json';
import { buscarNomePt, montarNomePt, nomePtBR } from '../scripts/mapas/nomes-pt.mjs';
import {
  DIFICULDADES,
  PONTOS_MAX_RODADA,
  RAIO_PERFEITO,
  RAIO_ZERO,
  RODADAS_MAPAS,
  DIFICULDADE_PADRAO,
  ORDEM_DIFICULDADES,
  REGRAS_DIARIO,
  REGRAS_DUELO,
  apiParaNorm,
  dificuldadesDe,
  isDificuldade,
  VISTAS_MAX,
  codigoFoto,
  registrarVista,
  sequenciaMapas,
  chaveJogo,
  recorteDaRodada,
  revelar,
  totalComMultiplicador,
  estadoMapas,
  lerPalpites,
  normalizarMapas,
  cliqueParaNorm,
  distancia,
  emptyMapas,
  estiloRecorte,
  geradorComSeed,
  maxPartida,
  nomeExibido,
  pontosComMultiplicador,
  sortearRecorte,
  gradeMapas,
  pontosPorDistancia,
  prng,
  rodadasAleatorias,
  rodadasDoDia,
  wikiParaNorm,
  type DadosMapas,
  semanaDe,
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
    expect(v.view.atual).toEqual({ mapa: cs[0].mapa, nome: cs[0].nome, nomePt: cs[0].nomePt });
    expect(JSON.stringify(v.view.atual)).not.toMatch(/"x"|"y"|foto/);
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

  it('revelação traz o nome em pt-BR junto do inglês (chave do chat)', () => {
    const v = estadoMapas(locais, 'foto', [[0, 0]]);
    if (!v.ok) throw new Error(v.error);
    expect(v.view.rodadas[0].nome).toBe(locais[0].nome);
    expect(v.view.rodadas[0].nomePt).toBe(locais[0].nomePt);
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

describe('mapas: dificuldade (zoom na foto)', () => {
  const dentro = (r: { zoom: number; x: number; y: number }) => {
    const lado = 1 / r.zoom;
    expect(r.x).toBeGreaterThanOrEqual(0);
    expect(r.y).toBeGreaterThanOrEqual(0);
    expect(r.x + lado).toBeLessThanOrEqual(1 + 1e-12);
    expect(r.y + lado).toBeLessThanOrEqual(1 + 1e-12);
  };

  it('zooms: Fácil 1×, Médio 2×, Difícil 3,5×', () => {
    expect(DIFICULDADES.facil.zoom).toBe(1);
    expect(DIFICULDADES.medio.zoom).toBe(2);
    expect(DIFICULDADES.dificil.zoom).toBe(3.5);
  });

  it('o recorte cabe sempre inteiro na imagem (inclusive nos cantos)', () => {
    for (const zoom of [1, 2, 3.5]) {
      for (const v of [0, 0.999999999, 1, 0.5]) dentro(sortearRecorte(zoom, () => v));
      const rand = geradorComSeed(42);
      for (let i = 0; i < 2000; i++) dentro(sortearRecorte(zoom, rand));
    }
    // cantos exatos
    expect(sortearRecorte(2, () => 0)).toEqual({ zoom: 2, x: 0, y: 0 });
    expect(sortearRecorte(2, () => 1)).toEqual({ zoom: 2, x: 0.5, y: 0.5 });
    const fim = sortearRecorte(3.5, () => 1);
    expect(fim.x + 1 / 3.5).toBeCloseTo(1, 12);
    // gerador maluco não escapa
    dentro(sortearRecorte(3.5, () => 7));
    dentro(sortearRecorte(3.5, () => -3));
    dentro(sortearRecorte(3.5, () => Number.NaN));
  });

  it('zoom 1× (ou inválido) = foto inteira', () => {
    expect(sortearRecorte(1, () => 0.73)).toEqual({ zoom: 1, x: 0, y: 0 });
    expect(sortearRecorte(0.5, () => 0.73)).toEqual({ zoom: 1, x: 0, y: 0 });
    expect(sortearRecorte(Number.NaN, () => 0.73)).toEqual({ zoom: 1, x: 0, y: 0 });
    expect(estiloRecorte({ zoom: 1, x: 0, y: 0 })).toEqual({ width: '100%', height: '100%', left: '0%', top: '0%' });
  });

  it('determinístico com a mesma seed; seeds diferentes podem dar recortes diferentes', () => {
    const a = sortearRecorte(3.5, geradorComSeed(123));
    const b = sortearRecorte(3.5, geradorComSeed(123));
    expect(a).toEqual(b);
    const vistos = new Set([1, 2, 3, 4, 5, 6, 7, 8].map((s) => JSON.stringify(sortearRecorte(3.5, geradorComSeed(s)))));
    expect(vistos.size).toBeGreaterThan(1);
  });

  it('estilo da img: maior que o quadro e deslocada pelo recorte (em %, responsivo)', () => {
    expect(estiloRecorte({ zoom: 2, x: 0.5, y: 0.25 })).toEqual({ width: '200%', height: '200%', left: '-100%', top: '-50%' });
    const e = estiloRecorte({ zoom: 3.5, x: 1 - 1 / 3.5, y: 0 });
    expect(e.width).toBe('350%');
    expect(e.left).toBe('-250%'); // borda direita do recorte = borda direita da img
  });

  it('multiplicador: Fácil inalterado, Médio/Difícil arredondados', () => {
    for (const p of [0, 1, 333, 777, 1000]) expect(pontosComMultiplicador(p, DIFICULDADES.facil.mult)).toBe(p);
    expect(pontosComMultiplicador(777, DIFICULDADES.medio.mult)).toBe(971); // 971,25
    expect(pontosComMultiplicador(333, DIFICULDADES.dificil.mult)).toBe(500); // 499,5
    expect(pontosComMultiplicador(1000, DIFICULDADES.medio.mult)).toBe(1250);
    expect(pontosComMultiplicador(1000, DIFICULDADES.dificil.mult)).toBe(1500);
    // o servidor devolve os pontos-base (0–1000); o solo multiplica cada rodada e arredonda
    const r = revelar({ ...dados.fotos[0], x: 0.5, y: 0.5 }, [0.5 + 100 / 1024, 0.5]);
    expect(r.pontos).toBe(pontosPorDistancia(100));
    expect(totalComMultiplicador([r], 1.5)).toBe(Math.round(pontosPorDistancia(100) * 1.5));
    expect(totalComMultiplicador([{ pontos: 333 }, { pontos: 333 }], 1.5)).toBe(1000); // 500 + 500
    expect(totalComMultiplicador([{ pontos: 777 }], 1)).toBe(777);
  });

  it('máximo da partida = 5 × 1000 × multiplicador', () => {
    expect(maxPartida('facil')).toBe(5000);
    expect(maxPartida('medio')).toBe(6250);
    expect(maxPartida('dificil')).toBe(7500);
  });

  it('Difícil é o padrão e vem primeiro; cada jogo/dificuldade tem a sua chave de recorde', () => {
    expect(DIFICULDADE_PADRAO).toBe('dificil');
    expect(ORDEM_DIFICULDADES).toEqual(['dificil', 'medio', 'facil']);
    expect(chaveJogo('foto', 'dificil')).toBe('fotos-dificil');
    expect(chaveJogo('nome', 'facil')).toBe('callouts-facil');
    expect(new Set(ORDEM_DIFICULDADES.flatMap((d) => [chaveJogo('foto', d), chaveJogo('nome', d)])).size).toBe(6);
    // mais difícil = mais zoom, menos tempo, mais pontos
    expect(DIFICULDADES.dificil.tempo).toBeLessThan(DIFICULDADES.medio.tempo);
    expect(DIFICULDADES.facil.tempo).toBe(0);
    expect(DIFICULDADES.dificil.blur).toBeGreaterThan(0);
  });

  it('diário: as do Difícil com 5 s de desfoque e sem multiplicador; 1x1: foto inteira, 60 s', () => {
    expect(REGRAS_DIARIO).toMatchObject({ zoom: DIFICULDADES.dificil.zoom, tempo: DIFICULDADES.dificil.tempo, blur: DIFICULDADES.dificil.blur, nitidezMs: 5_000, mult: 1 });
    expect(REGRAS_DUELO).toMatchObject({ zoom: 1, tempo: 60, mult: 1, blur: 0 });
  });

  it('recorte da rodada: fixo por partida + foto, dentro da imagem, muda entre partidas', () => {
    const a = recorteDaRodada('mapas/f/abc.webp', 3.5, 'seed-1');
    expect(recorteDaRodada('mapas/f/abc.webp', 3.5, 'seed-1')).toEqual(a);
    dentro(a);
    const outros = new Set(['s2', 's3', 's4', 's5', 's6'].map((s) => JSON.stringify(recorteDaRodada('mapas/f/abc.webp', 3.5, s))));
    expect(outros.size).toBeGreaterThan(1);
    for (const f of dados.fotos.slice(0, 60)) dentro(recorteDaRodada(f.foto, 3.5, 'x'));
    expect(recorteDaRodada('mapas/f/abc.webp', 1, 'x')).toEqual({ zoom: 1, x: 0, y: 0 });
  });
});

describe('mapas: nomes dos callouts em pt-BR', () => {
  const tabela = nomesPtJson as { mapas: Record<string, Record<string, string>> };
  const porMapa = (mapa: string, nome: string, lista: { mapa: string; nome: string; nomePt?: string }[]) =>
    lista.find((l) => l.mapa === mapa && l.nome === nome);

  it('a chave é mapa + nome em inglês: "Mid Bottom" muda conforme o mapa', () => {
    expect(nomePtBR(tabela, 'Ascent', 'Mid Bottom')).toBe('Meio Baixo');
    expect(nomePtBR(tabela, 'Sunset', 'Mid Bottom')).toBe('Meio Churros');
    expect(nomePtBR(tabela, 'Corrode', 'Mid Bottom')).toBe('Meio Flor');
    expect(nomePtBR(tabela, 'Summit', 'Mid Bottom')).toBe('Meio Fundo');
    expect(nomePtBR(tabela, 'Ascent', 'A Lobby')).toBe('A Acesso');
    expect(nomePtBR(tabela, 'Summit', 'A Lobby')).toBe('A Saguão');
    expect(nomePtBR(tabela, 'Lotus', 'Attacker Side Spawn')).toBe('Base no Lado Atacante');
    // sem diferenciar maiúsculas
    expect(nomePtBR(tabela, 'sunset', 'mid bottom')).toBe('Meio Churros');
  });

  it('A Main → A Principal; Attacker Side Spawn → "Surgimento no Lado Atacante" (inversão)', () => {
    expect(nomePtBR(tabela, 'Ascent', 'A Main')).toBe('A Principal');
    expect(nomePtBR(tabela, 'Ascent', 'Attacker Side Spawn')).toBe('Surgimento no Lado Atacante');
    expect(montarNomePt('no Lado Atacante', 'Surgimento')).toBe('Surgimento no Lado Atacante');
    expect(montarNomePt('da Base', 'Porta')).toBe('Porta da Base');
    expect(montarNomePt('A', 'Principal')).toBe('A Principal');
    expect(montarNomePt('Meio', 'Baixo')).toBe('Meio Baixo');
    expect(montarNomePt('Nordeste', 'Canto')).toBe('Nordeste Canto'); // "No…" sem espaço não é preposição
  });

  it('fallback: nome ou mapa desconhecido continua em inglês', () => {
    expect(buscarNomePt(tabela, 'Ascent', 'Secret Tunnel')).toBeUndefined();
    expect(nomePtBR(tabela, 'Ascent', 'Secret Tunnel')).toBe('Secret Tunnel');
    expect(nomePtBR(tabela, 'Mapa Novo', 'A Main')).toBe('A Main');
    expect(nomeExibido({ nome: 'Secret Tunnel' })).toBe('Secret Tunnel');
    expect(nomeExibido({ nome: 'Secret Tunnel', nomePt: '  ' })).toBe('Secret Tunnel');
    expect(nomeExibido({ nome: 'A Main', nomePt: 'A Principal' })).toBe('A Principal');
  });

  it('runtime: toda foto e todo callout têm nomePt igual ao da tabela (mapa + nome)', () => {
    for (const l of [...dados.fotos, ...dados.callouts]) {
      const mapa = dados.mapas.find((m) => m.id === l.mapa)!.nome;
      expect(buscarNomePt(tabela, mapa, l.nome), `${mapa}: ${l.nome}`).toBeDefined();
      expect(l.nomePt).toBe(nomePtBR(tabela, mapa, l.nome));
    }
    expect(porMapa('ascent', 'Mid Bottom', dados.callouts)?.nomePt).toBe('Meio Baixo');
    expect(porMapa('sunset', 'Mid Bottom', dados.callouts)?.nomePt).toBe('Meio Churros');
    expect(porMapa('ascent', 'Defender Side Spawn', dados.callouts)?.nomePt).toBe('Surgimento no Lado Defensor');
    expect(nomeExibido(porMapa('ascent', 'A Main', dados.fotos)!)).toBe('A Principal');
  });

  it('Callouts, revelação e resultado mostram nomeExibido (pt-BR), nunca o nome em inglês direto', () => {
    const ui = readFileSync('src/ui/mapas.ts', 'utf8');
    expect(ui).toContain('<b class="mp-nome">${esc(nomeExibido(r))}</b>');
    expect(ui).toContain('<p class="mp-revela-nome">${esc(nomeExibido(r))}');
    expect(ui).toContain('<span class="res-q">${esc(nomeExibido(r))}');
    expect(ui).not.toMatch(/esc\(r\.nome\b/);
    for (const f of ['src/ui/live.ts', 'src/ui/mapas-chat.ts']) {
      const t = readFileSync(f, 'utf8');
      expect(t, f).not.toMatch(/esc\((r|rev)\.nome\)/);
    }
  });
});

describe('mapas: dificuldade Extrema (mapa escondido)', () => {
  const locais = dados.fotos.slice(0, 5);
  const ids = dados.mapas.map((m) => m.id);
  const outro = (m: string) => ids.find((x) => x !== m)!;

  it('só existe no jogo de fotos e vale 2×', () => {
    expect(isDificuldade('extrema')).toBe(true);
    expect(dificuldadesDe('foto')).toContain('extrema');
    expect(dificuldadesDe('nome')).not.toContain('extrema');
    expect(DIFICULDADES.extrema).toMatchObject({ mapaOculto: true, mult: 2, tempo: 45, zoom: 3.5, blur: 0 });
    // Mais difícil que o Difícil: mesmo zoom, menos pista (sem o mapa) e só 15 s a mais pela escolha do mapa.
    expect(DIFICULDADES.extrema.zoom).toBeGreaterThanOrEqual(DIFICULDADES.dificil.zoom);
    expect(DIFICULDADES.extrema.mult).toBeGreaterThan(DIFICULDADES.dificil.mult);
    expect(maxPartida('extrema')).toBe(10_000);
    expect(chaveJogo('foto', 'extrema')).toBe('fotos-extrema');
  });

  it('a rodada em jogo vai SEM o mapa', () => {
    const v = estadoMapas(locais, 'foto', [], ids);
    if (!v.ok) throw new Error(v.error);
    expect(v.view.atual).toEqual({ mapa: '', foto: locais[0].foto });
    expect(JSON.stringify(v.view.atual)).not.toContain(locais[0].mapa);
  });

  it('o palpite precisa trazer um mapa válido', () => {
    expect(lerPalpites([[0.5, 0.5]], 5, ids)).toBe('palpite inválido');
    expect(lerPalpites([[0.5, 0.5, 'nao-existe']], 5, ids)).toBe('mapa inválido');
    expect(lerPalpites([[0.5, 0.5, ids[0]], null], 5, ids)).toEqual([[0.5, 0.5, ids[0]], null]);
    // Sem mapa escondido, o formato de 3 itens não vale (diário e 1x1 intactos).
    expect(lerPalpites([[0.5, 0.5, ids[0]]], 5)).toBe('palpite inválido');
  });

  it('mapa certo pontua pela distância; mapa errado vale 0', () => {
    const l = locais[0];
    const certo = estadoMapas(locais, 'foto', [[l.x, l.y, l.mapa]], ids);
    if (!certo.ok) throw new Error(certo.error);
    expect(certo.view.rodadas[0]).toMatchObject({ dist: 0, pontos: 1000 });
    expect(certo.view.rodadas[0].mapaErrado).toBeUndefined();
    const errado = estadoMapas(locais, 'foto', [[l.x, l.y, outro(l.mapa)]], ids);
    if (!errado.ok) throw new Error(errado.error);
    expect(errado.view.rodadas[0]).toMatchObject({ dist: null, pontos: 0, mapaErrado: outro(l.mapa), mapa: l.mapa });
    expect(revelar(l, null)).toMatchObject({ pontos: 0, dist: null });
  });
});

describe('mapas: sequência do diário', () => {
  const r = { rodadas: [{}] };
  const dias = (...ks: string[]) => Object.fromEntries(ks.map((k) => [k, r]));

  it('conta os dias seguidos até hoje, ou até ontem se hoje ainda não foi jogado', () => {
    expect(sequenciaMapas({}, '2026-12-06')).toEqual({ atual: 0, melhor: 0 });
    expect(sequenciaMapas(dias('2026-12-04', '2026-12-05', '2026-12-06'), '2026-12-06')).toEqual({ atual: 3, melhor: 3 });
    expect(sequenciaMapas(dias('2026-12-04', '2026-12-05'), '2026-12-06').atual).toBe(2);
    // Buraco ontem: a sequência zerou, mas o recorde fica.
    expect(sequenciaMapas(dias('2026-12-01', '2026-12-02', '2026-12-03', '2026-12-06'), '2026-12-06')).toEqual({ atual: 1, melhor: 3 });
    expect(sequenciaMapas(dias('2026-12-01', '2026-12-02'), '2026-12-06')).toEqual({ atual: 0, melhor: 2 });
  });

  it('atravessa a virada de mês e ignora registros sem rodadas', () => {
    expect(sequenciaMapas(dias('2026-11-30', '2026-12-01'), '2026-12-01').atual).toBe(2);
    expect(sequenciaMapas({ '2026-12-06': { rodadas: [] }, '2026-12-05': r }, '2026-12-06').atual).toBe(1);
  });

  it('estado antigo ganha o arquivo vazio', () => {
    expect(emptyMapas().arquivo).toEqual({});
    const antigo = { version: 1, mapas: { dailies: {}, daily: null, soloJogadas: 2, soloRecorde: 10, recordes: {} } };
    const m = loadStore({ getItem: () => JSON.stringify(antigo) }).mapas;
    expect(m.arquivo).toEqual({});
    expect(m.soloJogadas).toBe(2);
  });
});

describe('mapas: estatísticas do diário (percentil e faixas)', async () => {
  const { melhorQue, faixaDe } = await import('../src/ui/mapas-stats');
  it('percentil arredonda para baixo e não passa de 100', () => {
    expect(melhorQue(2, 3)).toBe(66);
    expect(melhorQue(0, 10)).toBe(0);
    expect(melhorQue(15, 10)).toBe(100);
    expect(melhorQue(3, 0)).toBe(0);
  });
  it('faixas de 500 pontos, 5.000 cai na última', () => {
    expect(faixaDe(0)).toBe(0);
    expect(faixaDe(499)).toBe(0);
    expect(faixaDe(500)).toBe(1);
    expect(faixaDe(4999)).toBe(9);
    expect(faixaDe(5000)).toBe(9);
  });
});

describe('mapas: fotos já vistas (o solo evita repetir)', () => {
  it('guarda só o código hex, a mais recente no fim, sem duplicar', () => {
    expect(codigoFoto('mapas/f/2332bf36bf03c14d.webp')).toBe('2332bf36bf03c14d');
    expect(codigoFoto('mapas/minimapas/bind.png')).toBeNull();
    let v = registrarVista([], 'mapas/f/aaaaaaaaaaaaaaaa.webp');
    v = registrarVista(v, 'mapas/f/bbbbbbbbbbbbbbbb.webp');
    v = registrarVista(v, 'mapas/f/aaaaaaaaaaaaaaaa.webp');
    expect(v).toEqual(['bbbbbbbbbbbbbbbb', 'aaaaaaaaaaaaaaaa']);
    expect(registrarVista(v, undefined)).toBe(v);
  });

  it(`não passa de ${VISTAS_MAX} (as mais antigas saem)`, () => {
    let v: string[] = [];
    for (let i = 0; i < VISTAS_MAX + 10; i++) v = registrarVista(v, `mapas/f/${i.toString(16).padStart(16, '0')}.webp`);
    expect(v).toHaveLength(VISTAS_MAX);
    expect(v[0]).toBe((10).toString(16).padStart(16, '0'));
  });

  it('cada foto do jogo tem um código único', () => {
    const cs = dados.fotos.map((f) => codigoFoto(f.foto));
    expect(cs.every(Boolean)).toBe(true);
    expect(new Set(cs).size).toBe(cs.length);
  });

  it('estado antigo ganha a lista vazia', () => {
    const antigo = { version: 1, mapas: { dailies: {}, daily: null, soloJogadas: 0, soloRecorde: 0, recordes: {} } };
    expect(loadStore({ getItem: () => JSON.stringify(antigo) }).mapas.vistas).toEqual([]);
  });
});

describe('avisos na foto: desfoque de propósito e zoom num detalhe', () => {
  const rodada = () => ({ mapa: (publicoJson as { mapas: { id: string }[] }).mapas[0].id, foto: 'f/teste.webp' });

  it('Difícil: avisa o desfoque (com o tempo) e explica o zoom', async () => {
    const { pistaHtml } = await import('../src/ui/mapas');
    const html = pistaHtml(rodada(), DIFICULDADES.dificil, 'sal');
    expect(html).toContain('Desfocada de propósito · fica nítida em 12 s');
    expect(html).toContain('Você vê só um detalhe da foto (zoom 3,5×)');
    expect(html).toContain('onde a foto foi tirada');
  });

  it('Médio: só a explicação do zoom; 1x1 (foto inteira): nenhum aviso; diário: zoom e desfoque', async () => {
    const { pistaHtml } = await import('../src/ui/mapas');
    const medio = pistaHtml(rodada(), DIFICULDADES.medio, 'sal');
    expect(medio).toContain('data-dica-zoom');
    expect(medio).not.toContain('data-aviso-desfoque');
    const duelo = pistaHtml(rodada(), REGRAS_DUELO, 'sal');
    expect(duelo).not.toContain('data-dica-zoom');
    expect(duelo).not.toContain('data-aviso-desfoque');
    const diario = pistaHtml(rodada(), REGRAS_DIARIO, '2026-12-09');
    expect(diario).toContain('data-dica-zoom');
    expect(diario).toContain('fica nítida em 5 s');
    expect(pistaHtml(rodada(), REGRAS_DIARIO, '2026-12-09')).toBe(diario); // mesmo recorte para todo mundo no dia
  });
});

describe('mapas: desafio semanal', () => {
  it('semanaDe: a segunda-feira da semana (domingo fica na semana anterior; vira o mês)', () => {
    expect(semanaDe('2026-11-30')).toBe('2026-11-30');
    expect(semanaDe('2026-12-05')).toBe('2026-11-30');
    expect(semanaDe('2026-12-06')).toBe('2026-11-30');
    expect(semanaDe('2026-12-07')).toBe('2026-12-07');
    expect(semanaDe('2027-01-01')).toBe('2026-12-28');
  });

  it('estado salvo sem "semanal" (ou estragado) vira objeto vazio', () => {
    expect(loadStore({ getItem: () => JSON.stringify({ ...emptyStore(), mapas: { dailies: {} } }) }).mapas.semanal).toEqual({});
    expect(loadStore({ getItem: () => JSON.stringify({ ...emptyStore(), mapas: { semanal: [1] } }) }).mapas.semanal).toEqual({});
  });
});

describe('relógio da rodada: pausar e continuar', () => {
  it('pausado não anda nem acaba; ao continuar, segue com o tempo que restava', async () => {
    const { vi } = await import('vitest');
    vi.useFakeTimers();
    const g = globalThis as unknown as { window?: unknown };
    const antes = g.window;
    g.window = globalThis;
    try {
      const { relogioRodada } = await import('../src/ui/mapas');
      const el = { innerHTML: '', classList: { toggle: () => {} } } as unknown as HTMLElement;
      let acabou = 0;
      const r = relogioRodada(el, 10, () => acabou++);
      vi.advanceTimersByTime(4000);
      r.pausar();
      expect(r.fimEm()).toBeNull();
      vi.advanceTimersByTime(60_000);
      expect(acabou).toBe(0);
      expect(el.innerHTML).toContain('6s');
      r.continuar();
      expect(r.fimEm()).toBe(Date.now() + 6000);
      vi.advanceTimersByTime(5000);
      expect(acabou).toBe(0);
      vi.advanceTimersByTime(1500);
      expect(acabou).toBe(1);
      r();
    } finally {
      g.window = antes;
      vi.useRealTimers();
    }
  });
});

describe('mapa de calor: legenda', () => {
  it('"você" só aparece quando há palpite seu no mapa', async () => {
    const { calorHtml } = await import('../src/ui/mapas-stats');
    const rodada = { ...(publicoJson as any).mapas?.[0], mapa: 'ascent', x: 0.5, y: 0.5, palpites: [[0.4, 0.4]] } as any;
    expect(calorHtml({ rodadas: [rodada] }, null)).not.toContain('mp-leg-eu');
    expect(calorHtml({ rodadas: [rodada] }, [null])).not.toContain('mp-leg-eu');
    const html = calorHtml({ rodadas: [rodada] }, [[0.41, 0.41, 'ascent']]);
    expect(html).toContain('mp-leg-eu');
    expect(html).toContain('mp-calor-eu');
  });
});

describe('mapas: câmeras marcadas à mão', async () => {
  const { aplicarCameras, fotosDoDiario, MIN_FOTOS_CAMERA_DIARIO, rodadasDoDia } = await import('../src/game/mapas');
  const fotos = (dadosJson as any).fotos as import('../src/game/mapas').LocalFoto[];
  const marcar = (n: number) => Object.fromEntries(fotos.slice(0, n).map((f) => [f.id, { x: 0.5, y: 0.25 }]));

  it('foto marcada passa a ter o alvo na câmera; as outras continuam no callout', () => {
    const out = aplicarCameras(fotos, { desde: null, fotos: marcar(1) });
    expect(out[0]).toMatchObject({ x: 0.5, y: 0.25, camera: true });
    expect(out[1]).toEqual(fotos[1]);
    expect(fotos[0].camera).toBeUndefined(); // não mexe no original
  });

  it('diário: só fotos com câmera a partir de `desde`, e só com o mínimo marcado', () => {
    const muitas = aplicarCameras(fotos, { desde: '2026-12-11', fotos: marcar(MIN_FOTOS_CAMERA_DIARIO) });
    expect(fotosDoDiario(muitas, '2026-12-10', '2026-12-11')).toBe(muitas); // antes: igual a hoje
    const pool = fotosDoDiario(muitas, '2026-12-11', '2026-12-11');
    expect(pool).toHaveLength(MIN_FOTOS_CAMERA_DIARIO);
    expect(rodadasDoDia('2026-12-11', pool).every((f) => f.camera)).toBe(true);
    const poucas = aplicarCameras(fotos, { desde: '2026-12-11', fotos: marcar(MIN_FOTOS_CAMERA_DIARIO - 1) });
    expect(fotosDoDiario(poucas, '2026-12-20', '2026-12-11')).toBe(poucas);
    expect(fotosDoDiario(muitas, '2026-12-20', null)).toBe(muitas);
  });

  it('o arquivo de câmeras do servidor é válido (ids existem, coordenadas em 0..1)', () => {
    const cams = JSON.parse(readFileSync('server/data/cameras-mapas.json', 'utf8'));
    expect(cams.desde === null || /^\d{4}-\d{2}-\d{2}$/.test(cams.desde)).toBe(true);
    const ids = new Set(fotos.map((f) => f.id));
    for (const [id, p] of Object.entries(cams.fotos as Record<string, { x: number; y: number }>)) {
      expect(ids.has(id), id).toBe(true);
      expect(p.x).toBeGreaterThanOrEqual(0);
      expect(p.x).toBeLessThanOrEqual(1);
      expect(p.y).toBeGreaterThanOrEqual(0);
      expect(p.y).toBeLessThanOrEqual(1);
    }
  });
});
