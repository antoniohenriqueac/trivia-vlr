import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { serverPromptById } from '../src/catalog';
import { LATE_GRACE_MS, ROUND_MS } from '../src/live/modes/trivia';
import { COUNTDOWN_MS, MAX_VIEWERS, MAX_SAVE_TRIES, SAVE_RETRY_MS, TICKETS_PER_IP } from '../src/stream/engine';
import { createTestDb } from './d1-sqlite';
import { FakeStream, recordingDb, type StreamSocket } from './stream-fakes';

let clock = Date.parse('2026-12-05T18:00:00Z');
const now = () => clock;
let db: ReturnType<typeof createTestDb>;
let ipSeq = 0;

beforeEach(() => {
  clock = Date.parse('2026-12-05T18:00:00Z');
  db = createTestDb();
  db.raw.prepare("INSERT INTO players (id, nickname, nickname_key, token_hash, created_at) VALUES ('ph', 'Streamer', 'streamer', 'th', 0)").run();
});
afterEach(() => vi.restoreAllMocks());

async function body(res: Response) {
  return { status: res.status, json: (await res.json()) as any };
}

/** Sala criada e o host conectado. */
async function newRoom(dbOverride?: any) {
  const room = new FakeStream(dbOverride === undefined ? db.db : dbOverride, now);
  const r = await body(await room.call('init', { code: 'ABC234', mode: 'trivia', title: 'Live teste', player: { playerId: 'ph', nickname: 'Streamer' } }));
  expect(r.status).toBe(201);
  const host = (await room.connect(r.json.hostTicket))!;
  return { room, host, hostTicket: r.json.hostTicket as string };
}

async function viewerTicket(room: FakeStream, opts: { nick?: string; ip?: string; as?: string } = {}) {
  return body(await room.call('viewer', { nick: opts.nick ?? '', ip: opts.ip ?? `ip-${++ipSeq}`, as: opts.as }));
}

async function viewer(room: FakeStream, nick?: string) {
  const t = await viewerTicket(room, { nick });
  expect(t.status).toBe(201);
  return (await room.connect(t.json.ticket))!;
}

/** Host abre a pergunta e a contagem passa. */
async function openQuestion(room: FakeStream, host: StreamSocket) {
  await room.send(host, { t: 'open' });
  clock += COUNTDOWN_MS;
  await room.runAlarm();
  expect(room.stored!.phase).toBe('open');
}

const prompt = (room: FakeStream) => serverPromptById.get(room.stored!.rounds.at(-1)!.promptId)!;

async function tallyTick(room: FakeStream) {
  clock += 1000;
  await room.runAlarm();
}

describe('StreamHost: sala, papéis e ingressos', () => {
  it('cria a sala, o host conecta e a info pública não expõe nada sensível', async () => {
    const { room, host } = await newRoom();
    expect(host.state).toEqual(expect.objectContaining({ role: 'host', phase: 'lobby', title: 'Live teste', viewers: 0 }));
    const info = await body(await room.call('info'));
    expect(info.json).toEqual({ code: 'ABC234', mode: 'trivia', title: 'Live teste', host: 'Streamer', hostOnline: true, phase: 'lobby', viewers: 0, round: 0, total: 7 });
    expect(JSON.stringify(info.json)).not.toMatch(/secret|ticket/i);
    // Segunda criação no mesmo código: em uso.
    expect((await room.call('init', { code: 'ABC234', player: { playerId: 'x', nickname: 'X' } })).status).toBe(409);
  });

  it('ingresso do viewer é assinado pela sala: adulterado ou de outra sala não entra', async () => {
    const { room } = await newRoom();
    const t = await viewerTicket(room, { nick: 'Fã Número 1' });
    expect(t.json.role).toBe('viewer');
    const ws = (await room.connect(t.json.ticket))!;
    expect(ws.att).toEqual(expect.objectContaining({ role: 'viewer', nick: 'Fã Número 1' }));
    expect(ws.state.role).toBe('viewer');
    const [r, vid, nick, sig] = t.json.ticket.split('.');
    // Troca o PRIMEIRO caractere da assinatura: o último pode já ser o mesmo, ou só mudar bits de sobra do base64.
    expect(await room.host.authorize(`${r}.${vid}.${nick}.${sig[0] === 'A' ? 'B' : 'A'}${sig.slice(1)}`)).toBeNull();
    expect(await room.host.authorize(`o.${vid}.${nick}.${sig}`)).toBeNull(); // trocar o papel invalida a assinatura
    const other = new FakeStream(db.db, now);
    await other.call('init', { code: 'ABC234', player: { playerId: 'ph', nickname: 'S' } });
    expect(await other.host.authorize(t.json.ticket)).toBeNull();
    expect(await room.host.authorize('qualquer-coisa')).toBeNull();
    // Apelido com palavrão é recusado.
    expect((await viewerTicket(room, { nick: 'porra' })).status).toBe(400);
  });

  it('até 3 ingressos por IP por sala (o 4º é recusado) e no máximo 20 por segundo na sala', async () => {
    const { room } = await newRoom();
    for (let i = 0; i < TICKETS_PER_IP; i++) expect((await viewerTicket(room, { ip: 'mesmo-ip' })).status).toBe(201);
    const fourth = await viewerTicket(room, { ip: 'mesmo-ip' });
    expect(fourth.status).toBe(429);
    // O overlay tem a própria cota.
    expect((await viewerTicket(room, { ip: 'mesmo-ip', as: 'overlay' })).json.role).toBe('overlay');
    let refused = 0;
    for (let i = 0; i < 25; i++) if ((await viewerTicket(room)).status === 429) refused++;
    expect(refused).toBeGreaterThan(0);
    clock += 1000;
    expect((await viewerTicket(room)).status).toBe(201);
  });

  it(`teto de ${MAX_VIEWERS} viewers por sala`, { timeout: 30_000 }, async () => {
    const { room } = await newRoom();
    // Enche a sala em lote até faltar um; o último lugar entra pelo caminho normal.
    room.fill('viewer', MAX_VIEWERS - 1);
    expect((await viewerTicket(room)).status).toBe(201);
    const last = await room.connectAs({ role: 'viewer', vid: 'ultimo1234' });
    expect(last.open).toBe(true);
    expect(last.state.role).toBe('viewer');
    expect(room.sockets.filter((s) => s.open && s.att.role === 'viewer')).toHaveLength(MAX_VIEWERS);
    // Cheia: ingresso recusado e quem entrar mesmo assim é derrubado.
    expect((await viewerTicket(room)).status).toBe(409);
    const extra = await room.connectAs({ role: 'viewer', vid: 'sobrando123' });
    expect(extra.open).toBe(false);
    expect(extra.closeCode).toBe(4409);
  });

  it('viewer entrando NÃO faz broadcast para os outros (sem O(N²))', async () => {
    const { room, host } = await newRoom();
    const a = await viewer(room);
    a.clear();
    host.clear();
    await viewer(room);
    await viewer(room);
    expect(a.sent).toEqual([]);
    expect(host.sent).toEqual([]);
    // O nº de viewers chega ao host num aviso agrupado.
    clock += 5000;
    await room.runAlarm();
    expect(host.last('count')).toEqual({ t: 'count', viewers: 3 });
  });

  it('só o host manda comandos de host; overlay é só leitura', async () => {
    const { room } = await newRoom();
    const v = await viewer(room);
    await room.send(v, { t: 'open' });
    expect(v.closeCode).toBe(4403);
    expect(room.stored!.phase).toBe('lobby');
    const ot = await viewerTicket(room, { as: 'overlay' });
    const o = (await room.connect(ot.json.ticket))!;
    expect(o.state.role).toBe('overlay');
    await room.send(o, { t: 'vote', text: 'Jett' });
    expect(o.closeCode).toBe(4403);
  });

  it('reemite o ingresso do host só para quem criou', async () => {
    const { room } = await newRoom();
    expect((await room.call('host', { player: { playerId: 'outro', nickname: 'Outro' } })).status).toBe(403);
    const r = await body(await room.call('host', { player: { playerId: 'ph', nickname: 'Streamer' } }));
    expect(r.status).toBe(200);
    expect((await room.connect(r.json.hostTicket))!.state.role).toBe('host');
  });
});

describe('StreamHost: votação', () => {
  it('voto livre, normalizado, um ativo por viewer (trocar substitui) e parcial no tick de 1 s', async () => {
    const { room, host } = await newRoom();
    const [a, b, c, d] = [await viewer(room), await viewer(room), await viewer(room), await viewer(room)];
    const ot = await viewerTicket(room, { as: 'overlay' });
    const o = (await room.connect(ot.json.ticket))!;
    await openQuestion(room, host);

    await room.send(a, { t: 'vote', text: 'Kay/O', id: 1 });
    expect(a.last('you')).toEqual({ t: 'you', id: 1, round: 0, vote: 'Kay/O' });
    await room.send(b, { t: 'vote', text: 'kayo' });
    await room.send(c, { t: 'vote', text: 'Sage' });
    // Cooldown de 1 s: o segundo voto em seguida é descartado em silêncio.
    await room.send(c, { t: 'vote', text: 'Omen' });
    expect(c.last('you').vote).toBe('Sage');
    host.clear();
    await tallyTick(room);
    const ht = host.last('tally');
    expect(ht.total).toBe(3);
    expect(ht.top.map((x: any) => [x.key, x.n])).toEqual([
      ['kayo', 2],
      ['sage', 1],
    ]);
    // Overlay e quem votou: só textos com 2+ votos. Quem não votou: só a contagem.
    expect(o.last('tally').top).toEqual([{ text: 'Kay/O', key: 'kayo', n: 2 }]);
    expect(a.last('tally').top).toEqual([{ text: 'Kay/O', key: 'kayo', n: 2 }]);
    expect(d.last('tally')).toEqual(expect.objectContaining({ total: 3, top: null }));

    await room.send(c, { t: 'vote', text: 'KAYO' });
    expect(c.last('you').vote).toBe('KAYO');
    await tallyTick(room);
    expect(host.last('tally').top).toEqual([expect.objectContaining({ key: 'kayo', n: 3 })]);
    expect(host.last('tally').total).toBe(3); // trocou, não duplicou

    clock += 1000;
    await room.send(c, { t: 'unvote' });
    await tallyTick(room);
    expect(host.last('tally').total).toBe(2);
  });

  it('palavrão e lixo não entram; spam fecha o socket com 4429', async () => {
    const { room, host } = await newRoom();
    const a = await viewer(room);
    await openQuestion(room, host);
    await room.send(a, { t: 'vote', text: 'porra', id: 9 });
    expect(a.last('error')).toEqual(expect.objectContaining({ id: 9 }));
    expect(a.last('error').error).not.toMatch(/certo|errad|inválid/);
    for (let i = 0; i < 15; i++) await room.send(a, { t: 'vote', text: `spam ${i}` });
    expect(a.closeCode).toBe(4429);
  });

  it('mínimo de 2 votos e "ocultar texto" na parcial pública', async () => {
    const { room, host } = await newRoom();
    const vs = [await viewer(room), await viewer(room), await viewer(room)];
    await openQuestion(room, host);
    await room.send(vs[0], { t: 'vote', text: 'texto feio' });
    await room.send(vs[1], { t: 'vote', text: 'Texto Feio!' });
    await room.send(vs[2], { t: 'vote', text: 'sozinho' });
    await tallyTick(room);
    expect(vs[0].last('tally').top.map((x: any) => x.key)).toEqual(['textofeio']);
    await room.send(host, { t: 'hide', text: 'texto feio' });
    await tallyTick(room);
    expect(vs[0].last('tally').top).toEqual([]);
    expect(host.last('tally').top.find((x: any) => x.key === 'textofeio').hidden).toBe(true);
    // Com mínimo 3, nada aparece; o host continua vendo tudo.
    await room.send(host, { t: 'unhide', text: 'texto feio' });
    await room.send(host, { t: 'options', minVotes: 3 });
    await tallyTick(room);
    expect(vs[0].last('tally').top).toEqual([]);
    expect(host.last('tally').top).toHaveLength(2);
  });

  it('banir viewer: sai da sala, o voto some e o ingresso não volta a valer', async () => {
    const { room, host } = await newRoom();
    const t = await viewerTicket(room, { nick: 'Chato' });
    const bad = (await room.connect(t.json.ticket))!;
    const ok = await viewer(room);
    await openQuestion(room, host);
    await room.send(bad, { t: 'vote', text: 'spam' });
    await room.send(ok, { t: 'vote', text: 'Jett' });
    await tallyTick(room);
    const who = host.last('tally').top.find((x: any) => x.key === 'spam').who[0];
    await room.send(host, { t: 'ban', vid: who.vid });
    expect(bad.closeCode).toBe(4403);
    expect(await room.connect(t.json.ticket)).toBeNull();
    await tallyTick(room);
    expect(host.last('tally').total).toBe(1);
    expect(host.state.banned).toBe(1);
  });

  it('a parcial sobrevive à hibernação (reconstruída dos attachments, sem storage)', async () => {
    const { room, host } = await newRoom();
    const vs = [await viewer(room), await viewer(room)];
    await openQuestion(room, host);
    const savesBefore = room.saves;
    await room.send(vs[0], { t: 'vote', text: 'Phoenix' });
    await room.send(vs[1], { t: 'vote', text: 'phoenix' });
    expect(room.saves).toBe(savesBefore); // voto não escreve no storage
    room.hibernate();
    await tallyTick(room);
    expect(host.last('tally').top).toEqual([expect.objectContaining({ key: 'phoenix', n: 2 })]);
  });

  it('viewer que recarrega volta com o mesmo voto', async () => {
    const { room, host } = await newRoom();
    const t = await viewerTicket(room);
    const a = (await room.connect(t.json.ticket))!;
    await openQuestion(room, host);
    await room.send(a, { t: 'vote', text: 'Viper' });
    await room.drop(a);
    const back = (await room.connect(t.json.ticket))!;
    expect(back.last('you').vote).toBe('Viper');
  });
});

describe('StreamHost: trava do time e queda do host', () => {
  it('host erra (só ele recebe o miss), tenta de novo e acerta; viewers recebem o veredito só depois do fechamento', async () => {
    const { room, host } = await newRoom();
    const a = await viewer(room);
    const b = await viewer(room);
    await openQuestion(room, host);
    const p = prompt(room);
    await room.send(a, { t: 'vote', text: p.answers[0].name });
    clock += 1000;
    await room.send(b, { t: 'vote', text: 'nada disso' });
    await room.send(host, { t: 'answer', text: 'chute errado demais', id: 5 });
    expect(host.last('reply')).toEqual({ t: 'reply', id: 5, kind: 'miss', text: 'chute errado demais' });
    expect(a.all('reply')).toEqual([]);
    // O chat vê que o time errou uma (o contador), nunca o texto errado.
    expect(a.state.round.team).toEqual({ misses: 1, usedHint: false });
    expect(a.raw.join()).not.toContain('chute errado demais');
    await room.send(host, { t: 'answer', text: p.answers[0].name, id: 6 });
    expect(host.last('reply')).toEqual({ t: 'reply', id: 6, kind: 'ok' });
    expect(a.state.phase).toBe('reveal');
    expect(a.state.round.team).toEqual(expect.objectContaining({ misses: 1, answer: expect.objectContaining({ name: p.answers[0].name }) }));
    expect(a.last('you')).toEqual({ t: 'you', round: 0, vote: p.answers[0].name, valid: true });
    expect(b.last('you')).toEqual({ t: 'you', round: 0, vote: 'nada disso', valid: false });
    // Votar depois de fechar: recusado.
    clock += 2000;
    await room.send(b, { t: 'vote', text: 'tarde' });
    expect(b.last('error').error).toMatch(/fechada/);
  });

  it('queda do host não é abandono: o round termina pelo tempo e o próximo só abre quando ele voltar', async () => {
    const { room, host, hostTicket } = await newRoom();
    const a = await viewer(room);
    await openQuestion(room, host);
    await room.drop(host);
    expect(a.state.hostOnline).toBe(false);
    clock += ROUND_MS + LATE_GRACE_MS;
    await room.runAlarm();
    expect(room.stored!.phase).toBe('reveal');
    expect(room.stored!.result).toBeNull();
    for (let i = 0; i < 20; i++) {
      clock += 60_000;
      await room.runAlarm();
    }
    expect(room.stored!.phase).toBe('reveal');
    expect(room.stored!.rounds).toHaveLength(1);
    const back = (await room.connect(hostTicket))!;
    expect(a.state.hostOnline).toBe(true);
    await openQuestion(room, back);
    expect(room.stored!.rounds).toHaveLength(2);
  });
});

describe('StreamHost: vazamento de gabarito (todas as mensagens de uma partida)', () => {
  it('viewer e overlay nunca recebem answers/answerId/suggest nem veredito antes de o round fechar', async () => {
    const { room, host } = await newRoom();
    const vs = [await viewer(room, 'Ana'), await viewer(room), await viewer(room)];
    const o = (await room.connect((await viewerTicket(room, { as: 'overlay' })).json.ticket))!;
    await room.send(host, { t: 'options', publicTally: true, showNames: true });
    for (let round = 0; round < 7; round++) {
      await openQuestion(room, host);
      const p = prompt(room);
      for (const [i, v] of vs.entries()) {
        clock += 1100;
        await room.send(v, { t: 'vote', text: i === 0 ? p.answers[0].name : 'palpite qualquer' });
      }
      await tallyTick(room);
      await room.send(host, { t: 'answer', text: 'errei de propósito' });
      await room.send(host, { t: 'hint' });
      // Tenta provocar um "Você quis dizer…?".
      const name = p.answers[0].name;
      if (name.length > 4) await room.send(host, { t: 'answer', text: name.slice(0, -2) + 'qq' });
      await tallyTick(room);
      if (round % 2) await room.send(host, { t: 'answer', text: name, confirm: true });
      else {
        clock += ROUND_MS;
        await room.runAlarm();
      }
    }
    expect(room.stored!.phase).toBe('finished');

    for (const ws of [...vs, o]) {
      const closedRounds = new Set<number>();
      for (const [i, m] of ws.sent.entries()) {
        const raw = ws.raw[i];
        expect(raw).not.toContain('suggest');
        expect(m.t).not.toBe('reply');
        if (m.t === 'state' && m.round?.closed) closedRounds.add(m.round.n);
        if (m.t === 'state' && m.round && !m.round.closed) {
          // O round aberto não tem nada do gabarito (o `history` só resume rounds já fechados).
          expect(JSON.stringify(m.round)).not.toMatch(/"answers"|"answerId"|"answer"|"points"|"stats"/);
          expect(Object.keys(m.history[m.history.length - 1] ?? {})).not.toContain('answer');
          const p = serverPromptById.get(m.round.prompt.id)!;
          for (const a of p.answers) expect(raw).not.toContain(`"${a.id}"`);
        }
        if (m.t === 'tally') expect(raw).not.toMatch(/"valid"|"answer"|"who"|"vid"/);
        // Veredito ("valia ou não") só depois do estado fechado daquele round.
        if (m.t === 'you' && 'valid' in m) expect(closedRounds.has(m.round)).toBe(true);
      }
    }
    // E o host recebeu os "miss" pela resposta direta.
    expect(host.all('reply').some((m) => m.kind === 'miss')).toBe(true);
  });
});

describe('StreamHost: gravação no D1 (fora de qualquer ranking)', () => {
  async function playWhole(room: FakeStream, host: StreamSocket) {
    const v = await viewer(room);
    for (let r = 0; r < 7; r++) {
      await openQuestion(room, host);
      clock += 1100;
      await room.send(v, { t: 'vote', text: prompt(room).answers[0].name });
      await room.send(host, { t: r === 3 ? 'pass' : 'answer', text: prompt(room).answers[0].name });
    }
  }

  it('grava só stream_sessions/stream_rounds — nada em results, live_results ou trivia_answers', async () => {
    const rec = recordingDb(db.db);
    const { room, host } = await newRoom(rec.db);
    await playWhole(room, host);
    expect(host.state.phase).toBe('finished');
    expect(host.state.summary).toEqual(expect.objectContaining({ rounds: 7, hits: 6, voters: 1, votes: 7 }));
    const session = db.raw.prepare('SELECT * FROM stream_sessions').all() as any[];
    expect(session).toHaveLength(1);
    expect(session[0]).toEqual(expect.objectContaining({ host_id: 'ph', mode: 'stream_trivia', rounds: 7, hits: 6, voters: 1, votes: 7, room_code: 'ABC234' }));
    expect(db.raw.prepare('SELECT COUNT(*) AS n FROM stream_rounds').get()).toEqual({ n: 7 });
    expect(db.raw.prepare('SELECT round, top_valid, voters, correct_voters FROM stream_rounds WHERE round = 0').get()).toEqual({ round: 0, top_valid: 1, voters: 1, correct_voters: 1 });
    for (const t of ['results', 'live_results', 'trivia_answers']) {
      expect(db.raw.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get()).toEqual({ n: 0 });
    }
    expect(rec.sql.filter((q) => /\b(results|live_results|trivia_answers)\b/i.test(q))).toEqual([]);
    expect(rec.sql.some((q) => q.includes('stream_sessions'))).toBe(true);
    // Votos individuais nunca vão para o D1.
    expect(JSON.stringify(session[0].data)).not.toMatch(/vid/);
  });

  it('tabela ausente (migration não aplicada): loga, tenta de novo algumas vezes e a sala continua de pé', async () => {
    db.raw.exec('DROP TABLE stream_rounds; DROP TABLE stream_sessions;');
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { room, host } = await newRoom();
    await playWhole(room, host);
    expect(host.state.phase).toBe('finished');
    expect(errors).toHaveBeenCalled();
    for (let i = 0; i < 10; i++) {
      clock += SAVE_RETRY_MS * (i + 1);
      await room.runAlarm();
    }
    expect(room.stored!.result!.tries).toBe(MAX_SAVE_TRIES);
    expect(room.stored!.result!.saved).toBe(false);
    // A sala segue respondendo e dá para jogar de novo.
    await room.send(host, { t: 'rematch' });
    expect(host.state.phase).toBe('lobby');
    expect(host.state.matchNo).toBe(2);
  });

  it('sem banco (dev): a partida fecha normalmente', async () => {
    const { room, host } = await newRoom(null);
    await playWhole(room, host);
    expect(room.stored!.result!.saved).toBe(true);
  });
});

describe('StreamHost: sync de viewer limitado', () => {
  it('no máximo um "sync" por segundo; abuso fecha com 4429', async () => {
    const { room } = await newRoom();
    const a = await viewer(room);
    a.clear();
    await room.send(a, { t: 'sync' });
    await room.send(a, { t: 'sync' });
    expect(a.all('state')).toHaveLength(1);
    for (let i = 0; i < 12; i++) await room.send(a, { t: 'sync' });
    expect(a.closeCode).toBe(4429);
  });
});
