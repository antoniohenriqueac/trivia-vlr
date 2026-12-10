import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { loadCalendar } from '../src/core/calendar';
import { dadosMapas, lerVistas, mapasDaSemana, mapasDoDiaServer, mapasLivre } from '../src/core/mapas';
import { codigoFoto } from '../../src/game/mapas';
import { CHAT_RODADAS } from '../src/routes/play';
import { createTestDb } from './d1-sqlite';

/**
 * Modo Mapas no servidor: o gabarito (posições) só sai depois do palpite, a diária
 * vem do sorteio com o sal do calendário, o solo/chat nascem de sementes assinadas e
 * o envio ao ranking é recalculado aqui.
 */

const TODAY = '2026-12-05';
let clock = new Date('2026-12-05T18:00:00Z');
let env: { DB: ReturnType<typeof createTestDb>['db']; EXTRA_ORIGINS: string };
let ipSeq = 0;
const app = createApp({ now: () => clock });

beforeEach(() => {
  clock = new Date('2026-12-05T18:00:00Z');
  env = { DB: createTestDb().db, EXTRA_ORIGINS: '' };
});

async function call(method: string, path: string, opts: { body?: unknown; token?: string } = {}) {
  const headers: Record<string, string> = { 'CF-Connecting-IP': `10.7.${++ipSeq % 250}.1` };
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
  const res = await app.request(path, { method, headers, body: opts.body === undefined ? undefined : JSON.stringify(opts.body) }, env);
  return { status: res.status, json: (await res.json().catch(() => null)) as any };
}

const temPosicao = (o: unknown) => /"x"|"y"/.test(JSON.stringify(o));

describe('Mapas: diária', () => {
  it('a rodada em jogo não traz posição nem nome; o palpite revela só a respondida', async () => {
    const locais = mapasDoDiaServer(TODAY, await loadCalendar(env.DB, clock));
    const r0 = await call('POST', '/api/play/mapas', { body: { date: TODAY, palpites: [] } });
    expect(r0.status).toBe(200);
    expect(r0.json).toMatchObject({ date: TODAY, total: 5, done: false, variante: 'foto', rodadas: [] });
    expect(r0.json.atual).toEqual({ mapa: locais[0].mapa, foto: locais[0].foto });
    expect(temPosicao(r0.json)).toBe(false);
    expect(JSON.stringify(r0.json)).not.toContain(locais[0].nome);

    const r1 = await call('POST', '/api/play/mapas', { body: { date: TODAY, palpites: [[locais[0].x, locais[0].y]] } });
    expect(r1.json.rodadas[0]).toMatchObject({ x: locais[0].x, y: locais[0].y, pontos: 1000, nome: locais[0].nome });
    expect(temPosicao(r1.json.atual)).toBe(false);
  });

  it('a diária ignora a variante pedida e recusa o futuro e palpites inválidos', async () => {
    const r = await call('POST', '/api/play/mapas', { body: { date: TODAY, variante: 'nome', palpites: [] } });
    expect(r.json.atual.foto).toBeTruthy();
    expect((await call('POST', '/api/play/mapas', { body: { date: '2026-12-06', palpites: [] } })).status).toBe(404);
    expect((await call('POST', '/api/play/mapas', { body: { date: TODAY, palpites: [[2, 0]] } })).status).toBe(422);
  });

  it('a partir de `since` o sorteio usa o sal secreto (o código público não acerta)', async () => {
    const cal = await loadCalendar(env.DB, clock);
    expect(mapasDoDiaServer(TODAY, cal).map((x) => x.id)).toEqual(mapasDoDiaServer(TODAY, null).map((x) => x.id));
    expect(mapasDoDiaServer(cal.since, cal).map((x) => x.id)).not.toEqual(mapasDoDiaServer(cal.since, null).map((x) => x.id));
  });

  it('ranking: o servidor recalcula os pontos (0–1000), uma vez por dia', async () => {
    const p = (await call('POST', '/api/players', { body: { nickname: 'Cartografo' } })).json;
    const locais = mapasDoDiaServer(TODAY, await loadCalendar(env.DB, clock));
    const palpites = [[locais[0].x, locais[0].y], null, [locais[2].x, locais[2].y], [0, 0], [locais[4].x, locais[4].y]];
    const incompleto = await call('POST', `/api/daily/${TODAY}/submit`, { token: p.token, body: { mode: 'mapas_daily', palpites: palpites.slice(0, 3) } });
    expect(incompleto.status).toBe(422);
    const ok = await call('POST', `/api/daily/${TODAY}/submit`, { token: p.token, body: { mode: 'mapas_daily', palpites, score: 99999 } });
    expect(ok.status).toBe(201);
    const esperado = 3000 + (await call('POST', '/api/play/mapas', { body: { date: TODAY, palpites } })).json.rodadas[3].pontos;
    expect(ok.json).toMatchObject({ mode: 'mapas_daily', modeName: 'Mapas', score: Math.round(esperado / 5), rank: 1 });
    expect((await call('POST', `/api/daily/${TODAY}/submit`, { token: p.token, body: { mode: 'mapas_daily', palpites } })).status).toBe(409);
    const board = await call('GET', `/api/leaderboard?mode=mapas_daily&period=day&date=${TODAY}`);
    expect(board.json.entries[0]).toMatchObject({ nickname: 'Cartografo', score: Math.round(esperado / 5) });
  });
});

describe('Mapas: solo (semente assinada)', () => {
  it('com foto e só o nome; semente inventada não vale', async () => {
    const s = await call('POST', '/api/play/mapas/livre');
    expect(s.status).toBe(201);
    const foto = await call('POST', '/api/play/mapas', { body: { seed: s.json.seed, variante: 'foto', palpites: [] } });
    expect(foto.json.atual.foto).toMatch(/^mapas\/f\//);
    const nome = await call('POST', '/api/play/mapas', { body: { seed: s.json.seed, variante: 'nome', palpites: [] } });
    expect(nome.json.atual.nome).toBeTruthy();
    expect(nome.json.atual.foto).toBeUndefined();
    expect(temPosicao(nome.json)).toBe(false);
    expect((await call('POST', '/api/play/mapas', { body: { seed: 'mapas.x', palpites: [] } })).status).toBe(400);
    // Semente de outro modo também não.
    const mm = await call('POST', '/api/play/mm/livre');
    expect((await call('POST', '/api/play/mapas', { body: { seed: mm.json.seed, palpites: [] } })).status).toBe(400);
  });

  it('Extrema: a rodada vem sem o mapa, o palpite traz o mapa e mapa errado vale 0', async () => {
    const s = (await call('POST', '/api/play/mapas/livre')).json.seed;
    const r0 = await call('POST', '/api/play/mapas', { body: { seed: s, variante: 'foto', oculto: true, palpites: [] } });
    expect(r0.status).toBe(200);
    expect(r0.json.atual.mapa).toBe('');
    expect(r0.json.atual.foto).toMatch(/^mapas\/f\//);
    const cal = await loadCalendar(env.DB, clock);
    const issued = s.split('.')[1].replace(/(\d{4})(\d{2})(\d{2})/, '$1-$2-$3');
    const locais = mapasLivre(s, cal, issued, 'foto', 5, true);
    expect(r0.json.atual.foto).toBe((locais[0] as { foto: string }).foto);
    // Pedir a mesma semente sem `oculto` dá outras fotos: não serve para espiar o mapa.
    expect(mapasLivre(s, cal, issued, 'foto').map((l) => l.id)).not.toEqual(locais.map((l) => l.id));
    const outro = dadosMapas.mapas.find((m) => m.id !== locais[0].mapa)!.id;
    const certo = await call('POST', '/api/play/mapas', { body: { seed: s, variante: 'foto', oculto: true, palpites: [[locais[0].x, locais[0].y, locais[0].mapa]] } });
    expect(certo.json.rodadas[0]).toMatchObject({ pontos: 1000, dist: 0, mapa: locais[0].mapa });
    expect(certo.json.atual.mapa).toBe('');
    const errado = await call('POST', '/api/play/mapas', { body: { seed: s, variante: 'foto', oculto: true, palpites: [[locais[0].x, locais[0].y, outro]] } });
    expect(errado.json.rodadas[0]).toMatchObject({ pontos: 0, dist: null, mapaErrado: outro });
    expect((await call('POST', '/api/play/mapas', { body: { seed: s, variante: 'foto', oculto: true, palpites: [[0.5, 0.5]] } })).status).toBe(422);
    // A diária ignora o `oculto`.
    const d = await call('POST', '/api/play/mapas', { body: { date: TODAY, oculto: true, palpites: [] } });
    expect(d.json.atual.mapa).not.toBe('');
  });

  it('fotos já vistas: o sorteio evita, a mesma lista dá a mesma partida, lixo é ignorado', async () => {
    const s = (await call('POST', '/api/play/mapas/livre')).json.seed;
    const sem = await call('POST', '/api/play/mapas', { body: { seed: s, variante: 'foto', palpites: [] } });
    // Diz que já viu 200 fotos, incluindo a 1ª da partida sem lista.
    const vistas = [codigoFoto(sem.json.atual.foto)!, ...dadosMapas.fotos.slice(0, 199).map((f) => codigoFoto(f.foto)!)];
    const ids = new Set(lerVistas(vistas));
    expect(ids.size).toBeGreaterThan(150);
    expect(lerVistas(['xyz', 3, null, ...vistas.slice(0, 2)])).toHaveLength(2);
    const fotos: string[] = [];
    let palpites: unknown[] = [];
    for (let i = 0; i < 5; i++) {
      const r = await call('POST', '/api/play/mapas', { body: { seed: s, variante: 'foto', vistas, palpites } });
      expect(r.status).toBe(200);
      if (r.json.atual) fotos.push(r.json.atual.foto);
      palpites = [...palpites, [0.5, 0.5]];
    }
    expect(fotos).toHaveLength(5);
    expect(fotos.some((f) => vistas.includes(codigoFoto(f)!))).toBe(false);
    // A mesma lista em toda chamada = a mesma partida (as fotos reveladas batem com as servidas).
    const fim = await call('POST', '/api/play/mapas', { body: { seed: s, variante: 'foto', vistas, palpites } });
    expect(fim.json.rodadas.map((r: { foto: string }) => r.foto)).toEqual(fotos);
  });

  it('o solo com foto evita as fotos das diárias de ontem e hoje', async () => {
    const cal = await loadCalendar(env.DB, clock);
    const diarias = new Set([...mapasDoDiaServer(TODAY, cal), ...mapasDoDiaServer('2026-12-04', cal)].map((x) => x.id));
    for (let i = 0; i < 30; i++) {
      const ls = mapasLivre(`mapas.20261205.${i.toString(16).padStart(16, '0')}.x`, cal, TODAY, 'foto');
      expect(ls.some((l) => diarias.has(l.id))).toBe(false);
    }
  });
});

describe('Mapas: chat da live', () => {
  it('rodada sem resposta; com os nomes do chat, a resposta e os pontos de cada nome', async () => {
    const s = await call('POST', '/api/play/mchat/livre');
    const r0 = await call('POST', '/api/play/mapas/chat', { body: { seed: s.json.seed, rodada: 0 } });
    expect(r0.json).toMatchObject({ total: CHAT_RODADAS, rodada: 0 });
    expect(temPosicao(r0.json)).toBe(false);
    const cal = await loadCalendar(env.DB, clock);
    const loc = mapasLivre(s.json.seed, cal, TODAY, 'foto', CHAT_RODADAS)[0];
    const outro = dadosMapas.callouts.find((c) => c.mapa === loc.mapa && c.nome !== loc.nome)!;
    const rv = await call('POST', '/api/play/mapas/chat', { body: { seed: s.json.seed, rodada: 0, nomes: [loc.nome, outro.nome, 'Banana'] } });
    expect(rv.json.revelada).toMatchObject({ nome: loc.nome, x: loc.x, y: loc.y });
    const certo = rv.json.nomes[0];
    expect(certo.pontos).toBe(dadosMapas.callouts.some((c) => c.mapa === loc.mapa && c.nome === loc.nome) ? 1000 : 0);
    expect(rv.json.nomes[2]).toEqual({ nome: 'Banana', pontos: 0, x: null, y: null });
    expect((await call('POST', '/api/play/mapas/chat', { body: { seed: s.json.seed, rodada: CHAT_RODADAS } })).status).toBe(404);
  });

  it('streamer contra o chat: o palpite do streamer é pontuado no servidor', async () => {
    const s = await call('POST', '/api/play/mchat/livre');
    const loc = mapasLivre(s.json.seed, await loadCalendar(env.DB, clock), TODAY, 'foto', CHAT_RODADAS)[1];
    const r = await call('POST', '/api/play/mapas/chat', { body: { seed: s.json.seed, rodada: 1, nomes: [], palpite: [loc.x, loc.y] } });
    expect(r.json.streamer).toEqual({ pontos: 1000, dist: 0 });
    const longe = await call('POST', '/api/play/mapas/chat', { body: { seed: s.json.seed, rodada: 1, nomes: [], palpite: [loc.x > 0.5 ? 0 : 1, loc.y] } });
    expect(longe.json.streamer.pontos).toBeLessThan(1000);
    expect((await call('POST', '/api/play/mapas/chat', { body: { seed: s.json.seed, rodada: 1, nomes: [], palpite: ['x', 2] } })).status).toBe(400);
    const sem = await call('POST', '/api/play/mapas/chat', { body: { seed: s.json.seed, rodada: 1, nomes: [] } });
    expect(sem.json.streamer).toBeUndefined();
  });

  it('filtro de mapas: só as fotos dos mapas pedidos; mapa inválido = 400; sem filtro, igual a antes', async () => {
    const s = await call('POST', '/api/play/mchat/livre');
    const mapas: string[] = [];
    for (let i = 0; i < CHAT_RODADAS; i++) {
      const r = await call('POST', '/api/play/mapas/chat', { body: { seed: s.json.seed, rodada: i, mapas: ['bind', 'ascent'] } });
      expect(r.status).toBe(200);
      mapas.push(r.json.atual.mapa);
    }
    expect(new Set(mapas).size).toBeLessThanOrEqual(2);
    expect(mapas.every((m) => m === 'ascent' || m === 'bind')).toBe(true);
    expect((await call('POST', '/api/play/mapas/chat', { body: { seed: s.json.seed, rodada: 0, mapas: ['atlantis'] } })).status).toBe(400);
    const loc = mapasLivre(s.json.seed, await loadCalendar(env.DB, clock), TODAY, 'foto', CHAT_RODADAS)[0] as { foto: string };
    const sem = await call('POST', '/api/play/mapas/chat', { body: { seed: s.json.seed, rodada: 0 } });
    expect(sem.json.atual.foto).toBe(loc.foto);
    const todos = await call('POST', '/api/play/mapas/chat', { body: { seed: s.json.seed, rodada: 0, mapas: dadosMapas.mapas.map((m) => m.id) } });
    expect(todos.json.atual.foto).toBe(loc.foto);
  });

  it('callouts por mapa: só nomes', async () => {
    const r = await call('GET', '/api/play/mapas/callouts');
    expect(Object.keys(r.json.callouts)).toHaveLength(13);
    expect(r.json.callouts.ascent).toContain('A Main');
    expect(r.json.pt.ascent['A Main']).toBe('A Principal');
    expect(r.json.pt.sunset['Mid Bottom']).toBe('Meio Churros');
    expect(temPosicao(r.json)).toBe(false);
  });
});

describe('Mapas: arquivo e estatísticas do diário', () => {
  it('diários passados podem ser jogados (desde o lançamento), mas só o de hoje vai para o ranking', async () => {
    const r = await call('POST', '/api/play/mapas', { body: { date: '2026-12-02', palpites: [] } });
    expect(r.status).toBe(200);
    expect(r.json.date).toBe('2026-12-02');
    expect((await call('POST', '/api/play/mapas', { body: { date: '2026-11-30', palpites: [] } })).status).toBe(404);
    const p = (await call('POST', '/api/players', { body: { nickname: 'Arquivista' } })).json;
    const locais = mapasDoDiaServer('2026-12-02', await loadCalendar(env.DB, clock));
    const envio = await call('POST', '/api/daily/2026-12-02/submit', { token: p.token, body: { mode: 'mapas_daily', palpites: locais.map((l) => [l.x, l.y]) } });
    expect(envio.status).toBeGreaterThanOrEqual(400);
  });

  async function jogar(nick: string, date: string, acerta: number) {
    const p = (await call('POST', '/api/players', { body: { nickname: nick } })).json;
    const locais = mapasDoDiaServer(date, await loadCalendar(env.DB, clock));
    const palpites = locais.map((l, i) => (i < acerta ? [l.x, l.y] : [0, 0]));
    const r = await call('POST', `/api/daily/${date}/submit`, { token: p.token, body: { mode: 'mapas_daily', palpites } });
    expect(r.status).toBe(201);
    return locais;
  }

  it('dia corrente: contagem, histograma e percentil, SEM posições', async () => {
    await jogar('Ana', TODAY, 5);
    await jogar('Bia', TODAY, 2);
    await jogar('Caio', TODAY, 0);
    const r = await call('GET', `/api/play/mapas/diario/stats?date=${TODAY}&score=3000`);
    expect(r.status).toBe(200);
    expect(r.json).toMatchObject({ date: TODAY, fechado: false, jogadores: 3, rodadas: null });
    expect(r.json.histograma).toHaveLength(10);
    expect(r.json.histograma[9]).toBe(1);
    expect(r.json.abaixo).toBe(2);
    expect(temPosicao(r.json)).toBe(false);
    expect((await call('GET', '/api/play/mapas/diario/stats?date=2026-12-06')).status).toBe(404);
    expect((await call('GET', '/api/play/mapas/diario/stats?date=ontem')).status).toBe(400);
  });

  it('dia fechado: lugar certo e palpites de cada rodada para o mapa de calor', async () => {
    const locais = await jogar('Ana', TODAY, 5);
    await jogar('Bia', TODAY, 1);
    clock = new Date('2026-12-06T18:00:00Z');
    const r = await call('GET', `/api/play/mapas/diario/stats?date=${TODAY}`);
    expect(r.json).toMatchObject({ fechado: true, jogadores: 2, abaixo: null });
    expect(r.json.rodadas).toHaveLength(5);
    expect(r.json.rodadas[0]).toMatchObject({ mapa: locais[0].mapa, x: locais[0].x, y: locais[0].y });
    expect(r.json.rodadas[0].palpites).toHaveLength(2);
    expect(r.json.rodadas[1].palpites).toContainEqual([0, 0]);
  });
});

describe('Mapas: desafio semanal', () => {
  const SEMANA = '2026-11-30';
  const certos = async () => (await mapasDaSemana(SEMANA, await loadCalendar(env.DB, clock))).map((l) => [l.x, l.y, l.mapa]);
  const novo = async (nick: string) => (await call('POST', '/api/players', { body: { nickname: nick } })).json.token as string;

  it('a rodada não traz mapa, posição nem nome; semana inválida ou futura = 404', async () => {
    const locais = mapasDaSemana(SEMANA, await loadCalendar(env.DB, clock));
    const r = await call('POST', '/api/play/mapas/semanal', { body: { semana: SEMANA, rodada: 0 } });
    expect(r.status).toBe(200);
    expect(r.json.atual).toEqual({ mapa: '', foto: locais[0].foto });
    expect(temPosicao(r.json)).toBe(false);
    expect((await call('POST', '/api/play/mapas/semanal', { body: { semana: '2026-12-01', rodada: 0 } })).status).toBe(404);
    expect((await call('POST', '/api/play/mapas/semanal', { body: { semana: '2026-12-07', rodada: 0 } })).status).toBe(404);
    // As fotos da semana não são as do diário.
    expect(locais.map((l) => l.id)).not.toEqual(mapasDoDiaServer(SEMANA, await loadCalendar(env.DB, clock)).map((l) => l.id));
  });

  it('envio: exige apelido, 5 palpites com mapa, uma vez; devolve só total e posição; fora do Geral', async () => {
    const palpites = await certos();
    expect((await call('POST', `/api/mapas/semanal/${SEMANA}/submit`, { body: { palpites } })).status).toBe(401);
    const a = await novo('Semanal1');
    expect((await call('POST', `/api/mapas/semanal/${SEMANA}/submit`, { token: a, body: { palpites: palpites.slice(0, 4) } })).status).toBe(422);
    expect((await call('POST', `/api/mapas/semanal/${SEMANA}/submit`, { token: a, body: { palpites: palpites.map((p) => [p[0], p[1]]) } })).status).toBe(422);
    const r = await call('POST', `/api/mapas/semanal/${SEMANA}/submit`, { token: a, body: { palpites } });
    expect(r.status).toBe(201);
    expect(r.json).toEqual({ semana: SEMANA, raw: 10000, score: 1000, rank: 1, jogadores: 1 });
    expect(temPosicao(r.json)).toBe(false);
    expect((await call('POST', `/api/mapas/semanal/${SEMANA}/submit`, { token: a, body: { palpites } })).status).toBe(409);

    const b = await novo('Semanal2');
    const errado = palpites.map((p, i) => (i === 0 ? [p[0], p[1], p[2] === 'ascent' ? 'bind' : 'ascent'] : p));
    const rb = await call('POST', `/api/mapas/semanal/${SEMANA}/submit`, { token: b, body: { palpites: errado } });
    expect(rb.json).toMatchObject({ raw: 8000, rank: 2, jogadores: 2 });

    const rk = await call('GET', `/api/mapas/semanal/${SEMANA}/ranking`, { token: b });
    expect(rk.json.top.map((t: any) => [t.nickname, t.raw])).toEqual([
      ['Semanal1', 10000],
      ['Semanal2', 8000],
    ]);
    expect(rk.json.top.map((t: any) => t.avatar)).toEqual([null, null]);
    expect(rk.json.meu).toEqual({ raw: 8000, rank: 2 });
    expect(rk.json.fechada).toBe(false);

    const geral = await call('GET', '/api/leaderboard?mode=all&period=week');
    expect(geral.status).toBe(200);
    expect(JSON.stringify(geral.json)).not.toContain('Semanal1');
    const info = await call('GET', '/api/mapas/semanal', { token: a });
    expect(info.json).toMatchObject({ semana: SEMANA, jogadores: 2, meu: { raw: 10000, rank: 1 }, anterior: null });
  });

  it('revelação só com a semana fechada (com tolerância na virada); depois traz respostas, meus palpites e o calor', async () => {
    const palpites = await certos();
    const a = await novo('Revela1');
    await call('POST', `/api/mapas/semanal/${SEMANA}/submit`, { token: a, body: { palpites } });
    expect((await call('GET', `/api/mapas/semanal/${SEMANA}/revelacao`, { token: a })).status).toBe(403);
    clock = new Date('2026-12-07T04:00:00Z'); // segunda 01:00 em Brasília: ainda na tolerância
    expect((await call('GET', `/api/mapas/semanal/${SEMANA}/revelacao`)).status).toBe(403);
    const tarde = await novo('Atrasado');
    expect((await call('POST', `/api/mapas/semanal/${SEMANA}/submit`, { token: tarde, body: { palpites } })).status).toBe(201);
    clock = new Date('2026-12-07T06:00:00Z');
    const b = await novo('Atrasado2');
    expect((await call('POST', `/api/mapas/semanal/${SEMANA}/submit`, { token: b, body: { palpites } })).status).toBe(422);
    expect((await call('POST', '/api/play/mapas/semanal', { body: { semana: SEMANA, rodada: 0 } })).status).toBe(422);
    const rv = await call('GET', `/api/mapas/semanal/${SEMANA}/revelacao`, { token: a });
    expect(rv.status).toBe(200);
    expect(rv.json.rodadas).toHaveLength(5);
    expect(rv.json.rodadas[0].palpites).toHaveLength(2);
    expect(rv.json.rodadas[0].acertaramMapa).toBe(2);
    expect(rv.json.meus[0]).toMatchObject({ pontos: 1000 });
    expect(rv.json.meu).toEqual({ raw: 10000, rank: 1 });
    const info = await call('GET', '/api/mapas/semanal');
    expect(info.json).toMatchObject({ semana: '2026-12-07', anterior: SEMANA });
  });
});
