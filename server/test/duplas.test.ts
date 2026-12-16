import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { ABANDON_DUELO_MS, COUNTDOWN_MS } from '../src/live/engine';
import type { DuplasGame } from '../src/live/modes/duplas';
import { localDoItem } from '../src/live/modes/duelo';
import { APRESSA_MS, CRED_INICIAL, FASE_COMPRA_MS, FATOR_CRITICO, PRECO_BUFF, PRECO_DEBUFF, PRONTO_MS, REVELA_COMPRA_MS, RODADA_DUELO_MS, VIDA_INICIAL, multDuelo } from '../../src/game/duelo';
import { createTestDb } from './d1-sqlite';
import { fakeRooms, type FakeSocket } from './live-fakes';

/** Duplas (2v2): quatro na sala, vida da dupla, vale o melhor palpite; quem sai deixa o parceiro jogando. */

let clock = Date.parse('2026-12-05T18:00:00Z');
const app = createApp({ now: () => new Date(clock) });
let db: ReturnType<typeof createTestDb>;
let rooms: ReturnType<typeof fakeRooms>;
let env: any;
let ipSeq = 0;

beforeEach(() => {
  clock = Date.parse('2026-12-05T18:00:00Z');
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
async function novo(nickname: string) {
  const r = await call('POST', '/api/players', { body: { nickname } });
  expect(r.status).toBe(201);
  return r.json as { playerId: string; token: string; nickname: string };
}
const ultimo = (ws: FakeSocket) => ws.state;

async function sala() {
  const ps = [await novo('Ana A1'), await novo('Beto A2'), await novo('Caio B1'), await novo('Duda B2')];
  const criada = await call('POST', '/api/live/rooms', { token: ps[0].token, body: { mode: 'duplas' } });
  expect(criada.status).toBe(201);
  const code = criada.json.code as string;
  const tickets = [criada.json.ticket as string];
  for (const p of ps.slice(1)) {
    const r = await call('POST', `/api/live/rooms/${code}/join`, { token: p.token });
    expect(r.status).toBe(201);
    tickets.push(r.json.ticket);
  }
  const room = rooms.room(code);
  const ws: FakeSocket[] = [];
  for (const t of tickets) ws.push((await room.connect(t))!);
  return { ps, code, room, ws };
}
async function jogando() {
  const s = await sala();
  for (const w of s.ws) await s.room.send(w, { t: 'ready' });
  clock += COUNTDOWN_MS;
  await s.room.runAlarm();
  return s;
}
const jogo = (room: { stored?: { game: unknown } }) => room.stored!.game as DuplasGame;
/** Palpite certo (em cima do lugar) ou errado (canto do mapa) para a rodada atual. */
function palpite(room: { stored?: { game: unknown } }, certo: boolean) {
  const g = jogo(room);
  const item = g.itens[g.round];
  const l = localDoItem(item);
  const p: (number | string)[] = certo ? [l.x, l.y] : [l.x > 0.5 ? 0.01 : 0.99, l.y > 0.5 ? 0.01 : 0.99];
  if (item.oculto) p.push(l.mapa);
  return { t: 'move', m: { t: 'pin', round: g.round, p } };
}

describe('duplas: sala', () => {
  it('só larga com os quatro sentados e prontos; o quinto não entra', async () => {
    const a = await novo('Primeira');
    const b = await novo('Segundo');
    const criada = await call('POST', '/api/live/rooms', { token: a.token, body: { mode: 'duplas' } });
    const code = criada.json.code;
    // Duplas não existe por link.
    expect((await call('POST', '/api/live/rooms', { token: a.token, body: { mode: 'duplas', kind: 'link' } })).status).toBe(400);
    const jb = await call('POST', `/api/live/rooms/${code}/join`, { token: b.token });
    const room = rooms.room(code);
    const wa = (await room.connect(criada.json.ticket))!;
    await room.connect(jb.json.ticket);
    expect(ultimo(wa).phase).toBe('created');
    await room.send(wa, { t: 'ready' });
    expect(wa.last('error')).toMatchObject({ error: 'espere os quatro jogadores entrarem na sala' });

    const s = await sala();
    expect(ultimo(s.ws[0])).toMatchObject({ phase: 'waiting', teams: true, out: [] });
    expect(ultimo(s.ws[0]).players.map((p: any) => p.nickname)).toEqual(['Ana A1', 'Beto A2', 'Caio B1', 'Duda B2']);
    const quinto = await novo('Quinto');
    const r = await call('POST', `/api/live/rooms/${s.code}/join`, { token: quinto.token });
    expect([r.status, r.json.error]).toEqual([409, 'essa sala já tem os quatro jogadores']);
    for (const w of s.ws.slice(0, 3)) await s.room.send(w, { t: 'ready' });
    expect(ultimo(s.ws[0]).phase).toBe('waiting');
    await s.room.send(s.ws[3], { t: 'ready' });
    expect(ultimo(s.ws[0]).phase).toBe('ready');
  });
});

describe('duplas: partida', () => {
  it('ponto marcado sem confirmar (rascunho): ninguém vê, o relógio não aperta, e vale quando o tempo acaba', async () => {
    const { room, ws } = await jogando();
    const certo = palpite(room, true);
    await room.send(ws[0], { ...certo, m: { ...(certo.m as object), rascunho: true } });
    expect(ultimo(ws[1]).game.atual.parceiro).toBeNull();
    expect(ultimo(ws[1]).game.atual.palpitou).toEqual([false, false, false, false]);
    expect(jogo(room).roundEnd - jogo(room).roundStart).toBe(RODADA_DUELO_MS);
    clock = jogo(room).roundEnd + 60_000;
    await room.runAlarm();
    const r = ultimo(ws[0]).game.rodadas[0];
    expect(r.palpites[0].palpite).not.toBeNull();
    expect(r.palpites[0].pontos).toBeGreaterThan(0);
    expect(r.palpites[1].palpite).toBeNull();
    expect(r.alvo).toBe(1);
  });
  it('vale o melhor palpite da dupla; o parceiro vê o palpite, o adversário não', async () => {
    const { room, ws } = await jogando();
    expect(ultimo(ws[0]).game.vida).toEqual([VIDA_INICIAL, VIDA_INICIAL]);
    // A1 erra feio: o parceiro A2 vê onde ele marcou; os adversários só veem QUE marcou.
    const errado = palpite(room, false);
    await room.send(ws[0], errado);
    expect(ultimo(ws[1]).game.atual.parceiro).toEqual((errado.m as any).p.slice(0, 2).concat((errado.m as any).p.slice(2)));
    expect(ultimo(ws[2]).game.atual.parceiro).toBeNull();
    expect(ultimo(ws[2]).game.atual.palpitou).toEqual([true, false, false, false]);
    expect(JSON.stringify(ultimo(ws[2]))).not.toContain(String((errado.m as any).p[0]));
    // Um só da dupla palpitou: o relógio ainda não aperta.
    expect(jogo(room).roundEnd - jogo(room).roundStart).toBe(RODADA_DUELO_MS);
    // A2 acerta: a dupla A inteira palpitou, a dupla B tem só APRESSA_MS.
    clock += 1000;
    await room.send(ws[1], palpite(room, true));
    expect(jogo(room).roundEnd).toBe(clock + APRESSA_MS);
    // Dupla B: os dois erram. Fecha a rodada: vale o melhor de A (o acerto do A2).
    await room.send(ws[2], palpite(room, false));
    await room.send(ws[3], palpite(room, false));
    const v = ultimo(ws[0]).game;
    expect(v.revealUntil).not.toBeNull();
    const r = v.rodadas[0];
    expect(r.melhor[0]).toBe(1);
    expect(r.pontos[0]).toBeGreaterThan(r.pontos[1]);
    expect(r.alvo).toBe(1);
    expect(v.vida[0]).toBe(VIDA_INICIAL);
    expect(v.vida[1]).toBe(VIDA_INICIAL - r.dano);
    expect(r.palpites).toHaveLength(4);
    expect(v.sequencia).toEqual([1, 0]);
    // Próxima rodada abre para os quatro.
    clock += REVELA_COMPRA_MS;
    await room.runAlarm();
    expect(ultimo(ws[3]).game.round).toBe(1);
    expect(ultimo(ws[3]).game.atual.palpitou).toEqual([false, false, false, false]);
  });

  it('loja: carteira por jogador; a sacanagem vai para o adversário da frente; o Crítico vale para a dupla; "Pronto" de todos abre a rodada', async () => {
    const { room, ws } = await jogando();
    const mv = (w: FakeSocket, m: Record<string, unknown>) => room.send(w, { t: 'move', id: ++seq, m });
    let seq = 1000;
    expect(ultimo(ws[0]).game.loja.creditos).toEqual({ me: CRED_INICIAL, opp: CRED_INICIAL });
    // Rodada 1: A2 acerta, o resto erra. A dupla B perde e os dois dela ganham o bônus de derrota.
    await room.send(ws[0], palpite(room, false));
    await room.send(ws[1], palpite(room, true));
    await room.send(ws[2], palpite(room, false));
    await room.send(ws[3], palpite(room, false));
    const g = jogo(room);
    expect(g.loja!.ganho![2]).toBe(g.loja!.ganho![3]);
    expect(g.loja!.ganho![2]).toBeGreaterThan(g.loja!.ganho![0]);
    expect(g.loja!.ganho![1]).toBeGreaterThan(g.loja!.ganho![2]);
    const fim = g.revealUntil!;
    clock = fim - FASE_COMPRA_MS + 1000;
    // A2 (assento 1) compra Crítico e Preto e branco: a sacanagem vai para o assento 3.
    await mv(ws[1], { t: 'compra', round: 1, compra: { buff: 'critico', debuff: 'pb' } });
    expect(ultimo(ws[1]).game.loja.compra).toEqual({ buff: 'critico', debuff: 'pb' });
    expect(JSON.stringify(ultimo(ws[3]).game)).not.toContain('critico');
    for (const w of ws.slice(0, 3)) await mv(w, { t: 'pronto', round: 1 });
    expect(jogo(room).revealUntil).toBe(fim);
    expect(ultimo(ws[3]).game.loja.pronto).toEqual({ me: false, opp: true });
    await mv(ws[3], { t: 'pronto', round: 1 });
    expect(jogo(room).revealUntil).toBe(clock + PRONTO_MS);
    clock = jogo(room).revealUntil!;
    await room.runAlarm();
    const v = ultimo(ws[3]).game;
    expect(v.round).toBe(1);
    expect(v.caos.map((c: any) => [c.buff, c.debuff])).toEqual([[null, null], ['critico', null], [null, null], [null, 'pb']]);
    // O Crítico do A2 entra no multiplicador da dupla A; a carteira dele foi cobrada.
    expect(v.mult[0]).toBe(v.mult[1] / multDuelo(1, 0) * multDuelo(1, 1) * FATOR_CRITICO);
    expect(jogo(room).loja!.creditos[1]).toBe(CRED_INICIAL + g.loja!.ganho![1] - PRECO_BUFF.critico - PRECO_DEBUFF.pb);
  });

  it('a dupla que zera a vida perde; o resultado vai para os quatro e fora do ranking do 1x1', async () => {
    const { room, ws, ps } = await jogando();
    for (let i = 0; i < 20 && room.stored!.phase === 'playing'; i++) {
      await room.send(ws[0], palpite(room, true));
      await room.send(ws[1], palpite(room, false));
      await room.send(ws[2], palpite(room, false));
      await room.send(ws[3], palpite(room, false));
      clock += REVELA_COMPRA_MS;
      await room.runAlarm();
    }
    const fim = ultimo(ws[2]);
    expect(fim.phase).toBe('finished');
    // `winner` é a dupla.
    expect([fim.result.winner, fim.result.reason]).toEqual([0, 'vida']);
    expect(fim.result.outcomes.map((o: any) => o.result)).toEqual(['win', 'win', 'loss', 'loss']);
    expect(fim.game.vida[1]).toBe(0);
    const linhas = db.raw.prepare('SELECT player_id, opponent_id, mode, outcome FROM live_results ORDER BY rowid').all() as any[];
    expect(linhas.map((l) => [l.player_id, l.opponent_id, l.mode, l.outcome])).toEqual([
      [ps[0].playerId, ps[2].playerId, 'duplas_duelo', 'win'],
      [ps[1].playerId, ps[2].playerId, 'duplas_duelo', 'win'],
      [ps[2].playerId, ps[0].playerId, 'duplas_duelo', 'loss'],
      [ps[3].playerId, ps[0].playerId, 'duplas_duelo', 'loss'],
    ]);
    // Não entra no ranking geral do 1x1.
    const rk = await call('GET', '/api/live/leaderboard?mode=all&period=all');
    if (rk.status === 200) expect(rk.json.entries ?? rk.json.rows ?? []).toEqual([]);
  });

  it('quem desiste deixa o parceiro jogando; a partida só acaba quando a dupla inteira sai', async () => {
    const { room, ws } = await jogando();
    await room.send(ws[2], { t: 'forfeit' });
    let v = ultimo(ws[0]);
    expect([v.phase, v.out, v.game.fora]).toEqual(['playing', [2], [2]]);
    // Quem saiu não palpita mais.
    await room.send(ws[2], palpite(room, true));
    expect(ws[2].last('error')).toMatchObject({ error: 'você saiu desta partida' });
    expect(jogo(room).entries[0][2].done).toBe(false);
    // A dupla B agora é só a Duda: o palpite dela já aperta o relógio da dupla A.
    await room.send(ws[3], palpite(room, true));
    expect(jogo(room).roundEnd).toBe(clock + APRESSA_MS);
    await room.send(ws[0], palpite(room, false));
    await room.send(ws[1], palpite(room, false));
    v = ultimo(ws[0]);
    expect(v.game.rodadas[0].alvo).toBe(0);
    // A Duda também desiste: a dupla B inteira saiu, a dupla A vence.
    await room.send(ws[3], { t: 'forfeit' });
    v = ultimo(ws[0]);
    expect([v.phase, v.result.winner, v.result.reason]).toEqual(['finished', 0, 'desistencia']);
    expect(v.result.outcomes.map((o: any) => [o.result, o.status])).toEqual([['win', 'ok'], ['win', 'ok'], ['loss', 'desistiu'], ['loss', 'desistiu']]);
  });

  it('quem cai por mais de 2 min sai, mas o parceiro segue; revanche pede os quatro', async () => {
    const { room, ws } = await jogando();
    await room.drop(ws[1]);
    clock += ABANDON_DUELO_MS;
    await room.runAlarm();
    let v = ultimo(ws[0]);
    expect([v.phase, v.out]).toEqual(['playing', [1]]);
    // Não reconta o abandono a cada alarme.
    clock += 20_000;
    await room.runAlarm();
    expect(ultimo(ws[0]).out).toEqual([1]);
    await room.send(ws[0], { t: 'forfeit' });
    v = ultimo(ws[2]);
    expect([v.phase, v.result.winner, v.result.reason]).toEqual(['finished', 1, 'abandono']);
    // Revanche: só volta para a sala quando os quatro pedem.
    for (const w of [ws[0], ws[2], ws[3]]) await room.send(w, { t: 'rematch' });
    expect(room.stored!.phase).toBe('finished');
  });
});
