import type { Context, Hono } from 'hono';
import type { D1Database, DurableObjectNamespace } from '@cloudflare/workers-types';
import { LIGAS, MIN_PARTIDAS_SUBIR, fimDaSemana, ordenarGrupo, semanaDe, zonas } from '../core/leagues';
import { PARTIDAS_COLOCACAO } from '../core/rating';
import { credentialsOf, type PlayerRow } from '../db';
import { formaRecente, sequencias } from '../core/ranked-stats';
import { nomeExibido } from '../../../src/game/mapas';
import { dadosMapas } from '../core/mapas';
import { localDoItem, type DueloItem } from '../live/modes/duelo';
import { entryOf, groupRows, lastClosedEntry, leagueCounts, leagueRows, linksOf, rankedHistory, rankedOutcomes, rankedPlayer, type RankedHistoryRow } from '../ranked/store';

/**
 * Rotas do ranked (o login com o Discord fica em routes/auth.ts, junto do Google e da senha):
 *   GET    /api/ranked/status          público: o ranked está aberto? (fila e salas configuradas)
 *   GET    /api/ranked/leaderboard?league=N   público: classificação de uma liga na semana
 *   GET    /api/ranked/me              situação do jogador: liga, colocação, grupo da semana, forma e sequências
 *   GET    /api/ranked/history         as últimas partidas do jogador, com o resumo rodada a rodada
 *   POST   /api/ranked/queue           entra/continua na fila (bater a cada ~2 s)
 *   DELETE /api/ranked/queue           sai da fila
 *
 * Qualquer conta joga o ranked; vincular o Discord (ou Google, ou senha) é opcional, só para entrar na conta.
 */

export interface RankedEnv {
  DB: D1Database;
  ROOMS?: DurableObjectNamespace;
  /** Durable Object único da fila do ranked. */
  QUEUE?: DurableObjectNamespace;
  DISCORD_CLIENT_ID?: string;
  DISCORD_CLIENT_SECRET?: string;
}

type C = Context<{ Bindings: RankedEnv; Variables: { player: PlayerRow | null } }>;

export interface RankedDeps {
  now: () => Date;
}

const discordOn = (env: RankedEnv) => !!env.DISCORD_CLIENT_ID && !!env.DISCORD_CLIENT_SECRET;
const rankedOn = (env: RankedEnv) => !!env.QUEUE && !!env.ROOMS;

const nomeMapa = (id: string) => dadosMapas.mapas.find((m) => m.id === id)?.nome ?? id;

interface PartidaGravada {
  seat?: number;
  game?: {
    itens?: DueloItem[];
    rodadas?: { pontos?: number[]; alvo?: number | null; dano?: number; mult?: number }[];
    vida?: number[];
  } | null;
}

/** Uma linha do histórico: o resultado e, se a partida foi achada no 1x1, o resumo de cada rodada. */
export function partidaDoHistorico(r: RankedHistoryRow) {
  let d: PartidaGravada | null = null;
  try {
    d = r.data ? (JSON.parse(r.data) as PartidaGravada) : null;
  } catch {
    d = null;
  }
  const seat = d?.seat === 1 ? 1 : 0;
  const g = d?.game ?? null;
  const rounds = (g?.rodadas ?? []).map((rd, i) => {
    const item = g?.itens?.[i];
    const local = item ? localDoItem(item) : undefined;
    return {
      place: local ? nomeExibido(local) : null,
      map: local ? nomeMapa(local.mapa) : null,
      kind: item?.tipo ?? 'foto',
      zoom: (item?.zoom ?? 1) > 1,
      hidden: !!item?.oculto,
      me: rd.pontos?.[seat] ?? 0,
      opp: rd.pontos?.[1 - seat] ?? 0,
      damage: rd.dano ?? 0,
      mult: rd.mult ?? 1,
      target: rd.alvo === null || rd.alvo === undefined ? null : rd.alvo === seat ? ('me' as const) : ('opp' as const),
    };
  });
  return {
    matchId: r.matchId,
    at: r.at,
    opponent: r.opponent,
    outcome: r.outcome,
    points: r.points,
    reason: r.reason,
    life: g?.vida?.length === 2 ? { me: g.vida[seat], opp: g.vida[1 - seat] } : null,
    rounds,
  };
}

export function rankedRoutes(app: Hono<{ Bindings: RankedEnv; Variables: { player: PlayerRow | null } }>, deps: RankedDeps) {
  const err = (c: C, status: 400 | 401 | 403 | 409 | 429 | 503, error: string, extra: object = {}) => c.json({ error, ...extra }, status);

  // ---------------------------------------------------------------- situação

  /** Público: o ranked já está aberto neste servidor? (o site troca o cartaz "em breve" pelo botão). */
  app.get('/api/ranked/status', (c) => {
    c.header('Cache-Control', 'public, max-age=60');
    return c.json({ open: rankedOn(c.env) });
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
    const [links, cred, rp, resultados] = await Promise.all([
      linksOf(c.env.DB, player.id),
      credentialsOf(c.env.DB, player.id),
      rankedPlayer(c.env.DB, player.id),
      rankedOutcomes(c.env.DB, player.id),
    ]);
    const link = links.find((l) => l.provider === 'discord');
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
    // Posição final no grupo da semana fechada (a tela da virada mostra "você ficou em X de Y").
    const grupoPassado = last ? ordenarGrupo(await groupRows(c.env.DB, last.groupId)) : [];
    const posPassada = grupoPassado.findIndex((r) => r.playerId === player.id) + 1;
    const [ultima] = await rankedHistory(c.env.DB, player.id, 1);
    c.header('Cache-Control', 'no-store');
    return c.json({
      open: rankedOn(c.env),
      discord: { configured: discordOn(c.env), linked: !!link, name: link?.name ?? null },
      // Sem senha nem login externo, a conta vive só na chave deste navegador: o site sugere vincular um login.
      hasLogin: !!cred?.passwordHash || links.length > 0,
      leagues: LIGAS,
      placement: { played: Math.min(rp.games, PARTIDAS_COLOCACAO), total: PARTIDAS_COLOCACAO, done: rp.league !== null },
      league: rp.league,
      record: { games: rp.games, wins: rp.wins, losses: rp.losses, draws: rp.draws },
      /** Últimos resultados, do mais antigo para o mais novo. */
      form: formaRecente(resultados),
      streak: sequencias(resultados),
      week: { from: week, endsAt: fimDaSemana(week), minGamesToPromote: MIN_PARTIDAS_SUBIR },
      entry: entry ? { points: entry.points, games: entry.games, wins: entry.wins } : null,
      group,
      last: last
        ? { week: last.week, league: last.league, result: last.result, newLeague: last.newLeague, position: posPassada || null, size: grupoPassado.length, points: last.points }
        : null,
      /** A partida mais recente (a tela de fim de partida mostra os pontos que ela valeu). */
      lastMatch: ultima ? { at: ultima.at, opponent: ultima.opponent, outcome: ultima.outcome, points: ultima.points } : null,
    });
  });

  /** As últimas partidas do jogador, da mais nova para a mais antiga, com o resumo de cada rodada. */
  app.get('/api/ranked/history', async (c) => {
    const player = c.get('player');
    if (!player) return err(c, 401, 'token ausente ou inválido');
    const rows = await rankedHistory(c.env.DB, player.id);
    c.header('Cache-Control', 'no-store');
    return c.json({ matches: rows.map(partidaDoHistorico) });
  });

  // ---------------------------------------------------------------- fila

  const queueCall = async (c: C, path: string, body: unknown) => {
    const stub = c.env.QUEUE!.get(c.env.QUEUE!.idFromName('fila'));
    const res = await stub.fetch(`https://fila/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    return { status: res.status, data: (await res.json().catch(() => ({}))) as Record<string, unknown> };
  };

  app.post('/api/ranked/queue', async (c) => {
    const player = c.get('player');
    if (!player) return err(c, 401, 'crie um apelido antes de jogar o competitivo');
    if (!c.env.QUEUE || !c.env.ROOMS) return err(c, 503, 'o competitivo está indisponível agora');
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
