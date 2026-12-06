import type { Context, Hono } from 'hono';
import type { D1Database, DurableObjectNamespace } from '@cloudflare/workers-types';
import { LIGAS, MIN_PARTIDAS_SUBIR, fimDaSemana, ordenarGrupo, semanaDe, zonas } from '../core/leagues';
import { PARTIDAS_COLOCACAO } from '../core/rating';
import type { PlayerRow } from '../db';
import {
  addPlayerToken,
  entryOf,
  groupRows,
  historyCount,
  insertLink,
  lastClosedEntry,
  leagueCounts,
  leagueRows,
  linkOf,
  linkOwner,
  mergePlayers,
  peekDiscordLogin,
  rankedPlayer,
  saveDiscordLogin,
  saveOauthState,
  takeDiscordLogin,
  takeOauthState,
} from '../ranked/store';

/**
 * Rotas do ranked:
 *   POST   /api/auth/discord/start     começa o vínculo com o Discord (devolve a URL de login)
 *   GET    /api/auth/discord/callback  volta do Discord: grava o vínculo e redireciona ao site
 *   POST   /api/auth/discord/pending   o Discord já era de outra conta: mostra qual, antes de entrar
 *   POST   /api/auth/discord/login     entra nessa conta neste aparelho (juntando ou não o histórico)
 *   GET    /api/ranked/status          público: o ranked está aberto? (Discord configurado)
 *   GET    /api/ranked/leaderboard?league=N   público: classificação de uma liga na semana
 *   GET    /api/ranked/me              situação do jogador: liga, colocação, grupo da semana
 *   POST   /api/ranked/queue           entra/continua na fila (bater a cada ~2 s)
 *   DELETE /api/ranked/queue           sai da fila
 *
 * O ranked exige a conta vinculada ao Discord: é o que dificulta contas extras.
 */

export interface RankedEnv {
  DB: D1Database;
  ROOMS?: DurableObjectNamespace;
  /** Durable Object único da fila do ranked. */
  QUEUE?: DurableObjectNamespace;
  DISCORD_CLIENT_ID?: string;
  DISCORD_CLIENT_SECRET?: string;
  /** Endereço do site (para onde o login volta quando o pedido não traz uma origem permitida). */
  SITE_URL?: string;
  EXTRA_ORIGINS?: string;
}

type C = Context<{ Bindings: RankedEnv; Variables: { player: PlayerRow | null } }>;

export interface RankedDeps {
  now: () => Date;
  /** `fetch` usado para falar com o Discord (injetável nos testes). */
  fetch?: typeof fetch;
  originAllowed: (origin: string, extra?: string) => boolean;
  writeLimit: (c: C, route: string, limit: number, windowSec: number) => Promise<boolean>;
}

const PROVIDER = 'discord';
const STATE_TTL_MS = 10 * 60_000;
const LOGIN_TTL_MS = 10 * 60_000;
const CODE_RE = /^[A-Za-z0-9_-]{20,100}$/;
const DEFAULT_SITE = 'https://triviavlr.com.br';
const discordOn = (env: RankedEnv) => !!env.DISCORD_CLIENT_ID && !!env.DISCORD_CLIENT_SECRET;

const enc = new TextEncoder();
/** Mesmo hash das chaves em `players.token_hash` (SHA-256 em hex). */
async function sha256(text: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', enc.encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function newState(bytesLen = 24): string {
  const bytes = crypto.getRandomValues(new Uint8Array(bytesLen));
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function rankedRoutes(app: Hono<{ Bindings: RankedEnv; Variables: { player: PlayerRow | null } }>, deps: RankedDeps) {
  const err = (c: C, status: 400 | 401 | 403 | 409 | 429 | 503, error: string, extra: object = {}) => c.json({ error, ...extra }, status);
  const callbackUrl = (c: C) => `${new URL(c.req.url).origin}/api/auth/discord/callback`;

  // ---------------------------------------------------------------- Discord

  app.post('/api/auth/discord/start', async (c) => {
    const player = c.get('player');
    if (!player) return err(c, 401, 'crie um apelido antes de vincular o Discord');
    if (!discordOn(c.env)) return err(c, 503, 'o login com Discord ainda não está configurado');
    if (!(await deps.writeLimit(c, 'discord', 20, 3600))) return err(c, 429, 'muitas tentativas deste IP, tente mais tarde');
    if (await linkOf(c.env.DB, player.id)) return err(c, 409, 'sua conta já está vinculada a um Discord');
    const origin = c.req.header('Origin') ?? '';
    const returnTo = origin && deps.originAllowed(origin, c.env.EXTRA_ORIGINS) ? origin : (c.env.SITE_URL ?? DEFAULT_SITE);
    const state = newState();
    const t = deps.now().getTime();
    await saveOauthState(c.env.DB, { state, playerId: player.id, returnTo, expiresAt: t + STATE_TTL_MS, now: t });
    const q = new URLSearchParams({ client_id: c.env.DISCORD_CLIENT_ID!, response_type: 'code', redirect_uri: callbackUrl(c), scope: 'identify', state, prompt: 'consent' });
    return c.json({ url: `https://discord.com/oauth2/authorize?${q}` });
  });

  app.get('/api/auth/discord/callback', async (c) => {
    const t = deps.now().getTime();
    const st = await takeOauthState(c.env.DB, c.req.query('state') ?? '', t);
    // Sem `state` válido não se sabe nem para onde voltar: manda para o site, com o motivo.
    const back = (motivo: string) => c.redirect(`${st?.returnTo ?? c.env.SITE_URL ?? DEFAULT_SITE}/#/ranked/discord/${motivo}`, 302);
    if (!st) return back('expirou');
    const code = c.req.query('code');
    if (!code || !discordOn(c.env)) return back('cancelado');
    const f = deps.fetch ?? fetch;
    try {
      const tok = await f('https://discord.com/api/oauth2/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          client_id: c.env.DISCORD_CLIENT_ID!,
          client_secret: c.env.DISCORD_CLIENT_SECRET!,
          grant_type: 'authorization_code',
          code,
          redirect_uri: callbackUrl(c),
        }),
      });
      if (!tok.ok) return back('erro');
      const access = ((await tok.json()) as { access_token?: string }).access_token;
      if (!access) return back('erro');
      const me = await f('https://discord.com/api/users/@me', { headers: { Authorization: `Bearer ${access}` } });
      if (!me.ok) return back('erro');
      const user = (await me.json()) as { id?: string; username?: string; global_name?: string | null };
      if (!user.id || !/^\d{5,30}$/.test(user.id)) return back('erro');
      const dono = await linkOwner(c.env.DB, PROVIDER, user.id);
      if (dono === st.playerId) return back('ok');
      if (dono) {
        // Esse Discord já é de outra conta (outro aparelho, dados apagados…): a pessoa provou que é
        // a dona. Volta com um código de uso único; o site pergunta se junta o histórico e entra.
        const codigo = newState();
        await saveDiscordLogin(c.env.DB, { codeHash: await sha256(codigo), from: st.playerId, to: dono, expiresAt: t + LOGIN_TTL_MS, now: t });
        return back(`entrar-${codigo}`);
      }
      const name = (user.global_name || user.username || '').slice(0, 64) || null;
      const ok = await insertLink(c.env.DB, { playerId: st.playerId, provider: PROVIDER, externalId: user.id, name, now: t });
      return back(ok ? 'ok' : 'em-uso');
    } catch (e) {
      console.error('falha no login com Discord', e);
      return back('erro');
    }
  });

  /** Lê o código do corpo e confere que é do jogador do token. */
  async function loginPendente(c: C, gastar: boolean) {
    const player = c.get('player');
    if (!player) return { erro: err(c, 401, 'token ausente ou inválido') };
    const body = (await c.req.json().catch(() => null)) as { code?: unknown; merge?: unknown } | null;
    const code = typeof body?.code === 'string' && CODE_RE.test(body.code) ? body.code : null;
    if (!code) return { erro: err(c, 400, 'código inválido') };
    const hash = await sha256(code);
    const t = deps.now().getTime();
    const olhar = await peekDiscordLogin(c.env.DB, hash, t);
    // O código só serve ao aparelho (conta) que começou o login.
    if (!olhar || olhar.from !== player.id) return { erro: err(c, 409, 'esse pedido de login expirou; entre com o Discord de novo') };
    if (gastar && !(await takeDiscordLogin(c.env.DB, hash, t))) return { erro: err(c, 409, 'esse pedido de login expirou; entre com o Discord de novo') };
    return { player, to: olhar.to, merge: body?.merge === true, t };
  }

  app.post('/api/auth/discord/pending', async (c) => {
    const p = await loginPendente(c, false);
    if ('erro' in p) return p.erro;
    const alvo = await c.env.DB.prepare('SELECT nickname FROM players WHERE id = ?').bind(p.to).first<{ nickname: string }>();
    if (!alvo) return err(c, 409, 'esse pedido de login expirou; entre com o Discord de novo');
    return c.json({ nickname: alvo.nickname, current: p.player.nickname, history: await historyCount(c.env.DB, p.player.id) });
  });

  app.post('/api/auth/discord/login', async (c) => {
    if (!(await deps.writeLimit(c, 'discord-login', 20, 3600))) return err(c, 429, 'muitas tentativas deste IP, tente mais tarde');
    const p = await loginPendente(c, true);
    if ('erro' in p) return p.erro;
    const merged = p.merge ? await mergePlayers(c.env.DB, p.player.id, p.to, p.t) : false;
    // Chave nova para este aparelho (a original da conta só existe em hash).
    const token = newState(32);
    await addPlayerToken(c.env.DB, await sha256(token), p.to, p.t);
    const alvo = await c.env.DB.prepare('SELECT nickname FROM players WHERE id = ?').bind(p.to).first<{ nickname: string }>();
    return c.json({ playerId: p.to, token, nickname: alvo?.nickname ?? '', merged });
  });

  // ---------------------------------------------------------------- situação

  /** Público: o ranked já está aberto neste servidor? (o site troca o cartaz "em breve" pelo botão). */
  app.get('/api/ranked/status', (c) => {
    c.header('Cache-Control', 'public, max-age=60');
    return c.json({ open: discordOn(c.env) && !!c.env.QUEUE && !!c.env.ROOMS });
  });

  /** Público: a liga inteira na semana (todos os grupos juntos), mais quantos jogadores há em cada liga. */
  app.get('/api/ranked/leaderboard', async (c) => {
    const raw = c.req.query('league') ?? '';
    const league = /^\d$/.test(raw) ? Number(raw) : NaN;
    if (!(league >= 0 && league < LIGAS.length)) return err(c, 400, 'liga inválida');
    const week = semanaDe(deps.now());
    const [rows, counts] = await Promise.all([leagueRows(c.env.DB, league, week), leagueCounts(c.env.DB, LIGAS.length)]);
    c.header('Cache-Control', 'public, max-age=30');
    return c.json({
      week,
      endsAt: fimDaSemana(week),
      league,
      total: counts[league],
      counts,
      rows: rows.map((r, i) => ({ rank: i + 1, nickname: r.nickname, points: r.points, games: r.games, wins: r.wins })),
    });
  });

  app.get('/api/ranked/me', async (c) => {
    const player = c.get('player');
    if (!player) return err(c, 401, 'token ausente ou inválido');
    const t = deps.now();
    const week = semanaDe(t);
    const [link, rp] = await Promise.all([linkOf(c.env.DB, player.id), rankedPlayer(c.env.DB, player.id)]);
    const entry = rp.league === null ? null : await entryOf(c.env.DB, week, player.id);
    let group: object | null = null;
    if (entry) {
      const ordenado = ordenarGrupo(await groupRows(c.env.DB, entry.groupId));
      const z = zonas(ordenado, entry.league);
      group = {
        league: entry.league,
        rows: ordenado.map((r, i) => ({ rank: i + 1, nickname: r.nickname, points: r.points, games: r.games, wins: r.wins, zone: z[i], me: r.playerId === player.id })),
      };
    }
    const last = await lastClosedEntry(c.env.DB, player.id, week);
    c.header('Cache-Control', 'no-store');
    return c.json({
      open: discordOn(c.env) && !!c.env.QUEUE && !!c.env.ROOMS,
      discord: { configured: discordOn(c.env), linked: !!link, name: link?.name ?? null },
      leagues: LIGAS,
      placement: { played: Math.min(rp.games, PARTIDAS_COLOCACAO), total: PARTIDAS_COLOCACAO, done: rp.league !== null },
      league: rp.league,
      record: { games: rp.games, wins: rp.wins, losses: rp.losses, draws: rp.draws },
      week: { from: week, endsAt: fimDaSemana(week), minGamesToPromote: MIN_PARTIDAS_SUBIR },
      entry: entry ? { points: entry.points, games: entry.games, wins: entry.wins } : null,
      group,
      last: last ? { week: last.week, league: last.league, result: last.result, newLeague: last.newLeague } : null,
    });
  });

  // ---------------------------------------------------------------- fila

  const queueCall = async (c: C, path: string, body: unknown) => {
    const stub = c.env.QUEUE!.get(c.env.QUEUE!.idFromName('fila'));
    const res = await stub.fetch(`https://fila/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    return { status: res.status, data: (await res.json().catch(() => ({}))) as Record<string, unknown> };
  };

  app.post('/api/ranked/queue', async (c) => {
    const player = c.get('player');
    if (!player) return err(c, 401, 'crie um apelido antes de jogar o ranked');
    if (!c.env.QUEUE || !c.env.ROOMS) return err(c, 503, 'o ranked está indisponível agora');
    if (!(await linkOf(c.env.DB, player.id))) return err(c, 403, 'vincule seu Discord para jogar o ranked', { needsDiscord: true });
    const rp = await rankedPlayer(c.env.DB, player.id);
    const r = await queueCall(c, 'beat', { player: { playerId: player.id, nickname: player.nickname, rating: rp.rating, lastOpponent: rp.lastOpponent } });
    c.header('Cache-Control', 'no-store');
    return c.json(r.data, r.status === 200 ? 200 : 503);
  });

  app.delete('/api/ranked/queue', async (c) => {
    const player = c.get('player');
    if (!player) return err(c, 401, 'token ausente ou inválido');
    if (!c.env.QUEUE) return c.json({ ok: true });
    await queueCall(c, 'leave', { playerId: player.id });
    return c.json({ ok: true });
  });
}
