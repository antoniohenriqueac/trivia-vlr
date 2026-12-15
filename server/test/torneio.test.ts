import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { COUNTDOWN_MS, TORNEIO_RESULT_MODE } from '../src/live/engine';
import { TORNEIO_ENTRADA_MS, VAZIO } from '../../src/game/torneio';
import { createTestDb } from './d1-sqlite';
import { fakeRooms } from './live-fakes';

/** Campeonato: inscrições, chave, salas dos confrontos, W.O. e quem pode assistir. */

let clock = Date.parse('2026-12-15T18:00:00Z');
const app = createApp({ now: () => new Date(clock), embaralharTorneio: (n) => Array.from({ length: n }, (_, i) => i) });
let db: ReturnType<typeof createTestDb>;
let rooms: ReturnType<typeof fakeRooms>;
let env: any;
let ipSeq = 0;

beforeEach(() => {
  clock = Date.parse('2026-12-15T18:00:00Z');
  db = createTestDb();
  rooms = fakeRooms(db.db, () => clock);
  env = { DB: db.db, EXTRA_ORIGINS: '', ROOMS: rooms.ns };
});

async function call(method: string, path: string, opts: { token?: string; body?: unknown } = {}) {
  const headers: Record<string, string> = { 'CF-Connecting-IP': `10.6.0.${++ipSeq % 250}` };
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await app.request(path, { method, headers, body: opts.body === undefined ? undefined : JSON.stringify(opts.body) }, env);
  return { status: res.status, json: (await res.json().catch(() => null)) as any };
}
type Conta = { playerId: string; token: string; nickname: string };
async function novo(nickname: string) {
  const r = await call('POST', '/api/players', { body: { nickname } });
  expect(r.status).toBe(201);
  return r.json as Conta;
}
async function campeonato(n: number, o: { finalMd3?: boolean; vagas?: number } = {}) {
  const dono = await novo('Streamer');
  const criado = await call('POST', '/api/torneios', { token: dono.token, body: { nome: 'Copa do Chat', vagas: o.vagas ?? 4, finalMd3: o.finalMd3 ?? false } });
  expect(criado.status).toBe(201);
  const code = criado.json.code as string;
  const js: Conta[] = [];
  for (let i = 0; i < n; i++) {
    const j = await novo(`Jogador ${i}`);
    expect((await call('POST', `/api/torneios/${code}/inscrever`, { token: j.token })).status).toBe(200);
    js.push(j);
  }
  return { dono, code, js };
}
/** Os dois entram na sala (como o site faz), a partida larga e o assento `perde` desiste. */
async function jogar(sala: string, a: Conta, b: Conta, perde: 0 | 1) {
  const ta = await call('POST', `/api/live/rooms/${sala}/join`, { token: a.token });
  const tb = await call('POST', `/api/live/rooms/${sala}/join`, { token: b.token });
  expect([ta.status, tb.status, ta.json.seat, tb.json.seat]).toEqual([200, 200, 0, 1]);
  const room = rooms.room(sala);
  const wa = (await room.connect(ta.json.ticket))!;
  const wb = (await room.connect(tb.json.ticket))!;
  expect(wa.state.phase).toBe('ready');
  expect([wa.state.torneio, wa.state.ranked]).toEqual([expect.any(String), undefined]);
  clock += COUNTDOWN_MS;
  await room.runAlarm();
  await room.send(perde === 0 ? wa : wb, { t: 'forfeit' });
  expect(wa.state.phase).toBe('finished');
  return { room, wa, wb };
}

describe('campeonato', () => {
  it('cria, inscreve, e só o organizador começa', async () => {
    expect((await call('POST', '/api/torneios', { body: { nome: 'Copa', vagas: 4 } })).status).toBe(401);
    const dono = await novo('Streamer');
    expect((await call('POST', '/api/torneios', { token: dono.token, body: { nome: 'x', vagas: 4 } })).status).toBe(400);
    expect((await call('POST', '/api/torneios', { token: dono.token, body: { nome: 'Copa', vagas: 5 } })).status).toBe(400);
    const criado = await call('POST', '/api/torneios', { token: dono.token, body: { nome: ' Copa  do Chat ', vagas: 4, participar: true } });
    expect([criado.status, criado.json.nome, criado.json.dono, criado.json.voce, criado.json.jogadores.length]).toEqual([201, 'Copa do Chat', true, 0, 1]);
    const code = criado.json.code;
    const a = await novo('Ana');
    expect((await call('POST', `/api/torneios/${code}/inscrever`)).status).toBe(401);
    const ins = await call('POST', `/api/torneios/${code}/inscrever`, { token: a.token });
    expect([ins.json.voce, ins.json.dono, ins.json.jogadores.map((j: any) => j.nick)]).toEqual([1, false, ['Streamer', 'Ana']]);
    expect((await call('POST', `/api/torneios/${code}/iniciar`, { token: a.token })).status).toBe(403);
    expect((await call('POST', `/api/torneios/${code}/remover`, { token: dono.token, body: { nickname: 'ana' } })).json.jogadores).toHaveLength(1);
    expect((await call('POST', `/api/torneios/${code}/iniciar`, { token: dono.token })).status).toBe(409);
    // Visto sem conta: público, sem id de ninguém.
    const pub = await call('GET', `/api/torneios/${code.toLowerCase()}`);
    expect([pub.status, pub.json.voce, pub.json.dono, pub.json.status]).toEqual([200, null, false, 'inscricoes']);
    expect(JSON.stringify(pub.json)).not.toContain(dono.playerId);
    expect((await call('GET', '/api/torneios/ZZZZZZ')).status).toBe(404);
    const meus = await call('GET', '/api/torneios/meus', { token: dono.token });
    expect(meus.json.torneios).toEqual([{ code, nome: 'Copa do Chat', status: 'inscricoes', inscritos: 1, criadoEm: clock }]);
    // Dois abertos por organizador.
    expect((await call('POST', '/api/torneios', { token: dono.token, body: { nome: 'Outra', vagas: 8 } })).status).toBe(201);
    expect((await call('POST', '/api/torneios', { token: dono.token, body: { nome: 'Mais uma', vagas: 8 } })).status).toBe(409);
    expect((await call('POST', `/api/torneios/${code}/cancelar`, { token: dono.token })).json.status).toBe('cancelado');
    expect((await call('POST', '/api/torneios', { token: dono.token, body: { nome: 'Mais uma', vagas: 8 } })).status).toBe(201);
  });

  it('joga a chave inteira: salas largam sozinhas, o resultado avança e não mexe em liga', async () => {
    const { dono, code, js } = await campeonato(4);
    const ini = await call('POST', `/api/torneios/${code}/iniciar`, { token: dono.token });
    expect(ini.json.status).toBe('andamento');
    // Ordem fixa: 0x3 e 1x2, cada um com a sua sala já aberta.
    expect(ini.json.rodadas[0].map((c: any) => [c.a, c.b, typeof c.sala, c.prazo])).toEqual([[0, 3, 'string', clock + TORNEIO_ENTRADA_MS], [1, 2, 'string', clock + TORNEIO_ENTRADA_MS]]);
    const [s0, s1] = ini.json.rodadas[0].map((c: any) => c.sala as string);
    // Pedir de novo não abre outra sala.
    expect((await call('GET', `/api/torneios/${code}`)).json.rodadas[0].map((c: any) => c.sala)).toEqual([s0, s1]);
    expect(rooms.rooms.size).toBe(2);
    expect((await call('GET', `/api/live/rooms/${s0}`)).json).toMatchObject({ torneio: code, players: ['Jogador 0', 'Jogador 3'] });

    await jogar(s0, js[0], js[3], 1);
    let t = (await call('GET', `/api/torneios/${code}`, { token: js[0].token })).json;
    expect(t.rodadas[0][0]).toMatchObject({ fim: true, vencedor: 0, sala: null });
    expect([t.rodadas[1][0].a, t.rodadas[1][0].b, t.rodadas[1][0].sala]).toEqual([0, null, null]);
    await jogar(s1, js[1], js[2], 0);
    t = (await call('GET', `/api/torneios/${code}`, { token: js[0].token })).json;
    const fim = t.rodadas[1][0].sala as string;
    expect([t.rodadas[1][0].a, t.rodadas[1][0].b, typeof fim]).toEqual([0, 2, 'string']);
    const { room } = await jogar(fim, js[0], js[2], 0);
    t = (await call('GET', `/api/torneios/${code}`)).json;
    expect([t.status, t.campeao, t.jogadores[t.campeao].nick]).toEqual(['encerrado', 2, 'Jogador 2']);
    // O alarme da sala grava de novo sem mudar nada (resultado repetido).
    room.hibernate();
    clock += 60_000;
    await room.runAlarm();
    expect((await call('GET', `/api/torneios/${code}`)).json.campeao).toBe(2);

    const modos = db.raw.prepare('SELECT DISTINCT mode FROM live_results').all().map((r: any) => r.mode);
    expect(modos).toEqual([TORNEIO_RESULT_MODE]);
    expect(db.raw.prepare('SELECT COUNT(*) AS n FROM ranked_matches').get()).toEqual({ n: 0 });
    expect(db.raw.prepare('SELECT COUNT(*) AS n FROM ranked_players').get()).toEqual({ n: 0 });
  });

  it('quem não entra na sala perde por W.O.; os dois faltando, ninguém passa', async () => {
    const { dono, code, js } = await campeonato(4);
    const ini = await call('POST', `/api/torneios/${code}/iniciar`, { token: dono.token });
    const [s0, s1] = ini.json.rodadas[0].map((c: any) => c.sala as string);
    // Na sala 0 só o Jogador 3 aparece; na sala 1, ninguém.
    const t3 = await call('POST', `/api/live/rooms/${s0}/join`, { token: js[3].token });
    const w3 = (await rooms.room(s0).connect(t3.json.ticket))!;
    expect(w3.state.phase).toBe('waiting');
    // (o site pinga a cada 10 s: a conexão do Jogador 3 continua viva.)
    clock += TORNEIO_ENTRADA_MS - 1000;
    w3.lastPing = clock;
    await rooms.room(s0).runAlarm();
    expect(w3.state.phase).toBe('waiting');
    clock += 1000;
    w3.lastPing = clock;
    await rooms.room(s0).runAlarm();
    await rooms.room(s1).runAlarm();
    expect(w3.state.phase).toBe('finished');
    const t = (await call('GET', `/api/torneios/${code}`)).json;
    expect(t.rodadas[0].map((c: any) => [c.vencedor, c.wo])).toEqual([[3, true], [VAZIO, true]]);
    expect([t.status, t.campeao]).toEqual(['encerrado', 3]);
  });

  it('final em melhor de 3 abre uma sala por partida', async () => {
    const { dono, code, js } = await campeonato(2, { finalMd3: true });
    let t = (await call('POST', `/api/torneios/${code}/iniciar`, { token: dono.token })).json;
    const vistas = new Set<string>();
    for (const perde of [1, 0, 0] as const) {
      const s = t.rodadas[0][0].sala as string;
      expect(vistas.has(s)).toBe(false);
      vistas.add(s);
      await jogar(s, js[0], js[1], perde);
      t = (await call('GET', `/api/torneios/${code}`)).json;
    }
    expect([t.status, t.campeao, t.rodadas[0][0].vit]).toEqual(['encerrado', 1, [1, 2]]);
  });

  it('organizador e inscritos assistem; quem é de fora, não', async () => {
    const { dono, code, js } = await campeonato(4);
    const ini = await call('POST', `/api/torneios/${code}/iniciar`, { token: dono.token });
    const [s0, s1] = ini.json.rodadas[0].map((c: any) => c.sala as string);
    const fora = await novo('De Fora');
    expect((await call('GET', `/api/torneios/${code}/telas`)).status).toBe(401);
    expect((await call('GET', `/api/torneios/${code}/telas`, { token: fora.token })).status).toBe(403);
    expect((await call('GET', `/api/live/rooms/${s0}/watch`, { token: fora.token })).status).toBe(403);
    expect((await call('GET', `/api/live/rooms/${s0}/watch`, { token: dono.token })).status).toBe(200);
    expect((await call('GET', `/api/live/rooms/${s0}/watch`, { token: js[1].token })).status).toBe(200);

    const telas = await call('GET', `/api/torneios/${code}/telas`, { token: dono.token });
    expect(telas.status).toBe(200);
    expect(telas.json.telas.map((x: any) => [x.sala, x.fase, x.jogo, x.view.spectator, x.view.phase, x.view.players.map((p: any) => p.nickname)])).toEqual([
      [s0, 0, 0, true, 'waiting', ['Jogador 0', 'Jogador 3']],
      [s1, 0, 1, true, 'waiting', ['Jogador 1', 'Jogador 2']],
    ]);
    expect(telas.json.torneio.dono).toBe(true);
    await jogar(s0, js[0], js[3], 1);
    // O fim da partida fica mais 15 s na tela; depois, só as que estão em curso.
    expect((await call('GET', `/api/torneios/${code}/telas`, { token: js[2].token })).json.telas.map((x: any) => [x.sala, x.view.phase])).toEqual([[s0, 'finished'], [s1, 'waiting']]);
    clock += 16_000;
    expect((await call('GET', `/api/torneios/${code}/telas`, { token: js[2].token })).json.telas.map((x: any) => x.sala)).toEqual([s1]);
  });

  it('largada manual: a sala só abre com o GO do organizador, uma partida de cada vez', async () => {
    const dono = await novo('Streamer');
    const code = (await call('POST', '/api/torneios', { token: dono.token, body: { nome: 'Copa manual', vagas: 4, manual: true } })).json.code as string;
    const js: Conta[] = [];
    for (let i = 0; i < 4; i++) {
      js.push(await novo(`Jogador ${i}`));
      await call('POST', `/api/torneios/${code}/inscrever`, { token: js[i].token });
    }
    const ini = await call('POST', `/api/torneios/${code}/iniciar`, { token: dono.token });
    expect([ini.json.manual, ini.json.rodadas[0].map((c: any) => c.sala)]).toEqual([true, [null, null]]);
    expect((await call('GET', `/api/torneios/${code}`, { token: js[0].token })).json.rodadas[0].map((c: any) => c.sala)).toEqual([null, null]);
    expect(rooms.rooms.size).toBe(0);
    expect((await call('POST', `/api/torneios/${code}/go`, { token: js[0].token, body: { fase: 0, jogo: 0 } })).status).toBe(403);
    // GO só na segunda partida.
    const go = await call('POST', `/api/torneios/${code}/go`, { token: dono.token, body: { fase: 0, jogo: 1 } });
    expect(go.json.rodadas[0].map((c: any) => typeof c.sala)).toEqual(['object', 'string']);
    expect((await call('POST', `/api/torneios/${code}/go`, { token: dono.token, body: { fase: 0, jogo: 1 } })).status).toBe(409);
    await jogar(go.json.rodadas[0][1].sala, js[1], js[2], 0);
    // GO sem dizer qual: todas as que esperam.
    const todas = await call('POST', `/api/torneios/${code}/go`, { token: dono.token, body: {} });
    await jogar(todas.json.rodadas[0][0].sala, js[0], js[3], 1);
    // A final está definida e espera o GO; trocar para automática abre a sala.
    let t = (await call('GET', `/api/torneios/${code}`)).json;
    expect([t.rodadas[1][0].a, t.rodadas[1][0].b, t.rodadas[1][0].sala]).toEqual([0, 2, null]);
    expect((await call('POST', `/api/torneios/${code}/largada`, { token: dono.token, body: {} })).status).toBe(400);
    t = (await call('POST', `/api/torneios/${code}/largada`, { token: dono.token, body: { manual: false } })).json;
    expect([t.manual, typeof t.rodadas[1][0].sala]).toEqual([false, 'string']);
  });

  it('sala reservada que não chegou a existir é trocada por outra', async () => {
    const { dono, code, js } = await campeonato(2);
    // A criação da sala falha na largada: a reserva é devolvida e o próximo pedido tenta de novo.
    const ns = env.ROOMS;
    env.ROOMS = { idFromName: ns.idFromName, get: () => ({ fetch: async () => new Response('{}', { status: 500 }) }) };
    const ini = await call('POST', `/api/torneios/${code}/iniciar`, { token: dono.token });
    expect([ini.json.status, ini.json.rodadas[0][0].sala]).toEqual(['andamento', null]);
    env.ROOMS = ns;
    const t = (await call('GET', `/api/torneios/${code}`, { token: js[0].token })).json;
    expect(typeof t.rodadas[0][0].sala).toBe('string');
    // A sala some (objeto apagado): quem está no confronto pede a chave e ganha uma sala nova.
    rooms.rooms.delete(t.rodadas[0][0].sala);
    clock += 11_000;
    const de_novo = (await call('GET', `/api/torneios/${code}`, { token: js[0].token })).json;
    expect(de_novo.rodadas[0][0].sala).not.toBe(t.rodadas[0][0].sala);
    expect(typeof de_novo.rodadas[0][0].sala).toBe('string');
  });
});
