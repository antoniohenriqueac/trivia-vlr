import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { FOTO_ENVIOS_POR_DIA, FOTO_MAX_BYTES, chaveDaFoto, tipoPelosBytes } from '../src/routes/foto';
import { avatarSql } from '../src/ranked/store';
import { createTestDb } from './d1-sqlite';

/** Foto de perfil enviada pelo jogador (R2): envio, regras, prioridade sobre as outras fotos, moderação. */

let clock = Date.parse('2026-12-10T18:00:00Z');

/** R2 de mentira: só o que a rota usa (put/get/delete). */
function fakeR2() {
  const objs = new Map<string, { bytes: Uint8Array; contentType?: string }>();
  return {
    objs,
    async put(key: string, value: Uint8Array, o?: { httpMetadata?: { contentType?: string } }) {
      objs.set(key, { bytes: new Uint8Array(value), contentType: o?.httpMetadata?.contentType });
      return {};
    },
    async get(key: string) {
      const o = objs.get(key);
      return o ? { body: new Blob([o.bytes]).stream(), httpEtag: `"${key.length}"` } : null;
    },
    async delete(key: string) {
      objs.delete(key);
    },
  };
}

const webp = (tam = 200) => {
  const b = new Uint8Array(tam);
  b.set([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]);
  return b;
};
const png = () => Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d]);
const jpeg = () => Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10]);

describe('foto de perfil enviada', () => {
  let db: ReturnType<typeof createTestDb>;
  let r2: ReturnType<typeof fakeR2>;
  let env: any;
  let sala: { path: string; body: any }[];
  let ipSeq = 0;
  const app = createApp({ now: () => new Date(clock) });

  beforeEach(() => {
    clock = Date.parse('2026-12-10T18:00:00Z');
    db = createTestDb();
    r2 = fakeR2();
    sala = [];
    const ok = () => new Response('{"ok":true}', { headers: { 'Content-Type': 'application/json' } });
    env = {
      DB: db.db,
      EXTRA_ORIGINS: '',
      AVATARS: r2,
      PAPO: { idFromName: (n: string) => n, get: () => ({ fetch: async (url: string, init?: RequestInit) => (sala.push({ path: new URL(url).pathname, body: JSON.parse(String(init?.body)) }), ok()) }) },
    };
  });

  const ip = () => `10.9.${Math.floor(++ipSeq / 250)}.${ipSeq % 250}`;
  async function call(method: string, path: string, opts: { token?: string; body?: unknown } = {}) {
    const headers: Record<string, string> = { 'CF-Connecting-IP': ip() };
    if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
    if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
    const res = await app.request(`https://api.test${path}`, { method, headers, body: opts.body === undefined ? undefined : JSON.stringify(opts.body) }, env);
    return { status: res.status, json: (await res.json().catch(() => null)) as any };
  }
  async function enviar(token: string | null, bytes: Uint8Array, tipo = 'image/webp') {
    const headers: Record<string, string> = { 'CF-Connecting-IP': ip(), 'Content-Type': tipo };
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await app.request('https://api.test/api/me/avatar/upload', { method: 'POST', headers, body: bytes }, env);
    return { status: res.status, json: (await res.json().catch(() => null)) as any };
  }
  async function novo(nickname: string) {
    const r = await call('POST', '/api/players', { body: { nickname } });
    expect(r.status).toBe(201);
    return r.json as { playerId: string; token: string; nickname: string };
  }
  const coluna = (id: string) => db.raw.prepare('SELECT avatar_upload AS up, avatar_custom AS custom, avatar_hidden AS hidden, avatar_upload_blocked AS bloq FROM players WHERE id = ?').get(id) as any;
  const vincularDiscord = (id: string, url: string) => {
    db.raw.prepare("INSERT INTO player_links (player_id, provider, external_id, name, linked_at) VALUES (?, 'discord', ?, 'x', 1)").run(id, `ext-${id.slice(0, 8)}`);
    db.raw.prepare("INSERT INTO link_avatars (provider, external_id, url, updated_at) VALUES ('discord', ?, ?, 1)").run(`ext-${id.slice(0, 8)}`, url);
  };

  it('confere o tipo pelos primeiros bytes', () => {
    expect(tipoPelosBytes(webp())).toBe('image/webp');
    expect(tipoPelosBytes(png())).toBe('image/png');
    expect(tipoPelosBytes(jpeg())).toBe('image/jpeg');
    expect(tipoPelosBytes(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>'))).toBeNull();
    expect(tipoPelosBytes(new Uint8Array(0))).toBeNull();
    expect(chaveDaFoto('https://api.test/api/avatars/abcdefgh-1234/1765390000000.webp#borda=3')).toBe('avatars/abcdefgh-1234/1765390000000.webp');
    expect(chaveDaFoto('https://cdn.discordapp.com/avatars/1/x.png')).toBeNull();
  });

  it('envia, guarda no R2 com chave versionada, serve com cache longo e troca apagando a anterior', async () => {
    const a = await novo('Ana Clara');
    const r = await enviar(a.token, webp());
    expect(r.status).toBe(200);
    const chave = `avatars/${a.playerId}/${clock}.webp`;
    expect([...r2.objs.keys()]).toEqual([chave]);
    expect(r2.objs.get(chave)!.contentType).toBe('image/webp');
    const url = `https://api.test/api/${chave}`;
    expect(r.json.avatar).toMatchObject({ url, upload: url, has: true, hidden: false, custom: null });
    expect(coluna(a.playerId).up).toBe(url);
    // O chat recebe a foto nova.
    expect(sala).toContainEqual({ path: '/perfil', body: { pid: a.playerId, avatar: url } });

    // Servida pelo Worker, sem precisar do D1.
    const img = await app.request(url, {}, { ...env, DB: undefined });
    expect(img.status).toBe(200);
    expect(img.headers.get('Content-Type')).toBe('image/webp');
    expect(img.headers.get('Cache-Control')).toBe('public, max-age=31536000, immutable');
    expect(img.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(new Uint8Array(await img.arrayBuffer())).toEqual(webp());
    expect((await app.request(`https://api.test/api/avatars/${a.playerId}/1.webp`, {}, env)).status).toBe(404);
    expect((await app.request(`https://api.test/api/avatars/..%2F..%2Fx/1765390000000.webp`, {}, env)).status).toBe(404);

    // Trocar: chave nova, a anterior sai do R2.
    clock += 60_000;
    const r2b = await enviar(a.token, png(), 'image/png');
    expect(r2b.status).toBe(200);
    expect([...r2.objs.keys()]).toEqual([`avatars/${a.playerId}/${clock}.png`]);
    expect((await app.request(url, {}, env)).status).toBe(404);
  });

  it('recusa sem conta, tipo errado, bytes que não batem com o tipo e arquivo grande', async () => {
    const a = await novo('Bia Souza');
    expect((await enviar(null, webp())).status).toBe(401);
    expect((await enviar(a.token, webp(), 'image/gif')).status).toBe(415);
    expect((await enviar(a.token, new TextEncoder().encode('<svg/>'), 'image/svg+xml')).status).toBe(415);
    // Diz que é PNG, mas é WebP (ou lixo).
    expect((await enviar(a.token, webp(), 'image/png')).status).toBe(400);
    expect((await enviar(a.token, new Uint8Array(500), 'image/jpeg')).status).toBe(400);
    expect((await enviar(a.token, webp(FOTO_MAX_BYTES + 1))).status).toBe(413);
    // Até 300 KB passa (o limite de 16 KB dos outros pedidos não vale aqui)...
    expect((await enviar(a.token, webp(FOTO_MAX_BYTES))).status).toBe(200);
    // ...mas só nesta rota.
    const grande = await app.request('https://api.test/api/me/avatar', { method: 'POST', headers: { 'CF-Connecting-IP': ip(), Authorization: `Bearer ${a.token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ x: 'a'.repeat(20_000) }) }, env);
    expect(grande.status).toBe(413);
    expect(r2.objs.size).toBe(1);
  });

  it('sem o bucket configurado, o envio responde 503 e o site sabe que está desligado', async () => {
    const a = await novo('Caio Lima');
    expect((await call('GET', '/api/me/login', { token: a.token })).json.photoUpload).toBe(true);
    delete env.AVATARS;
    expect((await enviar(a.token, webp())).status).toBe(503);
    expect((await call('GET', '/api/me/login', { token: a.token })).json.photoUpload).toBeUndefined();
  });

  it(`limita a ${FOTO_ENVIOS_POR_DIA} trocas por dia por conta`, async () => {
    const a = await novo('Duda Reis');
    for (let i = 0; i < FOTO_ENVIOS_POR_DIA; i++) {
      clock += 1000;
      expect((await enviar(a.token, webp())).status).toBe(200);
    }
    clock += 1000;
    const r = await enviar(a.token, webp());
    expect(r.status).toBe(429);
    // Só a última foto fica no R2.
    expect(r2.objs.size).toBe(1);
    // No dia seguinte libera.
    clock += 86_400_000;
    expect((await enviar(a.token, webp())).status).toBe(200);
  });

  it('vem na frente da foto do login e do avatar do site, com borda e respeitando o "esconder"', async () => {
    const a = await novo('Enzo Melo');
    vincularDiscord(a.playerId, 'https://cdn.discordapp.com/avatars/1/a.png');
    await call('POST', '/api/me/avatar', { token: a.token, body: { custom: 'av:1:2' } });
    expect((await call('GET', '/api/me/login', { token: a.token })).json.avatar.url).toBe('av:1:2');

    const up = (await enviar(a.token, webp())).json.avatar.upload as string;
    let foto = (await call('GET', '/api/me/login', { token: a.token })).json.avatar;
    expect(foto).toMatchObject({ url: up, custom: null, upload: up });
    expect(coluna(a.playerId).custom).toBeNull();

    // Borda em volta da foto enviada (a conta do dono tem todas as bordas; aqui, direto no banco).
    db.raw.prepare('UPDATE players SET photo_border = 5 WHERE id = ?').run(a.playerId);
    expect((await call('GET', '/api/me/login', { token: a.token })).json.avatar.url).toBe(`${up}#borda=5`);
    // Aparece igual em todo lugar que usa avatarSql (rankings, chat, perfis).
    expect((db.raw.prepare(`SELECT ${avatarSql('?')} AS a`).get(a.playerId) as any).a).toBe(`${up}#borda=5`);

    // Esconder vale para a foto enviada (e para a do login): sem foto.
    await call('POST', '/api/me/avatar', { token: a.token, body: { hidden: true } });
    foto = (await call('GET', '/api/me/login', { token: a.token })).json.avatar;
    expect(foto).toMatchObject({ url: null, hidden: true, has: true, upload: up });
    await call('POST', '/api/me/avatar', { token: a.token, body: { hidden: false } });

    // Remover a foto enviada: volta a do Discord (com a borda) e o arquivo sai do R2.
    const d = await call('DELETE', '/api/me/avatar/upload', { token: a.token });
    expect(d.status).toBe(200);
    expect(d.json.avatar).toMatchObject({ url: 'https://cdn.discordapp.com/avatars/1/a.png#borda=5' });
    expect(d.json.avatar.upload).toBeUndefined();
    expect(r2.objs.size).toBe(0);
  });

  describe('vale a última escolha (avatar_source)', () => {
    const DISCORD = 'https://cdn.discordapp.com/avatars/1/a.png';
    const GOOGLE = 'https://lh3.googleusercontent.com/a/g';
    const vincularGoogle = (id: string, url: string | null, quando = 2) => {
      db.raw.prepare("INSERT INTO player_links (player_id, provider, external_id, name, linked_at) VALUES (?, 'google', ?, 'x', 1)").run(id, `g-${id.slice(0, 8)}`);
      if (url) db.raw.prepare("INSERT INTO link_avatars (provider, external_id, url, updated_at) VALUES ('google', ?, ?, ?)").run(`g-${id.slice(0, 8)}`, url, quando);
    };
    const fonte = (id: string) => (db.raw.prepare('SELECT avatar_source AS s FROM players WHERE id = ?').get(id) as any).s;
    const usar = (token: string, source: unknown) => call('POST', '/api/me/avatar', { token, body: { source } });
    const publico = (id: string) => (db.raw.prepare(`SELECT ${avatarSql('?')} AS a`).get(id, id) as any).a;

    it('usar a foto do Discord vale mesmo para quem já montou um avatar, sem abrir o login', async () => {
      const a = await novo('Gabi Nunes');
      vincularDiscord(a.playerId, DISCORD);
      await call('POST', '/api/me/avatar', { token: a.token, body: { custom: 'av:1:2' } });
      expect(fonte(a.playerId)).toBe('custom');
      expect(publico(a.playerId)).toBe('av:1:2');

      const r = await usar(a.token, 'discord');
      expect(r.status).toBe(200);
      expect(r.json.avatar).toMatchObject({ url: DISCORD, custom: null, hidden: false, source: 'discord', linkPhotos: ['discord'] });
      expect(publico(a.playerId)).toBe(DISCORD);
      // O chat fica sabendo da troca.
      expect(sala.at(-1)).toMatchObject({ path: '/perfil', body: { pid: a.playerId, avatar: DISCORD } });

      // Montar de novo passa a valer o avatar (a última escolha).
      await call('POST', '/api/me/avatar', { token: a.token, body: { custom: 'av:3:4' } });
      expect(fonte(a.playerId)).toBe('custom');
      expect(publico(a.playerId)).toBe('av:3:4');
    });

    it('com dois logins, vale o escolhido (não o atualizado por último); sem escolha, o mais recente', async () => {
      const a = await novo('Hugo Lima');
      vincularDiscord(a.playerId, DISCORD); // atualizado em 1
      vincularGoogle(a.playerId, GOOGLE); // atualizado em 2
      expect(publico(a.playerId)).toBe(GOOGLE);
      expect((await usar(a.token, 'discord')).json.avatar.url).toBe(DISCORD);
      expect((await call('GET', '/api/me/login', { token: a.token })).json.avatar).toMatchObject({ source: 'discord', linkPhotos: ['discord', 'google'] });
      expect((await usar(a.token, 'google')).json.avatar).toMatchObject({ url: GOOGLE, source: 'google' });
      expect((await usar(a.token, 'discord')).json.avatar.url).toBe(DISCORD);
      // A borda acompanha a foto escolhida.
      db.raw.prepare('UPDATE players SET photo_border = 3 WHERE id = ?').run(a.playerId);
      expect(publico(a.playerId)).toBe(`${DISCORD}#borda=3`);
      // Desvinculou o escolhido: cai na foto do outro login.
      db.raw.prepare("DELETE FROM player_links WHERE player_id = ? AND provider = 'discord'").run(a.playerId);
      expect(publico(a.playerId)).toBe(`${GOOGLE}#borda=3`);
    });

    it('escolher a foto de um login apaga a foto enviada (R2) e volta a mostrar a que estava escondida', async () => {
      const a = await novo('Iara Souza');
      vincularDiscord(a.playerId, DISCORD);
      const up = (await enviar(a.token, webp())).json.avatar.upload as string;
      expect(fonte(a.playerId)).toBe('upload');
      expect(publico(a.playerId)).toBe(up);
      await call('POST', '/api/me/avatar', { token: a.token, body: { hidden: true } });
      expect(publico(a.playerId)).toBeNull();

      const r = await usar(a.token, 'discord');
      expect(r.json.avatar).toMatchObject({ url: DISCORD, hidden: false, source: 'discord' });
      expect(r.json.avatar.upload).toBeUndefined();
      expect(coluna(a.playerId)).toMatchObject({ up: null, hidden: 0 });
      expect(r2.objs.size).toBe(0);

      // Enviar outra foto volta a valer a enviada; removê-la devolve a do login.
      const up2 = (await enviar(a.token, webp())).json.avatar.upload as string;
      expect(fonte(a.playerId)).toBe('upload');
      expect(publico(a.playerId)).toBe(up2);
      expect((await call('DELETE', '/api/me/avatar/upload', { token: a.token })).json.avatar).toMatchObject({ url: DISCORD });
      expect(fonte(a.playerId)).toBeNull();
    });

    it('recusa sem vínculo, sem foto guardada e fonte desconhecida, sem mexer na foto atual', async () => {
      const a = await novo('Joca Reis');
      await call('POST', '/api/me/avatar', { token: a.token, body: { custom: 'av:1:2' } });
      expect((await usar(a.token, 'twitch')).status).toBe(400);
      expect((await usar(a.token, 5)).status).toBe(400);
      const semVinculo = await usar(a.token, 'discord');
      expect(semVinculo.status).toBe(409);
      expect(semVinculo.json.error).toMatch(/vincule o Discord/);
      vincularGoogle(a.playerId, null); // vinculado, mas o provedor não informou foto
      const semFoto = await usar(a.token, 'google');
      expect(semFoto.status).toBe(409);
      expect(semFoto.json.error).toMatch(/não tem foto guardada/);
      expect((await call('GET', '/api/me/login', { token: a.token })).json.avatar).toEqual({ url: 'av:1:2', has: false, hidden: false, custom: 'av:1:2', source: 'custom' });
    });

    it('a migração marca a escolha de quem já tinha foto enviada ou avatar montado', () => {
      const raw = new DatabaseSync(':memory:');
      const dir = join(import.meta.dirname, '..', 'migrations');
      const files = readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
      for (const f of files.filter((f) => f < '0031')) raw.exec(readFileSync(join(dir, f), 'utf8'));
      const ins = raw.prepare('INSERT INTO players (id, nickname, nickname_key, token_hash, created_at, avatar_upload, avatar_custom) VALUES (?, ?, ?, ?, 1, ?, ?)');
      ins.run('p1', 'A', 'a', 'h1', 'https://x/api/avatars/p1/1.webp', null);
      ins.run('p2', 'B', 'b', 'h2', null, 'av:1:2');
      ins.run('p3', 'C', 'c', 'h3', null, null);
      for (const f of files.filter((f) => f >= '0031')) raw.exec(readFileSync(join(dir, f), 'utf8'));
      expect(raw.prepare('SELECT id, avatar_source AS s FROM players ORDER BY id').all()).toEqual([
        { id: 'p1', s: 'upload' },
        { id: 'p2', s: 'custom' },
        { id: 'p3', s: null },
      ]);
    });
  });

  it('montar um avatar do site apaga a foto enviada', async () => {
    const a = await novo('Fabi Rocha');
    await enviar(a.token, webp());
    expect(r2.objs.size).toBe(1);
    const r = await call('POST', '/api/me/avatar', { token: a.token, body: { custom: 'av:1:2' } });
    expect(r.json.avatar).toMatchObject({ url: 'av:1:2' });
    expect(r.json.avatar.upload).toBeUndefined();
    expect(r2.objs.size).toBe(0);
    expect(coluna(a.playerId).up).toBeNull();
  });

  it('enviar volta a mostrar a foto que estava escondida', async () => {
    const a = await novo('Gabi Nunes');
    await call('POST', '/api/me/avatar', { token: a.token, body: { hidden: true } });
    const r = await enviar(a.token, jpeg(), 'image/jpeg');
    expect(r.json.avatar.hidden).toBe(false);
    expect(r.json.avatar.url).toMatch(/\.jpg$/);
  });

  it('o dono apaga a foto enviada e bloqueia novos envios', async () => {
    const dono = await novo('OpalaTV');
    const a = await novo('Hugo Dias');
    vincularDiscord(a.playerId, 'https://cdn.discordapp.com/avatars/2/b.png');
    const up = (await enviar(a.token, webp())).json.avatar.upload;
    const agir = (body: object) => call('POST', '/api/admin/users', { token: dono.token, body });

    let f = (await call('GET', `/api/admin/users/${encodeURIComponent('Hugo Dias')}`, { token: dono.token })).json.user;
    expect(f).toMatchObject({ avatar: up, upload: up, uploadBlocked: false });
    // Quem não é dono não age.
    expect((await call('POST', '/api/admin/users', { token: a.token, body: { nickname: 'Hugo Dias', action: 'remove-upload' } })).status).toBe(403);

    sala = [];
    f = (await agir({ nickname: 'Hugo Dias', action: 'remove-upload' })).json.user;
    expect(f).toMatchObject({ upload: null, avatar: 'https://cdn.discordapp.com/avatars/2/b.png' });
    expect(r2.objs.size).toBe(0);
    expect(sala).toContainEqual({ path: '/perfil', body: { pid: a.playerId, avatar: 'https://cdn.discordapp.com/avatars/2/b.png' } });

    f = (await agir({ nickname: 'Hugo Dias', action: 'block-upload' })).json.user;
    expect(f.uploadBlocked).toBe(true);
    expect((await enviar(a.token, webp())).status).toBe(403);
    expect((await call('GET', '/api/me/login', { token: a.token })).json.avatar.uploadBlocked).toBe(true);
    // O dono não se bloqueia.
    expect((await agir({ nickname: 'OpalaTV', action: 'block-upload' })).status).toBe(400);

    f = (await agir({ nickname: 'Hugo Dias', action: 'unblock-upload' })).json.user;
    expect(f.uploadBlocked).toBe(false);
    expect((await enviar(a.token, webp())).status).toBe(200);

    // "Tirar a foto e a borda" também apaga a foto enviada.
    f = (await agir({ nickname: 'Hugo Dias', action: 'clear-avatar' })).json.user;
    expect(f).toMatchObject({ upload: null, avatar: null });
    expect(r2.objs.size).toBe(0);
  });

  it('conta banida não envia foto', async () => {
    const a = await novo('Iris Paz');
    db.raw.prepare('UPDATE players SET banned_until = ? WHERE id = ?').run(clock + 86_400_000, a.playerId);
    expect((await enviar(a.token, webp())).status).toBe(403);
    expect(r2.objs.size).toBe(0);
  });
});
