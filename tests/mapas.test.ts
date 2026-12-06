import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import dadosJson from '../src/data/mapas.json';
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
  apiParaNorm,
  avaliar,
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
    const r = avaliar({ id: 'x', x: 0.5, y: 0.5 }, { x: 0.5 + 3 / 1024, y: 0.5 });
    expect(r).toEqual({ id: 'x', palpite: { x: 0.5029, y: 0.5 }, dist: 3, pontos: 1000 });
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

describe('mapas: dados de runtime (src/data/mapas.json)', () => {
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
    for (const f of dados.fotos) {
      expect(f.foto).toMatch(/^mapas\/fotos\/[a-z]+\/[a-z0-9-]+\.webp$/);
      expect(existsSync(`public/${f.foto}`), f.foto).toBe(true);
    }
    const raw = readFileSync('src/data/mapas.json', 'utf8');
    expect(raw).not.toMatch(/https?:\/\//);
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
    const a = rodadasDoDia('2026-12-06', dados);
    const b = rodadasDoDia('2026-12-06', dados);
    const c = rodadasDoDia('2026-12-07', dados);
    expect(a.map((x) => x.id)).toEqual(b.map((x) => x.id));
    expect(a).toHaveLength(RODADAS_MAPAS);
    expect(new Set(a.map((x) => x.mapa)).size).toBe(RODADAS_MAPAS);
    expect(a.map((x) => x.id)).not.toEqual(c.map((x) => x.id));
    expect(a.every((x) => 'foto' in x)).toBe(true);
  });

  it('solo: mapas variados e evita os recentes', () => {
    let seed = 1;
    const rand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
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
  it('store antigo (sem mapas) carrega com o estado vazio', () => {
    const antigo = emptyStore() as unknown as Record<string, unknown>;
    delete antigo.mapas;
    const store = loadStore({ getItem: () => JSON.stringify(antigo) });
    expect(store.mapas).toEqual(emptyMapas());
  });

  it('card sem spoiler', () => {
    const rs = [1000, 700, 300, 0, 950].map((pontos, i) => ({ id: `l${i}`, palpite: null, dist: 0, pontos }));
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
    const r = avaliar({ id: 'x', x: 0.5, y: 0.5 }, { x: 0.5 + 100 / 1024, y: 0.5 }, 1.5);
    expect(r.base).toBe(pontosPorDistancia(100));
    expect(r.pontos).toBe(Math.round(pontosPorDistancia(100) * 1.5));
    expect(avaliar({ id: 'x', x: 0.5, y: 0.5 }, { x: 0.5, y: 0.5 }).base).toBeUndefined();
  });

  it('máximo da partida = 5 × 1000 × multiplicador', () => {
    expect(maxPartida('facil')).toBe(5000);
    expect(maxPartida('medio')).toBe(6250);
    expect(maxPartida('dificil')).toBe(7500);
  });

  it('quadradinhos usam os pontos sem multiplicador', () => {
    const rs = [
      { id: 'a', palpite: null, dist: 0, pontos: 1050, base: 700 },
      { id: 'b', palpite: null, dist: 0, pontos: 1500, base: 1000 },
    ];
    expect(gradeMapas(rs)).toBe('🟨🟩');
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

  it('"Só o nome" e o resultado da rodada mostram nomeExibido (pt-BR), nunca o nome em inglês direto', () => {
    const ui = readFileSync('src/ui/mapas.ts', 'utf8');
    expect(ui).toContain('<b class="mp-nome">${esc(nomeExibido(loc))}</b>');
    expect(ui).toContain('<p class="mp-revela-nome">${esc(nomeExibido(loc))}</p>');
    expect(ui).toMatch(/res-q">\$\{esc\(loc \? nomeExibido\(loc\)/);
    expect(ui).not.toMatch(/\bloc\??\.nome\b/);
  });
});
