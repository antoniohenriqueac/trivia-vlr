import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { hashPassword, validateEmail, validatePassword, verifyPassword } from '../src/core/password';
import { createTestDb } from './d1-sqlite';

/** Formas de entrar: senha (usuário ou e-mail), Google e Discord (provedores simulados). */

let clock = Date.parse('2026-12-07T18:00:00Z');
let db: ReturnType<typeof createTestDb>;
let env: any;
let ipSeq = 0;
/** Usuários dos provedores: cada `code` de login vira um usuário. */
let users: Record<string, Record<string, string>>;
let calls: { url: string; body?: string }[];

const fakeFetch = (async (input: any, init?: any) => {
  const url = String(input);
  calls.push({ url, body: init?.body ? String(init.body) : undefined });
  if (url === 'https://oauth2.googleapis.com/token' || url === 'https://discord.com/api/oauth2/token') {
    const code = new URLSearchParams(String(init.body)).get('code')!;
    return users[code] ? Response.json({ access_token: `at-${code}` }) : new Response('{}', { status: 400 });
  }
  if (url === 'https://openidconnect.googleapis.com/v1/userinfo' || url === 'https://discord.com/api/users/@me') {
    return Response.json(users[String(init.headers.Authorization).replace('Bearer at-', '')]);
  }
  return new Response('?', { status: 404 });
}) as typeof fetch;

const app = createApp({ now: () => new Date(clock), fetch: fakeFetch });

beforeEach(() => {
  clock = Date.parse('2026-12-07T18:00:00Z');
  db = createTestDb();
  env = {
    DB: db.db,
    EXTRA_ORIGINS: '',
    DISCORD_CLIENT_ID: 'did',
    DISCORD_CLIENT_SECRET: 'dsegredo',
    GOOGLE_CLIENT_ID: 'gid',
    GOOGLE_CLIENT_SECRET: 'gsegredo',
    PASSWORD_ITERATIONS: '1000', // rápido nos testes
    SITE_URL: 'https://triviavlr.com.br',
  };
  users = {};
  calls = [];
});

async function call(method: string, path: string, opts: { token?: string; body?: unknown; origin?: string; ip?: string } = {}) {
  const headers: Record<string, string> = { 'CF-Connecting-IP': opts.ip ?? `10.3.0.${++ipSeq % 250}` };
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
  if (opts.origin) headers.Origin = opts.origin;
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await app.request(`https://api.test${path}`, { method, headers, body: opts.body === undefined ? undefined : JSON.stringify(opts.body) }, env);
  return { status: res.status, json: (await res.json().catch(() => null)) as any, location: res.headers.get('Location') };
}

const me = async (token: string) => (await call('GET', '/api/me', { token })).json;
const diaria = (id: string, date: string, score: number) =>
  db.raw.prepare("INSERT INTO results (player_id, mode, date, score, data, created_at) VALUES (?, 'top5', ?, ?, '{}', 1)").run(id, date, score);
const resultados = (id: string) => db.raw.prepare('SELECT date, score FROM results WHERE player_id = ? ORDER BY date').all(id);

describe('senha e e-mail (núcleo)', () => {
  it('confere a senha certa e recusa a errada; o sal muda a cada hash', async () => {
    const h = await hashPassword('minha senha boa', 1000);
    expect(h).toMatch(/^pbkdf2-sha256\$1000\$/);
    expect(await verifyPassword('minha senha boa', h)).toBe(true);
    expect(await verifyPassword('minha senha bo', h)).toBe(false);
    expect(await hashPassword('minha senha boa', 1000)).not.toBe(h);
    expect(await verifyPassword('x', 'lixo')).toBe(false);
  });

  it('valida tamanho da senha e formato do e-mail', () => {
    expect(validatePassword('1234567').ok).toBe(false);
    expect(validatePassword('12345678').ok).toBe(true);
    expect(validatePassword('x'.repeat(129)).ok).toBe(false);
    expect(validateEmail('  Ana@Exemplo.COM ')).toEqual({ ok: true, email: 'ana@exemplo.com' });
    expect(validateEmail('ana@').ok).toBe(false);
    expect(validateEmail('ana exemplo@x.com').ok).toBe(false);
  });
});

describe('conta com senha', () => {
  it('cria com senha e e-mail; entra pelo apelido (sem caixa/acento) ou pelo e-mail, em outro aparelho', async () => {
    const r = await call('POST', '/api/players', { body: { nickname: 'Ana Clara', password: 'senha-forte-1', email: 'Ana@Exemplo.com' } });
    expect(r.status).toBe(201);
    const { playerId, token } = r.json;
    const pelaConta = await call('POST', '/api/auth/login', { body: { login: 'ana clara', password: 'senha-forte-1' } });
    expect(pelaConta.status).toBe(200);
    expect(pelaConta.json).toMatchObject({ playerId, nickname: 'Ana Clara', merged: false });
    // Chave nova, diferente da original; as duas abrem a conta.
    expect(pelaConta.json.token).not.toBe(token);
    expect((await me(pelaConta.json.token)).playerId).toBe(playerId);
    expect((await me(token)).playerId).toBe(playerId);
    const pelaEmail = await call('POST', '/api/auth/login', { body: { login: 'ANA@exemplo.com', password: 'senha-forte-1' } });
    expect(pelaEmail.json.playerId).toBe(playerId);
    const info = await call('GET', '/api/me/login', { token });
    expect(info.json).toEqual({
      nickname: 'Ana Clara',
      email: 'ana@exemplo.com',
      hasPassword: true,
      google: { configured: true, linked: false, name: null },
      discord: { configured: true, linked: false, name: null },
      avatar: { url: null, has: false, hidden: false, custom: null },
    });
  });

  it('avatar do site: o jogador monta um, ele aparece para os outros e dá para voltar atrás', async () => {
    const r = await call('POST', '/api/players', { body: { nickname: 'Com Avatar' } });
    const token = r.json.token as string;
    expect((await call('POST', '/api/me/avatar', { token, body: { custom: 'av:99:0' } })).status).toBe(400);
    expect((await call('POST', '/api/me/avatar', { token, body: { custom: 'https://exemplo.com/x.png' } })).status).toBe(400);
    const pessoa = 'av:p:5.1.1.0.1.0.0.0.0.0.6.0';
    const okP = await call('POST', '/api/me/avatar', { token, body: { custom: pessoa } });
    expect(okP.json.avatar.custom).toBe(pessoa);
    expect((await call('POST', '/api/me/avatar', { token, body: { custom: 'av:p:5.1' } })).status).toBe(400);
    const ok = await call('POST', '/api/me/avatar', { token, body: { custom: 'av:3:7' } });
    expect(ok.json.avatar).toEqual({ url: 'av:3:7', has: false, hidden: false, custom: 'av:3:7', source: 'custom' });
    const perfil = await call('GET', '/api/ranked/profile/Com%20Avatar');
    expect(perfil.json.avatar).toBe('av:3:7');
    const volta = await call('POST', '/api/me/avatar', { token, body: { custom: null } });
    expect(volta.json.avatar).toEqual({ url: null, has: false, hidden: false, custom: null });
  });

  it('o perfil guarda o último avatar pixel, mesmo depois de trocar para outro avatar ou tirar', async () => {
    const r = await call('POST', '/api/players', { body: { nickname: 'Com Pixel' } });
    const token = r.json.token as string;
    expect((await call('GET', '/api/ranked/profile/Com%20Pixel')).json.pixel).toBeUndefined();
    const px = 'av:x:6.3.0.0.0.0.0.0';
    expect((await call('POST', '/api/me/avatar', { token, body: { custom: px } })).status).toBe(200);
    expect((await call('GET', '/api/ranked/profile/Com%20Pixel')).json.pixel).toBe(px);
    await call('POST', '/api/me/avatar', { token, body: { custom: 'av:3:7' } });
    const outro = await call('GET', '/api/ranked/profile/Com%20Pixel');
    expect(outro.json.avatar).toBe('av:3:7');
    expect(outro.json.pixel).toBe(px);
    await call('POST', '/api/me/avatar', { token, body: { custom: null } });
    expect((await call('GET', '/api/ranked/profile/Com%20Pixel')).json.pixel).toBe(px);
    // O próprio jogador também recebe o pixel (a tela inicial mostra o mesmo boneco do perfil).
    const login = await call('GET', '/api/me/login', { token });
    expect(login.json.avatar.pixel).toBe(px);
  });

  it('senha errada, usuário inexistente e conta sem senha dão o mesmo erro', async () => {
    await call('POST', '/api/players', { body: { nickname: 'Ana Clara', password: 'senha-forte-1' } });
    await call('POST', '/api/players', { body: { nickname: 'Beto Vlr' } });
    for (const body of [
      { login: 'Ana Clara', password: 'errada-123' },
      { login: 'Ninguem Aqui', password: 'senha-forte-1' },
      { login: 'Beto Vlr', password: 'senha-forte-1' },
      { login: 'nada@x.com', password: 'senha-forte-1' },
    ]) {
      const r = await call('POST', '/api/auth/login', { body });
      expect(r.status).toBe(401);
      expect(r.json.error).toBe('usuário ou senha incorretos');
    }
    expect((await call('POST', '/api/auth/login', { body: { login: '', password: '' } })).status).toBe(400);
  });

  it('com senha, apelido em uso não ganha sufixo e e-mail repetido é recusado', async () => {
    await call('POST', '/api/players', { body: { nickname: 'Ana Clara', password: 'senha-forte-1', email: 'a@x.com' } });
    expect((await call('POST', '/api/players', { body: { nickname: 'ANA CLARA', password: 'outra-senha-2' } })).status).toBe(409);
    expect((await call('POST', '/api/players', { body: { nickname: 'Beto Vlr', password: 'outra-senha-2', email: 'A@X.com' } })).status).toBe(409);
    expect((await call('POST', '/api/players', { body: { nickname: 'Beto Vlr', password: 'curta' } })).status).toBe(400);
    // Sem senha continua como antes: sufixo automático.
    const sem = await call('POST', '/api/players', { body: { nickname: 'Ana Clara' } });
    expect(sem.status).toBe(201);
    expect(sem.json.changed).toBe(true);
  });

  it('define a senha numa conta antiga; trocar exige a atual e tira os outros aparelhos', async () => {
    const a = (await call('POST', '/api/players', { body: { nickname: 'Ana Clara' } })).json;
    expect((await call('POST', '/api/me/password', { token: a.token, body: { password: 'primeira-1' } })).json).toEqual({ ok: true, changed: false });
    const outro = (await call('POST', '/api/auth/login', { body: { login: 'Ana Clara', password: 'primeira-1' } })).json.token;
    expect((await call('POST', '/api/me/password', { token: a.token, body: { password: 'segunda-22' } })).status).toBe(403);
    expect((await call('POST', '/api/me/password', { token: a.token, body: { password: 'segunda-22', currentPassword: 'errada-00' } })).status).toBe(403);
    const troca = await call('POST', '/api/me/password', { token: a.token, body: { password: 'segunda-22', currentPassword: 'primeira-1' } });
    expect(troca.json).toMatchObject({ ok: true, changed: true });
    // Só a chave devolvida abre a conta agora.
    expect((await call('GET', '/api/me', { token: a.token })).status).toBe(401);
    expect((await call('GET', '/api/me', { token: outro })).status).toBe(401);
    expect((await me(troca.json.token)).playerId).toBe(a.playerId);
    expect((await call('POST', '/api/auth/login', { body: { login: 'Ana Clara', password: 'primeira-1' } })).status).toBe(401);
    expect((await call('POST', '/api/auth/login', { body: { login: 'Ana Clara', password: 'segunda-22' } })).status).toBe(200);
  });

  it('e-mail: põe, troca (pedindo a senha) e tira; não repete entre contas', async () => {
    const a = (await call('POST', '/api/players', { body: { nickname: 'Ana Clara' } })).json;
    const b = (await call('POST', '/api/players', { body: { nickname: 'Beto Vlr' } })).json;
    expect((await call('POST', '/api/me/email', { token: a.token, body: { email: 'ana@x.com' } })).json).toEqual({ email: 'ana@x.com' });
    expect((await call('POST', '/api/me/email', { token: b.token, body: { email: 'ANA@x.com' } })).status).toBe(409);
    expect((await call('POST', '/api/me/email', { token: b.token, body: { email: 'nao-e-email' } })).status).toBe(400);
    await call('POST', '/api/me/password', { token: a.token, body: { password: 'senha-forte-1' } });
    expect((await call('POST', '/api/me/email', { token: a.token, body: { email: 'nova@x.com' } })).status).toBe(403);
    expect((await call('POST', '/api/me/email', { token: a.token, body: { email: 'nova@x.com', currentPassword: 'senha-forte-1' } })).json.email).toBe('nova@x.com');
    expect((await call('POST', '/api/me/email', { token: a.token, body: { email: null, currentPassword: 'senha-forte-1' } })).json.email).toBe(null);
    expect((await call('POST', '/api/me/email', { token: b.token, body: { email: 'ana@x.com' } })).status).toBe(200);
  });

  it('entrar com senha num aparelho que tinha outro apelido pode juntar o histórico', async () => {
    const a = (await call('POST', '/api/players', { body: { nickname: 'Ana Clara', password: 'senha-forte-1' } })).json;
    const b = (await call('POST', '/api/players', { body: { nickname: 'Beto Vlr' } })).json;
    diaria(b.playerId, '2026-12-01', 500);
    const r = await call('POST', '/api/auth/login', { token: b.token, body: { login: 'Ana Clara', password: 'senha-forte-1', merge: true } });
    expect(r.json).toMatchObject({ playerId: a.playerId, merged: true });
    expect(resultados(a.playerId)).toEqual([{ date: '2026-12-01', score: 500 }]);
    // A chave antiga do aparelho passa a abrir a conta de destino.
    expect((await me(b.token)).playerId).toBe(a.playerId);
  });

  it('conta com senha não é juntada em outra', async () => {
    const a = (await call('POST', '/api/players', { body: { nickname: 'Ana Clara', password: 'senha-forte-1' } })).json;
    const b = (await call('POST', '/api/players', { body: { nickname: 'Beto Vlr', password: 'senha-forte-2' } })).json;
    const r = await call('POST', '/api/auth/login', { token: b.token, body: { login: 'Ana Clara', password: 'senha-forte-1', merge: true } });
    expect(r.json).toMatchObject({ playerId: a.playerId, merged: false });
    expect((await me(b.token)).playerId).toBe(b.playerId);
  });

  it('limita as tentativas por IP', async () => {
    await call('POST', '/api/players', { body: { nickname: 'Ana Clara', password: 'senha-forte-1' } });
    const ip = '10.9.9.9';
    for (let i = 0; i < 10; i++) expect((await call('POST', '/api/auth/login', { ip, body: { login: 'Ana Clara', password: 'errada-123' } })).status).toBe(401);
    expect((await call('POST', '/api/auth/login', { ip, body: { login: 'Ana Clara', password: 'senha-forte-1' } })).status).toBe(429);
  });

  it('limita as tentativas por conta, mesmo trocando de IP', async () => {
    await call('POST', '/api/players', { body: { nickname: 'Ana Clara', password: 'senha-forte-1' } });
    for (let i = 0; i < 20; i++) expect((await call('POST', '/api/auth/login', { body: { login: 'Ana Clara', password: 'errada-123' } })).status).toBe(401);
    expect((await call('POST', '/api/auth/login', { body: { login: 'Ana Clara', password: 'senha-forte-1' } })).status).toBe(429);
  });
});

/** Começa o login pelo provedor e volta com o usuário `user`. Devolve para onde o navegador foi mandado. */
async function oauth(provider: 'google' | 'discord', user: Record<string, string>, opts: { token?: string; view?: string; origin?: string } = {}) {
  const start = await call('POST', `/api/auth/${provider}/start`, { token: opts.token, origin: opts.origin, body: opts.view ? { view: opts.view } : {} });
  if (start.status !== 200) return { start, location: null as string | null };
  const u = new URL(start.json.url);
  const code = `code-${Math.random().toString(36).slice(2)}`;
  users[code] = user;
  const back = await call('GET', `/api/auth/${provider}/callback?code=${code}&state=${encodeURIComponent(u.searchParams.get('state')!)}`);
  return { start, url: u, location: back.location };
}
const codigoDe = (loc: string | null, tipo: 'entrar' | 'novo') => {
  expect(loc).toMatch(new RegExp(`/${tipo}-[A-Za-z0-9_-]{20,}$`));
  return loc!.split(`${tipo}-`)[1];
};
const google = (sub: string, email = `${sub}@gmail.com`) => ({ sub, email });

describe('login com Google', () => {
  it('pede id, e-mail e foto; vincula à conta do aparelho e volta para a conta', async () => {
    const a = (await call('POST', '/api/players', { body: { nickname: 'Ana Clara' } })).json;
    const r = await oauth('google', google('109876'), { token: a.token, view: 'conta', origin: 'http://localhost:5173' });
    expect(r.url!.origin + r.url!.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth');
    expect(Object.fromEntries(r.url!.searchParams)).toMatchObject({ client_id: 'gid', scope: 'openid email profile', redirect_uri: 'https://api.test/api/auth/google/callback' });
    expect(r.location).toBe('http://localhost:5173/#/conta/google/ok');
    expect(calls[0].body).toContain('client_secret=gsegredo');
    expect((await call('GET', '/api/me/login', { token: a.token })).json.google).toEqual({ configured: true, linked: true, name: '109876@gmail.com' });
    expect((await call('POST', '/api/auth/google/start', { token: a.token, body: { view: 'conta' } })).status).toBe(409);
  });

  it('já vinculado: entrar de novo para buscar a foto faz dela a escolha da conta', async () => {
    const a = (await call('POST', '/api/players', { body: { nickname: 'Ana Clara' } })).json;
    await oauth('google', google('109876'), { token: a.token, view: 'conta' }); // vinculou sem foto
    await call('POST', '/api/me/avatar', { token: a.token, body: { custom: 'av:3:7' } });
    expect((await call('GET', '/api/me/login', { token: a.token })).json.avatar).toMatchObject({ url: 'av:3:7', source: 'custom' });
    const start = await call('POST', '/api/auth/google/start', { token: a.token, body: { view: 'conta', photo: true } });
    expect(start.status).toBe(200);
    users.c1 = { ...google('109876'), picture: 'https://lh3.googleusercontent.com/a/foto' };
    const back = await call('GET', `/api/auth/google/callback?code=c1&state=${encodeURIComponent(new URL(start.json.url).searchParams.get('state')!)}`);
    expect(back.location).toMatch(/conta\/google\/ok$/);
    expect((await call('GET', '/api/me/login', { token: a.token })).json.avatar).toMatchObject({
      url: 'https://lh3.googleusercontent.com/a/foto',
      custom: null,
      source: 'google',
      linkPhotos: ['google'],
    });
  });

  it('Google não libera o ranked (continua pedindo o Discord)', async () => {
    const a = (await call('POST', '/api/players', { body: { nickname: 'Ana Clara' } })).json;
    await oauth('google', google('109876'), { token: a.token, view: 'conta' });
    const r = await call('GET', '/api/ranked/me', { token: a.token });
    expect(r.json.discord.linked).toBe(false);
  });

  it('aparelho sem conta: Google novo cria a conta com o apelido escolhido', async () => {
    const r = await oauth('google', google('555'), { view: 'conta' });
    const code = codigoDe(r.location, 'novo');
    expect(r.location).toMatch(/^https:\/\/triviavlr\.com\.br\/#\/conta\/google\/novo-/);
    expect((await call('POST', '/api/auth/google/pending', { body: { code } })).json).toEqual({
      provider: 'google',
      isNew: true,
      nickname: null,
      name: '555@gmail.com',
      current: null,
      history: 0,
    });
    // Código do Google não serve na rota do Discord; apelido ruim não gasta o código.
    expect((await call('POST', '/api/auth/discord/signup', { body: { code, nickname: 'Ana Clara' } })).status).toBe(409);
    expect((await call('POST', '/api/auth/google/signup', { body: { code, nickname: 'a' } })).status).toBe(400);
    expect((await call('POST', '/api/auth/google/login', { body: { code } })).status).toBe(409);
    const s = await call('POST', '/api/auth/google/signup', { body: { code, nickname: 'Ana Clara' } });
    expect(s.status).toBe(201);
    expect((await me(s.json.token)).nickname).toBe('Ana Clara');
    expect((await call('POST', '/api/auth/google/signup', { body: { code, nickname: 'Outra Ana' } })).status).toBe(409);
    // Da próxima vez, o mesmo Google entra nessa conta.
    const de2 = await oauth('google', google('555'), { view: 'conta' });
    const c2 = codigoDe(de2.location, 'entrar');
    const pend = await call('POST', '/api/auth/google/pending', { body: { code: c2 } });
    expect(pend.json).toMatchObject({ isNew: false, nickname: 'Ana Clara', current: null });
    const login = await call('POST', '/api/auth/google/login', { body: { code: c2 } });
    expect(login.json).toMatchObject({ playerId: s.json.playerId, nickname: 'Ana Clara', merged: false });
  });

  it('apelido em uso no cadastro pelo Google: escolhe outro com o mesmo código', async () => {
    await call('POST', '/api/players', { body: { nickname: 'Ana Clara' } });
    const code = codigoDe((await oauth('google', google('777'), { view: 'conta' })).location, 'novo');
    expect((await call('POST', '/api/auth/google/signup', { body: { code, nickname: 'ana clara' } })).status).toBe(409);
    expect((await call('POST', '/api/auth/google/signup', { body: { code, nickname: 'Ana Clara 2' } })).status).toBe(201);
  });

  it('Google de outra conta num aparelho com apelido: entra, juntando o histórico', async () => {
    const dona = (await call('POST', '/api/players', { body: { nickname: 'Ana Clara' } })).json;
    await oauth('google', google('42'), { token: dona.token, view: 'conta' });
    const b = (await call('POST', '/api/players', { body: { nickname: 'Beto Vlr' } })).json;
    diaria(b.playerId, '2026-12-03', 700);
    const code = codigoDe((await oauth('google', google('42'), { token: b.token, view: 'conta' })).location, 'entrar');
    // O código é do aparelho que pediu.
    expect((await call('POST', '/api/auth/google/pending', { body: { code } })).status).toBe(409);
    expect((await call('POST', '/api/auth/google/pending', { token: b.token, body: { code } })).json).toMatchObject({ nickname: 'Ana Clara', current: 'Beto Vlr', history: 1 });
    const r = await call('POST', '/api/auth/google/login', { token: b.token, body: { code, merge: true } });
    expect(r.json).toMatchObject({ playerId: dona.playerId, merged: true });
    expect(resultados(dona.playerId)).toEqual([{ date: '2026-12-03', score: 700 }]);
  });

  it('sem configuração responde 503; pelo ranked exige conta; provedor desconhecido é 404', async () => {
    expect((await call('POST', '/api/auth/google/start', { body: {} })).status).toBe(401);
    expect((await call('GET', '/api/auth/providers')).json).toEqual({ google: true, discord: true });
    delete env.GOOGLE_CLIENT_SECRET;
    expect((await call('GET', '/api/auth/providers')).json).toEqual({ google: false, discord: true });
    expect((await call('POST', '/api/auth/google/start', { body: { view: 'conta' } })).status).toBe(503);
    expect((await call('POST', '/api/auth/twitter/start', { body: { view: 'conta' } })).status).toBe(404);
  });

  it('state de um provedor não vale no outro; usuário cancelou volta para a conta', async () => {
    const start = await call('POST', '/api/auth/google/start', { body: { view: 'conta' } });
    const state = new URL(start.json.url).searchParams.get('state')!;
    expect((await call('GET', `/api/auth/discord/callback?code=x&state=${state}`)).location).toBe('https://triviavlr.com.br/#/ranked/discord/expirou');
    const s2 = new URL((await call('POST', '/api/auth/google/start', { body: { view: 'conta' } })).json.url).searchParams.get('state')!;
    expect((await call('GET', `/api/auth/google/callback?error=access_denied&state=${s2}`)).location).toBe('https://triviavlr.com.br/#/conta/google/cancelado');
  });
});

describe('Discord pela conta (sem ranked)', () => {
  it('aparelho sem conta: entra ou cria pela tela da conta; e Discord + Google na mesma conta', async () => {
    const code = codigoDe((await oauth('discord', { id: '123456789', username: 'ana' }, { view: 'conta' })).location, 'novo');
    const s = await call('POST', '/api/auth/discord/signup', { body: { code, nickname: 'Ana Clara' } });
    expect(s.status).toBe(201);
    // Criada pelo Discord: o ranked já reconhece o vínculo.
    expect((await call('GET', '/api/ranked/me', { token: s.json.token })).json.discord).toMatchObject({ linked: true, name: 'ana' });
    expect((await oauth('google', google('9'), { token: s.json.token, view: 'conta' })).location).toMatch(/conta\/google\/ok$/);
    const info = (await call('GET', '/api/me/login', { token: s.json.token })).json;
    expect(info.google.linked && info.discord.linked).toBe(true);
  });

  it('vínculos antigos do Discord continuam valendo depois da migração', () => {
    const raw = new DatabaseSync(':memory:');
    const dir = join(import.meta.dirname, '..', 'migrations');
    const files = readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
    for (const f of files.filter((f) => f < '0007')) raw.exec(readFileSync(join(dir, f), 'utf8'));
    raw.exec("INSERT INTO players (id, nickname, nickname_key, token_hash, created_at) VALUES ('p1', 'Ana', 'ana', 'h1', 1)");
    raw.exec("INSERT INTO player_links (player_id, provider, external_id, name, linked_at) VALUES ('p1', 'discord', '123456', 'ana', 5)");
    for (const f of files.filter((f) => f >= '0007')) raw.exec(readFileSync(join(dir, f), 'utf8'));
    expect(raw.prepare('SELECT * FROM player_links').all()).toEqual([{ player_id: 'p1', provider: 'discord', external_id: '123456', name: 'ana', linked_at: 5 }]);
    // Agora cabe um Google na mesma conta, mas não um segundo Discord.
    raw.exec("INSERT INTO player_links (player_id, provider, external_id, name, linked_at) VALUES ('p1', 'google', '999', 'a@x.com', 6)");
    expect(() => raw.exec("INSERT INTO player_links (player_id, provider, external_id, name, linked_at) VALUES ('p1', 'discord', '777777', 'b', 7)")).toThrow(/UNIQUE/);
  });
});
