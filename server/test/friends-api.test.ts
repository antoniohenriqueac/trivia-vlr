import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app';
import { MAX_AMIGOS } from '../src/ranked/friends';
import { createTestDb } from './d1-sqlite';

/** Amigos do competitivo: pedir pelo apelido, aceitar, recusar, desfazer e a lista ordenada. */

let clock = Date.parse('2026-12-02T18:00:00Z');
let db: ReturnType<typeof createTestDb>;
let env: any;
let ipSeq = 0;
const app = createApp({ now: () => new Date(clock) });

beforeEach(() => {
  clock = Date.parse('2026-12-02T18:00:00Z');
  db = createTestDb();
  env = { DB: db.db, EXTRA_ORIGINS: '', SITE_URL: 'https://triviavlr.com.br' };
});

async function call(method: string, path: string, opts: { token?: string; body?: unknown } = {}) {
  const headers: Record<string, string> = { 'CF-Connecting-IP': `10.3.0.${++ipSeq % 250}` };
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
const naLiga = (id: string, league: number, division: number, rating: number) =>
  db.raw.prepare('INSERT INTO ranked_players (player_id, rating, games, wins, league, division, placed_at, updated_at) VALUES (?, ?, 10, 6, ?, ?, 1, 1)').run(id, rating, league, division);
const nomes = (l: { nickname: string }[]) => l.map((x) => x.nickname);
const off = { online: false, state: null, lastSeen: null };

describe('amigos', () => {
  it('pedir, ver o pedido dos dois lados, aceitar e desfazer', async () => {
    const a = await novo('Ana Clara');
    const b = await novo('Beto Vlr');
    expect((await call('GET', '/api/friends')).status).toBe(401);
    expect((await call('POST', '/api/friends', { body: { nickname: 'Beto Vlr' } })).status).toBe(401);
    // O apelido vale sem caixa, acento ou pontuação.
    expect((await call('POST', '/api/friends', { token: a.token, body: { nickname: 'beto vlr!' } })).json).toEqual({ nickname: 'Beto Vlr', status: 'pending' });
    // Pedir de novo não muda nada.
    expect((await call('POST', '/api/friends', { token: a.token, body: { nickname: 'Beto Vlr' } })).json.status).toBe('pending');
    const la = (await call('GET', '/api/friends', { token: a.token })).json;
    const lb = (await call('GET', '/api/friends', { token: b.token })).json;
    expect([nomes(la.friends), nomes(la.incoming), nomes(la.outgoing)]).toEqual([[], [], ['Beto Vlr']]);
    expect([nomes(lb.friends), nomes(lb.incoming), nomes(lb.outgoing)]).toEqual([[], ['Ana Clara'], []]);
    // Quem pediu não aceita o próprio pedido.
    expect((await call('POST', '/api/friends/accept', { token: a.token, body: { nickname: 'Beto Vlr' } })).status).toBe(404);
    expect((await call('POST', '/api/friends/accept', { token: b.token, body: { nickname: 'Ana Clara' } })).json).toEqual({ nickname: 'Ana Clara', status: 'accepted' });
    expect(nomes((await call('GET', '/api/friends', { token: a.token })).json.friends)).toEqual(['Beto Vlr']);
    expect(nomes((await call('GET', '/api/friends', { token: b.token })).json.friends)).toEqual(['Ana Clara']);
    expect((await call('POST', '/api/friends', { token: b.token, body: { nickname: 'Ana Clara' } })).json.status).toBe('accepted');
    // Desfazer vale para os dois.
    expect((await call('POST', '/api/friends/remove', { token: b.token, body: { nickname: 'Ana Clara' } })).json).toEqual({ ok: true });
    expect((await call('GET', '/api/friends', { token: a.token })).json).toMatchObject({ friends: [], incoming: [], outgoing: [] });
  });

  it('pedidos cruzados viram amizade; recusar apaga o pedido', async () => {
    const a = await novo('Ana Clara');
    const b = await novo('Beto Vlr');
    const c = await novo('Caio Vlr');
    await call('POST', '/api/friends', { token: a.token, body: { nickname: 'Beto Vlr' } });
    expect((await call('POST', '/api/friends', { token: b.token, body: { nickname: 'Ana Clara' } })).json.status).toBe('accepted');
    await call('POST', '/api/friends', { token: c.token, body: { nickname: 'Ana Clara' } });
    await call('POST', '/api/friends/remove', { token: a.token, body: { nickname: 'Caio Vlr' } });
    expect((await call('GET', '/api/friends', { token: c.token })).json.outgoing).toEqual([]);
    expect((await call('POST', '/api/friends/accept', { token: a.token, body: { nickname: 'Caio Vlr' } })).status).toBe(404);
  });

  it('apelido que não existe, você mesmo e corpo inválido são recusados', async () => {
    const a = await novo('Ana Clara');
    expect((await call('POST', '/api/friends', { token: a.token, body: { nickname: 'Ninguem' } })).status).toBe(404);
    expect((await call('POST', '/api/friends', { token: a.token, body: {} })).status).toBe(404);
    expect((await call('POST', '/api/friends', { token: a.token, body: { nickname: 'ana clara' } })).status).toBe(400);
    expect((await call('POST', '/api/friends/remove', { token: a.token, body: { nickname: 'Ninguem' } })).json).toEqual({ ok: true });
  });

  it('a lista vem por liga e divisão, depois pontos da semana; o rating só de quem já o tem visível', async () => {
    const eu = await novo('Eu Mesmo');
    const amigos = [await novo('Prata Tres'), await novo('Ouro Um'), await novo('Sem Liga'), await novo('Ouro Dois')];
    naLiga(amigos[0].playerId, 2, 3, 1010);
    naLiga(amigos[1].playerId, 3, 1, 1100);
    naLiga(amigos[3].playerId, 3, 2, 1150);
    for (const x of amigos) {
      await call('POST', '/api/friends', { token: eu.token, body: { nickname: x.nickname } });
      await call('POST', '/api/friends/accept', { token: x.token, body: { nickname: 'Eu Mesmo' } });
    }
    const g = db.raw.prepare("INSERT INTO ranked_groups (week, league, size) VALUES ('2026-11-30', 3, 1)").run();
    db.raw.prepare("INSERT INTO ranked_entries (week, player_id, group_id, league, points, games, wins) VALUES ('2026-11-30', ?, ?, 3, 75, 3, 3)").run(amigos[1].playerId, g.lastInsertRowid);
    const l = (await call('GET', '/api/friends', { token: eu.token })).json;
    expect(l.max).toBe(MAX_AMIGOS);
    expect(l.friends).toEqual([
      { nickname: 'Ouro Dois', avatar: null, league: 3, division: 2, rating: 1150, games: 10, wins: 6, weekPoints: 0, ...off },
      { nickname: 'Ouro Um', avatar: null, league: 3, division: 1, rating: 1100, games: 10, wins: 6, weekPoints: 75, ...off },
      { nickname: 'Prata Tres', avatar: null, league: 2, division: 3, rating: null, games: 10, wins: 6, weekPoints: 0, ...off },
      { nickname: 'Sem Liga', avatar: null, league: null, division: null, rating: null, games: 0, wins: 0, weekPoints: 0, ...off },
    ]);
  });

  it('presença: o amigo aparece online enquanto bate, com o que está fazendo; depois, visto por último', async () => {
    const a = await novo('Ana Clara');
    const b = await novo('Beto Vlr');
    const c = await novo('Caio Vlr');
    await call('POST', '/api/friends', { token: a.token, body: { nickname: 'Beto Vlr' } });
    await call('POST', '/api/friends/accept', { token: b.token, body: { nickname: 'Ana Clara' } });
    await call('POST', '/api/friends', { token: c.token, body: { nickname: 'Ana Clara' } });
    expect((await call('POST', '/api/presence', { body: { state: 'online' } })).status).toBe(401);
    // A batida diz de quanto em quanto tempo bater e quantos pedidos esperam resposta.
    expect((await call('POST', '/api/presence', { token: a.token, body: { state: 'online' } })).json).toEqual({ everyMs: 60000, requests: 1 });
    const amigo = async (token: string) => (await call('GET', '/api/friends', { token })).json.friends[0];
    expect(await amigo(a.token)).toMatchObject(off);
    const visto = clock;
    await call('POST', '/api/presence', { token: b.token, body: { state: 'fila' } });
    expect(await amigo(a.token)).toMatchObject({ nickname: 'Beto Vlr', online: true, state: 'fila', lastSeen: null });
    // Estado desconhecido vira "online".
    await call('POST', '/api/presence', { token: b.token, body: { state: 'hackeando' } });
    expect(await amigo(a.token)).toMatchObject({ online: true, state: 'online' });
    clock += 149_000;
    expect((await amigo(a.token)).online).toBe(true);
    clock += 2000;
    expect(await amigo(a.token)).toMatchObject({ online: false, state: null, lastSeen: visto });
    // Sair do ar na hora (fechou o site).
    await call('POST', '/api/presence', { token: b.token, body: { state: 'partida' } });
    expect((await amigo(a.token)).state).toBe('partida');
    await call('POST', '/api/presence', { token: b.token, body: { state: 'off' } });
    expect(await amigo(a.token)).toMatchObject({ online: false, lastSeen: null });
    // Quem só pediu amizade (ainda não aceita) não vê a presença.
    await call('POST', '/api/presence', { token: a.token, body: { state: 'online' } });
    const lc = (await call('GET', '/api/friends', { token: c.token })).json;
    expect(lc.outgoing[0]).not.toHaveProperty('online');
  });

  it('convite para o 1x1: só entre amigos, aparece para quem recebe, vence em 3 minutos e some ao dispensar', async () => {
    const a = await novo('Ana Clara');
    const b = await novo('Beto Vlr');
    const convite = { nickname: 'Beto Vlr', code: 'ABCDEF', mode: 'duelo' };
    expect((await call('POST', '/api/friends/invite', { body: convite })).status).toBe(401);
    expect((await call('POST', '/api/friends/invite', { token: a.token, body: convite })).status).toBe(404); // ainda não são amigos
    await call('POST', '/api/friends', { token: a.token, body: { nickname: 'Beto Vlr' } });
    expect((await call('POST', '/api/friends/invite', { token: a.token, body: convite })).status).toBe(404); // pedido pendente não basta
    await call('POST', '/api/friends/accept', { token: b.token, body: { nickname: 'Ana Clara' } });
    for (const ruim of [{ ...convite, code: 'abc' }, { ...convite, mode: 'xadrez' }, { nickname: 'Beto Vlr' }])
      expect((await call('POST', '/api/friends/invite', { token: a.token, body: ruim })).status).toBe(400);
    expect((await call('POST', '/api/friends/invite', { token: a.token, body: convite })).json).toEqual({ ok: true, nickname: 'Beto Vlr' });
    const recebidos = async () => (await call('GET', '/api/friends', { token: b.token })).json.invites;
    expect(await recebidos()).toEqual([{ nickname: 'Ana Clara', avatar: null, code: 'ABCDEF', mode: 'duelo', at: clock, expiresAt: clock + 180_000 }]);
    expect((await call('GET', '/api/friends', { token: a.token })).json.invites).toEqual([]);
    // Convidar de novo troca o convite (não empilha).
    await call('POST', '/api/friends/invite', { token: a.token, body: { ...convite, code: 'GHJKMN', mode: 'trivia' } });
    expect((await recebidos()).map((i: any) => [i.code, i.mode])).toEqual([['GHJKMN', 'trivia']]);
    await call('POST', '/api/friends/invite/dismiss', { token: b.token, body: { nickname: 'Ana Clara' } });
    expect(await recebidos()).toEqual([]);
    await call('POST', '/api/friends/invite', { token: a.token, body: convite });
    clock += 181_000;
    expect(await recebidos()).toEqual([]);
  });

  it('há um limite de amizades por jogador', async () => {
    const a = await novo('Ana Clara');
    await novo('Beto Vlr');
    const ins = db.raw.prepare("INSERT INTO friendships (player_lo, player_hi, requested_by, status, created_at) VALUES (?, ?, ?, 'accepted', 1)");
    for (let i = 0; i < MAX_AMIGOS; i++) {
      const id = `zz-${String(i).padStart(3, '0')}`;
      db.raw.prepare('INSERT INTO players (id, nickname, nickname_key, token_hash, created_at) VALUES (?, ?, ?, ?, 1)').run(id, `Bot ${i}`, `bot${i}`, `h${i}`);
      const [lo, hi] = a.playerId < id ? [a.playerId, id] : [id, a.playerId];
      ins.run(lo, hi, id);
    }
    expect((await call('POST', '/api/friends', { token: a.token, body: { nickname: 'Beto Vlr' } })).status).toBe(409);
  });
});

describe('não receber pedidos de amizade', () => {
  it('quem desligou não recebe pedido novo, mas ainda pode pedir e ser aceito', async () => {
    const s = await novo('Streamer');
    const f = await novo('Fa Numero1');
    const g = await novo('Outro Fa');
    expect((await call('POST', '/api/friends/settings', { body: { acceptRequests: false } })).status).toBe(401);
    expect((await call('POST', '/api/friends/settings', { token: s.token, body: { acceptRequests: 'nao' } })).status).toBe(400);
    expect((await call('GET', '/api/friends', { token: s.token })).json.acceptRequests).toBe(true);
    // Um pedido chega antes de desligar; desligar com `clear` também o recusa.
    await call('POST', '/api/friends', { token: g.token, body: { nickname: 'Streamer' } });
    expect((await call('POST', '/api/friends/settings', { token: s.token, body: { acceptRequests: false, clear: true } })).json).toEqual({ ok: true, acceptRequests: false });
    const ls = (await call('GET', '/api/friends', { token: s.token })).json;
    expect([ls.acceptRequests, nomes(ls.incoming)]).toEqual([false, []]);
    const r = await call('POST', '/api/friends', { token: f.token, body: { nickname: 'Streamer' } });
    expect([r.status, r.json.error]).toEqual([409, 'Streamer não está recebendo pedidos de amizade']);
    // O streamer pede; o fã aceita pedindo de volta.
    expect((await call('POST', '/api/friends', { token: s.token, body: { nickname: 'Fa Numero1' } })).json.status).toBe('pending');
    expect((await call('POST', '/api/friends', { token: f.token, body: { nickname: 'Streamer' } })).json.status).toBe('accepted');
    // Ligar de novo volta a receber.
    await call('POST', '/api/friends/settings', { token: s.token, body: { acceptRequests: true } });
    expect((await call('POST', '/api/friends', { token: g.token, body: { nickname: 'Streamer' } })).json.status).toBe('pending');
  });
  it('link de convite: código estável, quem abre vira amigo na hora, mesmo com os pedidos desligados', async () => {
    const a = await novo('Ana Clara');
    const b = await novo('Beto Vlr');
    expect((await call('GET', '/api/friends/link')).status).toBe(401);
    const { code } = (await call('GET', '/api/friends/link', { token: a.token })).json;
    expect(code).toMatch(/^[a-z0-9]{10}$/);
    expect((await call('GET', '/api/friends/link', { token: a.token })).json.code).toBe(code);
    expect((await call('GET', '/api/friends/link', { token: b.token })).json.code).not.toBe(code);
    // Público: mostra quem convidou.
    expect((await call('GET', `/api/friends/link/${code}`)).json).toEqual({ nickname: 'Ana Clara', avatar: null });
    expect((await call('GET', '/api/friends/link/naoexiste1')).status).toBe(404);
    expect((await call('POST', `/api/friends/link/${code}`)).status).toBe(401);
    expect((await call('POST', '/api/friends/link/naoexiste1', { token: b.token })).status).toBe(404);
    expect((await call('POST', `/api/friends/link/${code}`, { token: a.token })).status).toBe(400);
    await call('POST', '/api/friends/settings', { token: a.token, body: { acceptRequests: false } });
    expect((await call('POST', `/api/friends/link/${code}`, { token: b.token })).json).toEqual({ nickname: 'Ana Clara', status: 'accepted' });
    expect((await call('POST', `/api/friends/link/${code}`, { token: b.token })).status).toBe(200);
    expect(nomes((await call('GET', '/api/friends', { token: a.token })).json.friends)).toEqual(['Beto Vlr']);
    expect(nomes((await call('GET', '/api/friends', { token: b.token })).json.friends)).toEqual(['Ana Clara']);
    // Um pedido pendente (de qualquer lado) vira amizade pelo link.
    const c = await novo('Caio Vlr');
    await call('POST', '/api/friends/settings', { token: a.token, body: { acceptRequests: true } });
    await call('POST', '/api/friends', { token: c.token, body: { nickname: 'Ana Clara' } });
    await call('POST', `/api/friends/link/${code}`, { token: c.token });
    expect(nomes((await call('GET', '/api/friends', { token: c.token })).json.friends)).toEqual(['Ana Clara']);
  });

  it('link de convite respeita o limite de amigos', async () => {
    const a = await novo('Ana Clara');
    const b = await novo('Beto Vlr');
    const { code } = (await call('GET', '/api/friends/link', { token: a.token })).json;
    const ins = db.raw.prepare("INSERT INTO friendships (player_lo, player_hi, requested_by, status, created_at) VALUES (?, ?, ?, 'accepted', 1)");
    for (let i = 0; i < MAX_AMIGOS; i++) {
      const id = `zz-${String(i).padStart(3, '0')}`;
      db.raw.prepare('INSERT INTO players (id, nickname, nickname_key, token_hash, created_at) VALUES (?, ?, ?, ?, 1)').run(id, `Bot ${i}`, `bot${i}`, `h${i}`);
      const [lo, hi] = a.playerId < id ? [a.playerId, id] : [id, a.playerId];
      ins.run(lo, hi, id);
    }
    expect((await call('POST', `/api/friends/link/${code}`, { token: b.token })).status).toBe(409);
  });

  it('online agora: só o dono vê; conta por estado quem bateu há pouco', async () => {
    const dono = await novo('OpalaTV');
    const a = await novo('Ana Clara');
    const b = await novo('Beto Vlr');
    const c = await novo('Caio Vlr');
    const d = await novo('Duda Vlr');
    expect((await call('GET', '/api/stats/online')).status).toBe(401);
    expect((await call('GET', '/api/stats/online', { token: a.token })).status).toBe(403);
    await call('POST', '/api/presence', { token: a.token, body: { state: 'online' } });
    await call('POST', '/api/presence', { token: b.token, body: { state: 'partida' } });
    await call('POST', '/api/presence', { token: c.token, body: { state: 'fila' } });
    await call('POST', '/api/presence', { token: dono.token, body: { state: 'online' } });
    // Partida do competitivo conta à parte; "ranked" fora de partida não vale.
    await call('POST', '/api/presence', { token: d.token, body: { state: 'partida', ranked: true } });
    expect((await call('GET', '/api/stats/online', { token: dono.token })).json).toEqual({ total: 5, online: 2, fila: 1, partida: 1, competitivo: 1 });
    await call('POST', '/api/presence', { token: d.token, body: { state: 'online', ranked: true } });
    expect((await call('GET', '/api/stats/online', { token: dono.token })).json).toMatchObject({ online: 3, competitivo: 0 });
    await call('POST', '/api/presence', { token: d.token, body: { state: 'off' } });
    await call('POST', '/api/presence', { token: c.token, body: { state: 'off' } });
    clock += 100_000;
    await call('POST', '/api/presence', { token: b.token, body: { state: 'partida' } });
    clock += 60_000;
    expect((await call('GET', '/api/stats/online', { token: dono.token })).json).toEqual({ total: 1, online: 0, fila: 0, partida: 1, competitivo: 0 });
  });
});

describe('avisos em tempo real', () => {
  /** Namespace de mentira: guarda para quem (nome) e o que cada objeto recebeu. */
  function avisosFalsos(o: { falha?: boolean } = {}) {
    const chamadas: { nome: string; url: string; body: unknown }[] = [];
    const hex = (n: string) => Buffer.from(n.padEnd(32, '0').slice(0, 32)).toString('hex');
    const ns = {
      idFromName: (nome: string) => ({ nome, toString: () => hex(nome) }),
      get: (id: { nome: string }) => ({
        fetch: async (url: string, init?: { body?: string }) => {
          if (o.falha) throw new Error('fora do ar');
          chamadas.push({ nome: id.nome, url, body: init?.body ? JSON.parse(init.body) : null });
          return url.endsWith('/ticket') ? Response.json({ ticket: 'ingresso-de-teste' }) : Response.json({ enviados: 1 });
        },
      }),
    };
    return { ns, chamadas, hex };
  }
  async function amigos() {
    const a = await novo('Ana Clara');
    const b = await novo('Beto Vlr');
    await call('POST', '/api/friends', { token: a.token, body: { nickname: 'Beto Vlr' } });
    await call('POST', '/api/friends/accept', { token: b.token, body: { nickname: 'Ana Clara' } });
    return { a, b };
  }
  const convite = { nickname: 'Beto Vlr', code: 'ABCDEF', mode: 'duelo' };

  it('convite de partida avisa na hora as abas de quem foi convidado', async () => {
    const { a, b } = await amigos();
    const f = avisosFalsos();
    env.AVISOS = f.ns;
    expect((await call('POST', '/api/friends/invite', { token: a.token, body: convite })).status).toBe(200);
    expect(f.chamadas).toEqual([{ nome: b.playerId, url: 'https://avisos/push', body: { t: 'convite' } }]);
  });

  it('com os avisos fora do ar, o convite continua valendo (aparece na lista)', async () => {
    const { a, b } = await amigos();
    env.AVISOS = avisosFalsos({ falha: true }).ns;
    expect((await call('POST', '/api/friends/invite', { token: a.token, body: convite })).status).toBe(200);
    expect((await call('GET', '/api/friends', { token: b.token })).json.invites).toHaveLength(1);
  });

  it('ingresso só com conta, para o objeto da própria conta', async () => {
    const { a } = await amigos();
    expect((await call('POST', '/api/me/avisos/ticket', { token: a.token })).status).toBe(503); // sem o objeto configurado
    const f = avisosFalsos();
    env.AVISOS = f.ns;
    expect((await call('POST', '/api/me/avisos/ticket')).status).toBe(401);
    const r = await call('POST', '/api/me/avisos/ticket', { token: a.token });
    expect(r.json).toEqual({ ticket: 'ingresso-de-teste', room: f.hex(a.playerId) });
    expect(f.chamadas).toEqual([{ nome: a.playerId, url: 'https://avisos/ticket', body: { pid: a.playerId } }]);
  });

  it('pedido, aceite e remoção de amizade avisam o outro lado na hora', async () => {
    const a = await novo('Ana Clara');
    const b = await novo('Beto Vlr');
    const f = avisosFalsos();
    env.AVISOS = f.ns;
    await call('POST', '/api/friends', { token: a.token, body: { nickname: 'Beto Vlr' } });
    await call('POST', '/api/friends/accept', { token: b.token, body: { nickname: 'Ana Clara' } });
    await call('POST', '/api/friends/remove', { token: b.token, body: { nickname: 'Ana Clara' } });
    expect(f.chamadas.map((x) => [x.nome, x.body])).toEqual([
      [b.playerId, { t: 'amigos' }],
      [a.playerId, { t: 'amigos' }],
      [a.playerId, { t: 'amigos' }],
    ]);
  });

  it('amigo que entra, troca de estado ou sai do ar avisa só os amigos no ar, e só quando muda', async () => {
    const { a, b } = await amigos();
    const f = avisosFalsos();
    env.AVISOS = f.ns;
    // Beto entra no ar: Ana ainda não está, ninguém para avisar.
    await call('POST', '/api/presence', { token: b.token, body: { state: 'online' } });
    expect(f.chamadas).toEqual([]);
    // Ana entra: Beto está no ar e fica sabendo.
    await call('POST', '/api/presence', { token: a.token, body: { state: 'online' } });
    expect(f.chamadas.map((x) => [x.nome, x.body])).toEqual([[b.playerId, { t: 'amigos' }]]);
    // Batida igual não avisa de novo.
    await call('POST', '/api/presence', { token: a.token, body: { state: 'online' } });
    expect(f.chamadas).toHaveLength(1);
    // Entrou na fila e depois saiu do ar: avisa as duas vezes.
    await call('POST', '/api/presence', { token: a.token, body: { state: 'fila' } });
    await call('POST', '/api/presence', { token: a.token, body: { state: 'off' } });
    expect(f.chamadas).toHaveLength(3);
    // Já fora do ar, sair de novo não avisa.
    await call('POST', '/api/presence', { token: a.token, body: { state: 'off' } });
    expect(f.chamadas).toHaveLength(3);
  });

  it('fechou o navegador sem avisar: quando a última conexão cai e nada volta, sai do ar e os amigos ficam sabendo', async () => {
    const { a, b } = await amigos();
    const f = avisosFalsos();
    env.AVISOS = f.ns;
    await call('POST', '/api/presence', { token: a.token, body: { state: 'online' } });
    await call('POST', '/api/presence', { token: b.token, body: { state: 'online' } });
    f.chamadas.length = 0;
    // O objeto de avisos da Ana, com um armazenamento e abas de mentira.
    (globalThis as { WebSocketRequestResponsePair?: unknown }).WebSocketRequestResponsePair ??= class {};
    const guardado = new Map<string, unknown>([['pid', a.playerId]]);
    let alarme: number | null = null;
    const abas: { readyState: number; close(): void }[] = [];
    const ctx = {
      setWebSocketAutoResponse() {},
      getWebSockets: () => abas,
      storage: {
        get: async (k: string) => guardado.get(k),
        put: async (k: string, v: unknown) => void guardado.set(k, v),
        setAlarm: async (t: number) => void (alarme = t),
        deleteAlarm: async () => void (alarme = null),
      },
    };
    const { Avisos } = await import('../src/avisos/room');
    const o = new Avisos(ctx as never, { DB: env.DB as never, AVISOS: f.ns as never });
    const aba = { readyState: 3, close() {} };
    abas.push(aba);
    await o.webSocketClose(aba as never);
    expect(alarme).not.toBeNull();
    // Bateu a presença depois da queda (outra aba sem avisos): continua no ar.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(clock + 16_000);
    guardado.set('caiu', 0);
    await o.alarm();
    expect((await call('GET', '/api/friends', { token: b.token })).json.friends[0].online).toBe(true);
    // Nada voltou: sai do ar e o Beto é avisado.
    guardado.set('caiu', clock + 1000);
    vi.setSystemTime(clock + 16_000);
    await o.alarm();
    vi.useRealTimers();
    expect((await call('GET', '/api/friends', { token: b.token })).json.friends[0].online).toBe(false);
    expect(f.chamadas.map((x) => [x.nome, x.body])).toEqual([[b.playerId, { t: 'amigos' }]]);
  });
});
