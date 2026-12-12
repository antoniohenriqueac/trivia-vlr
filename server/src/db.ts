import { DONO_KEY } from './core/nickname';
import { addDays, LAUNCH_DATE } from '../../src/game/daily';
import type { D1Database } from '@cloudflare/workers-types';
import { serverPromptById } from './catalog';
import { isClosed, todayBRT } from './core/dates';
import type { GameMode } from './core/modes';
import type { Standing } from './core/ranking';
import type { DuelStanding } from './core/duels';
import type { PromptWithCategory } from '../../src/data/catalog';
import { learnedPrompt, normalizeTrivia, triviaRawScore, type DayAnswerStats, type PromptTally, type StoredAnswer } from './core/trivia';

/** Consultas ao D1. Tudo parametrizado (nada de SQL montado com texto do usuário). */

export interface PlayerRow {
  id: string;
  nickname: string;
  /** Banida do site até este instante (null = não banida). */
  bannedUntil?: number | null;
}

export async function playerByTokenHash(db: D1Database, hash: string): Promise<PlayerRow | null> {
  // A chave original fica em `players`; as extras (login por senha/Google/Discord, conta juntada), em `player_tokens`.
  return db
    .prepare(
      `SELECT id, nickname, banned_until AS bannedUntil FROM players WHERE token_hash = ?1
       UNION ALL
       SELECT p.id, p.nickname, p.banned_until AS bannedUntil FROM player_tokens t JOIN players p ON p.id = t.player_id WHERE t.token_hash = ?1
       LIMIT 1`,
    )
    .bind(hash)
    .first<PlayerRow>();
}

export async function nicknameTaken(db: D1Database, key: string): Promise<boolean> {
  return (await db.prepare('SELECT 1 AS x FROM players WHERE nickname_key = ?').bind(key).first()) !== null;
}

export interface NewPlayer {
  id: string;
  nickname: string;
  key: string;
  tokenHash: string;
  now: number;
  /** Opcionais: conta com senha (e e-mail para entrar). */
  email?: string | null;
  passwordHash?: string | null;
}

export const insertPlayerStmt = (db: D1Database, p: NewPlayer) =>
  db
    .prepare('INSERT INTO players (id, nickname, nickname_key, token_hash, created_at, email, password_hash) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(p.id, p.nickname, p.key, p.tokenHash, p.now, p.email ?? null, p.passwordHash ?? null);

export async function insertPlayer(db: D1Database, p: NewPlayer) {
  await insertPlayerStmt(db, p).run();
}

// ------------------------------------------------------------------ senha e e-mail

export interface Credentials {
  id: string;
  nickname: string;
  email: string | null;
  passwordHash: string | null;
}

const CRED_COLS = 'id, nickname, email, password_hash AS passwordHash';

/** Quem entra com esse usuário: o apelido atual (pela chave normalizada) ou o e-mail. */
export async function credentialsByLogin(db: D1Database, login: { key?: string; email?: string }): Promise<Credentials | null> {
  if (login.email) return db.prepare(`SELECT ${CRED_COLS} FROM players WHERE email = ?`).bind(login.email).first<Credentials>();
  if (login.key) return db.prepare(`SELECT ${CRED_COLS} FROM players WHERE nickname_key = ?`).bind(login.key).first<Credentials>();
  return null;
}

export async function credentialsOf(db: D1Database, playerId: string): Promise<Credentials | null> {
  return db.prepare(`SELECT ${CRED_COLS} FROM players WHERE id = ?`).bind(playerId).first<Credentials>();
}

export async function emailOwner(db: D1Database, email: string): Promise<string | null> {
  return (await db.prepare('SELECT id FROM players WHERE email = ?').bind(email).first<{ id: string }>())?.id ?? null;
}

/** Troca o e-mail (null = tira). Pode lançar UNIQUE se outra conta pegou o mesmo e-mail. */
export async function setEmail(db: D1Database, playerId: string, email: string | null) {
  await db.prepare('UPDATE players SET email = ? WHERE id = ?').bind(email, playerId).run();
}

/**
 * Grava a senha. Com `onlyToken`, a conta passa a abrir SÓ com essa chave nova (as dos outros
 * aparelhos, inclusive a original, deixam de valer): é o que acontece ao trocar uma senha existente.
 */
export async function setPassword(db: D1Database, playerId: string, passwordHash: string, onlyToken?: { tokenHash: string }) {
  const stmts = [db.prepare('UPDATE players SET password_hash = ? WHERE id = ?').bind(passwordHash, playerId)];
  if (onlyToken) {
    stmts.push(
      db.prepare('DELETE FROM player_tokens WHERE player_id = ?').bind(playerId),
      db.prepare('UPDATE players SET token_hash = ? WHERE id = ?').bind(onlyToken.tokenHash, playerId),
    );
  }
  await db.batch(stmts);
}

export interface ResultRow {
  mode: GameMode;
  date: string;
  score: number;
  raw_score: number | null;
  won: number | null;
  attempts: number | null;
  data: string;
  final: number;
}

export async function getResult(db: D1Database, playerId: string, mode: GameMode, date: string): Promise<ResultRow | null> {
  return db
    .prepare('SELECT mode, date, score, raw_score, won, attempts, data, final FROM results WHERE player_id = ? AND mode = ? AND date = ?')
    .bind(playerId, mode, date)
    .first<ResultRow>();
}

export async function getResultsOfDay(db: D1Database, playerId: string, date: string): Promise<ResultRow[]> {
  const r = await db
    .prepare("SELECT mode, date, score, raw_score, won, attempts, data, final FROM results WHERE player_id = ? AND date = ? AND mode <> 'mapas_semanal'")
    .bind(playerId, date)
    .all<ResultRow>();
  return r.results;
}

export interface NewResult {
  playerId: string;
  mode: GameMode;
  date: string;
  score: number;
  rawScore: number | null;
  won: boolean | null;
  attempts: number | null;
  data: unknown;
  final: boolean;
  now: number;
}

/** Detecta violação de UNIQUE vinda do D1/SQLite (corrida de dois envios simultâneos). */
export const isUniqueViolation = (e: unknown) => /UNIQUE constraint failed/i.test(String((e as Error)?.message ?? e));

export async function insertResult(db: D1Database, r: NewResult, triviaAnswers: StoredAnswer[] = []) {
  const stmts = [
    db
      .prepare(
        `INSERT INTO results (player_id, mode, date, score, raw_score, won, attempts, data, final, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        r.playerId,
        r.mode,
        r.date,
        r.score,
        r.rawScore,
        r.won === null ? null : r.won ? 1 : 0,
        r.attempts,
        JSON.stringify(r.data),
        r.final ? 1 : 0,
        r.now,
      ),
    ...triviaAnswers.map((a) =>
      db
        .prepare('INSERT INTO trivia_answers (player_id, date, prompt_id, answer_id, used_hint) VALUES (?, ?, ?, ?, ?)')
        .bind(r.playerId, r.date, a.promptId, a.answerId, a.usedHint ? 1 : 0),
    ),
  ];
  // batch = transação: ou entra tudo, ou nada.
  await db.batch(stmts);
}

// ------------------------------------------------------------------ Trivia: raridade aprendida

/** Respostas acumuladas (todos os modos) das perguntas pedidas. */
export async function promptTallies(db: D1Database, ids: string[]): Promise<Map<string, PromptTally>> {
  const out = new Map<string, PromptTally>();
  const uniq = [...new Set(ids)];
  if (!uniq.length) return out;
  const rows = await db
    .prepare(`SELECT prompt_id, answer_id, n FROM trivia_tally WHERE prompt_id IN (${uniq.map(() => '?').join(',')})`)
    .bind(...uniq)
    .all<{ prompt_id: string; answer_id: string; n: number }>();
  for (const r of rows.results) {
    const t = out.get(r.prompt_id) ?? { plays: 0, counts: {} };
    if (r.answer_id === '') t.plays = r.n;
    else t.counts[r.answer_id] = r.n;
    out.set(r.prompt_id, t);
  }
  return out;
}

/** As perguntas pedidas com a raridade aprendida (as outras ficam como no catálogo). */
export async function learnedById(db: D1Database, ids: string[]): Promise<Map<string, PromptWithCategory>> {
  const tallies = await promptTallies(db, ids);
  const map = new Map(serverPromptById);
  for (const id of new Set(ids)) {
    const p = serverPromptById.get(id);
    if (p) map.set(id, learnedPrompt(p, tallies.get(id)));
  }
  return map;
}

/**
 * Conta uma jogada: `answerId` = resposta dada, null = errou/desistiu (só o total).
 * `who` = "p:<id do jogador>" ou "ip:<hash>"; cada um conta uma vez por pergunta.
 */
export async function recordTally(db: D1Database, promptId: string, answerId: string | null, who: string): Promise<boolean> {
  const seen = await db.prepare('SELECT 1 AS x FROM trivia_tally_seen WHERE prompt_id = ? AND who = ?').bind(promptId, who).first();
  if (seen) return false;
  const up = 'INSERT INTO trivia_tally (prompt_id, answer_id, n) VALUES (?, ?, 1) ON CONFLICT (prompt_id, answer_id) DO UPDATE SET n = n + 1';
  await db.batch([
    db.prepare('INSERT OR IGNORE INTO trivia_tally_seen (prompt_id, who) VALUES (?, ?)').bind(promptId, who),
    db.prepare(up).bind(promptId, ''),
    ...(answerId ? [db.prepare(up).bind(promptId, answerId)] : []),
  ]);
  return true;
}

// ------------------------------------------------------------------ Trivia: raridade real

export async function triviaDayStats(db: D1Database, date: string): Promise<DayAnswerStats> {
  const [n, rows] = await Promise.all([
    db.prepare("SELECT COUNT(*) AS n FROM results WHERE mode = 'trivia_daily' AND date = ?").bind(date).first<{ n: number }>(),
    db
      .prepare(
        `SELECT prompt_id, answer_id, COUNT(*) AS c FROM trivia_answers
         WHERE date = ? AND answer_id IS NOT NULL GROUP BY prompt_id, answer_id`,
      )
      .bind(date)
      .all<{ prompt_id: string; answer_id: string; c: number }>(),
  ]);
  const counts: DayAnswerStats['counts'] = {};
  for (const r of rows.results) (counts[r.prompt_id] ??= {})[r.answer_id] = r.c;
  return { submissions: n?.n ?? 0, counts };
}

async function triviaAnswersOfDay(db: D1Database, date: string): Promise<Map<string, StoredAnswer[]>> {
  const rows = await db
    .prepare('SELECT player_id, prompt_id, answer_id, used_hint FROM trivia_answers WHERE date = ?')
    .bind(date)
    .all<{ player_id: string; prompt_id: string; answer_id: string | null; used_hint: number }>();
  const by = new Map<string, StoredAnswer[]>();
  for (const r of rows.results) {
    const list = by.get(r.player_id) ?? [];
    list.push({ promptId: r.prompt_id, answerId: r.answer_id, usedHint: r.used_hint === 1 });
    by.set(r.player_id, list);
  }
  return by;
}

/** Pontuação de todo mundo num dia de Trivia, recalculada com a raridade real do momento. */
export async function liveTriviaScores(db: D1Database, date: string) {
  const [stats, answers] = await Promise.all([triviaDayStats(db, date), triviaAnswersOfDay(db, date)]);
  // Com poucos envios no dia, a raridade de reserva é a aprendida (todos os modos), não o chute do JSON.
  const byId = await learnedById(db, [...answers.values()].flat().map((a) => a.promptId));
  const scores = new Map<string, { raw: number; score: number }>();
  for (const [playerId, list] of answers) {
    const raw = triviaRawScore(list, stats, byId);
    scores.set(playerId, { raw, score: normalizeTrivia(raw) });
  }
  return { stats, scores };
}

/**
 * Fecha um dia da Trivia: grava a pontuação final (raridade congelada) em `results`
 * e marca o dia em `closed_days`. Idempotente.
 */
export async function closeTriviaDay(db: D1Database, date: string, now: number) {
  const { stats, scores } = await liveTriviaScores(db, date);
  const updates = [...scores].map(([playerId, s]) =>
    db
      .prepare("UPDATE results SET score = ?, raw_score = ?, final = 1 WHERE player_id = ? AND mode = 'trivia_daily' AND date = ?")
      .bind(s.score, s.raw, playerId, date),
  );
  for (let i = 0; i < updates.length; i += 50) await db.batch(updates.slice(i, i + 50));
  await db
    .prepare('INSERT OR IGNORE INTO closed_days (mode, date, submissions, closed_at) VALUES (?, ?, ?, ?)')
    .bind('trivia_daily', date, stats.submissions, now)
    .run();
  return scores;
}

/** Fecha todos os dias da Trivia que já passaram do prazo e ainda estão abertos (cron + leitura). */
export async function closePendingDays(db: D1Database, now: Date) {
  const rows = await db
    .prepare("SELECT DISTINCT date FROM results WHERE mode = 'trivia_daily' AND final = 0")
    .all<{ date: string }>();
  const closed: string[] = [];
  for (const { date } of rows.results) {
    if (isClosed(date, now)) {
      await closeTriviaDay(db, date, now.getTime());
      closed.push(date);
    }
  }
  return closed;
}

// ------------------------------------------------------------------ Ranking

/** Para testes e para quando os resultados mudam de dono (contas juntadas): refaz os totais do zero na próxima leitura. */
export const ZERAR_TOTAIS = ['DELETE FROM board_totals', 'DELETE FROM duel_totals', 'DELETE FROM totals_ate'];

/**
 * Soma nos totais (board_totals, duel_totals) os dias que já fecharam e ainda não entraram, e
 * devolve até que dia (inclusive) eles valem. null = sem as tabelas (migração pendente) ou D1
 * falhando: quem chamou lê o histórico, como antes.
 *
 * A soma é feita no banco, num lote só, e cada comando confere que `ate` ainda é o que foi lido:
 * duas instâncias fechando o mesmo dia ao mesmo tempo não somam em dobro.
 */
export async function fecharTotais(db: D1Database, now: Date): Promise<string | null> {
  try {
    const hoje = todayBRT(now);
    const ontem = addDays(hoje, -1);
    // O último dia que não aceita mais envios (ontem ainda aceita nas primeiras horas da madrugada).
    const alvo = isClosed(ontem, now) ? ontem : addDays(hoje, -2);
    const inicio = addDays(LAUNCH_DATE, -1);
    let ate = (await db.prepare("SELECT ate FROM totals_ate WHERE k = 'totais'").first<{ ate: string }>())?.ate ?? null;
    if (ate === null) {
      await db.prepare("INSERT OR IGNORE INTO totals_ate (k, ate) VALUES ('totais', ?)").bind(inicio).run();
      ate = inicio;
    }
    if (ate >= alvo) return ate;
    const de = addDays(ate, 1);
    // A pontuação da Trivia só é final depois que o dia fecha: fecha os que faltam antes de somar.
    const abertos = await db
      .prepare("SELECT DISTINCT date FROM results WHERE mode = 'trivia_daily' AND final = 0 AND date BETWEEN ? AND ?")
      .bind(de, alvo)
      .all<{ date: string }>();
    for (const { date } of abertos.results) await closeTriviaDay(db, date, now.getTime());

    const naVez = "(SELECT ate FROM totals_ate WHERE k = 'totais') = ?3";
    await db.batch([
      db
        .prepare(
          `INSERT INTO board_totals (mode, player_id, score, days)
           SELECT mode, player_id, SUM(score), COUNT(*) FROM results WHERE date BETWEEN ?1 AND ?2 AND ${naVez} GROUP BY mode, player_id
           ON CONFLICT (mode, player_id) DO UPDATE SET score = score + excluded.score, days = days + excluded.days`,
        )
        .bind(de, alvo, ate),
      db
        .prepare(
          `INSERT INTO board_totals (mode, player_id, score, days)
           SELECT 'all', player_id, SUM(score), COUNT(DISTINCT date) FROM results
           WHERE date BETWEEN ?1 AND ?2 AND mode <> 'mapas_semanal' AND ${naVez} GROUP BY player_id
           ON CONFLICT (mode, player_id) DO UPDATE SET score = score + excluded.score, days = days + excluded.days`,
        )
        .bind(de, alvo, ate),
      db
        .prepare(
          `INSERT INTO duel_totals (mode, player_id, wins, losses, draws, played)
           SELECT mode, player_id, SUM(outcome = 'win'), SUM(outcome = 'loss'), SUM(outcome = 'draw'), COUNT(*) FROM live_results
           WHERE date BETWEEN ?1 AND ?2 AND ${naVez} GROUP BY mode, player_id
           ON CONFLICT (mode, player_id) DO UPDATE SET wins = wins + excluded.wins, losses = losses + excluded.losses,
             draws = draws + excluded.draws, played = played + excluded.played`,
        )
        .bind(de, alvo, ate),
      db.prepare("UPDATE totals_ate SET ate = ?1 WHERE k = 'totais' AND ate = ?2").bind(alvo, ate),
    ]);
    // Relê: se outra instância fechou junto (ou as contas foram juntadas no meio), vale o que ficou gravado.
    return (await db.prepare("SELECT ate FROM totals_ate WHERE k = 'totais'").first<{ ate: string }>())?.ate ?? null;
  } catch {
    return null;
  }
}

/**
 * Soma por jogador no intervalo. `mode = 'all'` soma os pontos normalizados
 * (0–1000 por jogo por dia) de todos os modos. Dias da Trivia ainda abertos usam
 * a pontuação ao vivo (raridade real do momento).
 *
 * "Desde sempre" (do lançamento até hoje) não relê o histórico: usa os totais dos dias fechados
 * e soma só os dias em aberto.
 */
export async function standings(db: D1Database, mode: GameMode | 'all', from: string, to: string, now: Date): Promise<Standing[]> {
  if (from !== LAUNCH_DATE) return standingsDoHistorico(db, mode, from, to, now);
  const ate = await fecharTotais(db, now);
  if (ate === null || ate > to) return standingsDoHistorico(db, mode, from, to, now);
  const fechados = await db
    .prepare(
      `SELECT t.player_id AS playerId, p.nickname, t.score, t.days FROM board_totals t JOIN players p ON p.id = t.player_id
       WHERE t.mode = ? AND p.banned_until IS NULL AND p.nickname_key <> '${DONO_KEY}'`,
    )
    .bind(mode)
    .all<Standing>();
  const acc = new Map<string, Standing>(fechados.results.map((r) => [r.playerId, { ...r, score: Number(r.score), days: Number(r.days) }]));
  const de = addDays(ate, 1);
  if (de <= to) {
    for (const r of await standingsDoHistorico(db, mode, de, to, now)) {
      const a = acc.get(r.playerId);
      if (a) (a.score += r.score), (a.days += r.days);
      else acc.set(r.playerId, r);
    }
  }
  return [...acc.values()];
}

async function standingsDoHistorico(db: D1Database, mode: GameMode | 'all', from: string, to: string, now: Date): Promise<Standing[]> {
  // O desafio semanal de mapas tem ranking próprio: fica fora do Geral.
  const modeSql = mode === 'all' ? " AND r.mode <> 'mapas_semanal'" : ' AND r.mode = ?';
  const binds: unknown[] = mode === 'all' ? [from, to] : [from, to, mode];
  const rows = await db
    .prepare(
      `SELECT r.player_id, p.nickname, p.nickname_key AS nkey, r.mode, r.date, r.score, r.final
       FROM results r JOIN players p ON p.id = r.player_id
       WHERE p.banned_until IS NULL AND r.date BETWEEN ? AND ?${modeSql}`,
    )
    .bind(...binds)
    .all<{ player_id: string; nickname: string; nkey: string; mode: GameMode; date: string; score: number; final: number }>();

  const openTriviaDates = [...new Set(rows.results.filter((r) => r.mode === 'trivia_daily' && !r.final).map((r) => r.date))];
  const live = new Map<string, Map<string, { score: number }>>();
  for (const date of openTriviaDates) {
    live.set(date, isClosed(date, now) ? await closeTriviaDay(db, date, now.getTime()) : (await liveTriviaScores(db, date)).scores);
  }

  const acc = new Map<string, { nickname: string; score: number; dates: Set<string> }>();
  for (const r of rows.results) {
    // O dono do site joga, mas não aparece nos rankings.
    if (r.nkey === DONO_KEY) continue;
    const score = r.mode === 'trivia_daily' && !r.final ? live.get(r.date)?.get(r.player_id)?.score ?? r.score : r.score;
    const a = acc.get(r.player_id) ?? { nickname: r.nickname, score: 0, dates: new Set<string>() };
    a.score += score;
    a.dates.add(r.date);
    acc.set(r.player_id, a);
  }
  return [...acc].map(([playerId, a]) => ({ playerId, nickname: a.nickname, score: a.score, days: a.dates.size }));
}

// ------------------------------------------------------------------ Rate limit

/**
 * Janela fixa no D1 (rotas que escrevem e rotas que revelam gabarito). Devolve true se
 * ainda está dentro do limite. `cost` = quanto esta chamada consome (ex.: nº de perguntas reveladas).
 */
export async function hitRateLimit(db: D1Database, key: string, limit: number, windowSec: number, nowMs: number, cost = 1): Promise<boolean> {
  const win = Math.floor(nowMs / 1000 / windowSec);
  const row = await db
    .prepare(
      `INSERT INTO rate_limits (key, count, expires_at) VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET count = count + excluded.count RETURNING count`,
    )
    .bind(`${key}:${win}`, cost, (win + 1) * windowSec * 1000)
    .first<{ count: number }>();
  return (row?.count ?? cost) <= limit;
}

export async function purgeRateLimits(db: D1Database, nowMs: number) {
  await db.prepare('DELETE FROM rate_limits WHERE expires_at < ?').bind(nowMs).run();
}

// ------------------------------------------------------------------ 1x1 ao vivo

export interface LiveResultRow {
  matchId: string;
  playerId: string;
  opponentId: string;
  mode: string;
  date: string;
  outcome: 'win' | 'loss' | 'draw';
  reason: string;
  status: string;
  score: number;
  attempts: number;
  timeMs: number;
  data: unknown;
  now: number;
}

/** Grava as duas linhas de uma partida 1x1 (idempotente: reenvio da mesma partida é ignorado). */
export async function insertLiveResults(db: D1Database, rows: LiveResultRow[]) {
  await db.batch(
    rows.map((r) =>
      db
        .prepare(
          `INSERT OR IGNORE INTO live_results
             (match_id, player_id, opponent_id, mode, date, outcome, reason, status, score, attempts, time_ms, data, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(r.matchId, r.playerId, r.opponentId, r.mode, r.date, r.outcome, r.reason, r.status, r.score, r.attempts, r.timeMs, JSON.stringify(r.data), r.now),
    ),
  );
}

/**
 * Vitórias/derrotas/empates por jogador no intervalo (`modes` vazio = todos os modos do 1x1).
 * Com `now`, "desde sempre" usa os totais dos dias fechados e soma só os dias em aberto.
 */
export async function duelStandings(db: D1Database, modes: string[], from: string, to: string, now?: Date): Promise<DuelStanding[]> {
  const ate = now && from === LAUNCH_DATE ? await fecharTotais(db, now) : null;
  if (ate === null || ate > to) return duelsDoHistorico(db, modes, from, to);
  const modeSql = modes.length ? `t.mode IN (${modes.map(() => '?').join(', ')})` : "t.mode LIKE '1x1_%'";
  const fechados = await db
    .prepare(
      `SELECT t.player_id AS playerId, p.nickname AS nickname, SUM(t.wins) AS wins, SUM(t.losses) AS losses, SUM(t.draws) AS draws, SUM(t.played) AS played
       FROM duel_totals t JOIN players p ON p.id = t.player_id
       WHERE ${modeSql} AND p.nickname_key <> '${DONO_KEY}'
       GROUP BY t.player_id, p.nickname`,
    )
    .bind(...modes)
    .all<DuelStanding>();
  const acc = new Map<string, DuelStanding>(
    fechados.results.map((r) => [r.playerId, { ...r, wins: Number(r.wins), losses: Number(r.losses), draws: Number(r.draws), played: Number(r.played) }]),
  );
  const de = addDays(ate, 1);
  if (de <= to) {
    for (const r of await duelsDoHistorico(db, modes, de, to)) {
      const a = acc.get(r.playerId);
      if (a) (a.wins += r.wins), (a.losses += r.losses), (a.draws += r.draws), (a.played += r.played);
      else acc.set(r.playerId, r);
    }
  }
  return [...acc.values()];
}

async function duelsDoHistorico(db: D1Database, modes: string[], from: string, to: string): Promise<DuelStanding[]> {
  // Sem modo escolhido = todos os jogos do 1x1; as partidas do ranked têm ranking próprio (ligas).
  const modeSql = modes.length ? ` AND l.mode IN (${modes.map(() => '?').join(', ')})` : " AND l.mode LIKE '1x1_%'";
  const rows = await db
    .prepare(
      `SELECT l.player_id AS playerId, p.nickname AS nickname,
              SUM(CASE WHEN l.outcome = 'win' THEN 1 ELSE 0 END) AS wins,
              SUM(CASE WHEN l.outcome = 'loss' THEN 1 ELSE 0 END) AS losses,
              SUM(CASE WHEN l.outcome = 'draw' THEN 1 ELSE 0 END) AS draws,
              COUNT(*) AS played
       FROM live_results l JOIN players p ON p.id = l.player_id
       WHERE l.date BETWEEN ? AND ?${modeSql} AND p.nickname_key <> '${DONO_KEY}'
       GROUP BY l.player_id, p.nickname`,
    )
    .bind(from, to, ...modes)
    .all<DuelStanding>();
  return rows.results.map((r) => ({ ...r, wins: Number(r.wins), losses: Number(r.losses), draws: Number(r.draws), played: Number(r.played) }));
}

// ------------------------------------------------------------------ Troca de apelido

export async function nicknameOwner(db: D1Database, key: string): Promise<string | null> {
  return (await db.prepare('SELECT id FROM players WHERE nickname_key = ?').bind(key).first<{ id: string }>())?.id ?? null;
}

export async function nicknameChangedAt(db: D1Database, playerId: string): Promise<number | null> {
  const r = await db.prepare('SELECT nickname_changed_at AS at FROM players WHERE id = ?').bind(playerId).first<{ at: number | null }>();
  return r?.at ?? null;
}

/**
 * Troca o apelido se a última troca foi antes de `notAfter` (a checagem das 24h fica no
 * próprio UPDATE, então duas trocas simultâneas não passam). Devolve false se o limite barrou.
 * Lança violação de UNIQUE se outro jogador pegou o apelido no meio do caminho.
 */
export async function changeNickname(
  db: D1Database,
  p: { playerId: string; nickname: string; key: string; now: number; notAfter: number },
): Promise<boolean> {
  const row = await db
    .prepare(
      `UPDATE players SET nickname = ?, nickname_key = ?, nickname_changed_at = ?
       WHERE id = ? AND (nickname_changed_at IS NULL OR nickname_changed_at <= ?) RETURNING id`,
    )
    .bind(p.nickname, p.key, p.now, p.playerId, p.notAfter)
    .first<{ id: string }>();
  return row !== null;
}

// ------------------------------------------------------------------ Números públicos

export interface PublicStatsRaw {
  dailyMatches: number;
  duels: number;
  players: number;
  activeToday: number;
  active7d: number;
  record: { date: string; players: number } | null;
  todayByMode: { mode: string; n: number }[];
  daily: { date: string; n: number }[];
  duelsByDay: { date: string; n: number }[];
}

interface DiaFechado {
  date: string;
  players: number;
  matches: number;
  duels: number;
  cum_matches: number;
  cum_duels: number;
  rec_date: string | null;
  rec_players: number;
}
const DIA_FECHADO = 'date, players, matches, duels, cum_matches, cum_duels, rec_date, rec_players';
const ATIVOS_ENTRE = `SELECT player_id, date FROM results WHERE date BETWEEN ?1 AND ?2 UNION SELECT player_id, date FROM live_results WHERE date BETWEEN ?1 AND ?2`;

/**
 * Fecha em stats_days os dias anteriores a `today` que ainda não estão lá (na primeira vez, todos
 * desde o primeiro resultado). Só lê as linhas desses dias. Devolve o último dia fechado.
 * Dois pedidos ao mesmo tempo calculam a mesma coisa: quem chegar depois é ignorado.
 */
export async function fecharDiasDeStats(db: D1Database, today: string): Promise<DiaFechado | null> {
  const ultimo = () => db.prepare(`SELECT ${DIA_FECHADO} FROM stats_days ORDER BY date DESC LIMIT 1`).first<DiaFechado>();
  const ult = await ultimo();
  const ontem = addDays(today, -1);
  let de: string | null = ult ? addDays(ult.date, 1) : null;
  if (!de) {
    const prim = await db
      .prepare('SELECT MIN(d) AS d FROM (SELECT MIN(date) AS d FROM results UNION ALL SELECT MIN(date) AS d FROM live_results)')
      .first<{ d: string | null }>();
    de = prim?.d ?? null;
  }
  if (!de || de > ontem) return ult;
  const [ativos, diarias, duelos] = await Promise.all([
    db.prepare(`SELECT date, COUNT(DISTINCT player_id) AS n FROM (${ATIVOS_ENTRE}) GROUP BY date`).bind(de, ontem).all<{ date: string; n: number }>(),
    db.prepare('SELECT date, COUNT(*) AS n FROM results WHERE date BETWEEN ? AND ? GROUP BY date').bind(de, ontem).all<{ date: string; n: number }>(),
    db.prepare('SELECT date, COUNT(DISTINCT match_id) AS n FROM live_results WHERE date BETWEEN ? AND ? GROUP BY date').bind(de, ontem).all<{ date: string; n: number }>(),
  ]);
  const por = (rows: { date: string; n: number }[]) => new Map(rows.map((r) => [r.date, Number(r.n)]));
  const [a, m, d] = [por(ativos.results), por(diarias.results), por(duelos.results)];
  let acc = { cm: ult?.cum_matches ?? 0, cd: ult?.cum_duels ?? 0, rd: ult?.rec_date ?? null, rp: ult?.rec_players ?? 0 };
  const stmts = [];
  for (let dia = de; dia <= ontem; dia = addDays(dia, 1)) {
    const [players, matches, duels] = [a.get(dia) ?? 0, m.get(dia) ?? 0, d.get(dia) ?? 0];
    acc = { cm: acc.cm + matches, cd: acc.cd + duels, rd: players > acc.rp ? dia : acc.rd, rp: Math.max(acc.rp, players) };
    stmts.push(
      db.prepare(`INSERT OR IGNORE INTO stats_days (${DIA_FECHADO}) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).bind(dia, players, matches, duels, acc.cm, acc.cd, acc.rd, acc.rp),
    );
  }
  // Em lotes: o D1 limita o tamanho de um batch (a primeira vez pode fechar muitos dias).
  for (let i = 0; i < stmts.length; i += 50) await db.batch(stmts.slice(i, i + 50));
  return ultimo();
}

/**
 * Agregados anônimos para o contador público. Só conta o que está no servidor:
 * diárias enviadas (de quem tem apelido) e partidas do 1x1 ao vivo.
 * Um duelo 1x1 conta como UMA partida (são duas linhas em live_results).
 *
 * Os dias já fechados vêm de stats_days (somados uma vez só); do histórico bruto só se leem as
 * linhas de hoje e, para os ativos em 7 dias, as da semana. O custo não cresce com o histórico.
 */
export async function publicStats(db: D1Database, today: string, weekFrom: string, monthFrom: string): Promise<PublicStatsRaw> {
  const fechado = await fecharDiasDeStats(db, today);
  const [players, today1, week, byMode, duelsToday, mes] = await Promise.all([
    db.prepare('SELECT COUNT(*) AS n FROM players').first<{ n: number }>(),
    db.prepare(`SELECT COUNT(DISTINCT player_id) AS n FROM (${ATIVOS_ENTRE})`).bind(today, today).first<{ n: number }>(),
    db.prepare(`SELECT COUNT(DISTINCT player_id) AS n FROM (${ATIVOS_ENTRE})`).bind(weekFrom, today).first<{ n: number }>(),
    db.prepare('SELECT mode, COUNT(*) AS n FROM results WHERE date = ? GROUP BY mode').bind(today).all<{ mode: string; n: number }>(),
    db.prepare('SELECT COUNT(DISTINCT match_id) AS n FROM live_results WHERE date = ?').bind(today).first<{ n: number }>(),
    db.prepare('SELECT date, matches, duels FROM stats_days WHERE date BETWEEN ? AND ? ORDER BY date').bind(monthFrom, today).all<{ date: string; matches: number; duels: number }>(),
  ]);
  const num = (x: unknown) => Number(x ?? 0);
  const todayByMode = byMode.results.map((r) => ({ mode: r.mode, n: num(r.n) }));
  const matchesToday = todayByMode.reduce((s, r) => s + r.n, 0);
  const activeToday = num(today1?.n);
  // O recorde: o melhor dia fechado, a não ser que hoje já tenha passado dele.
  const record = activeToday > num(fechado?.rec_players) ? { date: today, players: activeToday } : fechado?.rec_date ? { date: fechado.rec_date, players: num(fechado.rec_players) } : null;
  return {
    dailyMatches: num(fechado?.cum_matches) + matchesToday,
    duels: num(fechado?.cum_duels) + num(duelsToday?.n),
    players: num(players?.n),
    activeToday,
    active7d: num(week?.n),
    record,
    todayByMode,
    daily: [...mes.results.filter((r) => num(r.matches) > 0).map((r) => ({ date: r.date, n: num(r.matches) })), ...(matchesToday ? [{ date: today, n: matchesToday }] : [])],
    duelsByDay: [...mes.results.filter((r) => num(r.duels) > 0).map((r) => ({ date: r.date, n: num(r.duels) })), ...(num(duelsToday?.n) ? [{ date: today, n: num(duelsToday?.n) }] : [])],
  };
}

// ------------------------------------------------------------------ modo streamer

export interface StreamSessionRow {
  sessionId: string;
  roomCode: string;
  hostId: string;
  mode: string;
  date: string;
  score: number;
  rounds: number;
  hits: number;
  viewersPeak: number;
  voters: number;
  votes: number;
  data: unknown;
  startedAt: number;
  endedAt: number;
  perRound: {
    round: number;
    promptId: string;
    teamAnswerId: string | null;
    teamPoints: number;
    topText: string | null;
    topVotes: number;
    topValid: boolean | null;
    voters: number;
    correctVoters: number;
  }[];
}

/**
 * Grava uma partida do modo streamer: SÓ em `stream_sessions`/`stream_rounds`
 * (nada em results, live_results ou trivia_answers — a live não entra em ranking
 * nem na raridade real). Idempotente (INSERT OR IGNORE), num único batch.
 */
export async function insertStreamSession(db: D1Database, r: StreamSessionRow) {
  const stmts = [
    db
      .prepare(
        `INSERT OR IGNORE INTO stream_sessions
          (session_id, room_code, host_id, opponent_id, mode, date, score, opponent_score, rounds, hits, viewers_peak, voters, votes, data, started_at, ended_at)
         VALUES (?, ?, ?, NULL, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(r.sessionId, r.roomCode, r.hostId, r.mode, r.date, r.score, r.rounds, r.hits, r.viewersPeak, r.voters, r.votes, JSON.stringify(r.data), r.startedAt, r.endedAt),
    ...r.perRound.map((x) =>
      db
        .prepare(
          `INSERT OR IGNORE INTO stream_rounds
            (session_id, round, prompt_id, team_answer_id, team_points, top_text, top_votes, top_valid, voters, correct_voters)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(r.sessionId, x.round, x.promptId, x.teamAnswerId, x.teamPoints, x.topText, x.topVotes, x.topValid === null ? null : x.topValid ? 1 : 0, x.voters, x.correctVoters),
    ),
  ];
  await db.batch(stmts);
}
