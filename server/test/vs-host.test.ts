import { beforeEach, describe, expect, it } from 'vitest';
import { serverPromptById } from '../src/catalog';
import { pointsForRarity } from '../../src/game/scoring';
import { FEEDER_STALE_MS, MAX_KEY_FAILS, MAX_STRIKES } from '../src/chat/feeder';
import { BATCH_EARLY_MS, BATCH_GRACE_MS, START_DELAY_MS, VS_REVEAL_MS } from '../src/vs/engine';
import { FakeVs, type VsSocket } from './vs-fakes';

let clock = Date.parse('2026-12-05T18:00:00Z');
const now = () => clock;
let ipSeq = 0;

beforeEach(() => {
  clock = Date.parse('2026-12-05T18:00:00Z');
});

async function body(res: Response) {
  return { status: res.status, json: (await res.json()) as any };
}

async function setup(settings: Record<string, unknown> = {}) {
  const room = new FakeVs(now);
  const r = await body(await room.call('init', { code: 'ABC234', settings: { channel: 'meucanal', rounds: 3, ...settings }, player: { playerId: 'ph', nickname: 'Streamer' } }));
  expect(r.status).toBe(201);
  const host = (await room.connect(r.json.hostTicket))!;
  const feeder = await feederSocket(room, r.json.feederKey);
  return { room, host, feeder, key: r.json.feederKey as string, hostTicket: r.json.hostTicket as string };
}

async function feederSocket(room: FakeVs, key: string) {
  const t = await body(await room.call('feeder', { key, ip: `ip-${++ipSeq}` }));
  expect(t.status).toBe(201);
  return (await room.connect(t.json.ticket))!;
}

const prompt = (room: FakeVs) => serverPromptById.get(room.stored!.round!.promptId)!;
const sorted = (room: FakeVs) => [...prompt(room).answers].sort((a, b) => a.rarity - b.rarity);

/** Começa a partida e passa do "prepare-se". */
async function begin(room: FakeVs, host: VsSocket, feeder: VsSocket) {
  room.ping(feeder);
  await room.send(host, { t: 'start' });
  expect(room.stored!.phase).toBe('open');
  clock += START_DELAY_MS;
}

/** Lote do chat no fim da pergunta (como o overlay faz). */
async function batch(room: FakeVs, feeder: VsSocket, votes: unknown[][], round = room.stored!.round!.id) {
  clock = Math.max(clock, room.stored!.round!.end + 1_200);
  room.ping(feeder);
  await room.send(feeder, { t: 'batch', round, votes });
}

describe('VsHost: sala e papéis', () => {
  it('cria; info pública sem ingresso nem chave; só o dono vira host', async () => {
    const { room, key, hostTicket } = await setup();
    const info = await body(await room.call('info'));
    expect(info.json).toEqual(expect.objectContaining({ code: 'ABC234', channel: 'meucanal', phase: 'idle', rounds: 3, played: 0, score: { streamer: 0, chat: 0 } }));
    expect(JSON.stringify(info.json)).not.toContain(key);
    expect(JSON.stringify(info.json)).not.toContain(hostTicket);
    expect((await room.call('host', { player: { playerId: 'outro', nickname: 'X' } })).status).toBe(403);
    expect((await room.call('host', { player: { playerId: 'ph', nickname: 'Streamer' } })).status).toBe(200);
    expect((await room.call('init', { code: 'ABC234', settings: { channel: 'x2x' }, player: { playerId: 'p2', nickname: 'Y' } })).status).toBe(409);
  });

  it('chave errada do overlay tem limite por IP; ingresso de chave antiga não vale depois de trocar', async () => {
    const { room, host, feeder, key } = await setup();
    for (let i = 0; i < MAX_KEY_FAILS; i++) expect((await room.call('feeder', { key: 'errada', ip: 'mau' })).status).toBe(403);
    expect((await room.call('feeder', { key, ip: 'mau' })).status).toBe(429);
    const old = await body(await room.call('feeder', { key, ip: 'bom' }));
    await room.send(host, { t: 'rotate' });
    const fresh = host.last('feederKey').key;
    expect(fresh).not.toBe(key);
    expect(feeder.closeCode).toBe(4401);
    expect(await room.connect(old.json.ticket)).toBeNull();
    expect((await room.call('feeder', { key, ip: 'bom' })).status).toBe(403);
    expect((await room.call('feeder', { key: fresh, ip: 'bom' })).status).toBe(201);
  });

  it('sem overlay vivo, "Começar" espera o overlay; ele chega e a partida começa sozinha', async () => {
    const room = new FakeVs(now);
    const r = await body(await room.call('init', { code: 'ABC234', settings: { channel: 'meucanal' }, player: { playerId: 'ph', nickname: 'S' } }));
    const host = (await room.connect(r.json.hostTicket))!;
    await room.send(host, { t: 'start' });
    expect(host.last('error').error).toMatch(/overlay/);
    expect(room.stored!.phase).toBe('paused');
    await feederSocket(room, r.json.feederKey);
    expect(room.stored!.phase).toBe('open');
  });
});

describe('VsHost: partida inteira', () => {
  it('streamer x chat até o fim; revanche na mesma sala', async () => {
    const { room, host, feeder } = await setup({ rounds: 3 });
    await begin(room, host, feeder);
    for (let i = 0; i < 2; i++) {
      const [rare, , common] = sorted(room);
      const r = room.stored!.round!;
      await room.send(host, { t: 'answer', round: r.id, text: rare.name });
      expect(host.last('answered').round).toBe(r.id);
      // O overlay sabe que o streamer respondeu, mas não o quê.
      expect(feeder.state.round.streamerAnswered).toBe(true);
      expect(JSON.stringify(feeder.state)).not.toContain(rare.name);
      await batch(room, feeder, [['1', 'ana', (common ?? rare).name, r.start + 100]]);
      expect(feeder.last('ack')).toEqual(expect.objectContaining({ ok: true, round: r.id }));
      if (i === 0) {
        expect(room.stored!.phase).toBe('reveal');
        clock = room.stored!.round!.revealUntil!;
        room.ping(feeder);
        await room.runAlarm();
        expect(room.stored!.phase).toBe('open');
      }
    }
    expect(room.stored!.phase).toBe('finished');
    expect(room.stored!.winner).toBe('streamer');
    expect(host.state.winner).toBe('streamer');
    expect(feeder.state.round.result.streamer.points).toBeGreaterThan(0);
    // Nada de alarme de jogo com a partida terminada (só a expiração).
    expect(room.alarmAt).toBeGreaterThan(clock + 3_600_000);
    room.ping(feeder);
    await room.send(host, { t: 'rematch' });
    expect(room.stored).toEqual(expect.objectContaining({ phase: 'open', matchNo: 2, winner: null, history: [] }));
    expect(room.stored!.score).toEqual({ streamer: 0, chat: 0, streamerPts: 0, chatPts: 0 });
  });

  it('streamer desconectado: a pergunta fecha só com o chat e o jogo segue; reconectando, volta o estado', async () => {
    const { room, host, feeder, hostTicket } = await setup({ rounds: 5 });
    await begin(room, host, feeder);
    const r = room.stored!.round!;
    await room.send(host, { t: 'answer', round: r.id, text: 'meu chute' });
    await room.drop(host);
    const [rare] = sorted(room);
    await batch(room, feeder, [['1', 'ana', rare.name, r.start + 10]]);
    expect(room.stored!.score.chat).toBe(1);
    clock = room.stored!.round!.revealUntil!;
    room.ping(feeder);
    await room.runAlarm();
    // Próxima pergunta abriu sem o streamer; ele não respondeu e o chat também não: 0 x 0.
    const r2 = room.stored!.round!;
    expect(r2.n).toBe(1);
    await batch(room, feeder, []);
    expect(room.stored!.history.map((h) => h.winner)).toEqual(['chat', null]);
    room.hibernate();
    const back = (await room.connect(hostTicket))!;
    expect(back.state).toEqual(expect.objectContaining({ role: 'host', phase: 'reveal', score: expect.objectContaining({ chat: 1, streamer: 0 }) }));
  });

  it('reconectar no meio da pergunta devolve a resposta já mandada (só para o host)', async () => {
    const { room, host, feeder, hostTicket } = await setup();
    await begin(room, host, feeder);
    const r = room.stored!.round!;
    await room.send(host, { t: 'answer', round: r.id, text: 'Jett' });
    await room.drop(host);
    room.hibernate();
    const back = (await room.connect(hostTicket))!;
    expect(back.state.myAnswer).toBe('Jett');
    expect(back.state.round.streamerAnswered).toBe(true);
    await room.send(back, { t: 'answer', round: r.id, text: 'Sova' });
    expect(back.last('error').error).toMatch(/já respondeu/);
  });
});

describe('VsHost: corridas, replay e janela', () => {
  it('lote duplicado/replay e lote de rodada velha: ack ok:false, sem pontuar de novo', async () => {
    const { room, host, feeder } = await setup();
    await begin(room, host, feeder);
    const r = room.stored!.round!;
    const [rare] = sorted(room);
    const votes = [['1', 'ana', rare.name, r.start + 10]];
    await batch(room, feeder, votes);
    const pts = room.stored!.score.chatPts;
    expect(pts).toBe(pointsForRarity(rare.rarity));
    await room.send(feeder, { t: 'batch', round: r.id, votes });
    expect(feeder.last('ack')).toEqual(expect.objectContaining({ ok: false, round: r.id }));
    expect(room.stored!.score.chatPts).toBe(pts);
    expect(room.stored!.history).toHaveLength(1);
  });

  it('lote cedo: um pouco antes = tenta de novo (sem strike); muito antes = strike', async () => {
    const { room, host, feeder } = await setup();
    await begin(room, host, feeder);
    const r = room.stored!.round!;
    // Resposta de último instante do streamer (dentro da folga) ainda vale: o lote espera.
    clock = r.end + 500;
    await room.send(host, { t: 'answer', round: r.id, text: 'jett' });
    expect(room.stored!.round!.streamer).toEqual({ text: 'jett', at: r.end });
    await room.send(feeder, { t: 'batch', round: r.id, votes: [] });
    expect(feeder.last('ack')).toEqual(expect.objectContaining({ ok: false, retry: true }));
    expect(room.stored!.round!.closed).toBe(false);
    clock = r.end - BATCH_EARLY_MS - 1;
    for (let i = 0; i <= MAX_STRIKES; i++) await room.send(feeder, { t: 'batch', round: r.id, votes: [] });
    expect(feeder.closeCode).toBe(4429);
  });

  it('lote não chega até o fim da folga com o overlay "vivo": cancela e pausa por feeder; lote atrasado não pontua', async () => {
    const { room, host, feeder } = await setup();
    await begin(room, host, feeder);
    const r = room.stored!.round!;
    const [rare] = sorted(room);
    // O streamer acerta a mais rara: antes da correção, ele levaria o round contra o chat zerado.
    await room.send(host, { t: 'answer', round: r.id, text: rare.name });
    clock = r.end + BATCH_GRACE_MS;
    room.ping(feeder); // heartbeat recente: o overlay ainda parece vivo
    expect(host.state.feederOnline).toBe(true);
    await room.runAlarm();
    expect(room.stored!.phase).toBe('paused');
    expect(room.stored!.paused).toBe('feeder');
    expect(room.stored!.round).toBeNull();
    expect(room.stored!.history).toHaveLength(0);
    expect(room.stored!.score).toEqual({ streamer: 0, chat: 0, streamerPts: 0, chatPts: 0 });
    expect(host.state.phase).toBe('paused');
    // Lote atrasado da pergunta cancelada: stale, sem pontuar (nem retomar a sala sozinho).
    await room.send(feeder, { t: 'batch', round: r.id, votes: [['1', 'ana', rare.name, r.start + 1]] });
    expect(feeder.last('ack')).toEqual(expect.objectContaining({ ok: false, round: r.id }));
    expect(feeder.last('ack').retry).toBeFalsy();
    expect(room.stored!.phase).toBe('paused');
    expect(room.stored!.history).toHaveLength(0);
    // Resposta do streamer depois do cancelamento: ignorada.
    await room.send(host, { t: 'answer', round: r.id, text: rare.name });
    expect(host.last('error')).toBeTruthy();
    expect(room.stored!.score).toEqual({ streamer: 0, chat: 0, streamerPts: 0, chatPts: 0 });
  });

  it('depois da pausa por lote ausente, o overlay volta (hb) e a partida retoma com OUTRA pergunta e round.id novo', async () => {
    const { room, host, feeder } = await setup();
    await begin(room, host, feeder);
    const r = room.stored!.round!;
    await room.send(host, { t: 'answer', round: r.id, text: 'jett' });
    clock = r.end + BATCH_GRACE_MS;
    room.ping(feeder);
    await room.runAlarm();
    expect(room.stored!.paused).toBe('feeder');
    clock += 1_000;
    await room.send(feeder, { t: 'hb' });
    const r2 = room.stored!.round!;
    expect(room.stored!.phase).toBe('open');
    expect(room.stored!.paused).toBeNull();
    expect(r2.id).toBe(r.id + 1);
    expect(r2.n).toBe(0);
    expect(r2.promptId).not.toBe(r.promptId);
    expect(r2.streamer).toBeNull();
    expect(r2.start).toBe(clock + START_DELAY_MS);
    // Lote da cancelada continua stale; o da nova pergunta fecha e pontua normalmente.
    clock = r2.start;
    const [rare] = sorted(room);
    await room.send(host, { t: 'answer', round: r2.id, text: rare.name });
    await batch(room, feeder, [], r.id);
    expect(feeder.last('ack')).toEqual(expect.objectContaining({ ok: false, round: r.id }));
    expect(room.stored!.round!.closed).toBe(false);
    await batch(room, feeder, []);
    expect(feeder.last('ack')).toEqual(expect.objectContaining({ ok: true, round: r2.id }));
    expect(room.stored!.history).toHaveLength(1);
    expect(room.stored!.score).toEqual(expect.objectContaining({ streamer: 1, chat: 0, streamerPts: pointsForRarity(rare.rarity) }));
  });

  it('overlay reconecta (socket novo) depois da pausa por lote ausente: retoma', async () => {
    const { room, host, feeder, key } = await setup();
    await begin(room, host, feeder);
    const r = room.stored!.round!;
    clock = r.end + BATCH_GRACE_MS;
    room.ping(feeder);
    await room.runAlarm();
    expect(room.stored!.paused).toBe('feeder');
    await feederSocket(room, key);
    expect(feeder.closeCode).toBe(4001);
    expect(room.stored!.phase).toBe('open');
    expect(room.stored!.round!.id).toBe(r.id + 1);
  });

  it('votos fora da janela, de bots e do próprio canal não contam; sala sem votos fecha 0 x 0', async () => {
    const { room, host, feeder } = await setup();
    await begin(room, host, feeder);
    const r = room.stored!.round!;
    const [rare] = sorted(room);
    await batch(room, feeder, [
      ['1', 'ana', rare.name, r.start - 5],
      ['2', 'nightbot', rare.name, r.start + 5],
      ['3', 'meucanal', rare.name, r.start + 5],
      ['4', 'beto', rare.name, r.end + 60_000],
    ]);
    expect(room.stored!.round!.result).toEqual(expect.objectContaining({ voters: 0, winner: null }));
  });
});

describe('VsHost: pausa e heartbeat', () => {
  it('pausa no meio: pergunta cancelada (resposta do streamer some); retomar abre OUTRA pergunta sem dobrar pontos', async () => {
    const { room, host, feeder } = await setup();
    await begin(room, host, feeder);
    const r = room.stored!.round!;
    await room.send(host, { t: 'answer', round: r.id, text: sorted(room)[0].name });
    await room.send(host, { t: 'pause' });
    expect(room.stored!.phase).toBe('paused');
    // Lote da pergunta cancelada chega depois: ignorado.
    await room.send(feeder, { t: 'batch', round: r.id, votes: [] });
    expect(feeder.last('ack').ok).toBe(false);
    clock += 5_000;
    room.ping(feeder);
    await room.send(host, { t: 'resume' });
    const r2 = room.stored!.round!;
    expect(r2.id).toBe(r.id + 1);
    expect(r2.n).toBe(0);
    expect(r2.promptId).not.toBe(r.promptId);
    expect(r2.streamer).toBeNull();
    expect(room.stored!.score).toEqual({ streamer: 0, chat: 0, streamerPts: 0, chatPts: 0 });
  });

  it('overlay sem heartbeat → pausa sozinha; volta (hb) → retoma', async () => {
    const { room, host, feeder } = await setup();
    await begin(room, host, feeder);
    const r = room.stored!.round!;
    clock = Math.max(r.end + BATCH_GRACE_MS, feeder.pingAt + FEEDER_STALE_MS + 1);
    await room.runAlarm();
    expect(room.stored!.phase).toBe('paused');
    expect(room.stored!.paused).toBe('feeder');
    expect(host.state.feederOnline).toBe(false);
    expect(room.stored!.history).toHaveLength(0);
    await room.send(feeder, { t: 'hb' });
    expect(room.stored!.phase).toBe('open');
    expect(room.stored!.round!.id).toBe(r.id + 1);
  });

  it('revelação acaba com o overlay sumido → pausa (não abre pergunta para ninguém)', async () => {
    const { room, host, feeder } = await setup();
    await begin(room, host, feeder);
    await batch(room, feeder, []);
    clock = room.stored!.round!.revealUntil! + FEEDER_STALE_MS;
    expect(VS_REVEAL_MS).toBeLessThan(FEEDER_STALE_MS);
    await room.runAlarm();
    expect(room.stored!.phase).toBe('paused');
  });

  it('mensagens: tamanho, JSON inválido e papel errado', async () => {
    const { room, host, feeder } = await setup();
    await room.send(feeder, { t: 'answer', round: 1, text: 'x' });
    expect(feeder.closeCode).toBe(4403);
    for (let i = 0; i <= MAX_STRIKES; i++) await room.send(host, '{oops');
    expect(host.closeCode).toBe(4429);
  });
});
