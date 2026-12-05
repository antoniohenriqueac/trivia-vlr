import { beforeEach, describe, expect, it } from 'vitest';
import { serverPromptById } from '../src/catalog';
import { BATCH_GRACE_MS, BOARD_EVERY, FEEDER_STALE_MS, START_DELAY_MS, VOTE_TS_SLACK_MS } from '../src/subathon/engine';
import { MAX_KEY_FAILS, MAX_STRIKES } from '../src/subathon/host';
import { FakeSubathon, type SubSocket } from './subathon-fakes';

let clock = Date.parse('2026-12-05T18:00:00Z');
const now = () => clock;
let ipSeq = 0;

beforeEach(() => {
  clock = Date.parse('2026-12-05T18:00:00Z');
});

async function body(res: Response) {
  return { status: res.status, json: (await res.json()) as any };
}

/** Sala criada, host e overlay (feeder) conectados. */
async function setup(settings: Record<string, unknown> = {}) {
  const room = new FakeSubathon(now);
  const r = await body(await room.call('init', { code: 'ABC234', settings: { channel: 'meucanal', ...settings }, player: { playerId: 'ph', nickname: 'Streamer' } }));
  expect(r.status).toBe(201);
  const host = (await room.connect(r.json.hostTicket))!;
  const feeder = await feederSocket(room, r.json.feederKey);
  return { room, host, feeder, key: r.json.feederKey as string, hostTicket: r.json.hostTicket as string };
}

async function feederTicket(room: FakeSubathon, key: string, ip = `ip-${++ipSeq}`) {
  return body(await room.call('feeder', { key, ip }));
}

async function feederSocket(room: FakeSubathon, key: string) {
  const t = await feederTicket(room, key);
  expect(t.status).toBe(201);
  return (await room.connect(t.json.ticket))!;
}

/** Avança o relógio rodando os alarmes que vencerem no caminho (o overlay pinga a cada 20 s). */
async function advance(room: FakeSubathon, ms: number, feeder?: SubSocket | null) {
  const end = clock + ms;
  while (clock < end) {
    clock = Math.min(end, clock + 1_000);
    if (feeder?.open && clock % 20_000 < 1_000) room.ping(feeder);
    await room.runAlarm();
  }
}

/** Manda o lote da pergunta aberta (no fim do tempo, como o overlay faz). */
async function answerRound(room: FakeSubathon, feeder: SubSocket, votes: unknown[][]) {
  const r = room.stored!.round!;
  clock = Math.max(clock, r.end + 800);
  await room.send(feeder, { t: 'batch', round: r.id, votes });
  return r;
}

describe('SubathonHost: sala, chave e papéis', () => {
  it('cria a sala; info pública sem ingresso nem chave', async () => {
    const { room, key, hostTicket } = await setup();
    const info = await body(await room.call('info'));
    expect(info.json).toEqual(expect.objectContaining({ code: 'ABC234', channel: 'meucanal', host: 'Streamer', phase: 'idle', feederOnline: true }));
    expect(JSON.stringify(info.json)).not.toContain(key);
    expect(JSON.stringify(info.json)).not.toContain(hostTicket);
    expect(JSON.stringify(room.stored)).not.toContain(key);
  });

  it('configuração inválida = 400; código em uso = 409', async () => {
    const room = new FakeSubathon(now);
    expect((await room.call('init', { code: 'ABC234', settings: { channel: 'x' }, player: { playerId: 'p', nickname: 'S' } })).status).toBe(400);
    expect((await room.call('init', { code: 'ABC234', settings: { channel: 'canal' }, player: { playerId: 'p', nickname: 'Sss' } })).status).toBe(201);
    expect((await room.call('init', { code: 'ABC234', settings: { channel: 'canal' }, player: { playerId: 'p', nickname: 'Sss' } })).status).toBe(409);
  });

  it('overlay só entra com a chave; tentativas erradas têm limite por IP', async () => {
    const { room, key } = await setup();
    expect((await feederTicket(room, 'chave-errada', '1.1.1.1')).status).toBe(403);
    for (let i = 1; i < MAX_KEY_FAILS; i++) await feederTicket(room, 'errada', '1.1.1.1');
    expect((await feederTicket(room, key, '1.1.1.1')).status).toBe(429);
    expect((await feederTicket(room, key, '1.1.1.2')).status).toBe(201);
    expect(await room.connect('f.1.AAAAAAAAAAAA.assinaturafalsa')).toBeNull();
  });

  it('um overlay ativo por vez: o novo derruba o anterior', async () => {
    const { room, feeder, key } = await setup();
    const second = await feederSocket(room, key);
    expect(feeder.open).toBe(false);
    expect(feeder.closeCode).toBe(4001);
    expect(second.open).toBe(true);
  });

  it('chave nova (painel): overlays antigos caem e a chave antiga deixa de valer', async () => {
    const { room, host, feeder, key } = await setup();
    const oldTicket = (await feederTicket(room, key)).json.ticket;
    await room.send(host, { t: 'rotate' });
    const fresh = host.last('feederKey').key as string;
    expect(fresh).toBeTruthy();
    expect(fresh).not.toBe(key);
    expect(feeder.closeCode).toBe(4401);
    expect(await room.connect(oldTicket)).toBeNull();
    expect((await feederTicket(room, key)).status).toBe(403);
    expect((await feederTicket(room, fresh)).status).toBe(201);
  });

  it('overlay não manda comando de host', async () => {
    const { room, feeder } = await setup();
    await room.send(feeder, { t: 'start' });
    expect(feeder.closeCode).toBe(4403);
    expect(room.stored!.phase).toBe('idle');
  });
});

describe('SubathonHost: loop por alarmes', () => {
  it('começar → pergunta → lote → revelação → próxima, com no máximo 3 acordadas por pergunta', async () => {
    const { room, host, feeder } = await setup();
    await room.send(host, { t: 'start' });
    expect(room.stored!.phase).toBe('open');
    expect(room.stored!.round!.start).toBe(clock + START_DELAY_MS);
    const opened: number[] = [];
    let wakesAtOpen = room.wakes;
    for (let q = 0; q < 12; q++) {
      expect(room.stored!.phase).toBe('open');
      expect(room.stored!.round!.n).toBe(q);
      opened.push(room.wakes - wakesAtOpen);
      wakesAtOpen = room.wakes;
      const p = serverPromptById.get(room.stored!.round!.promptId)!;
      // O overlay pinga (sem acordar a sala) e manda o lote no fim.
      room.ping(feeder);
      const r = await answerRound(room, feeder, [['10', 'Ana', p.answers[0].name, room.stored!.round!.start + 1000]]);
      expect(feeder.last('ack')).toEqual(expect.objectContaining({ ok: true, round: r.id }));
      expect(room.stored!.phase).toBe('reveal');
      room.ping(feeder);
      await advance(room, room.stored!.round!.revealUntil! - clock, feeder);
    }
    // 1ª medida é do "start"; depois: lote (1) + alarme do fim da revelação (1) [+ alarme do fim da pergunta, que aqui não chega a disparar].
    expect(Math.max(...opened.slice(1))).toBeLessThanOrEqual(3);
    expect(room.stored!.questions).toBe(12);
    // Uma escrita do placar por pergunta (nada de linha por voto).
    expect(room.boardSaves).toBe(1 + 12);
    expect(host.state.boardTop[0]).toEqual(expect.objectContaining({ name: 'Ana', hits: 12 }));
  });

  it('o placar (top 10) vai para o overlay só nas revelações de placar', async () => {
    const { room, host, feeder } = await setup();
    await room.send(host, { t: 'start' });
    for (let q = 0; q < BOARD_EVERY; q++) {
      await answerRound(room, feeder, []);
      const st = feeder.state;
      expect(st.round.closed).toBe(true);
      if (q < BOARD_EVERY - 1) expect(st.board).toBeNull();
      else expect(Array.isArray(st.board)).toBe(true);
      room.ping(feeder);
      await advance(room, room.stored!.round!.revealUntil! - clock, feeder);
    }
  });

  it('lote não chegou: fecha sem votos pelo alarme (overlay vivo)', async () => {
    const { room, host, feeder } = await setup();
    await room.send(host, { t: 'start' });
    const r = room.stored!.round!;
    await advance(room, r.end + BATCH_GRACE_MS - clock, feeder);
    expect(room.stored!.phase).toBe('reveal');
    expect(room.stored!.round!.stats!.voters).toBe(0);
    // Lote atrasado depois de fechar: ignorado (não corrige duas vezes).
    await room.send(feeder, { t: 'batch', round: r.id, votes: [['1', 'Ana', 'x', r.end]] });
    expect(feeder.last('ack').ok).toBe(false);
    expect(room.stored!.votes).toBe(0);
  });

  it('lote cedo demais é recusado (strike), sem fechar a pergunta', async () => {
    const { room, host, feeder } = await setup();
    await room.send(host, { t: 'start' });
    await room.send(feeder, { t: 'batch', round: room.stored!.round!.id, votes: [] });
    expect(room.stored!.phase).toBe('open');
  });

  it('o servidor descarta votos com ts fora da janela da rodada (antes do início ou depois do fim + folga)', async () => {
    const { room, host, feeder } = await setup();
    await room.send(host, { t: 'start' });
    const r = room.stored!.round!;
    const p = serverPromptById.get(r.promptId)!;
    const a = p.answers[0].name;
    await answerRound(room, feeder, [
      ['1', 'Cedo', a, r.start - 1],
      ['2', 'Dentro', a, r.start + 10],
      ['3', 'Folga', a, r.end + VOTE_TS_SLACK_MS],
      ['4', 'Tarde', a, r.end + VOTE_TS_SLACK_MS + 1],
    ]);
    expect(room.stored!.round!.stats!.voters).toBe(2);
    expect(Object.keys(room.board!).sort()).toEqual(['2', '3']);
  });

  for (const how of ['streamer', 'overlay'] as const) {
    it(`pausa (${how}) com a pergunta aberta → retoma: a rodada nova tem id novo, o lote da janela nova é aceito e pontuado, sem strike`, async () => {
      const { room, host, feeder } = await setup();
      // O último sinal do overlay foi há 30 s: no alarme do fim da pergunta ele já está "sumido" (> 60 s).
      clock += 30_000;
      await room.send(host, { t: 'start' });
      const old = { ...room.stored!.round! };
      clock = old.start + 5_000;
      if (how === 'streamer') {
        await room.send(host, { t: 'pause' });
      } else {
        // Overlay sem sinal até o alarme do fim da pergunta: pausa por 'feeder' (o socket segue aberto).
        await advance(room, old.end + BATCH_GRACE_MS - clock, null);
        expect(room.stored!).toEqual(expect.objectContaining({ phase: 'paused', paused: 'feeder' }));
      }
      expect(room.stored!.questions).toBe(0);
      clock += 60_000;
      room.ping(feeder);
      if (how === 'streamer') await room.send(host, { t: 'resume' });
      else await room.send(feeder, { t: 'hb' });
      const cur = room.stored!.round!;
      expect(room.stored!.phase).toBe('open');
      expect(cur.promptId).toBe(old.promptId);
      expect(cur.n).toBe(old.n);
      expect(cur.id).toBeGreaterThan(old.id);
      expect(cur.start).toBeGreaterThan(old.end);
      expect(feeder.state.round.id).toBe(cur.id);
      // Overlay "velho" mandando o lote da rodada cancelada: só ack falso, sem strike nem fechar.
      for (let i = 0; i < MAX_STRIKES + 5; i++) await room.send(feeder, { t: 'batch', round: old.id, votes: [] });
      expect(feeder.open).toBe(true);
      expect(feeder.last('ack')).toEqual(expect.objectContaining({ ok: false, round: old.id }));
      expect(room.stored!.phase).toBe('open');
      // Lote da janela nova: aceito e pontuado.
      const p = serverPromptById.get(cur.promptId)!;
      clock = cur.end + 800;
      await room.send(feeder, { t: 'batch', round: cur.id, votes: [['10', 'Ana', p.answers[0].name, cur.start + 2_000]] });
      expect(feeder.open).toBe(true);
      expect(feeder.last('ack')).toEqual(expect.objectContaining({ ok: true, round: cur.id }));
      expect(room.stored!.phase).toBe('reveal');
      expect(room.stored!.round!.stats!.voters).toBe(1);
      expect(room.board!['10'].p).toBeGreaterThan(0);
      expect(room.stored!.questions).toBe(1);
    });
  }

  it('pausar (streamer) devolve a pergunta aberta para a fila; retomar abre a mesma', async () => {
    const { room, host, feeder } = await setup();
    await room.send(host, { t: 'start' });
    const id = room.stored!.round!.promptId;
    await room.send(host, { t: 'pause' });
    expect(room.stored!.phase).toBe('paused');
    expect(room.stored!.paused).toBe('host');
    // Pausada pelo streamer, o overlay dar sinal não retoma.
    await advance(room, 120_000, feeder);
    await room.send(feeder, { t: 'hb' });
    expect(room.stored!.phase).toBe('paused');
    await room.send(host, { t: 'resume' });
    expect(room.stored!.phase).toBe('open');
    expect(room.stored!.round!.promptId).toBe(id);
  });

  it('começar sem overlay: fica esperando o overlay e começa sozinha quando ele conecta', async () => {
    const room = new FakeSubathon(now);
    const r = await body(await room.call('init', { code: 'ABC234', settings: { channel: 'meucanal' }, player: { playerId: 'ph', nickname: 'Streamer' } }));
    const host = (await room.connect(r.json.hostTicket))!;
    await room.send(host, { t: 'start' });
    expect(host.last('error').error).toMatch(/overlay/);
    expect(room.stored!).toEqual(expect.objectContaining({ phase: 'paused', paused: 'feeder' }));
    await feederSocket(room, r.json.feederKey);
    expect(room.stored!.phase).toBe('open');
  });

  it('sem heartbeat do overlay por 60 s: pausa sozinha (sem queimar pergunta) e retoma quando ele volta', async () => {
    const { room, host, feeder } = await setup();
    await room.send(host, { t: 'start' });
    await answerRound(room, feeder, []);
    const done = room.stored!.questions;
    // O overlay travou: o socket continua aberto, mas não pinga mais.
    await advance(room, FEEDER_STALE_MS + 60_000, null);
    expect(room.stored!).toEqual(expect.objectContaining({ phase: 'paused', paused: 'feeder' }));
    const q = room.stored!.questions;
    expect(q - done).toBeLessThanOrEqual(1);
    // Parada, a sala não fica acordando: só o alarme de expiração (24 h).
    const wakes = room.wakes;
    await advance(room, 30 * 60_000, null);
    expect(room.wakes).toBe(wakes);
    expect(room.stored!.questions).toBe(q);
    expect(host.state.feederOnline).toBe(false);
    // Voltou (o overlay manda "hb" ao ver que a sala pausou por ele): retoma.
    await room.send(feeder, { t: 'hb' });
    expect(room.stored!.phase).toBe('open');
  });

  it('overlay fechou e não voltou: pausa no próximo alarme; reconectar retoma', async () => {
    const { room, host, feeder, key } = await setup();
    await room.send(host, { t: 'start' });
    await room.drop(feeder);
    const r = room.stored!.round!;
    await advance(room, r.end + BATCH_GRACE_MS - clock, null);
    expect(room.stored!).toEqual(expect.objectContaining({ phase: 'paused', paused: 'feeder' }));
    expect(room.stored!.queue[0]).toBe(r.promptId);
    await feederSocket(room, key);
    expect(room.stored!.phase).toBe('open');
    expect(room.stored!.round!.promptId).toBe(r.promptId);
  });

  it('hibernação no meio do loop: o placar continua do storage', async () => {
    const { room, host, feeder } = await setup();
    await room.send(host, { t: 'start' });
    let p = serverPromptById.get(room.stored!.round!.promptId)!;
    await answerRound(room, feeder, [['10', 'Ana', p.answers[0].name, room.stored!.round!.start + 1_000]]);
    room.ping(feeder);
    await advance(room, room.stored!.round!.revealUntil! - clock, feeder);
    room.hibernate();
    p = serverPromptById.get(room.stored!.round!.promptId)!;
    await answerRound(room, feeder, [['10', 'Ana', p.answers[0].name, room.stored!.round!.start + 1_000]]);
    expect(room.board!['10'].h).toBe(2);
  });

  it('sala parada por 24 h expira e é apagada', async () => {
    const { room, feeder } = await setup();
    clock += 24 * 3_600_000;
    await room.runAlarm();
    expect(room.stored).toBeUndefined();
    expect(feeder.closeCode).toBe(4410);
    expect((await room.call('info')).status).toBe(404);
  });
});
