import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { cors } from 'hono/cors';
import type { D1Database, DurableObjectNamespace, R2Bucket } from '@cloudflare/workers-types';
import { serverPromptById } from './catalog';
import type { PromptWithCategory } from '../../src/data/catalog';
import { acceptsSubmissions, isClosed, isDateKey, periodRange, todayBRT, type Period } from './core/dates';
import { MODES, MODE_NAMES, isMode, isModoPorEnvio, type GameMode } from './core/modes';
import { candidataById, candidatasMapas, dadosMapas, fotoBaseById, fotoById, fotoIdPorArquivo, fotosNoDia, mapasDoDiaJogo, prepararCameras } from './core/mapas';
import { MAX_NOTA_REPORTE, reportarLugar, reportesAbertos, resolverReportes } from './core/reportes-lugar';
import { SLOTS_DETALHE, detalhesAte, ultimosDetalhes, isEstadoDetalhe, lerDetalhes, lerLinhasDetalhes, lerPublicacao, marcarDetalhe, publicarDetalhes } from './core/detalhes';
import { camerasAte, historicoCameras, inicioDoDiaBRT, marcarCamera, sincronizarCameras } from './core/cameras';
import { MIN_FOTOS_CAMERA_DIARIO } from '../../src/game/mapas';
import { estadoMapas, normalizarMapas } from '../../src/game/mapas';
import { ehCaotico, lerOpcoesSala, opcoesDuelo, podeCriarCaos } from '../../src/game/duelo';
import { DICAS_POR_DIA, lerDica } from '../../src/game/dicas';
import { DONO_KEY, validateNickname, withSuffix } from './core/nickname';
import { checkJogador, checkTop5 } from './core/puzzles';
import { leaderboardView, rankStandings } from './core/ranking';
import { duelBoardView } from './core/duels';
import { buildPublicStats, statsRanges, type PublicStats } from './core/stats';
import { LIVE_MODE_NAMES, LIVE_RESULT_MODE, isLiveMode, isRoomKind, type LiveMode } from './live/engine';
import { isRoomCode } from './live/host';
import { cleanTitle } from './stream/engine';
import { DEFAULT_ROUND_MS, ROUND_CHOICES, cleanSettings, cycleMs, poolMinutes, subathonPool } from './subathon/engine';
import { cleanKickSlug, importKickKey, kickFresh, matchesPrefix, parseKickChat, verifyKick } from './kick/core';
import { VS_DEFAULT_ROUNDS, VS_DEFAULT_ROUND_MS, VS_ROUNDS_CHOICES, VS_ROUND_CHOICES, cleanVsSettings } from './vs/engine';
import { serverCategories } from './catalog';
import {
  MIN_SAMPLE,
  gradeTrivia,
  normalizeTrivia,
  parseTriviaSubmission,
  realPoints,
  triviaRawScore,
  type DayAnswerStats,
  type GradedRound,
} from './core/trivia';
import {
  closePendingDays,
  getResult,
  getResultsOfDay,
  hitRateLimit,
  insertPlayer,
  insertResult,
  isUniqueViolation,
  changeNickname,
  nicknameChangedAt,
  nicknameOwner,
  publicStats,
  duelStandings,
  liveTriviaScores,
  nicknameTaken,
  emailOwner,
  playerByTokenHash,
  purgeRateLimits,
  standings,
  triviaDayStats,
  learnedById,
  type PlayerRow,
  type ResultRow,
} from './db';
import { ordemInicial } from '../../src/game/top5';
import { loadCalendar, type Calendar } from './core/calendar';
import { jogadorDoDiaServer, top5DoDiaServer, triviaDailyIds } from './core/dailies';
import { playRoutes } from './routes/play';
import { rankedRoutes } from './routes/ranked';
import { friendsRoutes } from './routes/friends';
import { amizade, contarOnline } from './ranked/friends';
import { authRoutes } from './routes/auth';
import { hashPassword, iterationsFrom, validateEmail, validatePassword } from './core/password';
import { avatarSql, closePendingRankedWeeks } from './ranked/store';
import { semanalRoutes } from './routes/mapas-semanal';
import { chatRoutes } from './routes/chat';
import { BAN_SEMPRE, adminUsersRoutes } from './routes/admin-users';
import { FOTO_MAX_BYTES, FOTO_UPLOAD_PATH, fotoGetRoute, fotoRoutes } from './routes/foto';
import { ENVIO_PATH, envioFotoRoute, enviosRoutes } from './routes/envios';
import { passeRoutes } from './routes/passe';
import { adminTriviaRoutes } from './routes/admin-trivia';
import { desafioLiveRoutes } from './routes/desafio-live';
import { RALLY_CORPO_MAX, RALLY_CRIAR_PATH, rallyRoutes } from './routes/rally';
import { aplicarVotos } from './core/votos';
import { podeAssistirTorneio, torneiosRoutes } from './routes/torneios';
import { ENVIO_MAX_BYTES } from '../../src/game/envios';
import { sequenciaDe } from '../../src/game/streak';
import { diasJogados } from './skins';

export interface Env {
  DB: D1Database;
  /** Durable Objects das salas 1x1 ao vivo (uma por código). */
  ROOMS?: DurableObjectNamespace;
  /** Durable Objects das salas do modo streamer (classe StreamRoom, separada do 1x1). */
  STREAMS?: DurableObjectNamespace;
  /** Durable Objects das salas do modo subathon (classe SubathonRoom). */
  SUBATHONS?: DurableObjectNamespace;
  /** Durable Objects das salas do x1 streamer vs chat (classe VsRoom). */
  VSROOMS?: DurableObjectNamespace;
  /** Durable Object único da fila do ranked (classe MatchQueue). */
  QUEUE?: DurableObjectNamespace;
  /** Login com Discord (vínculo exigido pelo ranked): id público em [vars], segredo via `wrangler secret`. */
  DISCORD_CLIENT_ID?: string;
  DISCORD_CLIENT_SECRET?: string;
  /** Login com Google (opcional): id público em [vars], segredo via `wrangler secret`. */
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  /** Iterações do PBKDF2 nas senhas novas (padrão e teto: 100 mil). */
  PASSWORD_ITERATIONS?: string;
  /** Endereço do site, para onde o login com Discord/Google volta (padrão: produção). */
  SITE_URL?: string;
  /** Mapas no chat com sobreposição no OBS (só repasse de estado). */
  MAPASLIVE?: DurableObjectNamespace;
  ROYALE?: DurableObjectNamespace;
  /** Valorun Rally 1x1 ao vivo (classe RallyRoom, uma sala por código). */
  RALLYSALAS?: DurableObjectNamespace;
  /** Durable Object único do chat global (classe GlobalChat). */
  PAPO?: DurableObjectNamespace;
  /** Durable Objects do chat de amigos (classe FriendChat, um por par de amigos). */
  DMS?: DurableObjectNamespace;
  /** Durable Objects dos avisos em tempo real (classe Avisos, um por jogador). */
  AVISOS?: DurableObjectNamespace;
  /** Pontes do chat da Kick (classe KickChatRelay, uma por canal). */
  KICKCHAT?: DurableObjectNamespace;
  /** Kick App (API oficial): id público em [vars], segredo via `wrangler secret`. Sem os dois, a Kick fica como "em breve". */
  KICK_CLIENT_ID?: string;
  KICK_CLIENT_SECRET?: string;
  /** Origens extras permitidas no CORS, separadas por vírgula (opcional, em [vars]). */
  EXTRA_ORIGINS?: string;
  /** Bucket R2 das fotos de perfil enviadas pelos jogadores (trivia-vlr-avatars). Sem ele, o envio fica desligado. */
  AVATARS?: R2Bucket;
}

export interface AppOptions {
  /** Relógio injetável (testes). */
  now?: () => Date;
  /** `fetch` para serviços externos (Discord, Google), injetável nos testes. */
  fetch?: typeof fetch;
  /** Sorteio do id das fotos de mapa enviadas, injetável nos testes. */
  novoIdEnvio?: () => string;
  /** Campeonato: a ordem do sorteio da chave. Nos testes, fixa. */
  embaralharTorneio?: (n: number) => number[];
}

type Vars = { player: PlayerRow | null };
type C = Context<{ Bindings: Env; Variables: Vars }>;

export const PROD_ORIGINS = [
  'https://triviavlr.com.br',
  'http://triviavlr.com.br',
  'https://www.triviavlr.com.br',
  'http://www.triviavlr.com.br',
];
const DEV_ORIGIN = /^http:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?$/;

export function originAllowed(origin: string, extra = ''): boolean {
  const extras = extra.split(',').map((s) => s.trim()).filter(Boolean);
  return PROD_ORIGINS.includes(origin) || extras.includes(origin) || DEV_ORIGIN.test(origin);
}

const enc = new TextEncoder();
export async function sha256(text: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', enc.encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function newToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Limite em memória por isolate (barato, para leituras). Escritas usam o D1 (hitRateLimit). */
const memoryHits = new Map<string, { n: number; until: number }>();
function memoryLimit(key: string, limit: number, windowMs: number, now: number): boolean {
  const h = memoryHits.get(key);
  if (!h || h.until < now) {
    if (memoryHits.size > 5000) memoryHits.clear();
    memoryHits.set(key, { n: 1, until: now + windowMs });
    return true;
  }
  h.n++;
  return h.n <= limit;
}

/** Cache curto (por isolate) do ranking: ele é recalculado no máximo a cada 30 s. */
const boardCache = new Map<string, { at: number; value: Awaited<ReturnType<typeof standings>> }>();
const BOARD_TTL_MS = 30_000;

/** Cache curto (por isolate) do contador público: no máximo uma consulta a cada 60 s. */
/** Apelido (chave normalizada) de quem pode ver os números do site. */
export const STATS_OWNER_KEY = DONO_KEY;
export const isStatsOwner = (nickname: string) => {
  const v = validateNickname(nickname);
  return v.ok && v.key === STATS_OWNER_KEY;
};

let statsCache: { at: number; today: string; value: PublicStats } | null = null;
export const STATS_TTL_MS = 60_000;
/** Troca de apelido: no máximo uma a cada 24h por jogador. */
export const NICK_CHANGE_MS = 24 * 3_600_000;

/** Foto de cada jogador da lista (avatar do site ou do login vinculado); quem não tem fica de fora. Falha do D1 = sem fotos. */
async function fotosDe(db: D1Database | null | undefined, ids: string[]): Promise<Map<string, string>> {
  const m = new Map<string, string>();
  const unicos = [...new Set(ids)].slice(0, 90);
  if (!db || !unicos.length) return m;
  try {
    const r = await db
      .prepare(`SELECT p.id AS id, ${avatarSql('p.id')} AS avatar FROM players p WHERE p.id IN (${unicos.map(() => '?').join(',')})`)
      .bind(...unicos)
      .all<{ id: string; avatar: string | null }>();
    for (const row of r.results ?? []) if (row.avatar) m.set(row.id, row.avatar);
  } catch {
    /* sem fotos */
  }
  return m;
}

/** Foto do perfil de um jogador (avatar do site ou da conta ligada); null sem foto, escondida ou se o D1 falhar. */
async function fotoDe(db: D1Database | null | undefined, playerId: string): Promise<string | null> {
  if (!db) return null;
  try {
    return (await db.prepare(`SELECT ${avatarSql('?1')} AS avatar`).bind(playerId).first<{ avatar: string | null }>())?.avatar ?? null;
  } catch {
    return null;
  }
}

/** O último avatar pixel montado por um jogador (o boneco do placar e da vitória); null sem um ou se o D1 falhar. */
async function pixelDe(db: D1Database | null | undefined, playerId: string): Promise<string | null> {
  if (!db) return null;
  try {
    return (await db.prepare('SELECT avatar_pixel AS pixel FROM players WHERE id = ?').bind(playerId).first<{ pixel: string | null }>())?.pixel ?? null;
  } catch {
    return null;
  }
}

/** O chat guarda a foto em cada mensagem: troca nas que já estão lá e nas conexões abertas. */
async function avisarChatDaFoto(c: { env: unknown }, playerId: string, url: string | null): Promise<void> {
  const papo = (c.env as Env).PAPO;
  if (!papo) return;
  await papo.get(papo.idFromName('global')).fetch('https://papo/perfil', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pid: playerId, avatar: url }) });
}

const err = (c: C, status: 400 | 401 | 403 | 404 | 409 | 422 | 429 | 503, error: string, extra: object = {}) =>
  c.json({ error, ...extra }, status);

export function createApp(opts: AppOptions = {}) {
  const now = opts.now ?? (() => new Date());
  const app = new Hono<{ Bindings: Env; Variables: Vars }>();

  app.use(
    '/api/*',
    cors({
      origin: (origin, c) => (originAllowed(origin, c.env?.EXTRA_ORIGINS) ? origin : null),
      allowMethods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
      allowHeaders: ['Authorization', 'Content-Type'],
      maxAge: 86400,
    }),
  );
  // A foto de perfil é servida antes dos outros middlewares: só lê o R2 (nada de D1 nem limite de leituras por imagem).
  fotoGetRoute(app as never);
  envioFotoRoute(app as never);
  // Corpo: até 16 KB; só o envio da foto de perfil (até 300 KB), o de foto de mapa (até 700 KB) e o desafio do rally (até 64 KB) aceitam mais.
  const corpoPadrao = bodyLimit({ maxSize: 16 * 1024, onError: (c) => c.json({ error: 'corpo grande demais' }, 413) });
  const corpoFoto = bodyLimit({ maxSize: FOTO_MAX_BYTES, onError: (c) => c.json({ error: 'foto grande demais (máximo 300 KB)' }, 413) });
  const corpoEnvio = bodyLimit({ maxSize: ENVIO_MAX_BYTES, onError: (c) => c.json({ error: `foto grande demais (máximo ${Math.round(ENVIO_MAX_BYTES / 1024)} KB)` }, 413) });
  // O desafio do Valorun Rally leva a gravação da volta (até 64 KB).
  const corpoRally = bodyLimit({ maxSize: RALLY_CORPO_MAX, onError: (c) => c.json({ error: 'gravação da volta grande demais' }, 413) });
  app.use('/api/*', (c, next) =>
    c.req.method !== 'POST'
      ? corpoPadrao(c, next)
      : c.req.path === FOTO_UPLOAD_PATH
        ? corpoFoto(c, next)
        : c.req.path === ENVIO_PATH
          ? corpoEnvio(c, next)
          : c.req.path === RALLY_CRIAR_PATH
            ? corpoRally(c, next)
            : corpoPadrao(c, next),
  );

  const ipKey = async (c: C) => sha256(`ip|${c.req.header('CF-Connecting-IP') ?? 'local'}`);

  // Leituras: até 120 por minuto por IP (por isolate).
  app.use('/api/*', async (c, next) => {
    if (c.req.method === 'OPTIONS') return next();
    if (!memoryLimit(`all:${await ipKey(c)}`, 120, 60_000, now().getTime())) return err(c, 429, 'muitas requisições, tente em instantes');
    return next();
  });

  // Câmeras do modo Mapas (D1, com cache): as fotos usam a posição da câmera que vale hoje.
  app.use('/api/*', async (c, next) => {
    await prepararCameras(c.env?.DB, now());
    // Raridade da Trivia votada pelo dono (D1, com cache): entra no catálogo antes de qualquer pergunta ser usada.
    await aplicarVotos(c.env?.DB, now().getTime());
    return next();
  });

  // Autenticação opcional: "Authorization: Bearer <token>".
  app.use('/api/*', async (c, next) => {
    const h = c.req.header('Authorization') ?? '';
    const m = /^Bearer\s+([A-Za-z0-9_-]{20,100})$/.exec(h);
    const player = m ? await playerByTokenHash(c.env.DB, await sha256(m[1])) : null;
    c.set('player', player);
    // Conta banida: dá para ver o site, mas nada que escreve (jogar, chat, fila, amigos) passa.
    if (player?.bannedUntil) {
      const t = now().getTime();
      if (player.bannedUntil <= t) {
        // O prazo venceu: a conta volta (e reaparece nos rankings).
        await c.env.DB.prepare('UPDATE players SET banned_until = NULL WHERE id = ? AND banned_until <= ?').bind(player.id, t).run();
        player.bannedUntil = null;
      } else if (!['GET', 'HEAD', 'OPTIONS'].includes(c.req.method)) {
        const sempre = player.bannedUntil >= BAN_SEMPRE;
        const ate = new Date(player.bannedUntil).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric' });
        return err(c, 403, sempre ? 'Esta conta foi banida do site.' : `Esta conta está banida do site até ${ate}.`, { bannedUntil: sempre ? null : player.bannedUntil, banned: true });
      }
    }
    return next();
  });

  const writeLimit = async (c: C, route: string, limit: number, windowSec: number, cost = 1) =>
    hitRateLimit(c.env.DB, `${route}:${await ipKey(c)}`, limit, windowSec, now().getTime(), cost);

  app.get('/api/health', (c) => c.json({ ok: true, today: todayBRT(now()), modes: MODES }));

  // ---------------------------------------------------------------- jogadores

  app.post('/api/players', async (c) => {
    if (!(await writeLimit(c, 'players', 5, 3600))) return err(c, 429, 'muitos apelidos criados deste IP, tente mais tarde');
    const body = ((await c.req.json().catch(() => null)) ?? {}) as { nickname?: unknown; password?: unknown; email?: unknown };
    const v = validateNickname(body.nickname);
    if (!v.ok) return err(c, 400, v.error);

    // Opcional: já criar com senha (o apelido vira o usuário) e e-mail (também serve para entrar).
    const comSenha = body.password !== undefined && body.password !== null && body.password !== '';
    let passwordHash: string | null = null;
    let email: string | null = null;
    if (comSenha) {
      const pw = validatePassword(body.password);
      if (!pw.ok) return err(c, 400, pw.error);
      if (body.email !== undefined && body.email !== null && body.email !== '') {
        const e = validateEmail(body.email);
        if (!e.ok) return err(c, 400, e.error);
        email = e.email;
        if (await emailOwner(c.env.DB, email)) return err(c, 409, 'esse e-mail já está em uso em outra conta');
      }
      // Com senha o apelido é o usuário: nada de sufixo automático.
      if (await nicknameTaken(c.env.DB, v.key)) return err(c, 409, 'esse apelido já está em uso, tente outro');
      passwordHash = await hashPassword(pw.password, iterationsFrom(c.env.PASSWORD_ITERATIONS));
    }

    const token = newToken();
    const tokenHash = await sha256(token);
    const id = crypto.randomUUID();
    let nickname = v.nickname;
    for (let attempt = 0; attempt < (comSenha ? 1 : 8); attempt++) {
      if (attempt > 0) nickname = withSuffix(v.nickname, 1000 + Math.floor(Math.random() * 9000));
      const key = validateNickname(nickname);
      if (!key.ok) continue;
      if (await nicknameTaken(c.env.DB, key.key)) continue;
      try {
        await insertPlayer(c.env.DB, { id, nickname, key: key.key, tokenHash, now: now().getTime(), email, passwordHash });
        return c.json({ playerId: id, token, nickname, changed: nickname !== v.nickname }, 201);
      } catch (e) {
        if (!isUniqueViolation(e)) throw e;
      }
    }
    return err(c, 409, comSenha ? 'esse apelido ou e-mail já está em uso, tente outro' : 'não deu para reservar esse apelido, tente outro');
  });

  app.get('/api/me', (c) => {
    const p = c.get('player');
    return p ? c.json({ playerId: p.id, nickname: p.nickname }) : err(c, 401, 'token ausente ou inválido');
  });

  /** O foguinho: dias seguidos com pelo menos um jogo diário terminado. */
  app.get('/api/me/streak', async (c) => {
    const p = c.get('player');
    if (!p) return err(c, 401, 'token ausente ou inválido');
    const r = await diasJogados(c.env.DB, p.id);
    c.header('Cache-Control', 'no-store');
    return c.json(sequenciaDe((r.results ?? []).map((x) => x.date), todayBRT(now())));
  });

  /**
   * Troca o apelido do jogador do token. Mesmas regras do POST /api/players (3–20 caracteres,
   * palavrão, unicidade sem caixa/acento, rate limit por IP), sem sufixo automático: se o apelido
   * é de outra pessoa, devolve 409. O id não muda, então pontos, histórico e 1x1 continuam.
   */
  app.patch('/api/me', async (c) => {
    const player = c.get('player');
    if (!player) return err(c, 401, 'token ausente ou inválido');
    if (!(await writeLimit(c, 'nick', 10, 3600))) return err(c, 429, 'muitas tentativas deste IP, tente mais tarde');
    const body = await c.req.json().catch(() => null);
    const v = validateNickname((body as { nickname?: unknown } | null)?.nickname);
    if (!v.ok) return err(c, 400, v.error);
    if (v.nickname === player.nickname) return err(c, 400, 'esse já é o seu apelido');
    // O apelido do dono dá os poderes de dono: se ele saísse dessa conta, outra pessoa poderia pegá-lo.
    if (isStatsOwner(player.nickname) && v.key !== DONO_KEY) return err(c, 400, 'o apelido do dono do site não pode mudar (só maiúsculas e pontuação)');

    const t = now().getTime();
    const last = await nicknameChangedAt(c.env.DB, player.id);
    const nextChangeAt = (at: number) => new Date(at + NICK_CHANGE_MS).toISOString();
    if (last !== null && t - last < NICK_CHANGE_MS) {
      return err(c, 429, 'você só pode trocar de apelido uma vez a cada 24 horas', { nextChangeAt: nextChangeAt(last) });
    }
    const owner = await nicknameOwner(c.env.DB, v.key);
    if (owner && owner !== player.id) return err(c, 409, 'esse apelido já está em uso, tente outro');
    try {
      const ok = await changeNickname(c.env.DB, { playerId: player.id, nickname: v.nickname, key: v.key, now: t, notAfter: t - NICK_CHANGE_MS });
      if (!ok) return err(c, 429, 'você só pode trocar de apelido uma vez a cada 24 horas');
    } catch (e) {
      if (isUniqueViolation(e)) return err(c, 409, 'esse apelido já está em uso, tente outro');
      throw e;
    }
    boardCache.clear(); // o ranking mostra o nome novo na hora
    return c.json({ playerId: player.id, nickname: v.nickname, nextChangeAt: nextChangeAt(t) });
  });

  // ---------------------------------------------------------------- números públicos

  /** Contador de crescimento: só agregados, sem dados pessoais. Cache de 60 s. Só o dono do site vê. */
  app.get('/api/stats/public', async (c) => {
    const player = c.get('player');
    if (!player) return err(c, 401, 'entre com o seu apelido');
    if (!isStatsOwner(player.nickname)) return err(c, 403, 'só o dono do site vê estes números');
    const t = now();
    const today = todayBRT(t);
    if (!statsCache || statsCache.today !== today || t.getTime() - statsCache.at >= STATS_TTL_MS) {
      const { weekFrom, monthFrom } = statsRanges(today);
      const raw = await publicStats(c.env.DB, today, weekFrom, monthFrom);
      statsCache = { at: t.getTime(), today, value: buildPublicStats(raw, today, t) };
    }
    c.header('Cache-Control', 'private, no-store');
    return c.json(statsCache.value);
  });

  /** Quantos jogadores (com conta) estão com o site aberto agora. Sem cache. Só o dono do site vê. */
  app.get('/api/stats/online', async (c) => {
    const player = c.get('player');
    if (!player) return err(c, 401, 'entre com o seu apelido');
    if (!isStatsOwner(player.nickname)) return err(c, 403, 'só o dono do site vê estes números');
    c.header('Cache-Control', 'private, no-store');
    return c.json(await contarOnline(c.env.DB, now().getTime()));
  });

  // ---------------------------------------------------------------- dicas dos jogadores

  /** Manda uma dica (jogo novo ou melhoria). Precisa de conta; até DICAS_POR_DIA por dia. */
  app.post('/api/dicas', async (c) => {
    const player = c.get('player');
    if (!player) return err(c, 401, 'crie um apelido para mandar uma dica');
    const d = lerDica(await c.req.json().catch(() => null));
    if (typeof d === 'string') return err(c, 400, d);
    const t = now().getTime();
    const hoje = await c.env.DB.prepare('SELECT COUNT(*) AS n FROM dicas WHERE player_id = ? AND created_at > ?').bind(player.id, t - 86_400_000).first<{ n: number }>();
    if ((hoje?.n ?? 0) >= DICAS_POR_DIA) return err(c, 429, `você já mandou ${DICAS_POR_DIA} dicas hoje, volte amanhã`);
    await c.env.DB.prepare('INSERT INTO dicas (id, player_id, tipo, jogo, texto, created_at) VALUES (?, ?, ?, ?, ?, ?)').bind(crypto.randomUUID(), player.id, d.tipo, d.jogo, d.texto, t).run();
    return c.json({ ok: true }, 201);
  });

  /** As dicas recebidas, as não lidas primeiro. Só o dono do site vê. */
  app.get('/api/dicas', async (c) => {
    const player = c.get('player');
    if (!player) return err(c, 401, 'entre com o seu apelido');
    if (!isStatsOwner(player.nickname)) return err(c, 403, 'só o dono do site vê as dicas');
    const r = await c.env.DB.prepare(
      `SELECT d.id, p.nickname, d.tipo, d.jogo, d.texto, d.created_at AS createdAt, d.lida
         FROM dicas d JOIN players p ON p.id = d.player_id ORDER BY d.lida, d.created_at DESC LIMIT 200`,
    ).all<{ id: string; nickname: string; tipo: string; jogo: string | null; texto: string; createdAt: number; lida: number }>();
    c.header('Cache-Control', 'private, no-store');
    return c.json({ dicas: r.results.map((x) => ({ ...x, lida: !!x.lida })) });
  });

  /** Marca uma dica como lida (ou volta para não lida). Só o dono. */
  app.post('/api/dicas/:id/lida', async (c) => {
    const player = c.get('player');
    if (!player) return err(c, 401, 'entre com o seu apelido');
    if (!isStatsOwner(player.nickname)) return err(c, 403, 'só o dono do site vê as dicas');
    const body = (await c.req.json().catch(() => null)) as { lida?: unknown } | null;
    const id = c.req.param('id');
    if (!(await c.env.DB.prepare('SELECT 1 AS x FROM dicas WHERE id = ?').bind(id).first())) return err(c, 404, 'dica não encontrada');
    await c.env.DB.prepare('UPDATE dicas SET lida = ? WHERE id = ?').bind(body?.lida === false ? 0 : 1, id).run();
    return c.json({ ok: true });
  });

  // ---------------------------------------------------------------- câmeras do modo Mapas (só o dono)

  /** Fotos + onde cada câmera está marcada (a última marcação, mesmo a que só vale amanhã). */
  app.get('/api/admin/cameras', async (c) => {
    const player = c.get('player');
    if (!player) return err(c, 401, 'entre com o seu apelido');
    if (!isStatsOwner(player.nickname)) return err(c, 403, 'só o dono do site marca as câmeras');
    await sincronizarCameras(c.env.DB, now().getTime(), true);
    const ultimas = camerasAte(historicoCameras(), Infinity);
    const hoje = camerasAte(historicoCameras(), inicioDoDiaBRT(todayBRT(now())));
    const detalhes = await lerDetalhes(c.env.DB);
    // Descartadas em #/detalhes ou aqui (do jogo ou novas) não aparecem.
    const descartada = (id: string) => !!detalhes.get(id)?.some((d) => d.estado === 'descartada');
    c.header('Cache-Control', 'private, no-store');
    return c.json({
      mapas: dadosMapas.mapas,
      minimo: MIN_FOTOS_CAMERA_DIARIO,
      // Só as fotos do jogo contam (as fotos novas de #/detalhes também guardam câmera aqui).
      valendoHoje: [...hoje.keys()].filter((id) => fotoBaseById(id) && !descartada(id)).length,
      fotos: [
        ...fotosNoDia('1970-01-01').filter((f) => !descartada(f.id)).map((f) => ({
          id: f.id,
          mapa: f.mapa,
          nome: f.nome,
          nomePt: f.nomePt ?? f.nome,
          site: f.site,
          foto: f.foto,
          nova: false,
          callout: { x: f.x, y: f.y } as { x: number; y: number } | null,
          camera: ultimas.get(f.id) ?? null,
          valendo: hoje.has(f.id),
        })),
        // Fotos novas: entram no jogo quando ganham câmera (a partir do dia seguinte). Sem callout; as descartadas em #/detalhes não aparecem.
        ...candidatasMapas
          .filter((f) => !descartada(f.id))
          .map((f) => ({ id: f.id, mapa: f.mapa, nome: f.nome, nomePt: f.nome, site: 0 as const, foto: f.foto, nova: true, callout: null, camera: ultimas.get(f.id) ?? null, valendo: hoje.has(f.id) })),
      ],
    });
  });

  /** Marca (ou apaga, com `x: null`) a câmera de uma foto. Vale a partir de amanhã. */
  app.post('/api/admin/cameras', async (c) => {
    const player = c.get('player');
    if (!player) return err(c, 401, 'entre com o seu apelido');
    if (!isStatsOwner(player.nickname)) return err(c, 403, 'só o dono do site marca as câmeras');
    const body = ((await c.req.json().catch(() => null)) ?? {}) as { id?: unknown; x?: unknown; y?: unknown };
    // Fotos novas (ainda fora do jogo, marcadas em #/detalhes) também podem ganhar câmera.
    if (typeof body.id !== 'string' || !(fotoById(body.id) || candidataById(body.id))) return err(c, 404, 'foto não encontrada');
    const ok01 = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1;
    const p = body.x === null ? null : ok01(body.x) && ok01(body.y) ? { x: Math.round(body.x * 1e4) / 1e4, y: Math.round(body.y * 1e4) / 1e4 } : undefined;
    if (p === undefined) return err(c, 400, 'posição inválida (x e y entre 0 e 1, ou x: null para apagar)');
    await marcarCamera(c.env.DB, body.id, p, now().getTime());
    await sincronizarCameras(c.env.DB, now().getTime(), true);
    return c.json({ ok: true, id: body.id, camera: p });
  });

  // ---------------------------------------------------------------- detalhes das fotos (só o dono; vale no Duelo o que foi publicado)

  /** Todas as fotos (as do jogo e as novas, ainda fora dele) com a câmera e os detalhes marcados. */
  app.get('/api/admin/detalhes', async (c) => {
    const player = c.get('player');
    if (!player) return err(c, 401, 'entre com o seu apelido');
    if (!isStatsOwner(player.nickname)) return err(c, 403, 'só o dono do site marca os detalhes');
    await sincronizarCameras(c.env.DB, now().getTime(), true);
    const cameras = camerasAte(historicoCameras(), Infinity);
    const linhas = await lerLinhasDetalhes(c.env.DB);
    const detalhes = ultimosDetalhes(linhas);
    // O que está no ar (publicado) e o que valeria se publicasse agora, por foto.
    const publicadoEm = await lerPublicacao(c.env.DB);
    const noAr = detalhesAte(publicadoEm ?? 0, linhas, true);
    const marcado = detalhesAte(Infinity, linhas, true);
    const reportes = await reportesAbertos(c.env.DB);
    c.header('Cache-Control', 'private, no-store');
    return c.json({
      mapas: dadosMapas.mapas,
      slots: SLOTS_DETALHE,
      publicadoEm,
      fotos: [
        ...fotosNoDia('1970-01-01').map((f) => ({ id: f.id, mapa: f.mapa, nome: f.nomePt ?? f.nome, foto: f.foto, nova: false, callout: { x: f.x, y: f.y } })),
        ...candidatasMapas.map((f) => ({ id: f.id, mapa: f.mapa, nome: f.nome, foto: f.foto, nova: true, callout: null })),
      ].map((f) => ({
        ...f,
        camera: cameras.get(f.id) ?? null,
        detalhes: detalhes.get(f.id) ?? [],
        // Quantos detalhes desta foto os jogadores já recebem, e se publicar agora mudaria algo nela.
        publicados: noAr.get(f.id) ?? [],
        noAr: noAr.get(f.id)?.length ?? 0,
        aPublicar: JSON.stringify(noAr.get(f.id) ?? []) !== JSON.stringify(marcado.get(f.id) ?? []),
        // Reportes de lugar errado ainda abertos (os jogadores marcaram onde acham que fica o detalhe).
        reportes: reportes.get(f.id) ?? [],
      })),
    });
  });

  /**
   * Reporte de lugar errado, na revelação de uma rodada de detalhe: a foto (o arquivo, como a rodada mostra), o ponto
   * vermelho nela (fx, fy), o lugar que valia (certoX, certoY) e onde o jogador acha que é (x, y). Só com conta.
   */
  app.post('/api/mapas/reporte', async (c) => {
    const player = c.get('player');
    if (!player) return err(c, 401, 'entre com o seu apelido para reportar');
    if (!c.env.DB) return err(c, 503, 'banco indisponível');
    if (!(await writeLimit(c, 'reporte-lugar', 30, 3600))) return err(c, 429, 'muitos reportes deste IP, tente mais tarde');
    const b = ((await c.req.json().catch(() => null)) ?? {}) as Record<string, unknown>;
    const ok01 = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1;
    const fotoId = typeof b.foto === 'string' ? fotoIdPorArquivo(b.foto) : undefined;
    if (!fotoId) return err(c, 404, 'foto não encontrada');
    if (!(ok01(b.fx) && ok01(b.fy) && ok01(b.certoX) && ok01(b.certoY) && ok01(b.x) && ok01(b.y))) return err(c, 400, 'posição inválida');
    const nota = typeof b.note === 'string' ? b.note.trim().slice(0, MAX_NOTA_REPORTE) : '';
    const r4 = (n: number) => Math.round(n * 1e4) / 1e4;
    const r = await reportarLugar(
      c.env.DB,
      player.id,
      { fotoId, fx: r4(b.fx), fy: r4(b.fy), certoX: r4(b.certoX), certoY: r4(b.certoY), x: r4(b.x), y: r4(b.y), note: nota || null },
      now().getTime(),
    );
    if (r === 'repetido') return err(c, 409, 'você já reportou este detalhe');
    return c.json({ ok: true }, 201);
  });

  /** O dono resolveu os reportes abertos de uma foto. */
  app.post('/api/admin/detalhes/reportes/resolver', async (c) => {
    const player = c.get('player');
    if (!player) return err(c, 401, 'entre com o seu apelido');
    if (!isStatsOwner(player.nickname)) return err(c, 403, 'só o dono do site resolve os reportes');
    if (!c.env.DB) return err(c, 503, 'banco indisponível');
    const b = ((await c.req.json().catch(() => null)) ?? {}) as Record<string, unknown>;
    if (typeof b.id !== 'string' || !(fotoById(b.id) || candidataById(b.id))) return err(c, 404, 'foto não encontrada');
    return c.json({ ok: true, resolvidos: await resolverReportes(c.env.DB, b.id, now().getTime()) });
  });

  /** Publica os detalhes: tudo o que está marcado agora passa a valer no jogo (Duelo de Mapas). */
  app.post('/api/admin/detalhes/publicar', async (c) => {
    const player = c.get('player');
    if (!player) return err(c, 401, 'entre com o seu apelido');
    if (!isStatsOwner(player.nickname)) return err(c, 403, 'só o dono do site publica os detalhes');
    if (!c.env.DB) return err(c, 503, 'banco indisponível');
    const publicadoEm = await publicarDetalhes(c.env.DB, now().getTime());
    return c.json({ ok: true, publicadoEm });
  });

  /** Marca um detalhe: `estado: 'ok'` com o ponto na foto (fx, fy) e o lugar no minimapa (x, y); ou 'sem' / 'descartada' / 'apagada'. */
  app.post('/api/admin/detalhes', async (c) => {
    const player = c.get('player');
    if (!player) return err(c, 401, 'entre com o seu apelido');
    if (!isStatsOwner(player.nickname)) return err(c, 403, 'só o dono do site marca os detalhes');
    const body = ((await c.req.json().catch(() => null)) ?? {}) as Record<string, unknown>;
    if (typeof body.id !== 'string' || !(fotoById(body.id) || candidataById(body.id))) return err(c, 404, 'foto não encontrada');
    const slot = body.slot === undefined ? 0 : body.slot;
    if (typeof slot !== 'number' || !Number.isInteger(slot) || slot < 0 || slot >= SLOTS_DETALHE) return err(c, 400, 'slot inválido');
    if (!isEstadoDetalhe(body.estado)) return err(c, 400, 'estado inválido');
    const ok01 = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1;
    const r4 = (n: number) => Math.round(n * 1e4) / 1e4;
    if (body.estado === 'ok') {
      const { fx, fy, x, y } = body;
      if (!(ok01(fx) && ok01(fy) && ok01(x) && ok01(y))) return err(c, 400, 'posição inválida (fx, fy, x e y entre 0 e 1)');
      await marcarDetalhe(c.env.DB, body.id, slot, { estado: 'ok', fx: r4(fx), fy: r4(fy), x: r4(x), y: r4(y) }, now().getTime());
    } else await marcarDetalhe(c.env.DB, body.id, slot, { estado: body.estado }, now().getTime());
    return c.json({ ok: true, id: body.id, slot });
  });

  // ---------------------------------------------------------------- envio das diárias

  app.post('/api/daily/:date/submit', async (c) => {
    const player = c.get('player');
    if (!player) return err(c, 401, 'crie um apelido antes de enviar');
    if (!(await writeLimit(c, 'submit', 40, 3600))) return err(c, 429, 'muitos envios deste IP, tente mais tarde');
    const date = c.req.param('date');
    const t = now();
    const window = acceptsSubmissions(date, t);
    if (!window.ok) return err(c, 422, window.error);
    const body = (await c.req.json().catch(() => null)) as { mode?: unknown } | null;
    const mode = typeof body?.mode === 'string' ? body.mode : 'trivia_daily';
    if (!isModoPorEnvio(mode)) return err(c, 400, 'modo inválido (modos livres não entram no ranking)');

    const existing = await getResult(c.env.DB, player.id, mode, date);
    if (existing) return err(c, 409, 'você já enviou essa diária', { result: await describe(c.env.DB, player.id, existing, t) });

    const cal = await loadCalendar(c.env.DB, t);
    try {
      if (mode === 'trivia_daily') {
        const sub = parseTriviaSubmission(body);
        if (!sub) return err(c, 400, 'formato de envio inválido');
        const g = gradeTrivia(sub, triviaDailyIds(date, cal), serverPromptById);
        if (!g.ok) return err(c, 422, g.error);
        const answers = g.rounds.map((r) => ({ promptId: r.promptId, answerId: r.answerId, usedHint: r.usedHint }));
        const stats = await triviaDayStats(c.env.DB, date);
        // Já conta a si mesmo na raridade provisória.
        const withMe = addToStats(stats, answers);
        const byId = await learnedById(c.env.DB, answers.map((a) => a.promptId));
        const raw = triviaRawScore(answers, withMe, byId);
        await insertResult(
          c.env.DB,
          {
            playerId: player.id,
            mode,
            date,
            score: normalizeTrivia(raw),
            rawScore: raw,
            won: null,
            attempts: null,
            data: { rounds: g.rounds },
            final: false,
            now: t.getTime(),
          },
          answers,
        );
      } else if (mode === 'mapas_daily') {
        // Mapas: o envio são só os 5 palpites; o servidor recalcula distâncias e pontos com o gabarito.
        const locais = mapasDoDiaJogo(date, cal);
        const raw = (body as { palpites?: unknown }).palpites;
        const v = estadoMapas(locais, 'foto', raw);
        if (!v.ok) return err(c, 422, v.error);
        if (!v.view.done) return err(c, 422, `envie os ${locais.length} palpites`);
        await insertResult(c.env.DB, {
          playerId: player.id,
          mode,
          date,
          score: normalizarMapas(v.view.score),
          rawScore: v.view.score,
          won: null,
          attempts: null,
          data: { ids: locais.map((l) => l.id), palpites: v.view.rodadas.map((r) => r.palpite), pontos: v.view.rodadas.map((r) => r.pontos) },
          final: true,
          now: t.getTime(),
        });
      } else {
        const secretId = mode === 'jogador_do_dia' ? jogadorDoDiaServer(date, cal).id : top5DoDiaServer(date, cal).id;
        // Top 5: as tentativas chegam como letras dos itens na ordem inicial da rodada do dia.
        const check = mode === 'jogador_do_dia' ? checkJogador(body, secretId) : checkTop5(body, ordemInicial(secretId, date));
        if (!check.ok) return err(c, 422, check.error);
        await insertResult(c.env.DB, {
          playerId: player.id,
          mode,
          date,
          score: check.score,
          rawScore: check.score,
          won: check.won,
          attempts: check.attempts,
          data: { secretId, guesses: check.guesses },
          final: true,
          now: t.getTime(),
        });
      }
    } catch (e) {
      if (isUniqueViolation(e)) {
        const again = await getResult(c.env.DB, player.id, mode, date);
        return err(c, 409, 'você já enviou essa diária', again ? { result: await describe(c.env.DB, player.id, again, t) } : {});
      }
      throw e;
    }
    boardCache.clear();
    const saved = (await getResult(c.env.DB, player.id, mode, date))!;
    return c.json(await describe(c.env.DB, player.id, saved, t), 201);
  });

  /** Meus resultados de um dia (todos os modos), com posição atual em cada ranking do dia. */
  app.get('/api/daily/:date/me', async (c) => {
    const player = c.get('player');
    if (!player) return err(c, 401, 'token ausente ou inválido');
    const date = c.req.param('date');
    if (!isDateKey(date)) return err(c, 400, 'data inválida');
    const t = now();
    const rows = await getResultsOfDay(c.env.DB, player.id, date);
    const results = await Promise.all(rows.map((r) => describe(c.env.DB, player.id, r, t)));
    const overall = leaderboardView(await cachedStandings(c.env.DB, 'all', date, date, t), player.id, 0);
    return c.json({ date, nickname: player.nickname, results, overall: { rank: overall.me?.rank ?? null, score: overall.me?.score ?? 0, totalPlayers: overall.totalPlayers } });
  });

  // ---------------------------------------------------------------- estatísticas da Trivia

  app.get('/api/daily/:date/stats', async (c) => {
    const date = c.req.param('date');
    if (!isDateKey(date)) return err(c, 400, 'data inválida');
    const t = now();
    if (date > todayBRT(t)) return err(c, 404, 'essa diária ainda não começou');
    const closed = isClosed(date, t);
    if (!closed) {
      // Sem spoiler: enquanto o dia está aberto, só quem já enviou vê a distribuição.
      const p = c.get('player');
      if (!p || !(await getResult(c.env.DB, p.id, 'trivia_daily', date))) {
        return err(c, 403, 'jogue a diária para ver as estatísticas de hoje');
      }
    }
    const stats = await triviaDayStats(c.env.DB, date);
    const cal = await loadCalendar(c.env.DB, t);
    const rounds = dailyRounds(date, stats, cal, await learnedById(c.env.DB, triviaDailyIds(date, cal)));
    return c.json({ date, closed, submissions: stats.submissions, minSample: MIN_SAMPLE, usingEstimate: stats.submissions < MIN_SAMPLE, rounds });
  });

  // ---------------------------------------------------------------- ranking

  app.get('/api/leaderboard', async (c) => {
    const t = now();
    const modeQ = c.req.query('mode') ?? 'all';
    const period = (c.req.query('period') ?? 'day') as Period;
    const date = c.req.query('date') ?? todayBRT(t);
    if (modeQ !== 'all' && !isMode(modeQ)) return err(c, 400, 'modo inválido');
    if (!['day', 'week', 'all'].includes(period)) return err(c, 400, 'período inválido (day, week ou all)');
    if (!isDateKey(date) || date > todayBRT(t)) return err(c, 400, 'data inválida');
    const { from, to } = periodRange(period, date);
    const end = to > todayBRT(t) ? todayBRT(t) : to;
    const rows = await cachedStandings(c.env.DB, modeQ as GameMode | 'all', from, end, t);
    const me = c.get('player');
    const view = leaderboardView(rows, me?.id ?? null);
    const fotos = await fotosDe(c.env.DB, [...view.entries, ...(view.me ? [view.me] : [])].map((e) => e.playerId));
    const strip = ({ playerId, ...rest }: (typeof view.entries)[number]) => ({ ...rest, me: playerId === me?.id, avatar: fotos.get(playerId) ?? null });
    const provisional = !isClosed(end, t);
    c.header('Cache-Control', 'no-store');
    return c.json({
      mode: modeQ,
      modeName: modeQ === 'all' ? 'Geral' : MODE_NAMES[modeQ as GameMode],
      period,
      from,
      to: end,
      provisional,
      totalPlayers: view.totalPlayers,
      entries: view.entries.map(strip),
      me: view.me ? strip(view.me) : null,
    });
  });

  // ---------------------------------------------------------------- 1x1 ao vivo

  /** Código da sala: 6 caracteres sem os ambíguos (0/O, 1/I/L). */
  const ROOM_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const newRoomCode = () => [...crypto.getRandomValues(new Uint8Array(6))].map((b) => ROOM_ALPHABET[b % ROOM_ALPHABET.length]).join('');
  const roomStub = (c: C, code: string) => c.env.ROOMS!.get(c.env.ROOMS!.idFromName(code));
  const roomCall = async (c: C, code: string, path: string, body?: unknown) => {
    const res = await roomStub(c, code).fetch(`https://sala/${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, data: (await res.json().catch(() => ({}))) as Record<string, unknown> };
  };
  const relay = (c: C, r: { status: number; data: Record<string, unknown> }) =>
    c.json(r.data, r.status as 200 | 201 | 400 | 404 | 409);

  app.use('/api/live/*', async (c, next) => {
    if (!c.env.ROOMS) return err(c, 503, '1x1 ao vivo indisponível agora');
    return next();
  });

  /**
   * Cria uma sala (quem cria já fica sentado). Devolve o código e o ingresso do assento.
   * `kind`: 'live' (padrão, ao vivo) ou 'link' (cada um joga quando puder, prazo de 7 dias).
   */
  app.post('/api/live/rooms', async (c) => {
    const player = c.get('player');
    if (!player) return err(c, 401, 'crie um apelido antes de desafiar alguém');
    if (!(await writeLimit(c, 'live', 30, 3600))) return err(c, 429, 'muitas salas criadas deste IP, tente mais tarde');
    const body = (await c.req.json().catch(() => null)) as { mode?: unknown; kind?: unknown; opts?: unknown } | null;
    if (!isLiveMode(body?.mode)) return err(c, 400, 'modo inválido (trivia, jogador, top5, mapas ou duelo)');
    const kind = body.kind ?? 'live';
    if (!isRoomKind(kind)) return err(c, 400, 'tipo inválido (live ou link)');
    // Mapas: quem cria escolhe fotos ou callouts e o nível; Duelo: só fotos ou só callouts (sem opções, o de sempre).
    const opts = lerOpcoesSala(body.mode, body.opts);
    if (opts === 'erro') return err(c, 400, 'opções da sala inválidas');
    // Duelo caótico: com CAOS_SO_ADMIN ligado, só o dono cria a sala (quem recebe o código entra e joga).
    if (ehCaotico(opcoesDuelo(opts)?.tipo) && !podeCriarCaos(isStatsOwner(player.nickname))) return err(c, 403, 'o Duelo caótico ainda está em teste');
    const [avatar, pixel] = await Promise.all([fotoDe(c.env.DB, player.id), pixelDe(c.env.DB, player.id)]);
    for (let attempt = 0; attempt < 5; attempt++) {
      const code = newRoomCode();
      const r = await roomCall(c, code, 'init', { code, mode: body.mode, kind, ...(opts ? { opts } : {}), player: { playerId: player.id, nickname: player.nickname, avatar, pixel } });
      if (r.status !== 409) return relay(c, r);
    }
    return err(c, 409, 'não deu para criar a sala, tente de novo');
  });

  app.get('/api/live/rooms/:code', async (c) => {
    const code = c.req.param('code').toUpperCase();
    if (!isRoomCode(code)) return err(c, 404, 'sala não encontrada');
    c.header('Cache-Control', 'no-store');
    return relay(c, await roomCall(c, code, 'info'));
  });

  /** Assistir a uma partida do Duelo de Mapas: só amigos de um dos dois jogadores (e o dono do site). */
  app.get('/api/live/rooms/:code/watch', async (c) => {
    const player = c.get('player');
    if (!player) return err(c, 401, 'entre na sua conta para assistir');
    const code = c.req.param('code').toUpperCase();
    if (!isRoomCode(code)) return err(c, 404, 'sala não encontrada');
    const r = await roomCall(c, code, 'watch');
    c.header('Cache-Control', 'no-store');
    if (r.status !== 200) return relay(c, r);
    const ids = (r.data.playerIds as string[] | undefined) ?? [];
    let pode = isStatsOwner(player.nickname) || ids.includes(player.id);
    for (const id of ids) pode ||= (await amizade(c.env.DB, player.id, id))?.status === 'accepted';
    // Partida de campeonato: o organizador e os inscritos também assistem.
    if (!pode && typeof r.data.torneio === 'string') pode = await podeAssistirTorneio(c.env.DB, r.data.torneio, player.id);
    if (!pode) return err(c, 403, 'só amigos dos jogadores podem assistir a esta partida');
    return c.json(r.data.view as object);
  });

  /** Entra na sala (ou volta para ela com um ingresso novo, de outro aparelho). */
  app.post('/api/live/rooms/:code/join', async (c) => {
    const player = c.get('player');
    if (!player) return err(c, 401, 'crie um apelido para entrar na sala');
    const code = c.req.param('code').toUpperCase();
    if (!isRoomCode(code)) return err(c, 404, 'sala não encontrada');
    const [avatar, pixel] = await Promise.all([fotoDe(c.env.DB, player.id), pixelDe(c.env.DB, player.id)]);
    return relay(c, await roomCall(c, code, 'join', { player: { playerId: player.id, nickname: player.nickname, avatar, pixel } }));
  });

  // ---------------------------------------------------------------- modo streamer (MVP)
  // Nada daqui entra em ranking: o resumo vai só para stream_sessions/stream_rounds.

  const streamCall = async (c: C, code: string, path: string, body?: unknown) => {
    const stub = c.env.STREAMS!.get(c.env.STREAMS!.idFromName(code));
    const res = await stub.fetch(`https://live/${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, data: (await res.json().catch(() => ({}))) as Record<string, unknown> };
  };
  const streamRelay = (c: C, r: { status: number; data: Record<string, unknown> }) =>
    c.json(r.data, r.status as 200 | 201 | 400 | 403 | 404 | 409 | 429);

  app.use('/api/stream/*', async (c, next) => {
    if (!c.env.STREAMS) return err(c, 503, 'modo streamer indisponível agora');
    return next();
  });

  /** Cria a sala da live (só conta com apelido). Devolve o código e o ingresso do host (nunca vai no link). */
  app.post('/api/stream/rooms', async (c) => {
    const player = c.get('player');
    if (!player) return err(c, 401, 'crie um apelido antes de criar a sala da live');
    if (!(await writeLimit(c, 'stream', 10, 3600))) return err(c, 429, 'muitas salas de live criadas deste IP, tente mais tarde');
    const body = (await c.req.json().catch(() => null)) as { mode?: unknown; title?: unknown } | null;
    if ((body?.mode ?? 'trivia') !== 'trivia') return err(c, 400, 'por enquanto o modo streamer só tem a Trivia');
    const title = cleanTitle(body?.title);
    if (!title.ok) return err(c, 400, title.error);
    for (let attempt = 0; attempt < 5; attempt++) {
      const code = newRoomCode();
      const r = await streamCall(c, code, 'init', { code, mode: 'trivia', title: title.title, player: { playerId: player.id, nickname: player.nickname } });
      if (r.status !== 409) return streamRelay(c, r);
    }
    return err(c, 409, 'não deu para criar a sala, tente de novo');
  });

  /** Ingresso novo de host (outro aparelho, recarregou) — só para a conta que criou a sala. */
  app.post('/api/stream/rooms/:code/host', async (c) => {
    const player = c.get('player');
    if (!player) return err(c, 401, 'token ausente ou inválido');
    const code = c.req.param('code').toUpperCase();
    if (!isRoomCode(code)) return err(c, 404, 'sala não encontrada');
    return streamRelay(c, await streamCall(c, code, 'host', { player: { playerId: player.id, nickname: player.nickname } }));
  });

  /** Info pública da sala (para a página de palpite e o overlay). Sala inexistente = 404, nunca 500. */
  app.get('/api/stream/rooms/:code', async (c) => {
    const code = c.req.param('code').toUpperCase();
    if (!isRoomCode(code)) return err(c, 404, 'sala não encontrada');
    c.header('Cache-Control', 'no-store');
    try {
      return streamRelay(c, await streamCall(c, code, 'info'));
    } catch (e) {
      console.error('falha ao consultar sala de live', e);
      return err(c, 503, 'sala indisponível agora, tente em instantes');
    }
  });

  /**
   * Ingresso anônimo de viewer (ou do overlay, `as: "overlay"`), sem conta. Os limites
   * (3 por IP por sala, 20/s por sala, teto de viewers) ficam no Durable Object, em
   * memória — sem escrita no D1 por viewer. O IP vai só como hash.
   */
  app.post('/api/stream/rooms/:code/viewer', async (c) => {
    const code = c.req.param('code').toUpperCase();
    if (!isRoomCode(code)) return err(c, 404, 'sala não encontrada');
    const body = (await c.req.json().catch(() => null)) as { nick?: unknown; as?: unknown } | null;
    const nick = typeof body?.nick === 'string' ? body.nick : '';
    if (nick.trim()) {
      const v = validateNickname(nick);
      if (!v.ok) return err(c, 400, v.error);
    }
    return streamRelay(c, await streamCall(c, code, 'viewer', { nick, as: body?.as === 'overlay' ? 'overlay' : 'viewer', ip: await ipKey(c) }));
  });

  // ---------------------------------------------------------------- modo subathon (MVP)
  // Trivia em loop com o chat da Twitch. NADA daqui escreve no D1 (nem ranking, nem
  // results/live_results/trivia_answers/stream_*): o placar da sessão vive só no Durable Object.

  /** Perguntas liberadas por categoria (sem as diárias de ontem até daqui a 14 dias): subathon e x1 vs chat. */
  const poolByCategory = (t: number, cal: Calendar | null) =>
    serverCategories.map((x) => ({ id: x.id, name: x.name, emoji: x.emoji, available: subathonPool(t, cal, [x.id]).length }));

  const subCall = async (c: C, code: string, path: string, body?: unknown) => {
    const stub = c.env.SUBATHONS!.get(c.env.SUBATHONS!.idFromName(code));
    const res = await stub.fetch(`https://subathon/${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, data: (await res.json().catch(() => ({}))) as Record<string, unknown> };
  };

  app.use('/api/subathon/*', async (c, next) => {
    if (!c.env.SUBATHONS) return err(c, 503, 'modo subathon indisponível agora');
    return next();
  });

  /**
   * Quantas perguntas cada categoria tem liberadas para o subathon (fora as diárias de
   * ontem até daqui a 14 dias) e quantos minutos isso dura — para a tela de configuração.
   */
  app.get('/api/subathon/pool', async (c) => {
    const t = now().getTime();
    const cal = await loadCalendar(c.env.DB, new Date(t)).catch(() => null);
    const roundMs = Number(c.req.query('roundMs') ?? DEFAULT_ROUND_MS);
    const ms = (ROUND_CHOICES as readonly number[]).includes(roundMs) ? roundMs : DEFAULT_ROUND_MS;
    const categories = poolByCategory(t, cal);
    const total = categories.reduce((n, x) => n + x.available, 0);
    c.header('Cache-Control', 'public, max-age=300');
    return c.json({ roundMs: ms, roundChoices: ROUND_CHOICES, cycleMs: cycleMs(ms), categories, total, minutes: poolMinutes(total, ms) });
  });

  /** Cria o subathon (só conta com apelido). Devolve o ingresso do host e a chave do overlay (nunca vão em link). */
  app.post('/api/subathon/rooms', async (c) => {
    const player = c.get('player');
    if (!player) return err(c, 401, 'crie um apelido antes de criar o subathon');
    if (!(await writeLimit(c, 'subathon', 5, 3600))) return err(c, 429, 'muitos subathons criados deste IP, tente mais tarde');
    const settings = cleanSettings(await c.req.json().catch(() => null));
    if (!settings.ok) return err(c, 400, settings.error);
    for (let attempt = 0; attempt < 5; attempt++) {
      const code = newRoomCode();
      const r = await subCall(c, code, 'init', { code, settings: settings.settings, player: { playerId: player.id, nickname: player.nickname } });
      if (r.status !== 409) return streamRelay(c, r);
    }
    return err(c, 409, 'não deu para criar a sala, tente de novo');
  });

  /** Ingresso novo de host (outro aparelho, recarregou) — só para a conta que criou. */
  app.post('/api/subathon/rooms/:code/host', async (c) => {
    const player = c.get('player');
    if (!player) return err(c, 401, 'token ausente ou inválido');
    const code = c.req.param('code').toUpperCase();
    if (!isRoomCode(code)) return err(c, 404, 'sala não encontrada');
    return streamRelay(c, await subCall(c, code, 'host', { player: { playerId: player.id, nickname: player.nickname } }));
  });

  app.get('/api/subathon/rooms/:code', async (c) => {
    const code = c.req.param('code').toUpperCase();
    if (!isRoomCode(code)) return err(c, 404, 'sala não encontrada');
    c.header('Cache-Control', 'no-store');
    try {
      return streamRelay(c, await subCall(c, code, 'info'));
    } catch (e) {
      console.error('falha ao consultar subathon', e);
      return err(c, 503, 'sala indisponível agora, tente em instantes');
    }
  });

  /** Ingresso do overlay (quem lê o chat): exige a chave do overlay, no CORPO (nunca na URL). */
  app.post('/api/subathon/rooms/:code/feeder', async (c) => {
    const code = c.req.param('code').toUpperCase();
    if (!isRoomCode(code)) return err(c, 404, 'sala não encontrada');
    const body = (await c.req.json().catch(() => null)) as { key?: unknown } | null;
    const key = typeof body?.key === 'string' ? body.key : '';
    if (!key) return err(c, 403, 'chave do overlay ausente');
    return streamRelay(c, await subCall(c, code, 'feeder', { key, ip: await ipKey(c) }));
  });

  // ---------------------------------------------------------------- x1 streamer vs chat (MVP)
  // O streamer contra o chat da Twitch. NADA daqui escreve no D1 (nem ranking, nem
  // results/live_results/trivia_answers/stream_*): o placar vive só no Durable Object.

  const vsCall = async (c: C, code: string, path: string, body?: unknown) => {
    const stub = c.env.VSROOMS!.get(c.env.VSROOMS!.idFromName(code));
    const res = await stub.fetch(`https://vs/${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, data: (await res.json().catch(() => ({}))) as Record<string, unknown> };
  };

  app.use('/api/vs/*', async (c, next) => {
    if (!c.env.VSROOMS) return err(c, 503, 'x1 streamer vs chat indisponível agora');
    return next();
  });

  /** Categorias liberadas e opções (tempo, rodadas) para a tela de configuração. */
  app.get('/api/vs/pool', async (c) => {
    const t = now().getTime();
    const cal = await loadCalendar(c.env.DB, new Date(t)).catch(() => null);
    const categories = poolByCategory(t, cal);
    c.header('Cache-Control', 'public, max-age=300');
    return c.json({
      categories,
      total: categories.reduce((n, x) => n + x.available, 0),
      roundChoices: VS_ROUND_CHOICES,
      roundMs: VS_DEFAULT_ROUND_MS,
      roundsChoices: VS_ROUNDS_CHOICES,
      rounds: VS_DEFAULT_ROUNDS,
    });
  });

  /** Cria a sala (só conta com apelido). Devolve o ingresso do host e a chave do overlay (nunca vão em link). */
  app.post('/api/vs/rooms', async (c) => {
    const player = c.get('player');
    if (!player) return err(c, 401, 'crie um apelido antes de criar o x1 contra o chat');
    if (!(await writeLimit(c, 'vs', 10, 3600))) return err(c, 429, 'muitas salas de x1 criadas deste IP, tente mais tarde');
    const settings = cleanVsSettings(await c.req.json().catch(() => null));
    if (!settings.ok) return err(c, 400, settings.error);
    for (let attempt = 0; attempt < 5; attempt++) {
      const code = newRoomCode();
      const r = await vsCall(c, code, 'init', { code, settings: settings.settings, player: { playerId: player.id, nickname: player.nickname } });
      if (r.status !== 409) return streamRelay(c, r);
    }
    return err(c, 409, 'não deu para criar a sala, tente de novo');
  });

  /** Ingresso novo de host (outro aparelho, recarregou) — só para a conta que criou. */
  app.post('/api/vs/rooms/:code/host', async (c) => {
    const player = c.get('player');
    if (!player) return err(c, 401, 'token ausente ou inválido');
    const code = c.req.param('code').toUpperCase();
    if (!isRoomCode(code)) return err(c, 404, 'sala não encontrada');
    return streamRelay(c, await vsCall(c, code, 'host', { player: { playerId: player.id, nickname: player.nickname } }));
  });

  app.get('/api/vs/rooms/:code', async (c) => {
    const code = c.req.param('code').toUpperCase();
    if (!isRoomCode(code)) return err(c, 404, 'sala não encontrada');
    c.header('Cache-Control', 'no-store');
    try {
      return streamRelay(c, await vsCall(c, code, 'info'));
    } catch (e) {
      console.error('falha ao consultar sala de x1', e);
      return err(c, 503, 'sala indisponível agora, tente em instantes');
    }
  });

  /** Ingresso do overlay (quem lê o chat): exige a chave do overlay, no CORPO (nunca na URL). */
  app.post('/api/vs/rooms/:code/feeder', async (c) => {
    const code = c.req.param('code').toUpperCase();
    if (!isRoomCode(code)) return err(c, 404, 'sala não encontrada');
    const body = (await c.req.json().catch(() => null)) as { key?: unknown } | null;
    const key = typeof body?.key === 'string' ? body.key : '';
    if (!key) return err(c, 403, 'chave do overlay ausente');
    return streamRelay(c, await vsCall(c, code, 'feeder', { key, ip: await ipKey(c) }));
  });

  // ---------------------------------------------------------------- chat da Kick (API oficial de desenvolvedor)
  // O chat da Twitch é lido direto no navegador do overlay. O da Kick não dá: ela entrega as
  // mensagens num webhook nosso, e a ponte (um Durable Object por canal) repassa a quem está ouvindo.

  const kickReady = (env: Env) => !!(env.KICKCHAT && env.KICK_CLIENT_ID && env.KICK_CLIENT_SECRET);
  const kfetch: typeof fetch = (input, init) => (opts.fetch ?? fetch)(input, init);
  let kickKey: { key: CryptoKey; at: number } | null = null;
  /** O que cada canal está ouvindo (comandos), por ~30 s: mensagem que ninguém quer nem acorda a ponte. */
  const kickWanted = new Map<string, { at: number; listeners: number; prefixes: string[] }>();
  const loadKickKey = async (force: boolean) => {
    const t = now().getTime();
    if (kickKey && (!force || t - kickKey.at < 5 * 60_000)) return kickKey.key;
    const res = await kfetch('https://api.kick.com/public/v1/public-key');
    const j = (await res.json().catch(() => null)) as { data?: { public_key?: unknown } } | null;
    if (!res.ok || typeof j?.data?.public_key !== 'string') return kickKey?.key ?? null;
    kickKey = { key: await importKickKey(j.data.public_key), at: t };
    return kickKey.key;
  };

  /** O site pergunta se dá para oferecer a Kick. */
  app.get('/api/kick/status', (c) => {
    c.header('Cache-Control', 'public, max-age=300');
    return c.json({ enabled: kickReady(c.env) });
  });

  /** Ingresso para ouvir o chat de um canal da Kick (também confere se o canal existe). */
  app.post('/api/kick/chat/ticket', async (c) => {
    if (!kickReady(c.env)) return err(c, 503, 'a Kick ainda não está ligada neste servidor');
    if (!(await writeLimit(c, 'kick-ticket', 120, 3600))) return err(c, 429, 'muitas tentativas, espere um pouco');
    const body = (await c.req.json().catch(() => null)) as { canal?: unknown } | null;
    const slug = cleanKickSlug(body?.canal);
    if (!slug) return err(c, 400, 'canal da Kick inválido (3 a 25 letras, números, _ ou -)');
    const stub = c.env.KICKCHAT!.get(c.env.KICKCHAT!.idFromName(slug));
    const res = await stub.fetch('https://kick/ticket', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ slug }) });
    const j = (await res.json().catch(() => ({}))) as { ticket?: unknown; error?: unknown };
    if (res.status !== 201 || typeof j.ticket !== 'string') return c.json({ error: typeof j.error === 'string' ? j.error : 'a Kick não respondeu agora' }, res.status === 201 ? 502 : (res.status as 400));
    return c.json({ canal: slug, ticket: j.ticket }, 201);
  });

  /** A Kick manda aqui cada mensagem dos chats em que estamos inscritos (assinada com a chave dela). */
  app.post('/api/kick/webhook', async (c) => {
    if (!kickReady(c.env)) return err(c, 503, 'a Kick ainda não está ligada neste servidor');
    const raw = await c.req.text();
    if (raw.length > 20_000) return c.json({ ok: true });
    const id = c.req.header('Kick-Event-Message-Id') ?? '';
    const ts = c.req.header('Kick-Event-Message-Timestamp') ?? '';
    const sig = c.req.header('Kick-Event-Signature') ?? '';
    const t = now().getTime();
    let key = await loadKickKey(false).catch(() => null);
    let ok = !!key && (await verifyKick(key, id, ts, raw, sig));
    if (!ok) {
      // A Kick pode trocar a chave a qualquer momento: busca de novo antes de recusar.
      key = await loadKickKey(true).catch(() => null);
      ok = !!key && (await verifyKick(key, id, ts, raw, sig));
    }
    if (!ok || !kickFresh(ts, t)) return err(c, 403, 'assinatura inválida');
    if (c.req.header('Kick-Event-Type') !== 'chat.message.sent') return c.json({ ok: true });
    let parsed: ReturnType<typeof parseKickChat> = null;
    try {
      parsed = parseKickChat(JSON.parse(raw), t);
    } catch {
      /* corpo que não é JSON: ignora */
    }
    if (!parsed) return c.json({ ok: true });
    const w = kickWanted.get(parsed.slug);
    if (w && t - w.at < 30_000 && (!w.listeners || !w.prefixes.some((p) => matchesPrefix(parsed!.msg.text, p)))) return c.json({ ok: true });
    const stub = c.env.KICKCHAT!.get(c.env.KICKCHAT!.idFromName(parsed.slug));
    const res = await stub.fetch('https://kick/msg', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ msg: parsed.msg }) });
    const j = (await res.json().catch(() => null)) as { listeners?: unknown; prefixes?: unknown } | null;
    if (kickWanted.size > 2_000) kickWanted.clear();
    kickWanted.set(parsed.slug, { at: t, listeners: Number(j?.listeners) || 0, prefixes: Array.isArray(j?.prefixes) ? (j!.prefixes as string[]).filter((x) => typeof x === 'string') : [] });
    return c.json({ ok: true });
  });

  // ---------------------------------------------------------------- Mapas no chat: sobreposição do OBS
  // Só repasse: a página do streamer publica o estado e a sobreposição recebe. Nada vai para o D1.

  const mlCall = async (c: C, code: string, path: string, body?: unknown) => {
    const stub = c.env.MAPASLIVE!.get(c.env.MAPASLIVE!.idFromName(code));
    const res = await stub.fetch(`https://mapaslive/${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, data: (await res.json().catch(() => ({}))) as Record<string, unknown> };
  };

  app.use('/api/mapaslive/*', async (c, next) => {
    if (!c.env.MAPASLIVE) return err(c, 503, 'sobreposição do Mapas no chat indisponível agora');
    return next();
  });

  /** Cria a sala. Devolve as duas chaves (streamer e sobreposição); nenhuma vai em link para o servidor. */
  app.post('/api/mapaslive/rooms', async (c) => {
    if (!(await writeLimit(c, 'mapaslive', 20, 3600))) return err(c, 429, 'muitas salas criadas deste IP, tente mais tarde');
    for (let attempt = 0; attempt < 5; attempt++) {
      const code = newRoomCode();
      const r = await mlCall(c, code, 'init', { code });
      if (r.status !== 409) return streamRelay(c, r);
    }
    return err(c, 409, 'não deu para criar a sala, tente de novo');
  });

  /** Troca a chave (no CORPO, nunca na URL) por um ingresso de 60 s para o WebSocket. */
  app.post('/api/mapaslive/rooms/:code/ticket', async (c) => {
    const code = c.req.param('code').toUpperCase();
    if (!isRoomCode(code)) return err(c, 404, 'sala não encontrada');
    const body = (await c.req.json().catch(() => null)) as { key?: unknown } | null;
    const key = typeof body?.key === 'string' ? body.key.slice(0, 200) : '';
    if (!key) return err(c, 403, 'chave ausente');
    return streamRelay(c, await mlCall(c, code, 'ticket', { key }));
  });

  app.get('/api/mapaslive/rooms/:code', async (c) => {
    const code = c.req.param('code').toUpperCase();
    if (!isRoomCode(code)) return err(c, 404, 'sala não encontrada');
    return streamRelay(c, await mlCall(c, code, 'info'));
  });

  // ---------------------------------------------------------------- Valorun Rally 1x1 ao vivo
  // Uma sala por código (Durable Object): marca a largada e repassa a posição dos dois carros.

  const rallyCall = async (c: C, code: string, path: string, body?: unknown) => {
    const stub = c.env.RALLYSALAS!.get(c.env.RALLYSALAS!.idFromName(code));
    const res = await stub.fetch(`https://rally/${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, data: (await res.json().catch(() => ({}))) as Record<string, unknown> };
  };

  app.use('/api/rally/rooms/*', async (c, next) => {
    if (!c.env.RALLYSALAS) return err(c, 503, 'rally ao vivo indisponível agora');
    return next();
  });
  app.use('/api/rally/rooms', async (c, next) => {
    if (!c.env.RALLYSALAS) return err(c, 503, 'rally ao vivo indisponível agora');
    return next();
  });

  /** Cria a sala com o especial e o carro. Precisa de conta. */
  app.post('/api/rally/rooms', async (c) => {
    const player = c.get('player');
    if (!player) return err(c, 401, 'entre na sua conta para correr ao vivo');
    if (!(await writeLimit(c, 'rally-sala', 30, 3600))) return err(c, 429, 'muitas salas criadas, tente mais tarde');
    const body = (await c.req.json().catch(() => null)) as { etapa?: unknown; carro?: unknown } | null;
    for (let attempt = 0; attempt < 5; attempt++) {
      const code = newRoomCode();
      const r = await rallyCall(c, code, 'init', { code, id: player.id, nick: player.nickname, etapa: body?.etapa, carro: body?.carro });
      if (r.status !== 409) return streamRelay(c, r);
    }
    return err(c, 409, 'não deu para criar a sala, tente de novo');
  });

  /** Entra na sala (se tiver vaga) e recebe um ingresso de 60 s para o WebSocket. */
  app.post('/api/rally/rooms/:code/ticket', async (c) => {
    const player = c.get('player');
    if (!player) return err(c, 401, 'entre na sua conta para correr ao vivo');
    const code = c.req.param('code').toUpperCase();
    if (!isRoomCode(code)) return err(c, 404, 'sala não encontrada');
    return streamRelay(c, await rallyCall(c, code, 'ticket', { id: player.id, nick: player.nickname }));
  });

  app.get('/api/rally/rooms/:code', async (c) => {
    const code = c.req.param('code').toUpperCase();
    if (!isRoomCode(code)) return err(c, 404, 'sala não encontrada');
    return streamRelay(c, await rallyCall(c, code, 'info'));
  });

  // ---------------------------------------------------------------- Battle royale de Mapas (modo streamer)
  // Uma sala por código (Durable Object). Quem cria é o dono e abre a tela da live; quem tem conta entra
  // pelo link. A conta é conferida aqui; a sala só recebe o id, o apelido e a foto.

  const royaleCall = async (c: C, code: string, path: string, body?: unknown) => {
    const stub = c.env.ROYALE!.get(c.env.ROYALE!.idFromName(code));
    const res = await stub.fetch(`https://royale/${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, data: (await res.json().catch(() => ({}))) as Record<string, unknown> };
  };

  app.use('/api/royale/*', async (c, next) => {
    if (!c.env.ROYALE) return err(c, 503, 'o battle royale está indisponível agora');
    return next();
  });

  /** Cria a sala; quem cria é o dono. */
  app.post('/api/royale/rooms', async (c) => {
    const player = c.get('player');
    if (!player) return err(c, 401, 'entre na sua conta para criar a sala');
    if (!(await writeLimit(c, 'royale', 20, 3600))) return err(c, 429, 'muitas salas criadas, tente mais tarde');
    for (let attempt = 0; attempt < 5; attempt++) {
      const code = newRoomCode();
      const r = await royaleCall(c, code, 'init', { code, pid: player.id, nick: player.nickname });
      if (r.status !== 409) return streamRelay(c, r);
    }
    return err(c, 409, 'não deu para criar a sala, tente de novo');
  });

  /** Ingresso de 60 s para o WebSocket: entra na sala (no lobby) ou, com `tela`, abre a tela do dono. */
  app.post('/api/royale/rooms/:code/ticket', async (c) => {
    const player = c.get('player');
    if (!player) return err(c, 401, 'entre na sua conta para jogar');
    const code = c.req.param('code').toUpperCase();
    if (!isRoomCode(code)) return err(c, 404, 'sala não encontrada');
    if (!(await writeLimit(c, 'royale-ticket', 600, 3600))) return err(c, 429, 'muitas tentativas, espere um pouco');
    const body = (await c.req.json().catch(() => null)) as { tela?: unknown } | null;
    const avatar = await fotoDe(c.env.DB, player.id);
    return streamRelay(c, await royaleCall(c, code, 'ticket', { pid: player.id, nick: player.nickname, avatar: avatar && avatar.length <= 300 ? avatar : null, tela: body?.tela === true }));
  });

  /** O básico da sala, sem conta (a página mostra antes de pedir para entrar). */
  app.get('/api/royale/rooms/:code', async (c) => {
    const code = c.req.param('code').toUpperCase();
    if (!isRoomCode(code)) return err(c, 404, 'sala não encontrada');
    c.header('Cache-Control', 'no-store');
    return streamRelay(c, await royaleCall(c, code, 'info'));
  });

  /** Ranking do 1x1: vitórias e taxa de vitória. `mode` = all | trivia | jogador | top5. */
  app.get('/api/leaderboard/1x1', async (c) => {
    const t = now();
    const modeQ = c.req.query('mode') ?? 'all';
    const period = (c.req.query('period') ?? 'all') as Period;
    if (modeQ !== 'all' && !isLiveMode(modeQ)) return err(c, 400, 'modo inválido');
    if (!['day', 'week', 'all'].includes(period)) return err(c, 400, 'período inválido (day, week ou all)');
    const { from, to } = periodRange(period, todayBRT(t));
    const rows = await duelStandings(c.env.DB, modeQ === 'all' ? [] : [LIVE_RESULT_MODE[modeQ as LiveMode]], from, to, t);
    const me = c.get('player');
    const v = duelBoardView(rows, me?.id ?? null);
    const fotos = await fotosDe(c.env.DB, [...v.entries, ...(v.me ? [v.me] : [])].map((e) => e.playerId));
    const strip = ({ playerId, ...rest }: (typeof v.entries)[number]) => ({ ...rest, me: playerId === me?.id, avatar: fotos.get(playerId) ?? null });
    c.header('Cache-Control', 'no-store');
    return c.json({
      mode: modeQ,
      modeName: modeQ === 'all' ? '1x1 · todos os jogos' : `1x1 · ${LIVE_MODE_NAMES[modeQ as LiveMode]}`,
      period,
      from,
      to,
      totalPlayers: v.totalPlayers,
      entries: v.entries.map(strip),
      me: v.me ? strip(v.me) : null,
    });
  });

  // ---------------------------------------------------------------- ranked (Discord, fila, ligas)

  // ---------------------------------------------------------------- formas de entrar (senha, Google, Discord)

  authRoutes(app as never, {
    now,
    fetch: opts.fetch,
    originAllowed,
    writeLimit: (c, route, limit, windowSec) => writeLimit(c as never, route, limit, windowSec),
    onAccountsChanged: () => boardCache.clear(),
    onAvatarChanged: avisarChatDaFoto,
    isOwner: isStatsOwner,
  });
  fotoRoutes(app as never, { now, onAvatarChanged: avisarChatDaFoto });
  enviosRoutes(app as never, { now, isOwner: isStatsOwner, novoId: opts.novoIdEnvio });
  passeRoutes(app as never, { now, isOwner: isStatsOwner });
  adminTriviaRoutes(app as never, { now, isOwner: isStatsOwner });
  desafioLiveRoutes(app as never, { now, isOwner: isStatsOwner });
  rallyRoutes(app as never, { now, isOwner: isStatsOwner, limite: (c, rota, limite, janelaS) => writeLimit(c as never, rota, limite, janelaS) });
  torneiosRoutes(app as never, {
    now,
    isOwner: isStatsOwner,
    writeLimit: (c, route, limit, windowSec) => writeLimit(c as never, route, limit, windowSec),
    fotoDe,
    pixelDe,
    embaralhar: opts.embaralharTorneio,
  });

  rankedRoutes(app as never, {
    now,
    isOwner: isStatsOwner,
    dailyPoints: async (db, playerId) => {
      const t = now();
      const hoje = todayBRT(t);
      const umPeriodo = async (period: Period) => {
        const { from, to } = periodRange(period, hoje);
        const rows = rankStandings(await cachedStandings(db, 'all', from, to > hoje ? hoje : to, t));
        const eu = rows.find((r) => r.playerId === playerId);
        return { score: eu?.score ?? 0, days: eu?.days ?? 0, rank: eu?.rank ?? null, totalPlayers: rows.length };
      };
      const [day, week, all] = await Promise.all([umPeriodo('day'), umPeriodo('week'), umPeriodo('all')]);
      return { day, week, all };
    },
    writeLimit: (c, route, limit, windowSec) => writeLimit(c as never, route, limit, windowSec),
  });
  friendsRoutes(app as never, { now, writeLimit: (c, route, limit, windowSec) => writeLimit(c as never, route, limit, windowSec) });

  chatRoutes(app as never, { now, writeLimit: (c, route, limit, windowSec) => writeLimit(c as never, route, limit, windowSec), fotoDe, isOwner: isStatsOwner });

  adminUsersRoutes(app as never, { now, isOwner: isStatsOwner, fotoDe, onChanged: () => boardCache.clear() });

  // ---------------------------------------------------------------- jogos (conteúdo só no servidor)

  semanalRoutes(app as never, {
    now,
    memoryLimit: async (c, route, limit, windowMs) => memoryLimit(`${route}:${await ipKey(c as C)}`, limit, windowMs, now().getTime()),
    writeLimit: (c, route, limit, windowSec, cost) => writeLimit(c as C, route, limit, windowSec, cost),
  });

  playRoutes(app as never, {
    now,
    who: async (c) => {
      const p = (c as C).get('player');
      return p ? `p:${p.id}` : `ip:${await ipKey(c as C)}`;
    },
    memoryLimit: async (c, route, limit, windowMs) => memoryLimit(`${route}:${await ipKey(c as C)}`, limit, windowMs, now().getTime()),
    writeLimit: (c, route, limit, windowSec, cost) => writeLimit(c as C, route, limit, windowSec, cost),
    onRanking: () => boardCache.clear(),
  });

  app.notFound((c) => c.json({ error: 'rota não encontrada' }, 404));
  app.onError((e, c) => {
    console.error(e);
    return c.json({ error: 'erro interno' }, 500);
  });

  return app;
}

async function cachedStandings(db: D1Database, mode: GameMode | 'all', from: string, to: string, now: Date) {
  const key = `${mode}|${from}|${to}`;
  const hit = boardCache.get(key);
  if (hit && now.getTime() - hit.at < BOARD_TTL_MS) return hit.value;
  const value = await standings(db, mode, from, to, now);
  if (boardCache.size > 200) boardCache.clear();
  boardCache.set(key, { at: now.getTime(), value });
  return value;
}

export function addToStats(stats: DayAnswerStats, answers: { promptId: string; answerId: string | null }[]): DayAnswerStats {
  const counts: DayAnswerStats['counts'] = {};
  for (const [p, m] of Object.entries(stats.counts)) counts[p] = { ...m };
  for (const a of answers) if (a.answerId) (counts[a.promptId] ??= {})[a.answerId] = (counts[a.promptId]?.[a.answerId] ?? 0) + 1;
  return { submissions: stats.submissions + 1, counts };
}

function dailyRounds(date: string, stats: DayAnswerStats, cal: Calendar, byId: Map<string, PromptWithCategory>) {
  const ids = triviaDailyIds(date, cal);
  return ids.map((promptId) => {
    const p = byId.get(promptId)!;
    const counts = stats.counts[promptId] ?? {};
    const hits = Object.values(counts).reduce((a, b) => a + b, 0);
    const answers = p.answers
      .map((a) => {
        const count = counts[a.id] ?? 0;
        const { points, rarity } = realPoints(stats, promptId, a.id, false, byId);
        return {
          answerId: a.id,
          name: a.name,
          count,
          pct: stats.submissions ? (100 * count) / stats.submissions : 0,
          estimated: a.rarity,
          rarity,
          points,
        };
      })
      .sort((a, b) => b.count - a.count || b.estimated - a.estimated);
    return { promptId, question: p.question, misses: stats.submissions - hits, answers };
  });
}


/** Resultado salvo + pontuação atual + posição no ranking do dia daquele modo. */
async function describe(db: D1Database, playerId: string, row: ResultRow, t: Date) {
  // Ignora o cache: o envio acabou de mudar o ranking do dia.
  const board = leaderboardView(await standings(db, row.mode, row.date, row.date, t), playerId, 0);
  const base = {
    mode: row.mode,
    modeName: MODE_NAMES[row.mode],
    date: row.date,
    final: isClosed(row.date, t),
    rank: board.me?.rank ?? null,
    totalPlayers: board.totalPlayers,
  };
  if (row.mode !== 'trivia_daily') {
    return { ...base, score: row.score, won: row.won === 1, attempts: row.attempts };
  }
  const data = JSON.parse(row.data) as { rounds: GradedRound[] };
  const { stats, scores } = await liveTriviaScores(db, row.date);
  const byId = await learnedById(db, data.rounds.map((r) => r.promptId));
  const rounds = data.rounds.map((r) => {
    const { points, rarity } = realPoints(stats, r.promptId, r.answerId, r.usedHint, byId);
    const count = r.answerId ? stats.counts[r.promptId]?.[r.answerId] ?? 0 : 0;
    return {
      promptId: r.promptId,
      input: r.input,
      answerId: r.answerId,
      usedHint: r.usedHint,
      points,
      rarity,
      count,
      pct: stats.submissions && r.answerId ? (100 * count) / stats.submissions : null,
      ...(r.flag ? { flag: r.flag } : {}),
    };
  });
  const mine = row.final ? { raw: row.raw_score ?? 0, score: row.score } : scores.get(playerId) ?? { raw: 0, score: 0 };
  return {
    ...base,
    score: mine.score,
    rawScore: mine.raw,
    submissions: stats.submissions,
    usingEstimate: stats.submissions < MIN_SAMPLE,
    rounds,
  };
}

/**
 * Tarefa agendada (cron): fecha os dias da Trivia que passaram do prazo e as semanas do ranked
 * que já viraram (o cron da segunda 00h00 faz a virada; o diário serve de reserva).
 */
/** Testes: esquece o cache do contador público. */
export const resetStatsCache = () => {
  statsCache = null;
};

export async function runScheduled(env: Env, now = new Date()) {
  const closed = await closePendingDays(env.DB, now);
  await closePendingRankedWeeks(env.DB, now).catch((e) => console.error('falha na virada do ranked', e));
  await purgeRateLimits(env.DB, now.getTime());
  boardCache.clear();
  statsCache = null;
  return closed;
}
