import { avatarDoSite, skinDoAvatar } from '../../../src/game/avatar';
import { exclusivoDoAvatar, lerPixel } from '../../../src/game/avatar-pixel';
import { TODOS_PREMIOS, premiosFaltando } from '../../../src/game/passe';
import { garantirLegado, premiosDe } from '../core/passe';
import { SKINS, idSkin, skinsFaltando } from '../../../src/game/skins';
import { skinsDe, tudoLiberado } from '../skins';
import type { Context, Hono } from 'hono';
import type { D1Database, R2Bucket } from '@cloudflare/workers-types';
import { apagarFotoEnviada } from './foto';
import { burnPasswordTime, hashPassword, iterationsFrom, validateEmail, validatePassword, verifyPassword } from '../core/password';
import { validateNickname } from '../core/nickname';
import {
  credentialsByLogin,
  credentialsOf,
  emailOwner,
  hitRateLimit,
  insertPlayerStmt,
  isUniqueViolation,
  nicknameTaken,
  setEmail,
  setPassword,
  type PlayerRow,
} from '../db';
import {
  addPlayerToken,
  historyCount,
  insertLink,
  linkOf,
  linkOwner,
  linksOf,
  avatarJson,
  avatarOf,
  setAvatarCustom,
  setPhotoBorder,
  setAvatarHidden,
  setAvatarSource,
  setLinkAvatar,
  mergePlayers,
  peekPendingLogin,
  savePendingLogin,
  saveOauthState,
  takeOauthState,
  takePendingLogin,
  type OauthView,
  type Provider,
} from '../ranked/store';

/**
 * Formas de entrar na conta. A conta continua sendo a de sempre (apelido + chave por aparelho);
 * cada forma de entrar só dá uma chave nova para o aparelho:
 *
 *   Senha
 *   POST   /api/auth/login               entra com usuário (apelido atual) ou e-mail + senha
 *   GET    /api/me/login                 como a conta entra: e-mail, se tem senha, Google/Discord vinculados
 *   POST   /api/me/password              define a senha (ou troca: aí os outros aparelhos saem)
 *   POST   /api/me/email                 define, troca ou tira o e-mail
 *   (criar conta já com senha: POST /api/players com `password` e, se quiser, `email`)
 *
 *   Google e Discord (OAuth), com :provider = google | discord
 *   GET    /api/auth/providers           público: quais estão configurados
 *   POST   /api/auth/:provider/start     começa: vincular (com conta) ou entrar/criar conta (sem conta)
 *   GET    /api/auth/:provider/callback  volta do provedor: vincula ou devolve um código ao site
 *   POST   /api/auth/:provider/pending   o que o código faz: entrar em qual conta, ou criar uma
 *   POST   /api/auth/:provider/login     entra na conta dona do login (juntando ou não o histórico)
 *   POST   /api/auth/:provider/signup    login novo e aparelho sem conta: cria a conta com o apelido escolhido
 *
 * Nenhuma delas é exigida pelo ranked: qualquer conta entra na fila.
 */

export interface AuthEnv {
  DB: D1Database;
  DISCORD_CLIENT_ID?: string;
  DISCORD_CLIENT_SECRET?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  /** Iterações do PBKDF2 nas senhas novas (padrão e teto: 100 mil). */
  PASSWORD_ITERATIONS?: string;
  SITE_URL?: string;
  EXTRA_ORIGINS?: string;
  /** Fotos enviadas pelos jogadores (R2). Montar um avatar do site apaga a foto enviada. */
  AVATARS?: R2Bucket;
}

type C = Context<{ Bindings: AuthEnv; Variables: { player: PlayerRow | null } }>;

export interface AuthDeps {
  now: () => Date;
  /** `fetch` para os provedores (injetável nos testes). */
  fetch?: typeof fetch;
  originAllowed: (origin: string, extra?: string) => boolean;
  writeLimit: (c: C, route: string, limit: number, windowSec: number) => Promise<boolean>;
  /** Avisa que o apelido de alguém mudou de conta (o app limpa o cache do ranking). */
  onAccountsChanged?: () => void;
  /** A foto do jogador (como os outros veem) mudou: avisa quem guarda cópia dela (o chat). */
  onAvatarChanged?: (c: C, playerId: string, url: string | null) => Promise<void>;
  /** O dono do site tem todas as skins. */
  isOwner?: (nickname: string) => boolean;
}

const STATE_TTL_MS = 10 * 60_000;
const LOGIN_TTL_MS = 10 * 60_000;
const CODE_RE = /^[A-Za-z0-9_-]{20,100}$/;
const DEFAULT_SITE = 'https://triviavlr.com.br';

interface ProviderDef {
  label: string;
  authorize: string;
  token: string;
  me: string;
  scope: string;
  extra: Record<string, string>;
  ids: (env: AuthEnv) => { id?: string; secret?: string };
  /** Tira o id (e o nome a mostrar ao dono) da resposta do provedor. */
  user: (u: Record<string, unknown>) => { id: string; name: string | null; avatar: string | null } | null;
  /** Tela da volta quando o `state` não vale (sem saber de onde veio). */
  defaultView: OauthView;
}

const str = (v: unknown) => (typeof v === 'string' ? v : '');

export const PROVIDERS: Record<Provider, ProviderDef> = {
  discord: {
    label: 'Discord',
    authorize: 'https://discord.com/oauth2/authorize',
    token: 'https://discord.com/api/oauth2/token',
    me: 'https://discord.com/api/users/@me',
    scope: 'identify',
    extra: { prompt: 'consent' },
    ids: (env) => ({ id: env.DISCORD_CLIENT_ID, secret: env.DISCORD_CLIENT_SECRET }),
    user: (u) => {
      const id = str(u.id);
      if (!/^\d{5,30}$/.test(id)) return null;
      // A foto pública do Discord: o endereço sai do id e do hash do avatar (sem avatar próprio, fica sem foto).
      const h = str(u.avatar);
      const avatar = /^(a_)?[0-9a-f]{32}$/.test(h) ? `https://cdn.discordapp.com/avatars/${id}/${h}.png?size=128` : null;
      return { id, name: (str(u.global_name) || str(u.username)).slice(0, 64) || null, avatar };
    },
    defaultView: 'ranked',
  },
  google: {
    label: 'Google',
    authorize: 'https://accounts.google.com/o/oauth2/v2/auth',
    token: 'https://oauth2.googleapis.com/token',
    me: 'https://openidconnect.googleapis.com/v1/userinfo',
    // O id, o e-mail (mostrado só ao dono, para saber qual Google está vinculado) e a foto do perfil.
    scope: 'openid email profile',
    extra: { prompt: 'select_account' },
    ids: (env) => ({ id: env.GOOGLE_CLIENT_ID, secret: env.GOOGLE_CLIENT_SECRET }),
    user: (u) => {
      const id = str(u.sub);
      if (!/^[A-Za-z0-9_-]{1,255}$/.test(id)) return null;
      let avatar: string | null = null;
      try {
        const pic = new URL(str(u.picture));
        if (pic.protocol === 'https:' && pic.hostname.endsWith('.googleusercontent.com') && pic.href.length <= 500) avatar = pic.href;
      } catch {
        avatar = null;
      }
      return { id, name: str(u.email).slice(0, 254) || null, avatar };
    },
    defaultView: 'conta',
  },
};

const isProvider = (p: string | undefined): p is Provider => p === 'discord' || p === 'google';
export const providerOn = (env: AuthEnv, p: Provider) => {
  const k = PROVIDERS[p].ids(env);
  return !!k.id && !!k.secret;
};

const enc = new TextEncoder();
async function sha256(text: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', enc.encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function newCode(bytesLen = 24): string {
  const bytes = crypto.getRandomValues(new Uint8Array(bytesLen));
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function body(c: C): Promise<Record<string, unknown>> {
  const b = await c.req.json().catch(() => null);
  return b && typeof b === 'object' && !Array.isArray(b) ? (b as Record<string, unknown>) : {};
}

export function authRoutes(app: Hono<{ Bindings: AuthEnv; Variables: { player: PlayerRow | null } }>, deps: AuthDeps) {
  const err = (c: C, status: 400 | 401 | 403 | 404 | 409 | 429 | 503, error: string, extra: object = {}) => c.json({ error, ...extra }, status);
  const iterations = (c: C) => iterationsFrom(c.env.PASSWORD_ITERATIONS);
  /** Chave nova deste aparelho para a conta. */
  const issueToken = async (c: C, playerId: string, t: number) => {
    const token = newCode(32);
    await addPlayerToken(c.env.DB, await sha256(token), playerId, t);
    return token;
  };
  const nicknameOf = async (db: D1Database, id: string) =>
    (await db.prepare('SELECT nickname FROM players WHERE id = ?').bind(id).first<{ nickname: string }>())?.nickname ?? null;

  // ================================================================ senha

  app.post('/api/auth/login', async (c) => {
    if (!(await deps.writeLimit(c, 'login', 10, 900))) return err(c, 429, 'muitas tentativas deste IP, espere alguns minutos');
    const b = await body(c);
    const raw = typeof b.login === 'string' ? b.login.trim() : '';
    const password = typeof b.password === 'string' ? b.password : '';
    if (!raw || !password || password.length > 512) return err(c, 400, 'preencha o usuário (ou e-mail) e a senha');
    let who: Awaited<ReturnType<typeof credentialsByLogin>> = null;
    if (raw.includes('@')) {
      const e = validateEmail(raw);
      if (e.ok) who = await credentialsByLogin(c.env.DB, { email: e.email });
    } else {
      const n = validateNickname(raw);
      if (n.ok) who = await credentialsByLogin(c.env.DB, { key: n.key });
    }
    const t = deps.now().getTime();
    const wrong = () => err(c, 401, 'usuário ou senha incorretos');
    if (!who?.passwordHash) {
      await burnPasswordTime(password, iterations(c)); // mesmo tempo com ou sem conta
      return wrong();
    }
    // Também por conta: chutar a senha de alguém trocando de IP não adianta.
    if (!(await hitRateLimit(c.env.DB, `login-acc:${who.id}`, 20, 3600, t))) return err(c, 429, 'muitas tentativas nesta conta, espere um pouco');
    if (!(await verifyPassword(password, who.passwordHash))) return wrong();
    const atual = c.get('player');
    const merged = b.merge === true && atual && atual.id !== who.id ? await mergePlayers(c.env.DB, atual.id, who.id, t) : false;
    if (merged) deps.onAccountsChanged?.();
    const token = await issueToken(c, who.id, t);
    return c.json({ playerId: who.id, token, nickname: who.nickname, merged });
  });

  app.get('/api/me/login', async (c) => {
    const player = c.get('player');
    if (!player) return err(c, 401, 'token ausente ou inválido');
    const [cred, links, foto] = await Promise.all([credentialsOf(c.env.DB, player.id), linksOf(c.env.DB, player.id), avatarOf(c.env.DB, player.id)]);
    const link = (p: Provider) => {
      const l = links.find((x) => x.provider === p);
      return { configured: providerOn(c.env, p), linked: !!l, name: l?.name ?? null };
    };
    c.header('Cache-Control', 'no-store');
    return c.json({
      nickname: player.nickname,
      email: cred?.email ?? null,
      hasPassword: !!cred?.passwordHash,
      google: link('google'),
      discord: link('discord'),
      /** Foto de perfil (enviada, do Discord ou do Google): o endereço como os outros veem, se há foto e se está escondida. */
      avatar: avatarJson(foto),
      /** O envio de foto própria está ligado (o bucket R2 existe). */
      ...(c.env.AVATARS ? { photoUpload: true } : {}),
    });
  });

  /** O dono do site, ou uma conta para quem ele liberou tudo: tem todas as skins e todos os prêmios do passe. */
  const temTudo = async (db: D1Database, p: { id: string; nickname: string }) => !!deps.isOwner?.(p.nickname) || (await tudoLiberado(db, p.id));

  /** Esconde ou volta a mostrar a foto de perfil, ou troca a foto por um avatar montado no site. */
  app.post('/api/me/avatar', async (c) => {
    const player = c.get('player');
    if (!player) return err(c, 401, 'token ausente ou inválido');
    const b = await body(c);
    // `custom`: o avatar montado no site ("av:<fundo>:<figura>" ou a pessoa "av:p:…"), ou null para voltar à foto do login vinculado.
    if ('custom' in b) {
      if (b.custom !== null && !avatarDoSite(b.custom)) return err(c, 400, 'avatar inválido');
      // Skin só entra no avatar de quem já ganhou cada peça.
      const skin = skinDoAvatar(b.custom);
      if (skin) {
        const { owned } = await skinsDe(c.env.DB, player.id, deps.now().getTime(), await temTudo(c.env.DB, player));
        if (skinsFaltando(skin, new Set(owned)).length) return err(c, 403, 'você ainda não ganhou essa skin');
      }
      // Skin exclusiva (a de uma pessoa real): só de quem o dono do site liberou.
      const exclusivo = exclusivoDoAvatar(b.custom);
      if (exclusivo) {
        const { owned } = await skinsDe(c.env.DB, player.id, deps.now().getTime(), await temTudo(c.env.DB, player));
        if (!owned.includes(exclusivo)) return err(c, 403, 'essa skin é exclusiva');
      }
      // Peças do passe: antes de qualquer troca, guarda o que a conta já vestia; depois, só entra o que ela tem.
      await garantirLegado(c.env.DB, player, deps.now().getTime());
      const px = lerPixel(b.custom);
      if (px && !(await temTudo(c.env.DB, player)) && premiosFaltando(px, await premiosDe(c.env.DB, player.id)).length)
        return err(c, 403, 'essa peça ainda não saiu no seu passe');
      await setAvatarCustom(c.env.DB, player.id, b.custom as string | null);
      // Montar um avatar do site tira a foto enviada (as duas não convivem: a enviada viria na frente).
      if (b.custom !== null) await apagarFotoEnviada(c.env.DB, c.env.AVATARS, player.id);
    } else if ('photoBorder' in b) {
      // Borda em volta da foto do login vinculado: só uma que a conta já ganhou (0 tira a borda).
      const n = b.photoBorder;
      if (typeof n !== 'number' || !Number.isInteger(n) || n < 0 || n >= SKINS.borda.length) return err(c, 400, 'borda inválida');
      if (n > 0) {
        const { owned } = await skinsDe(c.env.DB, player.id, deps.now().getTime(), await temTudo(c.env.DB, player));
        if (!owned.includes(idSkin('borda', n))) return err(c, 403, 'você ainda não ganhou essa borda');
      }
      await setPhotoBorder(c.env.DB, player.id, n);
    } else if ('source' in b) {
      // Usar a foto de um login já vinculado: vale a que está guardada, sem abrir o login do provedor.
      const p = b.source;
      if (typeof p !== 'string' || !(p in PROVIDERS)) return err(c, 400, 'fonte de foto inválida');
      if (!(await linkOf(c.env.DB, player.id, p as Provider))) return err(c, 409, `vincule o ${PROVIDERS[p as Provider].label} à conta para usar a foto dele`);
      if (!(await setAvatarSource(c.env.DB, player.id, p)))
        return err(c, 409, `o ${PROVIDERS[p as Provider].label} não tem foto guardada; entre com ele de novo para buscar a foto`);
      await apagarFotoEnviada(c.env.DB, c.env.AVATARS, player.id);
    } else if (typeof b.hidden === 'boolean') await setAvatarHidden(c.env.DB, player.id, b.hidden);
    else return err(c, 400, 'informe hidden (true ou false), custom, photoBorder ou source');
    const foto = await avatarOf(c.env.DB, player.id);
    await deps.onAvatarChanged?.(c, player.id, foto.url).catch(() => undefined);
    return c.json({ avatar: avatarJson(foto) });
  });

  /** As skins do avatar: o que a conta já ganhou e os números das metas. */
  app.get('/api/me/skins', async (c) => {
    const player = c.get('player');
    if (!player) return err(c, 401, 'token ausente ou inválido');
    c.header('Cache-Control', 'no-store');
    // `passe`: as peças do passe que a conta tem ("px:…"), para o editor do avatar pixel trancar as outras.
    await garantirLegado(c.env.DB, player, deps.now().getTime());
    const dono = await temTudo(c.env.DB, player);
    const [skins, passe] = await Promise.all([skinsDe(c.env.DB, player.id, deps.now().getTime(), dono), dono ? [...TODOS_PREMIOS] : premiosDe(c.env.DB, player.id)]);
    return c.json({ ...skins, passe });
  });

  app.post('/api/me/password', async (c) => {
    const player = c.get('player');
    if (!player) return err(c, 401, 'token ausente ou inválido');
    if (!(await deps.writeLimit(c, 'password', 10, 3600))) return err(c, 429, 'muitas tentativas deste IP, tente mais tarde');
    const b = await body(c);
    const v = validatePassword(b.password);
    if (!v.ok) return err(c, 400, v.error);
    const cred = await credentialsOf(c.env.DB, player.id);
    if (!cred) return err(c, 401, 'token ausente ou inválido');
    const hash = await hashPassword(v.password, iterations(c));
    if (!cred.passwordHash) {
      await setPassword(c.env.DB, player.id, hash);
      return c.json({ ok: true, changed: false });
    }
    // Trocar exige a senha atual, e os outros aparelhos saem (este ganha uma chave nova).
    const atual = typeof b.currentPassword === 'string' ? b.currentPassword : '';
    if (!(await hitRateLimit(c.env.DB, `login-acc:${player.id}`, 20, 3600, deps.now().getTime()))) return err(c, 429, 'muitas tentativas nesta conta, espere um pouco');
    if (!atual || !(await verifyPassword(atual, cred.passwordHash))) return err(c, 403, 'a senha atual não confere');
    const token = newCode(32);
    await setPassword(c.env.DB, player.id, hash, { tokenHash: await sha256(token) });
    return c.json({ ok: true, changed: true, token });
  });

  /** Desvincula o Google ou o Discord da conta. O login fica livre para ser vinculado de novo (nesta ou em outra conta). */
  app.post('/api/me/unlink', async (c) => {
    const player = c.get('player');
    if (!player) return err(c, 401, 'token ausente ou inválido');
    if (!(await deps.writeLimit(c, 'unlink', 6, 86400))) return err(c, 429, 'muitas trocas de vínculo hoje, tente amanhã');
    const b = await body(c);
    const provider = b.provider === 'google' || b.provider === 'discord' ? (b.provider as Provider) : null;
    if (!provider) return err(c, 400, 'provedor inválido');
    const r = await c.env.DB.prepare('DELETE FROM player_links WHERE player_id = ? AND provider = ?').bind(player.id, provider).run();
    if (!r.meta.changes) return err(c, 404, 'esse login não está vinculado');
    // A foto que vinha desse login some: avisa quem guarda cópia (o chat).
    await deps.onAvatarChanged?.(c, player.id, (await avatarOf(c.env.DB, player.id)).url).catch(() => undefined);
    return c.json({ ok: true });
  });

  app.post('/api/me/email', async (c) => {
    const player = c.get('player');
    if (!player) return err(c, 401, 'token ausente ou inválido');
    if (!(await deps.writeLimit(c, 'email', 10, 3600))) return err(c, 429, 'muitas tentativas deste IP, tente mais tarde');
    const b = await body(c);
    let email: string | null = null;
    if (b.email !== null && b.email !== '') {
      const e = validateEmail(b.email);
      if (!e.ok) return err(c, 400, e.error);
      email = e.email;
    }
    const cred = await credentialsOf(c.env.DB, player.id);
    if (!cred) return err(c, 401, 'token ausente ou inválido');
    if (cred.email === email) return c.json({ email });
    // O e-mail serve para entrar: com senha definida, mexer nele pede a senha.
    if (cred.passwordHash) {
      const atual = typeof b.currentPassword === 'string' ? b.currentPassword : '';
      if (!(await hitRateLimit(c.env.DB, `login-acc:${player.id}`, 20, 3600, deps.now().getTime()))) return err(c, 429, 'muitas tentativas nesta conta, espere um pouco');
      if (!atual || !(await verifyPassword(atual, cred.passwordHash))) return err(c, 403, 'a senha atual não confere');
    }
    if (email && (await emailOwner(c.env.DB, email))) return err(c, 409, 'esse e-mail já está em uso em outra conta');
    try {
      await setEmail(c.env.DB, player.id, email);
    } catch (e) {
      if (isUniqueViolation(e)) return err(c, 409, 'esse e-mail já está em uso em outra conta');
      throw e;
    }
    return c.json({ email });
  });

  // ================================================================ Google e Discord

  /** Público: quais logins externos este servidor oferece (o site só mostra os botões configurados). */
  app.get('/api/auth/providers', (c) => {
    c.header('Cache-Control', 'public, max-age=60');
    return c.json({ google: providerOn(c.env, 'google'), discord: providerOn(c.env, 'discord') });
  });

  const providerOf = (c: C): Provider | null => {
    const p = c.req.param('provider');
    return isProvider(p) ? p : null;
  };
  const callbackUrl = (c: C, p: Provider) => `${new URL(c.req.url).origin}/api/auth/${p}/callback`;
  const expirou = (p: Provider) => `esse pedido de login expirou; entre com o ${PROVIDERS[p].label} de novo`;

  app.post('/api/auth/:provider/start', async (c) => {
    const p = providerOf(c);
    if (!p) return err(c, 404, 'rota não encontrada');
    const def = PROVIDERS[p];
    const b = await body(c);
    const view: OauthView = b.view === 'conta' ? 'conta' : 'ranked';
    const player = c.get('player');
    // Pelo ranked é sempre vincular à conta do aparelho; pela conta, sem conta é entrar ou criar.
    if (!player && view === 'ranked') return err(c, 401, `crie um apelido antes de vincular o ${def.label}`);
    if (!providerOn(c.env, p)) return err(c, 503, `o login com ${def.label} ainda não está configurado`);
    if (!(await deps.writeLimit(c, p, 20, 3600))) return err(c, 429, 'muitas tentativas deste IP, tente mais tarde');
    // Já vinculado só passa para atualizar a foto (`photo`): a volta confere que é o mesmo login e guarda a foto nova.
    if (player && b.photo !== true && (await linkOf(c.env.DB, player.id, p))) return err(c, 409, `sua conta já está vinculada a um ${def.label}`);
    const origin = c.req.header('Origin') ?? '';
    const returnTo = origin && deps.originAllowed(origin, c.env.EXTRA_ORIGINS) ? origin : (c.env.SITE_URL ?? DEFAULT_SITE);
    const state = newCode();
    const t = deps.now().getTime();
    await saveOauthState(c.env.DB, { state, provider: p, playerId: player?.id ?? null, returnTo, view, expiresAt: t + STATE_TTL_MS, now: t });
    const q = new URLSearchParams({ client_id: def.ids(c.env).id!, response_type: 'code', redirect_uri: callbackUrl(c, p), scope: def.scope, state, ...def.extra });
    return c.json({ url: `${def.authorize}?${q}` });
  });

  app.get('/api/auth/:provider/callback', async (c) => {
    const p = providerOf(c);
    if (!p) return err(c, 404, 'rota não encontrada');
    const def = PROVIDERS[p];
    const t = deps.now().getTime();
    const st = await takeOauthState(c.env.DB, c.req.query('state') ?? '', p, t);
    // Sem `state` válido não se sabe nem para onde voltar: manda para o site, com o motivo.
    const back = (motivo: string) => {
      const view = st?.view ?? def.defaultView;
      return c.redirect(`${st?.returnTo ?? c.env.SITE_URL ?? DEFAULT_SITE}/#/${view}/${p}/${motivo}`, 302);
    };
    if (!st) return back('expirou');
    const code = c.req.query('code');
    if (!code || !providerOn(c.env, p)) return back('cancelado');
    const f = deps.fetch ?? fetch;
    const ids = def.ids(c.env);
    try {
      const tok = await f(def.token, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ client_id: ids.id!, client_secret: ids.secret!, grant_type: 'authorization_code', code, redirect_uri: callbackUrl(c, p) }),
      });
      if (!tok.ok) return back('erro');
      const access = ((await tok.json()) as { access_token?: string }).access_token;
      if (!access) return back('erro');
      const me = await f(def.me, { headers: { Authorization: `Bearer ${access}` } });
      if (!me.ok) return back('erro');
      const user = def.user((await me.json()) as Record<string, unknown>);
      if (!user) return back('erro');
      await setLinkAvatar(c.env.DB, p, user.id, user.avatar, t);
      const dono = await linkOwner(c.env.DB, p, user.id);
      if (dono && dono === st.playerId) {
        // Já vinculado: o jogador abriu o login só para buscar a foto, então ela passa a ser a escolha dele.
        if (user.avatar && (await setAvatarSource(c.env.DB, dono, p))) {
          await apagarFotoEnviada(c.env.DB, c.env.AVATARS, dono);
          await deps.onAvatarChanged?.(c, dono, (await avatarOf(c.env.DB, dono)).url).catch(() => undefined);
        }
        return back('ok');
      }
      if (dono || !st.playerId) {
        // Já é de outra conta (outro aparelho, dados apagados…), ou é novo e o aparelho não tem conta:
        // volta com um código de uso único; o site pergunta se entra (juntando ou não) ou pede o apelido.
        const codigo = newCode();
        await savePendingLogin(c.env.DB, {
          codeHash: await sha256(codigo),
          provider: p,
          from: st.playerId,
          to: dono,
          externalId: user.id,
          name: user.name,
          expiresAt: t + LOGIN_TTL_MS,
          now: t,
        });
        return back(`${dono ? 'entrar' : 'novo'}-${codigo}`);
      }
      const ok = await insertLink(c.env.DB, { playerId: st.playerId, provider: p, externalId: user.id, name: user.name, now: t });
      return back(ok ? 'ok' : 'em-uso');
    } catch (e) {
      console.error(`falha no login com ${def.label}`, e);
      return back('erro');
    }
  });

  /** Lê o código do corpo e confere que serve a este aparelho (o que começou o login). */
  async function pendente(c: C, p: Provider) {
    const player = c.get('player');
    const b = await body(c);
    const code = typeof b.code === 'string' && CODE_RE.test(b.code) ? b.code : null;
    if (!code) return { erro: err(c, 400, 'código inválido') };
    const hash = await sha256(code);
    const t = deps.now().getTime();
    const olhar = await peekPendingLogin(c.env.DB, hash, t);
    // O código só serve ao aparelho (conta) que começou o login, e ao provedor dele.
    const dono = olhar?.from ?? null;
    if (!olhar || olhar.provider !== p || (dono !== null && dono !== player?.id)) return { erro: err(c, 409, expirou(p)) };
    // Quem chama gasta o código (takePendingLogin) só depois de conferir o resto.
    return { player: dono === null ? null : player, login: olhar, hash, body: b, t };
  }

  app.post('/api/auth/:provider/pending', async (c) => {
    const p = providerOf(c);
    if (!p) return err(c, 404, 'rota não encontrada');
    const r = await pendente(c, p);
    if ('erro' in r) return r.erro;
    const alvo = r.login.to ? await nicknameOf(c.env.DB, r.login.to) : null;
    if (r.login.to && !alvo) return err(c, 409, expirou(p));
    return c.json({
      provider: p,
      isNew: !r.login.to,
      nickname: alvo,
      name: r.login.name,
      current: r.player?.nickname ?? null,
      history: r.player ? await historyCount(c.env.DB, r.player.id) : 0,
    });
  });

  app.post('/api/auth/:provider/login', async (c) => {
    const p = providerOf(c);
    if (!p) return err(c, 404, 'rota não encontrada');
    if (!(await deps.writeLimit(c, `${p}-login`, 20, 3600))) return err(c, 429, 'muitas tentativas deste IP, tente mais tarde');
    const r = await pendente(c, p);
    if ('erro' in r) return r.erro;
    if (!r.login.to) return err(c, 409, 'esse login ainda não tem conta: escolha um apelido para criar');
    if (!(await takePendingLogin(c.env.DB, r.hash, r.t))) return err(c, 409, expirou(p));
    const merged = r.body.merge === true && r.player ? await mergePlayers(c.env.DB, r.player.id, r.login.to, r.t) : false;
    if (merged) deps.onAccountsChanged?.();
    // Chave nova para este aparelho (a original da conta só existe em hash).
    const token = await issueToken(c, r.login.to, r.t);
    return c.json({ playerId: r.login.to, token, nickname: (await nicknameOf(c.env.DB, r.login.to)) ?? '', merged });
  });

  app.post('/api/auth/:provider/signup', async (c) => {
    const p = providerOf(c);
    if (!p) return err(c, 404, 'rota não encontrada');
    if (!(await deps.writeLimit(c, 'players', 5, 3600))) return err(c, 429, 'muitas contas criadas deste IP, tente mais tarde');
    const r = await pendente(c, p);
    if ('erro' in r) return r.erro;
    if (r.login.to) return err(c, 409, 'esse login já tem conta: entre nela');
    const v = validateNickname(r.body.nickname);
    if (!v.ok) return err(c, 400, v.error);
    if (await nicknameTaken(c.env.DB, v.key)) return err(c, 409, 'esse apelido já está em uso, tente outro');
    if (!(await takePendingLogin(c.env.DB, r.hash, r.t))) return err(c, 409, expirou(p));
    const token = newCode(32);
    const id = crypto.randomUUID();
    try {
      await c.env.DB.batch([
        insertPlayerStmt(c.env.DB, { id, nickname: v.nickname, key: v.key, tokenHash: await sha256(token), now: r.t }),
        c.env.DB
          .prepare('INSERT INTO player_links (player_id, provider, external_id, name, linked_at) VALUES (?, ?, ?, ?, ?)')
          .bind(id, p, r.login.externalId, r.login.name, r.t),
      ]);
    } catch (e) {
      // Apelido pego no meio do caminho, ou o mesmo login criou outra conta ao mesmo tempo.
      if (isUniqueViolation(e)) return err(c, 409, `não deu para criar a conta; entre com o ${PROVIDERS[p].label} de novo`);
      throw e;
    }
    return c.json({ playerId: id, token, nickname: v.nickname }, 201);
  });
}
