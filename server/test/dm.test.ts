import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { DmHost, DM_INTERVALO_MS, DM_MAX_HISTORICO, DM_MAX_TEXTO, type DmAtt, type DmState } from '../src/dm/host';
import { createTestDb } from './d1-sqlite';

/** Chat de amigos: a sala de cada conversa e as rotas (só entre amigos, mensagens novas, amizade desfeita). */

class Sock {
  sent: any[] = [];
  open = true;
  closeCode: number | null = null;
  constructor(public att: DmAtt) {}
  send(d: string) {
    this.sent.push(JSON.parse(d));
  }
  close(code?: number) {
    this.open = false;
    this.closeCode = code ?? 1000;
  }
  last(t: string) {
    return [...this.sent].reverse().find((m) => m.t === t);
  }
}

let clock = Date.parse('2026-12-10T18:00:00Z');

function sala(avisos: { naoLida?: (para: string, de: string) => Promise<void>; lida?: (quem: string, de: string) => Promise<void> } = {}) {
  let stored: DmState | undefined;
  const socks: Sock[] = [];
  const novas: string[] = [];
  const host = new DmHost({
    load: async () => (stored ? structuredClone(stored) : undefined),
    save: async (s) => void (stored = structuredClone(s)),
    clear: async () => void (stored = undefined),
    sockets: () => socks.filter((s) => s.open).map((s) => ({ ws: s as any, att: s.att })),
    now: () => clock,
    naoLida: avisos.naoLida ?? (async (para, de) => void novas.push(`${de}>${para}`)),
    lida: avisos.lida ?? (async (quem, de) => void novas.push(`lida:${quem}<${de}`)),
  });
  return {
    host,
    novas,
    get stored() {
      return stored;
    },
    async ticket(att: Partial<DmAtt>) {
      const r = await host.handle(new Request('https://dm/ticket', { method: 'POST', body: JSON.stringify({ att }) }));
      return ((await r.json()) as { ticket?: string }).ticket ?? null;
    },
    async entra(ticket: string | null) {
      const att = await host.authorize(ticket);
      if (!att) return null;
      const s = new Sock(att);
      socks.push(s);
      await host.connected(s as any, att);
      return s;
    },
    async connect(pid: string, outro: string, extra: Partial<DmAtt> = {}) {
      return (await this.entra(await this.ticket({ pid, outro, pode: true, ...extra })))!;
    },
    say: (s: Sock, text: string) => host.message(s as any, s.att, JSON.stringify({ t: 'msg', text })),
  };
}

beforeEach(() => {
  clock = Date.parse('2026-12-10T18:00:00Z');
});

describe('sala da conversa', () => {
  it('os dois lados recebem a mensagem, cada um sabendo se é dele; nenhum id de conta sai', async () => {
    const f = sala();
    const a = await f.connect('ana', 'beto');
    const b = await f.connect('beto', 'ana');
    expect(a.last('oi')).toEqual({ t: 'oi', msgs: [], pode: true, motivo: null });
    await f.say(a, '  bora   um 1x1? ');
    expect(a.last('msg')).toEqual({ t: 'msg', m: { id: 1, eu: true, text: 'bora um 1x1?', at: clock } });
    expect(b.last('msg')).toEqual({ t: 'msg', m: { id: 1, eu: false, text: 'bora um 1x1?', at: clock } });
    // O outro estava com a conversa aberta: nada de "mensagem nova".
    expect(f.novas.filter((x) => x.includes('>'))).toEqual([]);
    // Quem entra depois recebe o histórico.
    const b2 = await f.connect('beto', 'ana');
    expect(b2.last('oi').msgs).toEqual([{ id: 1, eu: false, text: 'bora um 1x1?', at: clock }]);
  });

  it('com o outro fora da conversa, conta mensagem nova; abrir a conversa zera', async () => {
    const f = sala();
    const a = await f.connect('ana', 'beto');
    await f.say(a, 'oi');
    clock += DM_INTERVALO_MS;
    await f.say(a, 'tá aí?');
    expect(f.novas).toEqual(['lida:ana<beto', 'ana>beto', 'ana>beto']);
    await f.connect('beto', 'ana');
    expect(f.novas[f.novas.length - 1]).toBe('lida:beto<ana');
  });

  it('segura o ritmo, o tamanho e o histórico', async () => {
    const f = sala();
    const a = await f.connect('ana', 'beto');
    await f.say(a, 'um');
    await f.say(a, 'dois');
    expect(a.last('erro').text).toMatch(/uma mensagem de cada vez/);
    clock += DM_INTERVALO_MS;
    await f.say(a, 'x'.repeat(DM_MAX_TEXTO + 1));
    expect(a.last('erro').text).toMatch(/no máximo/);
    for (let i = 0; i < DM_MAX_HISTORICO + 5; i++) {
      clock += 5_000;
      await f.say(a, `m${i}`);
    }
    expect(f.stored!.hist.length).toBe(DM_MAX_HISTORICO);
  });

  it('quem foi silenciado só lê', async () => {
    const f = sala();
    const a = await f.connect('ana', 'beto', { pode: false, motivo: 'Você foi silenciado no chat.' });
    expect(a.last('oi')).toMatchObject({ pode: false, motivo: 'Você foi silenciado no chat.' });
    await f.say(a, 'oi');
    expect(a.last('erro').text).toBe('Você foi silenciado no chat.');
    expect(f.stored!.hist).toEqual([]);
  });

  it('ingresso vencido, adulterado ou de outra sala não entra', async () => {
    const f = sala();
    const t = (await f.ticket({ pid: 'ana', outro: 'beto', pode: true }))!;
    expect(await f.host.authorize(t.replace(/.$/, (c) => (c === 'a' ? 'b' : 'a')))).toBeNull();
    expect(await sala().host.authorize(t)).toBeNull();
    expect(await f.ticket({ pid: 'ana', outro: 'ana', pode: true })).toBeNull();
    clock += 61_000;
    expect(await f.host.authorize(t)).toBeNull();
  });

  it('amizade desfeita: a conversa some e quem estava nela cai', async () => {
    const f = sala();
    const a = await f.connect('ana', 'beto');
    await f.say(a, 'oi');
    const t = await f.ticket({ pid: 'beto', outro: 'ana', pode: true });
    const r = await f.host.handle(new Request('https://dm/fim', { method: 'POST', body: '{}' }));
    expect(await r.json()).toEqual({ ok: true });
    expect(a.closeCode).toBe(4410);
    expect(f.stored).toBeUndefined();
    // O ingresso tirado antes não vale mais.
    expect(await f.host.authorize(t)).toBeNull();
  });
});

describe('rotas do chat de amigos', () => {
  let db: ReturnType<typeof createTestDb>;
  let env: any;
  let salas: Map<string, ReturnType<typeof sala>>;
  let ipSeq = 0;
  const app = createApp({ now: () => new Date(clock) });

  beforeEach(() => {
    db = createTestDb();
    salas = new Map();
    const daSala = (nome: string) => {
      if (!salas.has(nome))
        salas.set(
          nome,
          sala({
            naoLida: async (para, de) => void db.raw.prepare('INSERT INTO dm_unread (player_id, from_id, count, at) VALUES (?, ?, 1, 1) ON CONFLICT (player_id, from_id) DO UPDATE SET count = count + 1').run(para, de),
            lida: async (quem, de) => void db.raw.prepare('DELETE FROM dm_unread WHERE player_id = ? AND from_id = ?').run(quem, de),
          }),
        );
      return salas.get(nome)!;
    };
    const ns = {
      idFromName: (n: string) => ({ toString: () => n }),
      get: (id: { toString(): string }) => ({ fetch: (url: string, init?: RequestInit) => daSala(id.toString()).host.handle(new Request(url, init)) }),
    };
    env = { DB: db.db, EXTRA_ORIGINS: '', SITE_URL: 'https://triviavlr.com.br', DMS: ns };
  });

  async function call(method: string, path: string, opts: { token?: string; body?: unknown } = {}) {
    const headers: Record<string, string> = { 'CF-Connecting-IP': `10.8.${Math.floor(++ipSeq / 250)}.${ipSeq % 250}` };
    if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
    if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
    const res = await app.request(`https://api.test${path}`, { method, headers, body: opts.body === undefined ? undefined : JSON.stringify(opts.body) }, env);
    return { status: res.status, json: (await res.json().catch(() => null)) as any };
  }
  async function novo(nickname: string) {
    const r = await call('POST', '/api/players', { body: { nickname } });
    expect(r.status).toBe(201);
    return r.json as { playerId: string; token: string; nickname: string };
  }
  async function amigos(a: { token: string; nickname: string }, b: { token: string; nickname: string }) {
    await call('POST', '/api/friends', { token: a.token, body: { nickname: b.nickname } });
    expect((await call('POST', '/api/friends/accept', { token: b.token, body: { nickname: a.nickname } })).status).toBe(200);
  }
  async function entra(eu: { token: string }, com: string) {
    const r = await call('POST', '/api/friends/chat/ticket', { token: eu.token, body: { nickname: com } });
    expect(r.status).toBe(200);
    return (await salas.get(r.json.room)!.entra(r.json.ticket))!;
  }

  it('só amigos aceitos conversam', async () => {
    const a = await novo('Ana Clara');
    const b = await novo('Beto Vlr');
    expect((await call('POST', '/api/friends/chat/ticket', { body: { nickname: 'Beto Vlr' } })).status).toBe(401);
    expect((await call('POST', '/api/friends/chat/ticket', { token: a.token, body: { nickname: 'Ninguem' } })).status).toBe(404);
    expect((await call('POST', '/api/friends/chat/ticket', { token: a.token, body: { nickname: 'Ana Clara' } })).status).toBe(404);
    expect((await call('POST', '/api/friends/chat/ticket', { token: a.token, body: { nickname: 'Beto Vlr' } })).status).toBe(403);
    // Pedido ainda pendente não abre conversa.
    await call('POST', '/api/friends', { token: a.token, body: { nickname: 'Beto Vlr' } });
    expect((await call('POST', '/api/friends/chat/ticket', { token: a.token, body: { nickname: 'Beto Vlr' } })).status).toBe(403);
    await call('POST', '/api/friends/accept', { token: b.token, body: { nickname: 'Ana Clara' } });
    const ra = await call('POST', '/api/friends/chat/ticket', { token: a.token, body: { nickname: 'Beto Vlr' } });
    const rb = await call('POST', '/api/friends/chat/ticket', { token: b.token, body: { nickname: 'Ana Clara' } });
    // A mesma sala para os dois.
    expect(ra.json.room).toBe(rb.json.room);
    expect(salas.size).toBe(1);
  });

  it('mensagem com o amigo fora da conversa aparece como nova na lista dele, e some quando ele abre', async () => {
    const a = await novo('Ana Clara');
    const b = await novo('Beto Vlr');
    await amigos(a, b);
    const sa = await entra(a, 'Beto Vlr');
    const f = [...salas.values()][0];
    await f.say(sa, 'oi');
    clock += DM_INTERVALO_MS;
    await f.say(sa, 'bora jogar');
    expect((await call('GET', '/api/friends', { token: b.token })).json.friends[0]).toMatchObject({ nickname: 'Ana Clara', unread: 2 });
    expect((await call('GET', '/api/friends', { token: a.token })).json.friends[0].unread).toBeUndefined();
    const sb = await entra(b, 'Ana Clara');
    expect(sb.last('oi').msgs.map((m: any) => [m.eu, m.text])).toEqual([[false, 'oi'], [false, 'bora jogar']]);
    expect((await call('GET', '/api/friends', { token: b.token })).json.friends[0].unread).toBeUndefined();
  });

  it('silêncio antigo do chat não vale mais: os dois escrevem na conversa', async () => {
    const a = await novo('Ana Clara');
    const b = await novo('Beto Vlr');
    await amigos(a, b);
    db.raw.prepare('INSERT INTO chat_mutes (player_id, until, created_at) VALUES (?, ?, 1)').run(a.playerId, clock + 1000);
    expect((await entra(a, 'Beto Vlr')).att).toMatchObject({ pode: true });
    expect((await entra(b, 'Ana Clara')).att).toMatchObject({ pode: true });
  });

  it('desfazer a amizade apaga a conversa e os avisos de mensagem nova', async () => {
    const a = await novo('Ana Clara');
    const b = await novo('Beto Vlr');
    await amigos(a, b);
    const sa = await entra(a, 'Beto Vlr');
    const f = [...salas.values()][0];
    await f.say(sa, 'oi');
    expect(db.raw.prepare('SELECT COUNT(*) AS n FROM dm_unread').get()).toEqual({ n: 1 });
    await call('POST', '/api/friends/remove', { token: b.token, body: { nickname: 'Ana Clara' } });
    expect(sa.closeCode).toBe(4410);
    expect(f.stored).toBeUndefined();
    expect(db.raw.prepare('SELECT COUNT(*) AS n FROM dm_unread').get()).toEqual({ n: 0 });
    expect((await call('POST', '/api/friends/chat/ticket', { token: a.token, body: { nickname: 'Beto Vlr' } })).status).toBe(403);
  });

  it('sem as salas configuradas responde indisponível', async () => {
    const a = await novo('Ana Clara');
    delete env.DMS;
    expect((await call('POST', '/api/friends/chat/ticket', { token: a.token, body: { nickname: 'Beto Vlr' } })).status).toBe(503);
  });
});
