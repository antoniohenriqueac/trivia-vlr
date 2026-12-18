import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { serverCategories, serverPromptById } from '../src/catalog';
import { MIN_VOTOS, aplicarNoCatalogo, estimativaDoCatalogo, raridadePorVotos } from '../src/core/votos';
import { createTestDb } from './d1-sqlite';

/** Painel da Trivia: o dono vota nas respostas e, com votos suficientes, a divisão vira a raridade da pergunta. */

describe('votos do dono na Trivia', () => {
  let db: ReturnType<typeof createTestDb>;
  let env: any;
  let ipSeq = 0;
  const clock = Date.parse('2026-12-10T18:00:00Z');
  const app = createApp({ now: () => new Date(clock) });
  const cat = serverCategories[0];
  const q = cat.prompts[0];
  const [a, b] = q.answers;

  beforeEach(() => {
    db = createTestDb();
    env = { DB: db.db, EXTRA_ORIGINS: '', SITE_URL: 'https://triviavlr.com.br' };
  });
  // O catálogo em memória é do arquivo de teste inteiro: volta à estimativa original.
  afterEach(() => aplicarNoCatalogo(new Map()));

  async function call(method: string, path: string, opts: { token?: string; body?: unknown } = {}) {
    const headers: Record<string, string> = { 'CF-Connecting-IP': `10.9.${Math.floor(++ipSeq / 250)}.${ipSeq % 250}` };
    if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
    if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
    const res = await app.request(`https://api.test${path}`, { method, headers, body: opts.body === undefined ? undefined : JSON.stringify(opts.body) }, env);
    return { status: res.status, json: (await res.json().catch(() => null)) as any };
  }
  const novo = async (nickname: string) => (await call('POST', '/api/players', { body: { nickname } })).json as { token: string };
  const rar = (id: string) => serverPromptById.get(q.id)!.answers.find((x) => x.id === id)!.rarity;

  it('a divisão dos votos só vale com o mínimo, e ninguém fica com 0%', () => {
    const ids = ['x', 'y', 'z'];
    expect(raridadePorVotos(ids, { x: MIN_VOTOS - 1 })).toBeNull();
    const r = raridadePorVotos(ids, { x: 15, y: 5 })!;
    expect(r.x).toBeGreaterThan(r.y);
    expect(r.y).toBeGreaterThan(r.z);
    expect(r.z).toBeGreaterThan(0);
    expect(Math.round(r.x + r.y + r.z)).toBe(100);
  });

  it('só o dono vê e vota; com votos suficientes a raridade da pergunta muda, e zerar devolve a do catálogo', async () => {
    const dono = await novo('OpalaTV');
    const ana = await novo('Ana Clara');
    expect((await call('GET', '/api/admin/trivia')).status).toBe(401);
    expect((await call('GET', '/api/admin/trivia', { token: ana.token })).status).toBe(403);
    expect((await call('POST', '/api/admin/trivia/voto', { token: ana.token, body: { promptId: q.id, answerId: a.id, delta: 1 } })).status).toBe(403);

    const l = await call('GET', `/api/admin/trivia?cat=${cat.id}`, { token: dono.token });
    expect(l.json.minVotes).toBe(MIN_VOTOS);
    expect(l.json.categories.map((c: any) => c.id)).toEqual(serverCategories.map((c) => c.id));
    expect(l.json.prompts).toHaveLength(cat.prompts.length);
    expect(l.json.prompts[0]).toMatchObject({ id: q.id, question: q.question, votes: 0 });
    expect(l.json.prompts[0].answers[0]).toMatchObject({ id: a.id, name: a.name, estimated: estimativaDoCatalogo(q.id, a.id), voted: null, votes: 0, given: 0 });

    const votar = (answerId: string, delta: number) => call('POST', '/api/admin/trivia/voto', { token: dono.token, body: { promptId: q.id, answerId, delta } });
    expect((await votar('nao-existe', 1)).status).toBe(400);
    expect((await votar(a.id, 0)).status).toBe(400);
    expect((await call('POST', '/api/admin/trivia/voto', { token: dono.token, body: { promptId: 'nada', answerId: a.id, delta: 1 } })).status).toBe(404);

    // Poucos votos: ainda vale o catálogo.
    const antes = rar(b.id);
    expect((await votar(b.id, 3)).json.prompt).toMatchObject({ votes: 3 });
    expect(rar(b.id)).toBe(antes);
    // Tirar mais do que tem para em zero.
    expect((await votar(b.id, -5)).json.prompt.votes).toBe(0);

    // Com o mínimo, a mais votada fica a mais comum da pergunta.
    for (let i = 0; i < MIN_VOTOS; i++) await votar(b.id, 1);
    const p = (await votar(a.id, 2)).json.prompt;
    expect(p.votes).toBe(MIN_VOTOS + 2);
    expect(p.answers.find((x: any) => x.id === b.id).voted).toBeGreaterThan(p.answers.find((x: any) => x.id === a.id).voted);
    expect(rar(b.id)).toBe(p.answers.find((x: any) => x.id === b.id).voted);
    expect(rar(b.id)).toBe(Math.max(...serverPromptById.get(q.id)!.answers.map((x) => x.rarity)));
    expect((await call('GET', `/api/admin/trivia?cat=${cat.id}`, { token: dono.token })).json.categories[0].voted).toBe(1);

    const z = await call('POST', '/api/admin/trivia/voto', { token: dono.token, body: { promptId: q.id, reset: true } });
    expect(z.json.prompt.votes).toBe(0);
    expect(rar(b.id)).toBe(estimativaDoCatalogo(q.id, b.id));
  });

  it('o que digitam e é recusado fica anotado por pergunta, sem conta, e o dono tira da lista', async () => {
    const dono = await novo('OpalaTV');
    const palpite = (text: string) => call('POST', '/api/play/trivia/answer', { body: { promptId: q.id, text } });
    expect((await palpite('Zzyzx Qwfp')).json.kind).toBe('none');
    expect((await palpite('  zzyzx   qwfp ')).json.kind).toBe('none');
    expect((await palpite('Outra coisa nada a ver')).json.kind).toBe('none');
    // Acerto não entra na lista.
    expect((await palpite(a.name)).json.kind).toBe('match');
    const ver = async () => (await call('GET', `/api/admin/trivia?cat=${cat.id}`, { token: dono.token })).json.prompts[0];
    const p = await ver();
    expect(p.rejectedTotal).toBe(3);
    expect(p.rejected).toEqual([
      { key: 'zzyzxqwfp', text: 'Zzyzx Qwfp', suggested: '', n: 2 },
      { key: 'outracoisanadaaver', text: 'Outra coisa nada a ver', suggested: '', n: 1 },
    ]);
    expect(db.raw.prepare('SELECT * FROM trivia_recusas').all().every((r: any) => !('player_id' in r))).toBe(true);
    const ana = await novo('Ana Clara');
    expect((await call('POST', '/api/admin/trivia/recusa', { token: ana.token, body: { promptId: q.id, key: 'zzyzxqwfp' } })).status).toBe(403);
    const t = await call('POST', '/api/admin/trivia/recusa', { token: dono.token, body: { promptId: q.id, key: 'zzyzxqwfp' } });
    expect(t.json.prompt.rejected.map((r: any) => r.key)).toEqual(['outracoisanadaaver']);
  });
});
