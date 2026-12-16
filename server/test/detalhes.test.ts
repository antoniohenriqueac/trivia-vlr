import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { zerarCacheCameras } from '../src/core/cameras';
import { ultimosDetalhes, zerarCacheDescartes } from '../src/core/detalhes';
import { candidatasMapas, dadosMapas, fotoById, fotosNoDia, mapasLivre } from '../src/core/mapas';
import { loadCalendar } from '../src/core/calendar';
import { createTestDb } from './d1-sqlite';

/**
 * Detalhes das fotos (#/detalhes): só o dono marca; fica só no histórico do D1 e o jogo ainda não usa.
 * As fotos novas (candidatas) aparecem na ferramenta, mas não entram em nenhum sorteio.
 */

let clock = new Date('2026-12-05T18:00:00Z');
let env: { DB: ReturnType<typeof createTestDb>['db']; EXTRA_ORIGINS: string };
let ipSeq = 0;
const app = createApp({ now: () => clock });

beforeEach(() => {
  clock = new Date('2026-12-05T18:00:00Z');
  env = { DB: createTestDb().db, EXTRA_ORIGINS: '' };
  zerarCacheCameras();
  zerarCacheDescartes();
});

async function call(method: string, path: string, opts: { token?: string; body?: unknown } = {}) {
  const headers: Record<string, string> = { 'CF-Connecting-IP': `10.8.${++ipSeq % 250}.1` };
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await app.request(path, { method, headers, body: opts.body === undefined ? undefined : JSON.stringify(opts.body) }, env);
  return { status: res.status, json: (await res.json().catch(() => null)) as any };
}
const newPlayer = async (nickname: string) => (await call('POST', '/api/players', { body: { nickname } })).json.token as string;
const marcar = (token: string, body: Record<string, unknown>) => call('POST', '/api/admin/detalhes', { token, body });
const tick = () => (clock = new Date(clock.getTime() + 1000));

describe('detalhes das fotos do modo Mapas', () => {
  it('só o dono vê e marca', async () => {
    const outro = await newPlayer('Fulano');
    const id = dadosMapas.fotos[0].id;
    expect((await call('GET', '/api/admin/detalhes')).status).toBe(401);
    expect((await call('GET', '/api/admin/detalhes', { token: outro })).status).toBe(403);
    expect((await marcar(outro, { id, estado: 'ok', fx: 0.5, fy: 0.5, x: 0.5, y: 0.5 })).status).toBe(403);
    const dono = await newPlayer('OPALATV');
    const r = await call('GET', '/api/admin/detalhes', { token: dono });
    expect(r.status).toBe(200);
    expect(r.json.fotos).toHaveLength(dadosMapas.fotos.length + candidatasMapas.length);
    expect(r.json.fotos[0]).toMatchObject({ id, nova: false, camera: null, detalhes: [] });
    expect(r.json.fotos[0].callout).toEqual({ x: dadosMapas.fotos[0].x, y: dadosMapas.fotos[0].y });
  });

  it('valida foto, slot, estado e posições', async () => {
    const dono = await newPlayer('OPALATV');
    const id = dadosMapas.fotos[0].id;
    const ok = { estado: 'ok', fx: 0.5, fy: 0.5, x: 0.5, y: 0.5 };
    expect((await marcar(dono, { id: 'nao-existe', ...ok })).status).toBe(404);
    expect((await marcar(dono, { id, slot: 500, ...ok })).status).toBe(400);
    expect((await marcar(dono, { id, slot: 37, ...ok })).status).toBe(200); // quantos detalhes quiser por foto
    expect((await marcar(dono, { id, slot: 0.5, ...ok })).status).toBe(400);
    expect((await marcar(dono, { id, estado: 'talvez' })).status).toBe(400);
    expect((await marcar(dono, { id, ...ok, fx: 1.2 })).status).toBe(400);
    expect((await marcar(dono, { id, estado: 'ok', fx: 0.5, fy: 0.5 })).status).toBe(400);
  });

  it('guarda a última marcação de cada slot; apagar volta a pendente', async () => {
    const dono = await newPlayer('OPALATV');
    const f = dadosMapas.fotos[2];
    const ler = async () => (await call('GET', '/api/admin/detalhes', { token: dono })).json.fotos.find((x: any) => x.id === f.id);
    expect((await marcar(dono, { id: f.id, estado: 'ok', fx: 0.31234, fy: 0.4, x: 0.1, y: 0.2 })).status).toBe(200);
    tick();
    await marcar(dono, { id: f.id, slot: 1, estado: 'ok', fx: 0.8, fy: 0.7, x: 0.6, y: 0.5 });
    tick();
    await marcar(dono, { id: f.id, estado: 'ok', fx: 0.3, fy: 0.4, x: 0.15, y: 0.25 });
    expect((await ler()).detalhes).toEqual([
      { slot: 0, estado: 'ok', fx: 0.3, fy: 0.4, x: 0.15, y: 0.25 },
      { slot: 1, estado: 'ok', fx: 0.8, fy: 0.7, x: 0.6, y: 0.5 },
    ]);
    tick();
    await marcar(dono, { id: f.id, slot: 1, estado: 'apagada' });
    tick();
    await marcar(dono, { id: f.id, estado: 'sem' });
    expect((await ler()).detalhes).toEqual([{ slot: 0, estado: 'sem', fx: null, fy: null, x: null, y: null }]);
  });

  it('o jogo não muda: marcar detalhe não mexe na posição da foto', async () => {
    const dono = await newPlayer('OPALATV');
    const f = dadosMapas.fotos[5];
    const antes = { x: f.x, y: f.y };
    await marcar(dono, { id: f.id, estado: 'ok', fx: 0.5, fy: 0.5, x: 0.9, y: 0.9 });
    clock = new Date('2026-12-08T12:00:00Z');
    await call('GET', '/api/health');
    expect(fotoById(f.id)).toMatchObject(antes);
  });

  it('fotos novas: aparecem na ferramenta, aceitam câmera e descarte', async () => {
    expect(candidatasMapas.length).toBeGreaterThan(0);
    const ids = new Set(dadosMapas.fotos.map((x) => x.id));
    for (const c of candidatasMapas) expect(ids.has(c.id), c.id).toBe(false);
    const dono = await newPlayer('OPALATV');
    const nova = candidatasMapas[0];
    expect((await call('POST', '/api/admin/cameras', { token: dono, body: { id: nova.id, x: 0.4, y: 0.6 } })).status).toBe(200);
    expect((await marcar(dono, { id: nova.id, estado: 'descartada' })).status).toBe(200);
    const r = await call('GET', '/api/admin/detalhes', { token: dono });
    expect(r.json.fotos.find((x: any) => x.id === nova.id)).toMatchObject({ nova: true, callout: null, camera: { x: 0.4, y: 0.6 }, detalhes: [{ slot: 0, estado: 'descartada' }] });
    // Marcar câmeras também lista as fotos novas (sem callout), menos as descartadas.
    const cams = (await call('GET', '/api/admin/cameras', { token: dono })).json.fotos;
    expect(cams.filter((x: any) => x.nova)).toHaveLength(candidatasMapas.length - 1);
    expect(cams.find((x: any) => x.id === candidatasMapas[1].id)).toMatchObject({ nova: true, callout: null, camera: null, valendo: false });
    expect(cams.some((x: any) => x.id === nova.id)).toBe(false);
    // A câmera de uma foto nova não conta como foto do jogo marcada.
    clock = new Date('2026-12-06T12:00:00Z');
    expect((await call('GET', '/api/admin/cameras', { token: dono })).json.valendoHoje).toBe(0);
  });

  it('foto nova com câmera entra no jogo no dia seguinte; descartada sai no dia seguinte', async () => {
    const dono = await newPlayer('OPALATV');
    const nova = candidatasMapas[0];
    const noJogo = () => dadosMapas.fotos.some((f) => f.id === nova.id);
    const sorteada = async () => {
      const cal = await loadCalendar(env.DB, clock);
      for (let s = 0; s < 400; s++) if (mapasLivre(`semente-${s}`, cal, '2020-01-01', 'foto').some((l) => l.id === nova.id)) return true;
      return false;
    };
    await call('GET', '/api/health');
    expect(noJogo()).toBe(false);
    expect(fotosNoDia('2026-12-05').some((f) => f.id === nova.id)).toBe(false);

    await call('POST', '/api/admin/cameras', { token: dono, body: { id: nova.id, x: 0.4, y: 0.6 } });
    await call('GET', '/api/health');
    expect(noJogo()).toBe(false); // hoje ainda não
    expect(await sorteada()).toBe(false);

    clock = new Date('2026-12-06T12:00:00Z');
    await call('GET', '/api/health');
    expect(noJogo()).toBe(true);
    const f = fotoById(nova.id)!;
    expect(f).toMatchObject({ x: 0.4, y: 0.6, camera: true, mapa: nova.mapa, foto: nova.foto });
    // O nome mostrado é o do callout mais perto da câmera, não o título do arquivo da wiki.
    expect(dadosMapas.callouts.some((c) => c.mapa === nova.mapa && c.nome === f.nome)).toBe(true);
    expect(await sorteada()).toBe(true);
    expect(fotosNoDia('2026-12-05').some((x) => x.id === nova.id)).toBe(false); // o passado não muda
    expect(dadosMapas.fotos).toHaveLength(294 + 1);

    await marcar(dono, { id: nova.id, estado: 'descartada' });
    await call('GET', '/api/health');
    expect(noJogo()).toBe(true); // descartar também só vale amanhã
    clock = new Date('2026-12-07T12:00:00Z');
    await call('GET', '/api/health');
    expect(noJogo()).toBe(false);
    expect(dadosMapas.fotos).toHaveLength(294);
    // Uma partida antiga que guardou essa foto ainda consegue resolvê-la.
    expect(fotoById(nova.id)).toMatchObject({ x: 0.4, y: 0.6 });
  });

  it('foto do jogo descartada sai no dia seguinte e volta se o descarte for desfeito', async () => {
    const dono = await newPlayer('OPALATV');
    const id = dadosMapas.fotos[0].id;
    const noJogo = () => dadosMapas.fotos.some((f) => f.id === id);
    await call('GET', '/api/health');
    expect(noJogo()).toBe(true);
    expect((await marcar(dono, { id, estado: 'descartada' })).status).toBe(200);
    await call('GET', '/api/health');
    expect(noJogo()).toBe(true); // hoje ainda vale
    // Some de Marcar câmeras; em Marcar detalhes continua, como descartada.
    expect((await call('GET', '/api/admin/cameras', { token: dono })).json.fotos.some((f: any) => f.id === id)).toBe(false);
    expect((await call('GET', '/api/admin/detalhes', { token: dono })).json.fotos.find((f: any) => f.id === id).detalhes).toMatchObject([{ slot: 0, estado: 'descartada' }]);

    clock = new Date('2026-12-06T12:00:00Z');
    await call('GET', '/api/health');
    expect(noJogo()).toBe(false);
    expect(dadosMapas.fotos).toHaveLength(294 - 1);
    expect(fotosNoDia('2026-12-06').some((f) => f.id === id)).toBe(false);
    expect(fotosNoDia('2026-12-05').some((f) => f.id === id)).toBe(true); // o passado não muda
    expect(fotoById(id)).toBeTruthy(); // partida antiga ainda resolve a foto

    await marcar(dono, { id, estado: 'apagada' });
    clock = new Date('2026-12-07T12:00:00Z');
    await call('GET', '/api/health');
    expect(noJogo()).toBe(true);
    expect(dadosMapas.fotos).toHaveLength(294);
  });

  it('ultimosDetalhes: a linha mais nova de cada foto + slot vence', () => {
    const l = (foto_id: string, slot: number, estado: string, at: number) => ({ foto_id, slot, estado, fx: 0.1, fy: 0.2, x: 0.3, y: 0.4, at });
    const m = ultimosDetalhes([l('a', 0, 'ok', 1), l('a', 0, 'apagada', 2), l('b', 1, 'ok', 1), l('b', 0, 'sem', 5)]);
    expect(m.has('a')).toBe(false);
    expect(m.get('b')!.map((d) => [d.slot, d.estado])).toEqual([[0, 'sem'], [1, 'ok']]);
  });
});

describe('publicação dos detalhes', () => {
  /** Banco sem a publicação inicial da migração, para o teste mandar no relógio. */
  const semPublicacao = () => {
    const t = createTestDb();
    t.raw.exec('DELETE FROM map_details_publish');
    env = { DB: t.db, EXTRA_ORIGINS: '' };
  };
  const ok = { estado: 'ok', fx: 0.5, fy: 0.5, x: 0.2, y: 0.3 };

  it('a migração já começa com uma publicação (o que estava marcado continua valendo)', async () => {
    const dono = await newPlayer('OPALATV');
    expect((await call('GET', '/api/admin/detalhes', { token: dono })).json.publicadoEm).toBeGreaterThan(0);
  });

  it('só o dono publica', async () => {
    const outro = await newPlayer('Fulano');
    expect((await call('POST', '/api/admin/detalhes/publicar')).status).toBe(401);
    expect((await call('POST', '/api/admin/detalhes/publicar', { token: outro, body: {} })).status).toBe(403);
  });

  it('marcado fica esperando; publicar põe no ar; mexer depois volta a esperar', async () => {
    semPublicacao();
    const dono = await newPlayer('OPALATV');
    const [a, b] = dadosMapas.fotos;
    const ler = async () => {
      const r = (await call('GET', '/api/admin/detalhes', { token: dono })).json;
      const f = (id: string) => r.fotos.find((x: any) => x.id === id);
      return { pub: r.publicadoEm as number | null, a: f(a.id), b: f(b.id) };
    };
    await marcar(dono, { id: a.id, ...ok });
    tick();
    let v = await ler();
    expect(v.pub).toBeNull();
    expect(v.a).toMatchObject({ noAr: 0, aPublicar: true });
    expect(v.b).toMatchObject({ noAr: 0, aPublicar: false });

    const p = await call('POST', '/api/admin/detalhes/publicar', { token: dono, body: {} });
    expect(p.status).toBe(200);
    tick();
    v = await ler();
    expect(v.pub).toBe(p.json.publicadoEm);
    expect(v.a).toMatchObject({ noAr: 1, aPublicar: false });

    // Um detalhe novo e um apagado depois da publicação: o jogo segue com o que estava no ar.
    await marcar(dono, { id: a.id, slot: 1, ...ok, x: 0.9 });
    tick();
    await marcar(dono, { id: b.id, ...ok });
    tick();
    v = await ler();
    expect(v.a).toMatchObject({ noAr: 1, aPublicar: true });
    expect(v.b).toMatchObject({ noAr: 0, aPublicar: true });
    await marcar(dono, { id: a.id, slot: 1, estado: 'apagada' });
    tick();
    expect((await ler()).a).toMatchObject({ noAr: 1, aPublicar: false });

    await call('POST', '/api/admin/detalhes/publicar', { token: dono, body: {} });
    tick();
    v = await ler();
    expect(v.a).toMatchObject({ noAr: 1, aPublicar: false });
    expect(v.b).toMatchObject({ noAr: 1, aPublicar: false });
  });
});

// ---------------------------------------------------------------- detalhes no Duelo de Mapas
import { corteDetalhes, detalhesAte, zerarCacheDetalhes, type Linha } from '../src/core/detalhes';
import { dueloItens, dueloRules, focoDoItem, localDoItem, publicaDoItem, detDoItem } from '../src/live/modes/duelo';
import { dadosMapas as dadosJogo } from '../src/core/mapas';
import { ZOOM_ALVO } from '../../src/game/duelo';
import { afterEach as depois } from 'vitest';

describe('detalhes no Duelo de Mapas', () => {
  const dia = Date.parse('2026-12-10T15:00:00Z');
  const ontem = Date.parse('2026-12-09T15:00:00Z');
  const linha = (foto_id: string, at: number, o: Partial<Linha> = {}): Linha => ({ foto_id, slot: 1, estado: 'ok', fx: 0.9, fy: 0.1, x: 0.25, y: 0.75, at, ...o });
  depois(() => zerarCacheDetalhes());

  it('só valem os detalhes marcados antes de o dia começar, e os apagados somem', () => {
    const hist = [linha('a', ontem), linha('b', dia), linha('c', ontem), linha('c', ontem + 1, { estado: 'apagada', fx: null, fy: null, x: null, y: null }), linha('d', ontem, { slot: 0, estado: 'sem', fx: null, fy: null, x: null, y: null })];
    const m = detalhesAte(Date.parse('2026-12-10T03:00:00Z'), hist);
    expect([...m.keys()]).toEqual(['a']);
    expect(m.get('a')).toEqual([{ fx: 0.9, fy: 0.1, x: 0.25, y: 0.75 }]);
  });

  it('sem detalhes publicados o duelo não tem recorte: toda foto vem inteira, valendo a câmera', () => {
    const itens = Array.from({ length: 8 }, (_, i) => dueloItens(`s${i}`, dia, null)).flat();
    expect(itens.every((it) => !it.det && it.zoom === 1)).toBe(true);
  });

  it('sala só de detalhes: toda rodada é foto com detalhe publicado, em 3,5×, sem mapa escondido', () => {
    const com = dadosJogo.fotos.filter((_, i) => i % 2 === 0);
    zerarCacheDetalhes(com.map((f) => linha(f.id, ontem)));
    const ids = new Set(com.map((f) => f.id));
    const itens = dueloItens('s1', dia, null, [], 1, 'detalhe');
    expect(itens.length).toBeGreaterThan(10);
    expect(itens.every((it) => it.tipo === 'foto' && ids.has(it.id) && it.zoom === ZOOM_ALVO && it.det && !it.oculto)).toBe(true);
    expect(dueloItens('s1', dia, null, [], 1, 'foto').every((it) => it.tipo === 'foto' && it.zoom === 1 && !it.det)).toBe(true);
  });

  it('foto com detalhe: recorte de 3,5× em volta dele e o lugar certo passa a ser o do detalhe', () => {
    zerarCacheDetalhes(dadosJogo.fotos.map((f) => linha(f.id, ontem)));
    const itens = Array.from({ length: 8 }, (_, i) => dueloItens(`s${i}`, dia, null)).flat();
    // Competitivo: toda rodada é foto com zoom de 3,5×; da rodada 10 em diante, com o mapa escondido.
    expect(itens.every((it) => it.tipo === 'foto' && it.zoom === ZOOM_ALVO)).toBe(true);
    dueloItens('s0', dia, null).forEach((it, i) => expect(it.oculto).toBe(i >= 9));
    const comMapa = itens.find((it) => it.oculto)!;
    expect(publicaDoItem(comMapa)).toMatchObject({ foco: focoDoItem(comMapa) });
    expect(publicaDoItem(comMapa)).toMatchObject({ mapa: '' });
    for (const it of itens) {
      expect(it.det).toEqual({ fx: 0.9, fy: 0.1, x: 0.25, y: 0.75 });
      expect(localDoItem(it)).toMatchObject({ x: 0.25, y: 0.75 });
      // O recorte fica centrado no detalhe (o site põe o ponto no meio).
      const foco = focoDoItem(it)!;
      expect(foco).toEqual([0.9, 0.1]);
      // Com a rodada aberta sai só o centro do recorte, nunca o ponto exato nem o lugar.
      const pub = publicaDoItem(it) as Record<string, unknown>;
      expect(pub.foco).toEqual(foco);
      expect(pub).not.toHaveProperty('x');
      expect(pub).not.toHaveProperty('det');
      expect(detDoItem(it)).toEqual({ det: [0.9, 0.1] });
    }
  });

  it('com publicação, o duelo só usa o que foi marcado antes dela (mesmo marcado hoje)', () => {
    const hoje = dia - 60_000;
    // Publicado antes da marcação: nada vale ainda.
    zerarCacheDetalhes(dadosJogo.fotos.map((f) => linha(f.id, hoje)), hoje - 1000);
    expect(corteDetalhes(0)).toBe(hoje - 1000);
    let itens = Array.from({ length: 8 }, (_, i) => dueloItens(`s${i}`, dia, null)).flat();
    expect(itens.every((it) => !it.det)).toBe(true);
    // Publicado depois: vale na hora, sem esperar o dia seguinte.
    zerarCacheDetalhes(dadosJogo.fotos.map((f) => linha(f.id, hoje)), hoje + 1000);
    itens = Array.from({ length: 8 }, (_, i) => dueloItens(`s${i}`, dia, null)).flat();
    expect(itens.some((it) => it.det)).toBe(true);
  });

  it('a partida pontua contra o detalhe e mostra o ponto dele quando a rodada fecha', () => {
    zerarCacheDetalhes(dadosJogo.fotos.map((f) => linha(f.id, ontem)));
    let g = dueloRules.create({ seed: 'x', startsAt: dia, seats: 2, cal: null });
    for (let i = 0; !g.itens[0].det && i < 50; i++) g = dueloRules.create({ seed: `x${i}`, startsAt: dia, seats: 2, cal: null });
    expect(g.itens[0].det).toBeTruthy();
    const aberta = dueloRules.view(g, 0, false, dia + 3000) as any;
    expect(aberta.atual.foco).toHaveLength(2);
    expect(aberta.atual.zoom).toBe(ZOOM_ALVO);
    dueloRules.move(g, 0, { t: 'pin', round: 0, p: [0.25, 0.75] }, dia + 1000);
    const camera = dadosJogo.fotos.find((f) => f.id === g.itens[0].id)!;
    dueloRules.move(g, 1, { t: 'pin', round: 0, p: [camera.x, camera.y] }, dia + 2000);
    const v = dueloRules.view(g, 0, false, dia + 3000) as any;
    expect(v.rodadas[0]).toMatchObject({ x: 0.25, y: 0.75, pontos: 1000, det: [0.9, 0.1] });
    expect(v.rodadas[0].opp.pontos).toBeLessThan(1000);
  });
});

// ---------------------------------------------------------------- detalhes nos outros modos de zoom 3,5×
import { comDetalhe, detalhesNoArEm, publicacaoAntesDe } from '../src/core/detalhes';
import { mapasDoDiaJogo, mapasDoDiaServer, mapasDaSemanaJogo, mapasDaSemana } from '../src/core/mapas';
import { mapasRules } from '../src/live/modes/mapas';
import { revelar as revelarRodada, rodadaPublica as publicaRodada } from '../../src/game/mapas';

describe('detalhes nos modos de zoom 3,5×', () => {
  const t0 = Date.parse('2026-12-08T15:00:00Z');
  const pub = t0 + 60_000;
  const linhaDe = (foto_id: string, at: number, slot = 0, x = 0.25): Linha => ({ foto_id, slot, estado: 'ok', fx: 0.9, fy: 0.1, x, y: 0.75, at });
  const todas = (at: number) => dadosJogo.fotos.map((f) => linhaDe(f.id, at));
  depois(() => zerarCacheDetalhes());

  it('só entra o que foi publicado antes do momento da partida', () => {
    zerarCacheDetalhes(todas(t0), pub);
    expect(publicacaoAntesDe(pub)).toBe(0);
    expect(publicacaoAntesDe(pub + 1)).toBe(pub);
    const f = dadosJogo.fotos[0];
    expect(comDetalhe(f, 's', pub)).toBe(f);
    const d = comDetalhe(f, 's', pub + 1);
    expect(d).toMatchObject({ id: f.id, x: 0.25, y: 0.75, det: [0.9, 0.1] });
    expect(d.foco).toEqual([0.9, 0.1]); // recorte centrado no detalhe
    expect(comDetalhe(f, 's', pub + 1)).toEqual(d);
    // O que foi marcado depois da publicação não vale.
    zerarCacheDetalhes(todas(pub + 5), pub);
    expect(detalhesNoArEm(pub + 10).size).toBe(0);
  });

  it('a rodada aberta leva só o centro do recorte; a fechada, o lugar e o ponto do detalhe', () => {
    zerarCacheDetalhes(todas(t0), pub);
    const d = comDetalhe(dadosJogo.fotos[0], 's', pub + 1);
    const aberta = publicaRodada(d, true) as unknown as Record<string, unknown>;
    expect(aberta.foco).toEqual(d.foco);
    expect(aberta).not.toHaveProperty('x');
    expect(aberta).not.toHaveProperty('det');
    expect(revelarRodada(d, [0.25, 0.75])).toMatchObject({ x: 0.25, y: 0.75, pontos: 1000, det: [0.9, 0.1] });
    expect(revelarRodada(dadosJogo.fotos[0], null)).not.toHaveProperty('det');
  });

  it('diária: o publicado vale na hora; semanais antigas: o que valia até 15/12', () => {
    zerarCacheDetalhes(todas(t0), null);
    expect(mapasDoDiaJogo('2026-12-08', null)).toEqual(mapasDoDiaServer('2026-12-08', null));
    expect(mapasDaSemanaJogo('2026-12-07', null)).toEqual(mapasDaSemana('2026-12-07', null));
    zerarCacheDetalhes(todas(t0), pub);
    const hoje = mapasDoDiaJogo('2026-12-08', null);
    expect(hoje.map((l) => l.id)).toEqual(mapasDoDiaServer('2026-12-08', null).map((l) => l.id));
    expect(hoje.every((l) => l.det && l.x === 0.25)).toBe(true);
    expect(mapasDoDiaJogo('2026-12-08', null)).toEqual(hoje);
    expect(mapasDaSemanaJogo('2026-12-07', null).every((l) => l.det)).toBe(true);
  });

  it('1x1 ao vivo de Mapas: Difícil e Extrema valem o detalhe; Fácil e Médio, a câmera', () => {
    zerarCacheDetalhes(todas(t0), pub);
    const criar = (dificuldade: string, startsAt = pub + 1000) => mapasRules.create({ seed: 'x', startsAt, seats: 2, cal: null, opts: { variante: 'foto', dificuldade } as never });
    for (const dif of ['dificil', 'extrema']) {
      const g = criar(dif);
      const v = mapasRules.view(g, 0, false, g.startsAt + 500) as any;
      expect(v.me.atual.foco).toHaveLength(2);
      const palpite = dif === 'extrema' ? [0.25, 0.75, dadosJogo.fotos.find((f) => f.id === g.ids[0])!.mapa] : [0.25, 0.75];
      mapasRules.move(g, 0, { t: 'pin', round: 0, p: palpite } as never, g.startsAt + 1000);
      const r = (mapasRules.view(g, 0, false, g.startsAt + 1500) as any).me.rodadas[0];
      expect(r).toMatchObject({ x: 0.25, y: 0.75, pontos: 1000, det: [0.9, 0.1] });
    }
    for (const dif of ['facil', 'medio']) {
      const g = criar(dif);
      expect((mapasRules.view(g, 0, false, g.startsAt + 500) as any).me.atual.foco).toBeUndefined();
    }
    // Partida que começou antes da publicação segue valendo a câmera.
    expect((mapasRules.view(criar('dificil', pub - 1000), 0, false, pub) as any).me.atual.foco).toBeUndefined();
  });
});

// ---------------------------------------------------------------- sorteio só de fotos com detalhe
import { soComDetalhe } from '../src/core/detalhes';
import { liveMapasIds } from '../src/live/modes/mapas';

describe('modos de zoom 3,5×: o sorteio só usa fotos com detalhe publicado', () => {
  const marcado = Date.parse('2026-12-20T15:00:00Z');
  const pub = marcado + 60_000;
  const metade = dadosJogo.fotos.filter((_, i) => i % 2 === 0);
  const ids = new Set(metade.map((f) => f.id));
  const linhas = metade.map((f): Linha => ({ foto_id: f.id, slot: 0, estado: 'ok', fx: 0.5, fy: 0.5, x: 0.3, y: 0.3, at: marcado }));
  depois(() => zerarCacheDetalhes());

  it('vale o publicado antes de o dia começar; com poucas fotos assim, ficam todas', () => {
    zerarCacheDetalhes(linhas, pub);
    expect(soComDetalhe(dadosJogo.fotos, '2026-12-20', 30)).toHaveLength(dadosJogo.fotos.length);
    expect(soComDetalhe(dadosJogo.fotos, '2026-12-21', 30).every((f) => ids.has(f.id))).toBe(true);
    expect(soComDetalhe(dadosJogo.fotos, '2026-12-21', dadosJogo.fotos.length)).toHaveLength(dadosJogo.fotos.length);
  });

  it('diária: no dia da publicação fica como era; do dia seguinte em diante, só fotos com detalhe', () => {
    zerarCacheDetalhes([], null);
    const antes = mapasDoDiaServer('2026-12-20', null).map((l) => l.id);
    zerarCacheDetalhes(linhas, pub);
    expect(mapasDoDiaServer('2026-12-20', null).map((l) => l.id)).toEqual(antes);
    for (const d of ['2026-12-21', '2026-12-22', '2026-12-23']) expect(mapasDoDiaJogo(d, null).every((l) => ids.has(l.id) && l.det)).toBe(true);
  });

  it('semanal: a semana seguinte à publicação só tem fotos com detalhe', () => {
    zerarCacheDetalhes(linhas, pub);
    expect(mapasDaSemanaJogo('2026-12-21', null).every((l) => ids.has(l.id) && l.det)).toBe(true);
  });

  it('semanal: detalhe publicado no meio da semana não muda o lugar certo dela', () => {
    zerarCacheDetalhes(linhas, pub);
    const antes = mapasDaSemanaJogo('2026-12-21', null);
    const mais = dadosJogo.fotos.map((f): Linha => ({ foto_id: f.id, slot: 1, estado: 'ok', fx: 0.6, fy: 0.6, x: 0.8, y: 0.8, at: Date.parse('2026-12-22T15:00:00Z') }));
    zerarCacheDetalhes([...linhas, ...mais], [pub, Date.parse('2026-12-22T16:00:00Z')]);
    expect(mapasDaSemanaJogo('2026-12-21', null)).toEqual(antes);
  });

  it('solo e 1x1 ao vivo: só quando a partida é de zoom 3,5×', async () => {
    zerarCacheDetalhes(linhas, pub);
    const cal = { salt: 's', since: '2026-01-01' } as never;
    const amanha = Date.parse('2026-12-21T15:00:00Z');
    let fora = 0;
    for (let i = 0; i < 10; i++) {
      expect(mapasLivre(`s${i}`, cal, '2026-12-21', 'foto', 5, false, [], [], true).every((l) => ids.has(l.id))).toBe(true);
      expect(liveMapasIds(`s${i}`, amanha, null, 1, true).every((id) => ids.has(id))).toBe(true);
      fora += mapasLivre(`s${i}`, cal, '2026-12-21', 'foto').filter((l) => !ids.has(l.id)).length + liveMapasIds(`s${i}`, amanha, null).filter((id) => !ids.has(id)).length;
    }
    expect(fora).toBeGreaterThan(0);
  });
});

describe('detalhe gravado no marcador antigo da foto', () => {
  // O admin sugeria o marcador da wiki como lugar do primeiro detalhe e o Enter gravava: esse lugar não é o que a mira mostra.
  const linha = (slot: number, x: number, y: number) => ({ foto_id: 'ascent-courtyard', slot, estado: 'ok', fx: 0.3, fy: 0.4, x, y, at: 10 + slot });
  const linhas = [linha(0, 0.4917, 0.5118), linha(1, 0.6, 0.3)];

  it('o jogo ignora; o admin continua vendo', async () => {
    const { detalhesAte, noMarcador } = await import('../src/core/detalhes');
    expect(noMarcador('ascent-courtyard', 0.4917, 0.5118)).toBe(true);
    expect(noMarcador('ascent-courtyard', 0.6, 0.3)).toBe(false);
    expect(detalhesAte(Infinity, linhas).get('ascent-courtyard')).toEqual([{ fx: 0.3, fy: 0.4, x: 0.6, y: 0.3 }]);
    expect(detalhesAte(Infinity, linhas, true).get('ascent-courtyard')).toHaveLength(2);
  });

  it('foto só com esse detalhe fica sem detalhe no jogo', async () => {
    const { detalhesAte } = await import('../src/core/detalhes');
    expect(detalhesAte(Infinity, [linhas[0]]).has('ascent-courtyard')).toBe(false);
  });

  it('detalhe salvo em cima da câmera (Sugerir lugar com a câmera fora do mapa) também sai do jogo', async () => {
    const { detalhesAte } = await import('../src/core/detalhes');
    const { zerarCacheCameras } = await import('../src/core/cameras');
    zerarCacheCameras([{ fotoId: 'ascent-courtyard', x: 0.55, y: 0.6, at: 1 }]);
    const ls = [linha(0, 0.552, 0.601), linha(1, 0.3, 0.3)];
    expect(detalhesAte(Infinity, ls).get('ascent-courtyard')).toEqual([{ fx: 0.3, fy: 0.4, x: 0.3, y: 0.3 }]);
    expect(detalhesAte(Infinity, ls, true).get('ascent-courtyard')).toHaveLength(2);
    zerarCacheCameras();
  });
});

describe('reporte de lugar errado', () => {
  const foto = () => dadosMapas.fotos[0];
  const corpo = (extra: Record<string, unknown> = {}) => ({ foto: foto().foto, fx: 0.3, fy: 0.4, certoX: 0.5, certoY: 0.5, x: 0.6, y: 0.62, note: ' fica na janela ', ...extra });

  it('só com conta; valida a foto e as posições; uma vez por detalhe', async () => {
    expect((await call('POST', '/api/mapas/reporte', { body: corpo() })).status).toBe(401);
    const ana = await newPlayer('Ana');
    expect((await call('POST', '/api/mapas/reporte', { token: ana, body: corpo({ foto: 'mapas/f/nao.webp' }) })).status).toBe(404);
    expect((await call('POST', '/api/mapas/reporte', { token: ana, body: corpo({ x: 2 }) })).status).toBe(400);
    expect((await call('POST', '/api/mapas/reporte', { token: ana, body: corpo() })).status).toBe(201);
    expect((await call('POST', '/api/mapas/reporte', { token: ana, body: corpo({ x: 0.1 }) })).status).toBe(409);
    // Outro detalhe da mesma foto: vale.
    expect((await call('POST', '/api/mapas/reporte', { token: ana, body: corpo({ fx: 0.8 }) })).status).toBe(201);
  });

  it('o dono vê os reportes abertos da foto e resolve', async () => {
    const bia = await newPlayer('Bia');
    await call('POST', '/api/mapas/reporte', { token: bia, body: corpo() });
    const dono = await newPlayer('OPALATV');
    const ver = async () => (await call('GET', '/api/admin/detalhes', { token: dono })).json.fotos.find((f: { id: string }) => f.id === foto().id);
    const f = await ver();
    expect(f.reportes).toHaveLength(1);
    expect(f.reportes[0]).toMatchObject({ fx: 0.3, fy: 0.4, certo: { x: 0.5, y: 0.5 }, p: { x: 0.6, y: 0.62 }, nick: 'Bia', note: 'fica na janela' });
    expect((await call('POST', '/api/admin/detalhes/reportes/resolver', { token: bia, body: { id: foto().id } })).status).toBe(403);
    const r = await call('POST', '/api/admin/detalhes/reportes/resolver', { token: dono, body: { id: foto().id } });
    expect(r.json.resolvidos).toBe(1);
    expect((await ver()).reportes).toEqual([]);
  });
});
