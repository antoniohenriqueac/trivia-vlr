import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { DICAS_POR_DIA } from '../../src/game/dicas';
import { createTestDb } from './d1-sqlite';

/** Dicas dos jogadores: quem tem conta manda; só o dono do site lê e marca como lida. */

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
  const headers: Record<string, string> = { 'CF-Connecting-IP': `10.9.0.${++ipSeq % 250}` };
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
const boa = { tipo: 'melhoria', jogo: 'mapas', texto: 'Mostrar o nome do callout depois do palpite.' };

describe('dicas', () => {
  it('precisa de conta e de uma dica válida', async () => {
    const a = await novo('Ana Clara');
    expect((await call('POST', '/api/dicas', { body: boa })).status).toBe(401);
    for (const body of [null, { ...boa, tipo: 'bug' }, { ...boa, texto: 'curta' }, { ...boa, texto: 'x'.repeat(501) }, { ...boa, jogo: 'xadrez' }, { tipo: 'melhoria', texto: boa.texto }])
      expect((await call('POST', '/api/dicas', { token: a.token, body })).status).toBe(400);
    expect((await call('POST', '/api/dicas', { token: a.token, body: boa })).status).toBe(201);
    // Jogo novo não precisa (nem guarda) o jogo.
    expect((await call('POST', '/api/dicas', { token: a.token, body: { tipo: 'jogo-novo', jogo: 'mapas', texto: '  Um modo de adivinhar a skin pelo som.  ' } })).status).toBe(201);
    expect(db.raw.prepare('SELECT tipo, jogo, texto FROM dicas ORDER BY tipo').all()).toEqual([
      { tipo: 'jogo-novo', jogo: null, texto: 'Um modo de adivinhar a skin pelo som.' },
      { tipo: 'melhoria', jogo: 'mapas', texto: boa.texto },
    ]);
  });

  it('limite por dia, por jogador', async () => {
    const a = await novo('Ana Clara');
    const b = await novo('Beto Vlr');
    for (let i = 0; i < DICAS_POR_DIA; i++) expect((await call('POST', '/api/dicas', { token: a.token, body: boa })).status).toBe(201);
    expect((await call('POST', '/api/dicas', { token: a.token, body: boa })).status).toBe(429);
    expect((await call('POST', '/api/dicas', { token: b.token, body: boa })).status).toBe(201);
    clock += 86_400_000 + 1000;
    expect((await call('POST', '/api/dicas', { token: a.token, body: boa })).status).toBe(201);
  });

  it('só o dono lê e marca como lida; as não lidas vêm primeiro', async () => {
    const a = await novo('Ana Clara');
    const dono = await novo('OPALATV');
    await call('POST', '/api/dicas', { token: a.token, body: boa });
    clock += 1000;
    await call('POST', '/api/dicas', { token: a.token, body: { tipo: 'jogo-novo', texto: 'Adivinhar o agente pela silhueta.' } });
    expect((await call('GET', '/api/dicas')).status).toBe(401);
    expect((await call('GET', '/api/dicas', { token: a.token })).status).toBe(403);
    const l = (await call('GET', '/api/dicas', { token: dono.token })).json.dicas;
    expect(l.map((d: any) => [d.nickname, d.tipo, d.jogo, d.lida])).toEqual([
      ['Ana Clara', 'jogo-novo', null, false],
      ['Ana Clara', 'melhoria', 'mapas', false],
    ]);
    expect((await call('POST', `/api/dicas/${l[0].id}/lida`, { token: a.token, body: {} })).status).toBe(403);
    expect((await call('POST', '/api/dicas/nao-existe/lida', { token: dono.token, body: {} })).status).toBe(404);
    expect((await call('POST', `/api/dicas/${l[0].id}/lida`, { token: dono.token, body: {} })).status).toBe(200);
    expect((await call('GET', '/api/dicas', { token: dono.token })).json.dicas.map((d: any) => [d.tipo, d.lida])).toEqual([
      ['melhoria', false],
      ['jogo-novo', true],
    ]);
  });
});
