import type { Context, Hono } from 'hono';
import type { D1Database, DurableObjectNamespace } from '@cloudflare/workers-types';
import { LIGAS, LIGA_MAX, LIGA_RATING_VISIVEL, MIN_PARTIDAS_SUBIR, fimDaSemana, ordenarGrupo, semanaDe, vagasDupla, vagasQueda, vagasSubida, zonas } from '../core/leagues';
import { PARTIDAS_COLOCACAO, RATING_INICIAL } from '../core/rating';
import { nicknameKey } from '../core/nickname';
import { FIM_TEMPORADA, FUNDADOR_ATE, PRIMEIRA_LIGA_COM_SELO, TEMPORADA_ATUAL } from '../../../src/game/temporada';
import { VIDA_INICIAL } from '../../../src/game/duelo';
import { credentialsOf, type PlayerRow } from '../db';
import { formaRecente, sequencias, serieRating } from '../core/ranked-stats';
import { nomeExibido, revelar, type PalpiteRede } from '../../../src/game/mapas';
import { dadosMapas, idsMapas } from '../core/mapas';
import { detDoItem, localDoItem, rotacaoDoCompetitivo, type DueloItem } from '../live/modes/duelo';
import { ROTACAO_INICIO, proximaTroca, rotacaoDaSemana } from '../../../src/game/rotacao';
import { registrarAcao } from '../core/admin-log';
import { DIAS_SUSPENSAO, MAX_NOTA_DENUNCIA, contarAbertas, denunciaPorId, denunciar, isMotivoDenuncia, isStatusDenuncia, jaDenunciou, julgarDenuncia, listarDenuncias, suspender, suspensoAte } from '../ranked/reports';
import { MIN_PARTIDAS_RANKING_DUPLAS, duplasHistory, duplasPlayer, duplasRank, duplasTop } from '../ranked/duplas-store';
import { amizade } from '../ranked/friends';
import { lerMaestria, maestriaJson } from '../ranked/maestria';
import { avatarOf, buscarPorApelido, ensureEntry, entryOf, groupRows, lastClosedEntry, leagueCounts, divisionCounts, leagueRows, linksOf, primeirosDasLigas, selosDe, subiramDeLiga, topDaSemana, rankedHistory, rankedLog, rankedMatchOf, rankedGeral, rankedPlayer, rankedTop, type RankedHistoryRow } from '../ranked/store';

/**
 * Rotas do ranked (o login com o Discord fica em routes/auth.ts, junto do Google e da senha):
 *   GET    /api/ranked/status          público: o ranked está aberto? (fila e salas configuradas)
 *   GET    /api/ranked/leaderboard?league=N   público: classificação de uma liga na semana
 *   GET    /api/ranked/me              situação do jogador: liga, colocação, grupo da semana, forma e sequências
 *   GET    /api/ranked/mastery         a maestria do jogador em cada mapa (lugares cravados nas partidas da fila)
 *   GET    /api/ranked/history         as últimas partidas do jogador, com o resumo rodada a rodada
 *   GET    /api/ranked/match/:id       uma partida do jogador, rodada a rodada, com os dois palpites (tela de resultados e replay)
 *   GET    /api/ranked/top             público: ranking global por rating (só quem já tem rating visível, de Ouro para cima); sem ninguém lá, `all` traz todas as ligas juntas
 *   GET    /api/ranked/profile/:nick   público: perfil de um jogador no competitivo (com os selos)
 *   GET    /api/ranked/profile/:nick/match/:id   público: uma partida dele, rodada a rodada (replay no perfil)
 *   GET    /api/ranked/search?q=       público: jogadores cujo apelido começa com o texto (para achar um perfil)
 *   GET    /api/ranked/destaques       público: temporada, top da semana, quem subiu de liga e os 1º a chegar
 *   POST   /api/ranked/report          denuncia o adversário de uma partida do jogador (uma vez por partida)
 *   GET    /api/admin/reports          só o dono: a fila de denúncias (?done=1 para as já julgadas)
 *   GET    /api/admin/reports/:id      só o dono: a denúncia e a partida inteira, vista por quem denunciou
 *   POST   /api/admin/reports          só o dono: julga a denúncia e, se quiser, suspende o denunciado
 *   POST   /api/ranked/queue           entra/continua na fila (bater a cada ~2 s)
 *   DELETE /api/ranked/queue           sai da fila
 *   POST   /api/ranked/duplas/queue    fila de duplas (2v2): { partner?: apelido de um amigo } para entrar junto
 *   DELETE /api/ranked/duplas/queue    sai da fila de duplas
 *   GET    /api/ranked/duplas/me       rating, números, posição e últimas partidas do jogador nas duplas
 *   GET    /api/ranked/duplas/top      público: ranking das duplas por rating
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
  /** O apelido é o do dono do site? (a revisão das denúncias é só dele). */
  isOwner?: (nickname: string) => boolean;
  /** Limite de escritas por IP (o mesmo das outras rotas): false quando estoura. */
  writeLimit?: (c: C, route: string, limit: number, windowSec: number) => Promise<boolean>;
  /** Pontos das diárias (Geral) do jogador: hoje, na semana e desde sempre, com a posição em cada ranking. */
  dailyPoints?: (db: D1Database, playerId: string) => Promise<DailyPoints>;
}

export interface DailyPeriodPoints {
  score: number;
  days: number;
  /** Posição no ranking Geral do período; null = sem pontos nele. */
  rank: number | null;
  totalPlayers: number;
}
export interface DailyPoints {
  day: DailyPeriodPoints;
  week: DailyPeriodPoints;
  all: DailyPeriodPoints;
}

/** Busca de jogadores: o mínimo de letras/números para procurar e quantos voltam. */
const BUSCA_MIN = 2;
const BUSCA_MAX = 8;

const discordOn = (env: RankedEnv) => !!env.DISCORD_CLIENT_ID && !!env.DISCORD_CLIENT_SECRET;
const rankedOn = (env: RankedEnv) => !!env.QUEUE && !!env.ROOMS;

/** "12/12 às 18:30", no horário de Brasília. */
const dataBR = (ms: number) => {
  const d = new Date(ms - 3 * 3_600_000);
  const z = (n: number) => String(n).padStart(2, '0');
  return `${z(d.getUTCDate())}/${z(d.getUTCMonth() + 1)} às ${z(d.getUTCHours())}:${z(d.getUTCMinutes())}`;
};

const nomeMapa = (id: string) => dadosMapas.mapas.find((m) => m.id === id)?.nome ?? id;

/**
 * A rotação de mapas do competitivo, para o site: os mapas desta semana (null = todos) e o que
 * muda na próxima virada. `maps` só vem quando a rotação está valendo de verdade no sorteio.
 */
export function rotacaoJson(agora: Date) {
  const week = semanaDe(agora);
  const mapas = rotacaoDoCompetitivo(agora.getTime());
  const troca = proximaTroca(week, idsMapas);
  const nomes = (ids: string[]) => ids.map(nomeMapa);
  return {
    /** A primeira semana com rotação (segunda-feira). */
    since: ROTACAO_INICIO,
    total: idsMapas.length,
    maps: mapas ? nomes(mapas) : null,
    /** Os mapas que ficaram de fora nesta semana. */
    out: mapas ? nomes(idsMapas.filter((id) => !mapas.includes(id))) : [],
    next: troca.mapas
      ? {
          at: fimDaSemana(week),
          maps: nomes(troca.mapas),
          // Sem rotação nesta semana (antes da estreia), não há o que "entra": só o que fica de fora.
          in: rotacaoDaSemana(week, idsMapas) ? nomes(troca.entram) : [],
          out: nomes(troca.saem),
        }
      : null,
  };
}

interface PartidaGravada {
  seat?: number;
  game?: {
    itens?: DueloItem[];
    rodadas?: { palpites?: PalpiteRede[]; tempos?: (number | null)[]; pontos?: number[]; alvo?: number | null; dano?: number; mult?: number }[];
    vida?: number[];
  } | null;
}

function lerPartida(r: RankedHistoryRow): PartidaGravada | null {
  try {
    return r.data ? (JSON.parse(r.data) as PartidaGravada) : null;
  } catch {
    return null;
  }
}

/** O rating só aparece para quem já chegou à liga em que ele fica visível (Ouro). */
const ratingVisivel = (league: number | null) => league !== null && league >= LIGA_RATING_VISIVEL;

/**
 * Uma partida inteira para a tela de resultados e o replay: em cada rodada, o lugar certo, os dois
 * palpites, os pontos, o dano e a vida dos dois depois dela, do lado de um dos dois jogadores.
 */
export function partidaCompleta(r: RankedHistoryRow) {
  const d = lerPartida(r);
  const seat = d?.seat === 1 ? 1 : 0;
  const g = d?.game ?? null;
  const vida = [VIDA_INICIAL, VIDA_INICIAL];
  const rounds = (g?.rodadas ?? []).flatMap((rd, i) => {
    const item = g?.itens?.[i];
    const local = item ? localDoItem(item) : undefined;
    if (!item || !local) return [];
    const me = revelar(local, rd.palpites?.[seat] ?? null);
    const op = revelar(local, rd.palpites?.[1 - seat] ?? null);
    if (rd.alvo === 0 || rd.alvo === 1) vida[rd.alvo] = Math.max(0, vida[rd.alvo] - (rd.dano ?? 0));
    return [
      {
        ...me,
        ...detDoItem(item),
        // Callout não tem foto: a pista foi o nome do lugar.
        foto: item.tipo === 'foto' ? me.foto : undefined,
        kind: item.tipo,
        zoom: item.zoom ?? 1,
        hidden: !!item.oculto,
        timeMs: rd.tempos?.[seat] ?? null,
        opp: { palpite: op.palpite, dist: op.dist, pontos: op.pontos, timeMs: rd.tempos?.[1 - seat] ?? null, ...(op.mapaErrado ? { mapaErrado: op.mapaErrado } : {}) },
        target: rd.alvo === null || rd.alvo === undefined ? null : rd.alvo === seat ? ('me' as const) : ('opp' as const),
        damage: rd.dano ?? 0,
        mult: rd.mult ?? 1,
        life: { me: vida[seat], opp: vida[1 - seat] },
      },
    ];
  });
  return {
    matchId: r.matchId,
    at: r.at,
    opponent: r.opponent,
    opponentAvatar: r.opponentAvatar ?? null,
    outcome: r.outcome,
    points: r.points,
    reason: r.reason,
    startLife: VIDA_INICIAL,
    life: g?.vida?.length === 2 ? { me: g.vida[seat], opp: g.vida[1 - seat] } : null,
    rounds,
  };
}

/** Uma linha do histórico: o resultado e, se a partida foi achada no 1x1, o resumo de cada rodada. */
export function partidaDoHistorico(r: RankedHistoryRow) {
  const d = lerPartida(r);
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
    opponentAvatar: r.opponentAvatar ?? null,
    outcome: r.outcome,
    points: r.points,
    reason: r.reason,
    life: g?.vida?.length === 2 ? { me: g.vida[seat], opp: g.vida[1 - seat] } : null,
    rounds,
  };
}

export function rankedRoutes(app: Hono<{ Bindings: RankedEnv; Variables: { player: PlayerRow | null } }>, deps: RankedDeps) {
  const err = (c: C, status: 400 | 401 | 403 | 404 | 409 | 429 | 503, error: string, extra: object = {}) => c.json({ error, ...extra }, status);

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
    // O Radiante (a última liga) não tem divisões.
    const divisoes = league === LIGAS.length - 1 ? 1 : 3;
    // ?division=N: só a lista daquela divisão (cada divisão tem a sua classificação).
    const rawDiv = c.req.query('division');
    const division = rawDiv === undefined ? undefined : /^\d$/.test(rawDiv) ? Number(rawDiv) : NaN;
    if (division !== undefined && !(division >= 1 && division <= divisoes)) return err(c, 400, 'divisão inválida');
    const [rows, counts, divCounts, primeiros] = await Promise.all([
      leagueRows(c.env.DB, league, week, 100, division),
      leagueCounts(c.env.DB, LIGAS.length),
      divisionCounts(c.env.DB, league, divisoes),
      primeirosDasLigas(c.env.DB),
    ]);
    const primeiro = primeiros.find((p) => p.league === league);
    c.header('Cache-Control', 'public, max-age=30');
    return c.json({
      week,
      endsAt: fimDaSemana(week),
      league,
      total: counts[league],
      counts,
      divCounts,
      division: division ?? null,
      first: primeiro ? { nickname: primeiro.nickname, at: primeiro.at } : null,
      firstBadge: league >= PRIMEIRA_LIGA_COM_SELO,
      rows: rows.map((r, i) => ({ rank: i + 1, nickname: r.nickname, avatar: r.avatar ?? null, division: r.division ?? 1, points: r.points, games: r.games, wins: r.wins })),
    });
  });

  app.get('/api/ranked/me', async (c) => {
    const player = c.get('player');
    if (!player) return err(c, 401, 'token ausente ou inválido');
    const t = deps.now();
    const week = semanaDe(t);
    const [links, cred, rp, log, foto] = await Promise.all([
      linksOf(c.env.DB, player.id),
      credentialsOf(c.env.DB, player.id),
      rankedPlayer(c.env.DB, player.id),
      rankedLog(c.env.DB, player.id),
      avatarOf(c.env.DB, player.id),
    ]);
    const resultados = log.map((r) => r.outcome);
    const serie = ratingVisivel(rp.league) ? serieRating(log.map((r) => r.delta), RATING_INICIAL) : null;
    const link = links.find((l) => l.provider === 'discord');
    const dono = deps.isOwner?.(player.nickname) === true;
    let entry = rp.league === null || dono ? null : await entryOf(c.env.DB, week, player.id);
    // Terminou a colocação nesta semana e ainda está sem grupo (contas de antes de o grupo abrir na hora): entra agora.
    if (!entry && !dono && rp.league !== null && rp.placedAt != null && rp.placedAt >= fimDaSemana(week) - 7 * 86_400_000) entry = await ensureEntry(c.env.DB, week, player.id, rp.league);
    let group: object | null = null;
    if (entry) {
      const ordenado = ordenarGrupo(await groupRows(c.env.DB, entry.groupId));
      const z = zonas(ordenado, entry.league);
      group = {
        league: entry.league,
        // Vagas deste grupo, pelo tamanho dele: quantos sobem ao todo, quantos desses sobem duas divisões e quantos caem.
        slots: { up: vagasSubida(ordenado.length), up2: vagasDupla(ordenado.length), down: vagasQueda(ordenado.length) },
        rows: ordenado.map((r, i) => ({ rank: i + 1, nickname: r.nickname, avatar: r.avatar ?? null, division: r.division ?? 1, points: r.points, games: r.games, wins: r.wins, zone: z[i], me: r.playerId === player.id })),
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
      /** Suspenso do competitivo até este instante (null = livre). */
      suspendedUntil: await suspensoAte(c.env.DB, player.id, t.getTime()),
      discord: { configured: discordOn(c.env), linked: !!link, name: link?.name ?? null },
      // Sem senha nem login externo, a conta vive só na chave deste navegador: o site sugere vincular um login.
      hasLogin: !!cred?.passwordHash || links.length > 0,
      leagues: LIGAS,
      placement: { played: Math.min(rp.games, PARTIDAS_COLOCACAO), total: PARTIDAS_COLOCACAO, done: rp.league !== null },
      league: rp.league,
      /** Divisão dentro da liga: 1, 2 ou 3 (1 = a mais baixa). O Radiante não tem divisões. */
      division: rp.league === null ? null : rp.division,
      avatar: foto.url,
      /** O último avatar pixel montado: o boneco da tela inicial, mesmo com foto. */
      ...(foto.pixel ? { pixel: foto.pixel } : {}),
      /** Rating e a curva das últimas partidas: null até a liga em que ele fica visível (`visibleFrom`). */
      rating: serie ? { value: rp.rating, peak: Math.max(serie.peak, rp.rating), series: serie.series } : null,
      ratingVisibleFrom: LIGA_RATING_VISIVEL,
      record: { games: rp.games, wins: rp.wins, losses: rp.losses, draws: rp.draws },
      /** Últimos resultados, do mais antigo para o mais novo. */
      form: formaRecente(resultados),
      streak: sequencias(resultados),
      week: { from: week, endsAt: fimDaSemana(week), minGamesToPromote: MIN_PARTIDAS_SUBIR },
      rotation: rotacaoJson(t),
      entry: entry ? { points: entry.points, games: entry.games, wins: entry.wins } : null,
      group,
      last: last
        ? { week: last.week, league: last.league, division: last.division, result: last.result, newLeague: last.newLeague, newDivision: last.newDivision ?? 1, position: posPassada || null, size: grupoPassado.length, points: last.points }
        : null,
      /** A partida mais recente (a tela de fim de partida mostra os pontos que ela valeu). */
      lastMatch: ultima ? { at: ultima.at, opponent: ultima.opponent, outcome: ultima.outcome, points: ultima.points } : null,
    });
  });

  /** A maestria do jogador em cada mapa. O perfil público traz a mesma coisa em `mastery`. */
  app.get('/api/ranked/mastery', async (c) => {
    const player = c.get('player');
    if (!player) return err(c, 401, 'token ausente ou inválido');
    c.header('Cache-Control', 'no-store');
    return c.json(maestriaJson(await lerMaestria(c.env.DB, player.id)));
  });

  /** As últimas partidas do jogador, da mais nova para a mais antiga, com o resumo de cada rodada. */
  app.get('/api/ranked/history', async (c) => {
    const player = c.get('player');
    if (!player) return err(c, 401, 'token ausente ou inválido');
    const [rows, rp] = await Promise.all([rankedHistory(c.env.DB, player.id), rankedPlayer(c.env.DB, player.id)]);
    const comRating = ratingVisivel(rp.league);
    c.header('Cache-Control', 'no-store');
    // A variação do rating só aparece para quem já vê o próprio rating.
    return c.json({ matches: rows.map((r) => ({ ...partidaDoHistorico(r), delta: comRating ? r.delta : null })) });
  });

  /** Uma partida do jogador, rodada a rodada (resultados e replay). Quem não jogou nela recebe 404. */
  app.get('/api/ranked/match/:id', async (c) => {
    const player = c.get('player');
    if (!player) return err(c, 401, 'token ausente ou inválido');
    const id = c.req.param('id');
    const r = /^[\w-]{1,80}$/.test(id) ? await rankedMatchOf(c.env.DB, id, player.id) : null;
    if (!r) return err(c, 404, 'partida não encontrada');
    c.header('Cache-Control', 'no-store');
    return c.json({ ...partidaCompleta(r), reported: await jaDenunciou(c.env.DB, id, player.id) });
  });

  // ---------------------------------------------------------------- denúncia e revisão

  /** Denuncia o adversário de uma partida que o jogador jogou. */
  app.post('/api/ranked/report', async (c) => {
    const player = c.get('player');
    if (!player) return err(c, 401, 'token ausente ou inválido');
    if (deps.writeLimit && !(await deps.writeLimit(c, 'ranked-report', 10, 3600))) return err(c, 429, 'muitas denúncias, tente mais tarde');
    const b = ((await c.req.json().catch(() => null)) ?? {}) as { matchId?: unknown; reason?: unknown; note?: unknown };
    if (typeof b.matchId !== 'string' || !/^[\w-]{1,80}$/.test(b.matchId)) return err(c, 404, 'partida não encontrada');
    if (!isMotivoDenuncia(b.reason)) return err(c, 400, 'escolha o motivo da denúncia');
    const nota = typeof b.note === 'string' ? b.note.replace(/\s+/g, ' ').trim().slice(0, MAX_NOTA_DENUNCIA) : '';
    if (b.reason === 'outro' && !nota) return err(c, 400, 'conte em poucas palavras o que aconteceu');
    const r = await denunciar(c.env.DB, b.matchId, player.id, b.reason, nota || null, deps.now().getTime());
    if (r === 'nao-jogou') return err(c, 404, 'partida não encontrada');
    if (r === 'repetida') return err(c, 409, 'você já denunciou esta partida');
    return c.json({ ok: true });
  });

  const dono = (c: C): PlayerRow | Response => {
    const player = c.get('player');
    if (!player) return err(c, 401, 'entre com o seu apelido');
    if (!deps.isOwner?.(player.nickname)) return err(c, 403, 'só o dono do site revê as denúncias');
    return player;
  };
  const denunciaPublica = (d: NonNullable<Awaited<ReturnType<typeof denunciaPorId>>>, agora: number) => ({
    id: d.id,
    matchId: d.matchId,
    reporter: d.reporter,
    reported: d.reported,
    reason: d.reason,
    note: d.note,
    at: d.at,
    status: d.status,
    resolvedAt: d.resolvedAt,
    reportedTotal: d.total,
    reportedUpheld: d.procedentes,
    suspendedUntil: d.suspendedUntil && d.suspendedUntil > agora ? d.suspendedUntil : null,
  });

  app.get('/api/admin/reports', async (c) => {
    const p = dono(c);
    if (p instanceof Response) return p;
    const agora = deps.now().getTime();
    const [rows, open] = await Promise.all([listarDenuncias(c.env.DB, c.req.query('done') !== '1'), contarAbertas(c.env.DB)]);
    c.header('Cache-Control', 'private, no-store');
    return c.json({ open, suspendDays: DIAS_SUSPENSAO, reports: rows.map((d) => denunciaPublica(d, agora)) });
  });

  app.get('/api/admin/reports/:id', async (c) => {
    const p = dono(c);
    if (p instanceof Response) return p;
    const id = Number(c.req.param('id'));
    const d = Number.isInteger(id) && id > 0 ? await denunciaPorId(c.env.DB, id) : null;
    if (!d) return err(c, 404, 'denúncia não encontrada');
    const m = await rankedMatchOf(c.env.DB, d.matchId, d.reporterId);
    c.header('Cache-Control', 'private, no-store');
    return c.json({ report: denunciaPublica(d, deps.now().getTime()), match: m ? partidaCompleta(m) : null });
  });

  /** Julga: `status` procedente/improcedente (ou aberta, para reabrir); `suspendDays` suspende o denunciado (0 tira a suspensão). */
  app.post('/api/admin/reports', async (c) => {
    const p = dono(c);
    if (p instanceof Response) return p;
    const b = ((await c.req.json().catch(() => null)) ?? {}) as { id?: unknown; status?: unknown; suspendDays?: unknown };
    if (typeof b.id !== 'number' || !Number.isInteger(b.id) || !isStatusDenuncia(b.status)) return err(c, 400, 'pedido inválido');
    const dias = b.suspendDays;
    if (dias !== undefined && !(typeof dias === 'number' && (DIAS_SUSPENSAO as readonly number[]).includes(dias))) return err(c, 400, 'dias de suspensão inválidos');
    const d = await denunciaPorId(c.env.DB, b.id);
    if (!d) return err(c, 404, 'denúncia não encontrada');
    const agora = deps.now().getTime();
    await julgarDenuncia(c.env.DB, d.id, b.status, agora);
    if (typeof dias === 'number') {
      await suspender(c.env.DB, d.reportedId, dias > 0 ? agora + dias * 86_400_000 : null, agora);
      // Quem está suspenso sai da fila na hora.
      if (dias > 0 && c.env.QUEUE) await queueCall(c, 'leave', { playerId: d.reportedId }).catch(() => null);
    }
    const pena = typeof dias !== 'number' ? '' : dias > 0 ? `, suspensão de ${dias} dia${dias === 1 ? '' : 's'}` : ', suspensão retirada';
    await registrarAcao(c.env.DB, { adminId: p.id, action: 'report-judge', targetId: d.reportedId, targetNick: d.reported, detail: `denúncia do competitivo: ${b.status}${pena}`, now: agora });
    const depois = await denunciaPorId(c.env.DB, d.id);
    return c.json({ ok: true, report: depois ? denunciaPublica(depois, agora) : null });
  });

  /** Público: os melhores por rating, entre quem já tem o rating visível (de Ouro para cima). */
  app.get('/api/ranked/top', async (c) => {
    const rows = await rankedTop(c.env.DB, LIGA_RATING_VISIVEL);
    // Ninguém com rating visível ainda: todos os que têm liga, juntos, pela liga e pelos pontos da semana.
    const geral = rows.length ? null : await rankedGeral(c.env.DB, semanaDe(deps.now()));
    c.header('Cache-Control', 'public, max-age=60');
    return c.json({
      visibleFrom: LIGA_RATING_VISIVEL,
      rows: rows.map((r, i) => ({ rank: i + 1, nickname: r.nickname, avatar: r.avatar ?? null, league: r.league, division: r.division, rating: r.rating, games: r.games, wins: r.wins })),
      ...(geral
        ? { all: geral.map((r, i) => ({ rank: i + 1, nickname: r.nickname, avatar: r.avatar ?? null, league: r.league, division: r.division, points: r.points, games: r.games, wins: r.wins })) }
        : {}),
    });
  });

  /**
   * Público: procura jogadores pelo começo do apelido (sem caixa, acento ou pontuação), para abrir o perfil.
   * Com menos de 2 letras ou números não procura nada.
   */
  app.get('/api/ranked/search', async (c) => {
    const key = nicknameKey((c.req.query('q') ?? '').slice(0, 64));
    const rows = key.length >= BUSCA_MIN ? await buscarPorApelido(c.env.DB, key, BUSCA_MAX) : [];
    c.header('Cache-Control', 'public, max-age=60');
    return c.json({
      players: rows.map((r) => {
        // O dono do site aparece como no perfil dele (a vitrine de Radiante).
        const vitrine = deps.isOwner?.(r.nickname) === true;
        const league = vitrine ? LIGA_MAX : r.league;
        return { nickname: r.nickname, avatar: r.avatar ?? null, league, division: league === null ? null : vitrine ? 1 : r.division };
      }),
    });
  });

  /** Público: o perfil de um jogador no competitivo (liga, números e as últimas partidas). */
  app.get('/api/ranked/profile/:nick', async (c) => {
    const key = nicknameKey(c.req.param('nick').slice(0, 64));
    const p = key
      ? await c.env.DB.prepare('SELECT id, nickname, avatar_pixel AS pixel FROM players WHERE nickname_key = ?').bind(key).first<{ id: string; nickname: string; pixel: string | null }>()
      : null;
    if (!p) return err(c, 404, 'jogador não encontrado');
    const [rp, log, foto, partidas, selos, maestria] = await Promise.all([
      rankedPlayer(c.env.DB, p.id),
      rankedLog(c.env.DB, p.id),
      avatarOf(c.env.DB, p.id),
      rankedHistory(c.env.DB, p.id, 10),
      selosDe(c.env.DB, p.id),
      lerMaestria(c.env.DB, p.id),
    ]);
    const diarias = deps.dailyPoints ? await deps.dailyPoints(c.env.DB, p.id) : undefined;
    const resultados = log.map((r) => r.outcome);
    const serie = ratingVisivel(rp.league) ? serieRating(log.map((r) => r.delta), RATING_INICIAL) : null;
    // Vitrine do dono do site: o perfil dele aparece como Radiante e com todos os selos, só aqui.
    // Nada muda no banco: ele não entra no ranking nem nos grupos, e os selos de "1º a chegar" continuam livres.
    const vitrine = deps.isOwner?.(p.nickname) === true;
    const liga = vitrine ? LIGA_MAX : rp.league;
    const selosMostrados = vitrine ? { ...selos, fundador: true, primeiros: Array.from({ length: LIGA_MAX - PRIMEIRA_LIGA_COM_SELO + 1 }, (_, i) => PRIMEIRA_LIGA_COM_SELO + i) } : selos;
    c.header('Cache-Control', 'public, max-age=60');
    return c.json({
      nickname: p.nickname,
      avatar: foto.url,
      league: liga,
      division: liga === null ? null : vitrine ? 1 : rp.division,
      placement: { played: Math.min(rp.games, PARTIDAS_COLOCACAO), total: PARTIDAS_COLOCACAO, done: liga !== null },
      rating: serie ? { value: rp.rating, peak: Math.max(serie.peak, rp.rating), series: serie.series } : null,
      record: { games: rp.games, wins: rp.wins, losses: rp.losses, draws: rp.draws },
      form: formaRecente(resultados),
      streak: sequencias(resultados),
      // `rounds` e `life` saem do resultado do 1x1: com rodadas, a partida pode ser revista por qualquer um (replay público).
      matches: partidas.map((m) => {
        const h = partidaDoHistorico(m);
        return { matchId: m.matchId, at: m.at, opponent: m.opponent, opponentAvatar: m.opponentAvatar ?? null, outcome: m.outcome, rounds: h.rounds.length, life: h.life };
      }),
      badges: selosMostrados,
      mastery: maestriaJson(maestria),
      ...(diarias ? { daily: diarias } : {}),
      // O último avatar pixel montado (o boneco inteiro no topo do perfil), mesmo se ele agora usa uma foto.
      ...(p.pixel ? { pixel: p.pixel } : {}),
    });
  });

  /**
   * Público: uma partida do jogador do perfil, rodada a rodada, vista do lado dele (o replay no perfil).
   * Não leva o rating nem a variação dele, que só aparecem para quem já os vê.
   */
  app.get('/api/ranked/profile/:nick/match/:id', async (c) => {
    const key = nicknameKey(c.req.param('nick').slice(0, 64));
    const id = c.req.param('id');
    const p = key && /^[\w-]{1,80}$/.test(id) ? await c.env.DB.prepare('SELECT id, nickname FROM players WHERE nickname_key = ?').bind(key).first<{ id: string; nickname: string }>() : null;
    const r = p ? await rankedMatchOf(c.env.DB, id, p.id) : null;
    if (!p || !r) return err(c, 404, 'partida não encontrada');
    const foto = await avatarOf(c.env.DB, p.id);
    // A partida acabada não muda mais.
    c.header('Cache-Control', 'public, max-age=300');
    return c.json({ ...partidaCompleta(r), player: p.nickname, playerAvatar: foto.url });
  });

  app.get('/api/ranked/destaques', async (c) => {
    const agora = deps.now();
    const [top, subiram, primeiros] = await Promise.all([topDaSemana(c.env.DB, semanaDe(agora), 3), subiramDeLiga(c.env.DB, 6), primeirosDasLigas(c.env.DB)]);
    c.header('Cache-Control', 'public, max-age=60');
    return c.json({
      season: { number: TEMPORADA_ATUAL, endsAt: FIM_TEMPORADA, ended: agora.getTime() >= FIM_TEMPORADA },
      founderUntil: FUNDADOR_ATE,
      top,
      promoted: subiram,
      firsts: primeiros,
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
    if (!player) return err(c, 401, 'crie um apelido antes de jogar o competitivo');
    if (!c.env.QUEUE || !c.env.ROOMS) return err(c, 503, 'o competitivo está indisponível agora');
    const preso = await suspensoAte(c.env.DB, player.id, deps.now().getTime());
    if (preso) return err(c, 403, `você está suspenso do competitivo até ${dataBR(preso)}`, { suspendedUntil: preso });
    const rp = await rankedPlayer(c.env.DB, player.id);
    const corpo = (await c.req.json().catch(() => null)) as { oculto?: unknown } | null;
    const r = await queueCall(c, 'beat', { player: { playerId: player.id, nickname: player.nickname, rating: rp.rating, lastOpponent: rp.lastOpponent, ...(corpo?.oculto === true ? { oculto: true } : {}) } });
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

  // ---------------------------------------------------------------- duplas (2v2): fila e ranking próprios

  app.post('/api/ranked/duplas/queue', async (c) => {
    const player = c.get('player');
    if (!player) return err(c, 401, 'crie um apelido antes de jogar o competitivo');
    if (!c.env.QUEUE || !c.env.ROOMS) return err(c, 503, 'o competitivo está indisponível agora');
    const preso = await suspensoAte(c.env.DB, player.id, deps.now().getTime());
    if (preso) return err(c, 403, `você está suspenso do competitivo até ${dataBR(preso)}`, { suspendedUntil: preso });
    const b = ((await c.req.json().catch(() => null)) ?? {}) as { partner?: unknown };
    let partner: string | null = null;
    if (typeof b.partner === 'string' && b.partner.trim()) {
      const key = nicknameKey(b.partner.slice(0, 64));
      const outro = key ? await c.env.DB.prepare('SELECT id FROM players WHERE nickname_key = ?').bind(key).first<{ id: string }>() : null;
      // Só entre amigos aceitos: ninguém puxa um desconhecido para a própria dupla.
      if (!outro || outro.id === player.id || (await amizade(c.env.DB, player.id, outro.id))?.status !== 'accepted') return err(c, 404, 'para entrar em dupla, vocês precisam ser amigos');
      partner = outro.id;
    }
    const dp = await duplasPlayer(c.env.DB, player.id);
    const r = await queueCall(c, 'beat-duplas', { duo: { playerId: player.id, nickname: player.nickname, rating: dp.rating, partner } });
    c.header('Cache-Control', 'no-store');
    return c.json(r.data, r.status === 200 ? 200 : 503);
  });

  app.delete('/api/ranked/duplas/queue', async (c) => {
    const player = c.get('player');
    if (!player) return err(c, 401, 'token ausente ou inválido');
    if (c.env.QUEUE) await queueCall(c, 'leave-duplas', { playerId: player.id });
    return c.json({ ok: true });
  });

  app.get('/api/ranked/duplas/me', async (c) => {
    const player = c.get('player');
    if (!player) return err(c, 401, 'token ausente ou inválido');
    const dp = await duplasPlayer(c.env.DB, player.id);
    const [rank, matches, preso] = await Promise.all([duplasRank(c.env.DB, dp), duplasHistory(c.env.DB, player.id), suspensoAte(c.env.DB, player.id, deps.now().getTime())]);
    c.header('Cache-Control', 'no-store');
    return c.json({
      open: rankedOn(c.env),
      suspendedUntil: preso,
      rating: dp.rating,
      record: { games: dp.games, wins: dp.wins, losses: dp.losses, draws: dp.draws },
      /** Posição no ranking das duplas; null até jogar `minGames` partidas. */
      rank,
      minGames: MIN_PARTIDAS_RANKING_DUPLAS,
      matches,
    });
  });

  app.get('/api/ranked/duplas/top', async (c) => {
    const rows = await duplasTop(c.env.DB);
    c.header('Cache-Control', 'public, max-age=60');
    return c.json({ minGames: MIN_PARTIDAS_RANKING_DUPLAS, rows: rows.map((r, i) => ({ rank: i + 1, nickname: r.nickname, avatar: r.avatar ?? null, rating: r.rating, games: r.games, wins: r.wins })) });
  });
}
