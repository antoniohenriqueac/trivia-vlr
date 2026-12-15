import type { D1Database } from '@cloudflare/workers-types';
import {
  DIVISOES,
  LIGA_MAX,
  MAX_PONTUADAS_MESMO_ADVERSARIO,
  TAMANHO_GRUPO,
  fecharGrupo,
  fimDaSemana,
  pontosDaPartida,
  semanaDe,
  type EntradaGrupo,
} from '../core/leagues';
import { PARTIDAS_COLOCACAO, RATING_INICIAL, deltaRating, ligaDaColocacao } from '../core/rating';
import { isUniqueViolation, ZERAR_TOTAIS } from '../db';
import { DONO_KEY } from '../core/nickname';
import { FIM_TEMPORADA, FUNDADOR_ATE, PRIMEIRA_LIGA_COM_SELO, TEMPORADA_ATUAL } from '../../../src/game/temporada';
import type { Resultado } from '../core/ranked-stats';
import { stmtsMaestria, type RodadaMaestria } from './maestria';

/** Banco do ranked e das contas (D1): vínculos (Discord, Google), rating, partidas, grupos e a virada da semana. */

// ------------------------------------------------------------------ vínculos (Discord, Google)

export type Provider = 'discord' | 'google';

export interface PlayerLink {
  provider: Provider;
  externalId: string;
  name: string | null;
}

/** O vínculo da conta com um provedor (o ranked olha o do Discord). */
export async function linkOf(db: D1Database, playerId: string, provider: Provider): Promise<PlayerLink | null> {
  return db
    .prepare('SELECT provider, external_id AS externalId, name FROM player_links WHERE player_id = ? AND provider = ?')
    .bind(playerId, provider)
    .first<PlayerLink>();
}

/** Todos os vínculos da conta. */

// ------------------------------------------------------------------ foto de perfil

/**
 * Subconsulta com a foto de um jogador (`id` = expressão SQL com o id dele): a do login vinculado
 * que foi atualizada por último (com os dois, o jogador escolhe clicando em "Atualizar" no que quiser);
 * NULL sem foto ou se ele escondeu. A foto com borda vem com "#borda=<n>" no fim do endereço (o site desenha a borda em volta). Quem montou um avatar do site (`avatar_custom`, código "av:…") aparece com ele.
 *
 * Vale a última escolha do jogador (`players.avatar_source`): a foto que ele enviou (`avatar_upload`, R2), o avatar
 * montado no site ("av:…") ou a foto de um login vinculado específico. Cada escolha apaga as outras guardadas
 * (enviar uma foto apaga o "av:", montar um "av:" apaga a foto enviada, escolher a foto de um login apaga os dois),
 * então basta: 1) a foto enviada, com borda e respeitando "esconder"; 2) o avatar do site; 3) a foto do login
 * escolhido e, sem escolha (ou se esse login já não tem foto), a do login atualizado por último.
 * Tudo pela chave primária de `players` (nada de varrer tabela).
 */
export const avatarSql = (id: string) =>
  `COALESCE((SELECT CASE WHEN pc.avatar_upload IS NOT NULL AND pc.avatar_hidden = 0
        THEN pc.avatar_upload || CASE WHEN pc.photo_border > 0 THEN '#borda=' || pc.photo_border ELSE '' END
        ELSE pc.avatar_custom END FROM players pc WHERE pc.id = ${id}),
    (SELECT a.url || CASE WHEN pa.photo_border > 0 THEN '#borda=' || pa.photo_border ELSE '' END FROM player_links k JOIN link_avatars a ON a.provider = k.provider AND a.external_id = k.external_id
     JOIN players pa ON pa.id = k.player_id
    WHERE k.player_id = ${id} AND pa.avatar_hidden = 0 ORDER BY (k.provider = pa.avatar_source) DESC, a.updated_at DESC, k.provider LIMIT 1))`;

/** Guarda (ou apaga, com `url` null) a foto que o provedor informou para este login. */
export async function setLinkAvatar(db: D1Database, provider: string, externalId: string, url: string | null, now: number): Promise<void> {
  if (!url) {
    await db.prepare('DELETE FROM link_avatars WHERE provider = ? AND external_id = ?').bind(provider, externalId).run();
    return;
  }
  await db
    .prepare(
      `INSERT INTO link_avatars (provider, external_id, url, updated_at) VALUES (?, ?, ?, ?)
       ON CONFLICT (provider, external_id) DO UPDATE SET url = excluded.url, updated_at = excluded.updated_at`,
    )
    .bind(provider, externalId, url, now)
    .run();
}

/** A foto do jogador como os outros veem, e se ele a escondeu (`has`: há foto guardada, escondida ou não). */
export interface AvatarDoJogador {
  url: string | null;
  hidden: boolean;
  has: boolean;
  custom: string | null;
  photoBorder?: number;
  /** Endereço da foto enviada pelo jogador (R2); ausente sem foto enviada. */
  upload?: string;
  /** O dono do site bloqueou novos envios desta conta (ausente = liberado). */
  uploadBlocked?: true;
  /** A última escolha do jogador: 'upload', 'custom' ou o provedor do login cuja foto ele usa; null = nunca escolheu. */
  source: string | null;
  /** Os logins vinculados que têm foto guardada (dá para usar sem abrir o login do provedor). */
  linkPhotos: string[];
  /** O último avatar pixel montado (fica mesmo se ele agora usa uma foto); ausente = nunca montou. */
  pixel?: string;
}

export async function avatarOf(db: D1Database, playerId: string): Promise<AvatarDoJogador> {
  const r = await db
    .prepare(
      `SELECT ${avatarSql('p.id')} AS url, p.avatar_hidden AS hidden, p.avatar_custom AS custom, p.photo_border AS photoBorder, p.avatar_pixel AS pixel,
              p.avatar_upload AS upload, p.avatar_upload_blocked AS uploadBlocked, p.avatar_source AS source,
              (SELECT group_concat(k.provider) FROM player_links k JOIN link_avatars a ON a.provider = k.provider AND a.external_id = k.external_id WHERE k.player_id = p.id) AS linkPhotos,
              p.avatar_upload IS NOT NULL OR EXISTS (SELECT 1 FROM player_links k JOIN link_avatars a ON a.provider = k.provider AND a.external_id = k.external_id WHERE k.player_id = p.id) AS has
       FROM players p WHERE p.id = ?`,
    )
    .bind(playerId)
    .first<{ url: string | null; hidden: number; has: number; custom: string | null; photoBorder: number; upload: string | null; uploadBlocked: number; source: string | null; linkPhotos: string | null; pixel: string | null }>();
  return {
    url: r?.url ?? null,
    hidden: !!r?.hidden,
    has: !!r?.has,
    custom: r?.custom ?? null,
    ...(Number(r?.photoBorder ?? 0) > 0 ? { photoBorder: Number(r!.photoBorder) } : {}),
    ...(r?.upload ? { upload: r.upload } : {}),
    ...(r?.uploadBlocked ? { uploadBlocked: true as const } : {}),
    source: r?.source ?? null,
    linkPhotos: r?.linkPhotos ? r.linkPhotos.split(',').sort() : [],
    ...(r?.pixel ? { pixel: r.pixel } : {}),
  };
}

/** A foto como vai para o próprio jogador (GET /api/me/login e respostas das trocas de foto). */
export const avatarJson = (foto: AvatarDoJogador) => ({
  url: foto.url,
  has: foto.has,
  hidden: foto.hidden,
  custom: foto.custom,
  ...(foto.pixel ? { pixel: foto.pixel } : {}),
  ...(foto.photoBorder ? { photoBorder: foto.photoBorder } : {}),
  /** Endereço da foto enviada (sem a borda), para a prévia; ausente sem foto enviada. */
  ...(foto.upload ? { upload: foto.upload } : {}),
  ...(foto.uploadBlocked ? { uploadBlocked: true } : {}),
  /** A última escolha ('upload', 'custom' ou o provedor; ausente = nunca escolheu) e os logins vinculados com foto guardada (ausente = nenhum). */
  ...(foto.source ? { source: foto.source } : {}),
  ...(foto.linkPhotos.length ? { linkPhotos: foto.linkPhotos } : {}),
});

/** Guarda o avatar do site (código "av:…") ou, com null, volta para a foto do login vinculado. */
export async function setAvatarCustom(db: D1Database, playerId: string, code: string | null): Promise<void> {
  // Tirar o avatar ("null") desfaz a escolha: volta a regra sem escolha (a foto do login atualizado por último).
  // O avatar pixel também fica guardado à parte: o perfil mostra o boneco mesmo depois de a pessoa trocar para uma foto.
  await db
    .prepare("UPDATE players SET avatar_custom = ?1, avatar_source = ?2, avatar_pixel = CASE WHEN ?1 LIKE 'av:x:%' THEN ?1 ELSE avatar_pixel END WHERE id = ?3")
    .bind(code, code ? 'custom' : null, playerId)
    .run();
}

/**
 * Passa a usar a foto guardada de um login vinculado (sem abrir o login do provedor): vira a escolha da conta,
 * sai o avatar do site e a foto volta a aparecer se estava escondida. A foto enviada quem apaga é a rota (R2).
 * false = a conta não tem esse login vinculado ou ele não tem foto guardada (nada muda).
 */
export async function setAvatarSource(db: D1Database, playerId: string, provider: string): Promise<boolean> {
  const r = await db
    .prepare(
      `UPDATE players SET avatar_source = ?, avatar_custom = NULL, avatar_hidden = 0 WHERE id = ?
         AND EXISTS (SELECT 1 FROM player_links k JOIN link_avatars a ON a.provider = k.provider AND a.external_id = k.external_id
                     WHERE k.player_id = players.id AND k.provider = ?)
       RETURNING id`,
    )
    .bind(provider, playerId, provider)
    .first<{ id: string }>();
  return !!r;
}

/** A borda em volta da foto do login vinculado (posição na lista de bordas; 0 = sem). */
export async function setPhotoBorder(db: D1Database, playerId: string, borda: number): Promise<void> {
  await db.prepare('UPDATE players SET photo_border = ? WHERE id = ?').bind(borda, playerId).run();
}

export async function setAvatarHidden(db: D1Database, playerId: string, hidden: boolean): Promise<void> {
  await db.prepare('UPDATE players SET avatar_hidden = ? WHERE id = ?').bind(hidden ? 1 : 0, playerId).run();
}

export async function linksOf(db: D1Database, playerId: string): Promise<PlayerLink[]> {
  const r = await db
    .prepare('SELECT provider, external_id AS externalId, name FROM player_links WHERE player_id = ? ORDER BY provider')
    .bind(playerId)
    .all<PlayerLink>();
  return r.results;
}

export async function linkOwner(db: D1Database, provider: Provider, externalId: string): Promise<string | null> {
  const r = await db.prepare('SELECT player_id AS id FROM player_links WHERE provider = ? AND external_id = ?').bind(provider, externalId).first<{ id: string }>();
  return r?.id ?? null;
}

/** Vincula; false = esse login externo já é de uma conta, ou a conta já tem um desse provedor. */
export async function insertLink(db: D1Database, l: { playerId: string; provider: Provider; externalId: string; name: string | null; now: number }): Promise<boolean> {
  try {
    await db
      .prepare('INSERT INTO player_links (player_id, provider, external_id, name, linked_at) VALUES (?, ?, ?, ?, ?)')
      .bind(l.playerId, l.provider, l.externalId, l.name, l.now)
      .run();
    return true;
  } catch (e) {
    if (isUniqueViolation(e)) return false;
    throw e;
  }
}

export type OauthView = 'ranked' | 'conta';
export interface OauthState {
  provider: Provider;
  /** null = o aparelho não tinha conta (entrar ou criar pelo provedor). */
  playerId: string | null;
  returnTo: string;
  view: OauthView;
}

export async function saveOauthState(db: D1Database, s: OauthState & { state: string; expiresAt: number; now: number }) {
  await db.batch([
    db.prepare('DELETE FROM oauth_states WHERE expires_at < ?').bind(s.now),
    db
      .prepare('INSERT INTO oauth_states (state, provider, player_id, return_to, view, expires_at) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(s.state, s.provider, s.playerId, s.returnTo, s.view, s.expiresAt),
  ]);
}

/** Consome o `state` (uso único). null = desconhecido, vencido ou de outro provedor. */
export async function takeOauthState(db: D1Database, state: string, provider: Provider, now: number): Promise<OauthState | null> {
  const r = await db
    .prepare('DELETE FROM oauth_states WHERE state = ? RETURNING provider, player_id AS playerId, return_to AS returnTo, view, expires_at AS expiresAt')
    .bind(state)
    .first<OauthState & { expiresAt: number }>();
  return r && r.expiresAt >= now && r.provider === provider ? { provider: r.provider, playerId: r.playerId, returnTo: r.returnTo, view: r.view } : null;
}

// ------------------------------------------------------------------ login pendente / juntar contas

export interface PendingLogin {
  provider: Provider;
  /** Conta do aparelho que pediu (null = sem conta). */
  from: string | null;
  /** Conta dona do login externo (null = ainda não tem conta: criar). */
  to: string | null;
  externalId: string;
  name: string | null;
}

export async function savePendingLogin(db: D1Database, l: PendingLogin & { codeHash: string; expiresAt: number; now: number }) {
  await db.batch([
    db.prepare('DELETE FROM pending_logins WHERE expires_at < ? OR (from_player IS NOT NULL AND from_player = ?)').bind(l.now, l.from),
    db
      .prepare('INSERT INTO pending_logins (code_hash, provider, from_player, to_player, external_id, name, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .bind(l.codeHash, l.provider, l.from, l.to, l.externalId, l.name, l.expiresAt),
  ]);
}

const PENDING_COLS = 'provider, from_player AS "from", to_player AS "to", external_id AS externalId, name, expires_at AS expiresAt';
const pendingOk = (r: (PendingLogin & { expiresAt: number }) | null, now: number): PendingLogin | null =>
  r && r.expiresAt >= now ? { provider: r.provider, from: r.from, to: r.to, externalId: r.externalId, name: r.name } : null;

/** Olha o login pendente sem gastar o código. */
export async function peekPendingLogin(db: D1Database, codeHash: string, now: number): Promise<PendingLogin | null> {
  return pendingOk(await db.prepare(`SELECT ${PENDING_COLS} FROM pending_logins WHERE code_hash = ?`).bind(codeHash).first(), now);
}

/** Gasta o código (uso único). */
export async function takePendingLogin(db: D1Database, codeHash: string, now: number): Promise<PendingLogin | null> {
  return pendingOk(await db.prepare(`DELETE FROM pending_logins WHERE code_hash = ? RETURNING ${PENDING_COLS}`).bind(codeHash).first(), now);
}

export async function addPlayerToken(db: D1Database, tokenHash: string, playerId: string, now: number) {
  await db.prepare('INSERT INTO player_tokens (token_hash, player_id, created_at) VALUES (?, ?, ?)').bind(tokenHash, playerId, now).run();
}

/** Quantos resultados (diárias + 1x1) a conta tem: é o que um "juntar" traria. */
export async function historyCount(db: D1Database, playerId: string): Promise<number> {
  const r = await db
    .prepare('SELECT (SELECT COUNT(*) FROM results WHERE player_id = ?1) + (SELECT COUNT(*) FROM live_results WHERE player_id = ?1) AS n')
    .bind(playerId)
    .first<{ n: number }>();
  return Number(r?.n ?? 0);
}

/**
 * Junta a conta `from` (só apelido) na conta `to` (a do login): diárias, respostas da Trivia,
 * 1x1 e lives passam para `to`. Onde as duas têm resultado no mesmo dia e modo, vale o de `to`
 * (o de `from` some). Partidas de uma contra a outra são descartadas. A conta `from` fica vazia,
 * com o apelido liberado, e a chave dela passa a abrir `to` (os outros aparelhos dela seguem logados).
 * Contas com ranked, com login externo, senha ou e-mail não podem ser a origem. Devolve false se recusou.
 */
export async function mergePlayers(db: D1Database, from: string, to: string, now: number): Promise<boolean> {
  if (from === to) return false;
  const preso = await db
    .prepare(
      `SELECT (SELECT COUNT(*) FROM player_links WHERE player_id = ?1) + (SELECT COUNT(*) FROM ranked_players WHERE player_id = ?1)
            + (SELECT COUNT(*) FROM players WHERE id = ?1 AND (password_hash IS NOT NULL OR email IS NOT NULL OR nickname_key = ?2)) AS n`,
    )
    // A conta do dono nunca é a origem: juntar liberaria o apelido que dá os poderes de dono.
    .bind(from, DONO_KEY)
    .first<{ n: number }>();
  if (Number(preso?.n ?? 0) > 0) return false;
  const src = await db.prepare('SELECT token_hash AS h FROM players WHERE id = ?').bind(from).first<{ h: string }>();
  if (!src) return false;
  const vazio = `~${from}`;
  await db.batch([
    // Uma contra a outra: não vira partida contra si mesmo.
    db.prepare('DELETE FROM live_results WHERE (player_id = ?1 AND opponent_id = ?2) OR (player_id = ?2 AND opponent_id = ?1)').bind(from, to),
    // Respostas da Trivia só dos dias que `to` não jogou (junto com o resultado do dia, logo abaixo).
    db.prepare('UPDATE OR IGNORE trivia_answers SET player_id = ?2 WHERE player_id = ?1 AND date NOT IN (SELECT date FROM results WHERE player_id = ?2 AND mode = \'trivia_daily\')').bind(from, to),
    db.prepare('UPDATE OR IGNORE results SET player_id = ?2 WHERE player_id = ?1').bind(from, to),
    db.prepare('DELETE FROM results WHERE player_id = ?').bind(from),
    db.prepare('DELETE FROM trivia_answers WHERE player_id = ?').bind(from),
    // As amizades do apelido que deixa de existir somem com ele.
    db.prepare('DELETE FROM friendships WHERE player_lo = ?1 OR player_hi = ?1').bind(from),
    db.prepare('DELETE FROM presence WHERE player_id = ?').bind(from),
    db.prepare('DELETE FROM friend_invites WHERE from_id = ?1 OR to_id = ?1').bind(from),
    db.prepare('DELETE FROM dm_unread WHERE player_id = ?1 OR from_id = ?1').bind(from),
    db.prepare('UPDATE live_results SET player_id = ?2 WHERE player_id = ?1').bind(from, to),
    db.prepare('UPDATE live_results SET opponent_id = ?2 WHERE opponent_id = ?1').bind(from, to),
    db.prepare('UPDATE stream_sessions SET host_id = ?2 WHERE host_id = ?1').bind(from, to),
    db.prepare('UPDATE stream_sessions SET opponent_id = ?2 WHERE opponent_id = ?1').bind(from, to),
    // A chave de `from` (e as extras dela) passam a abrir `to`; a casca fica sem chave e sem apelido.
    db.prepare('UPDATE player_tokens SET player_id = ?2 WHERE player_id = ?1').bind(from, to),
    db.prepare('INSERT OR IGNORE INTO player_tokens (token_hash, player_id, created_at) VALUES (?, ?, ?)').bind(src.h, to, now),
    db.prepare('UPDATE players SET token_hash = ?2, nickname = ?3, nickname_key = ?2 WHERE id = ?1').bind(from, vazio, `conta juntada ${from.slice(0, 6)}`),
    // Os resultados mudaram de dono: os totais dos rankings "desde sempre" são refeitos na próxima leitura.
    ...ZERAR_TOTAIS.map((q) => db.prepare(q)),
  ]);
  return true;
}

// ------------------------------------------------------------------ jogador

export interface RankedPlayer {
  playerId: string;
  rating: number;
  games: number;
  wins: number;
  losses: number;
  draws: number;
  league: number | null;
  /** Divisão dentro da liga (1 a 3; 1 = a mais baixa). */
  division: number;
  lastOpponent: string | null;
  /** Quando terminou a colocação; null = ainda nela. */
  placedAt: number | null;
}

const PLAYER_COLS = 'player_id AS playerId, rating, games, wins, losses, draws, league, division, last_opponent AS lastOpponent, placed_at AS placedAt';
const novato = (playerId: string): RankedPlayer => ({ playerId, rating: RATING_INICIAL, games: 0, wins: 0, losses: 0, draws: 0, league: null, division: 1, lastOpponent: null, placedAt: null });

/** Situação no ranked (quem nunca jogou vem como novato, sem gravar nada). */
export async function rankedPlayer(db: D1Database, playerId: string): Promise<RankedPlayer> {
  return (await db.prepare(`SELECT ${PLAYER_COLS} FROM ranked_players WHERE player_id = ?`).bind(playerId).first<RankedPlayer>()) ?? novato(playerId);
}

/** Itens vistos há pouco pelos jogadores (o sorteio da partida evita). */
export async function recentSeen(db: D1Database, playerIds: string[], perPlayer = 120): Promise<string[]> {
  const out = new Set<string>();
  for (const id of playerIds) {
    const rows = await db.prepare('SELECT item FROM ranked_seen WHERE player_id = ? ORDER BY seen_at DESC LIMIT ?').bind(id, perPlayer).all<{ item: string }>();
    for (const r of rows.results) out.add(r.item);
  }
  return [...out];
}

// ------------------------------------------------------------------ grupo da semana

export interface RankedEntry {
  week: string;
  playerId: string;
  groupId: number;
  league: number;
  division: number;
  points: number;
  games: number;
  wins: number;
  result: string | null;
  newLeague: number | null;
  newDivision: number | null;
}
const ENTRY_COLS = 'week, player_id AS playerId, group_id AS groupId, league, division, points, games, wins, result, new_league AS newLeague, new_division AS newDivision';

/** Trecho de SQL: o dono do site joga o competitivo, mas fica fora dos grupos, dos rankings e das contagens. */
const NAO_DONO = `player_id NOT IN (SELECT id FROM players WHERE nickname_key = '${DONO_KEY}')`;
const ehDono = async (db: D1Database, playerId: string) =>
  !!(await db.prepare('SELECT 1 AS x FROM players WHERE id = ? AND nickname_key = ?').bind(playerId, DONO_KEY).first());

export async function entryOf(db: D1Database, week: string, playerId: string): Promise<RankedEntry | null> {
  return db.prepare(`SELECT ${ENTRY_COLS} FROM ranked_entries WHERE week = ? AND player_id = ?`).bind(week, playerId).first<RankedEntry>();
}

/** Coloca o jogador num grupo da liga dele nesta semana (um com vaga, ou um novo). Idempotente. */
export async function ensureEntry(db: D1Database, week: string, playerId: string, league: number): Promise<RankedEntry> {
  const tem = await entryOf(db, week, playerId);
  if (tem) return tem;
  let g = await db
    .prepare('SELECT id FROM ranked_groups WHERE week = ? AND league = ? AND size < ? ORDER BY id LIMIT 1')
    .bind(week, league, TAMANHO_GRUPO)
    .first<{ id: number }>();
  if (!g) g = await db.prepare('INSERT INTO ranked_groups (week, league, size) VALUES (?, ?, 0) RETURNING id').bind(week, league).first<{ id: number }>();
  try {
    await db.batch([
      db
        .prepare('INSERT INTO ranked_entries (week, player_id, group_id, league, division) VALUES (?, ?, ?, ?, COALESCE((SELECT division FROM ranked_players WHERE player_id = ?), 1))')
        .bind(week, playerId, g!.id, league, playerId),
      db.prepare('UPDATE ranked_groups SET size = size + 1 WHERE id = ?').bind(g!.id),
    ]);
  } catch (e) {
    if (!isUniqueViolation(e)) throw e; // outra chamada criou ao mesmo tempo
  }
  return (await entryOf(db, week, playerId))!;
}

export interface GroupRow extends EntradaGrupo {
  nickname: string;
  /** Endereço da foto de perfil (do login vinculado); null sem foto. */
  avatar: string | null;
}

export async function groupRows(db: D1Database, groupId: number): Promise<GroupRow[]> {
  const rows = await db
    .prepare(
      `SELECT e.player_id AS playerId, p.nickname AS nickname, e.points AS points, e.games AS games, e.wins AS wins, COALESCE(r.rating, ${RATING_INICIAL}) AS rating, e.division AS division,
              ${avatarSql('e.player_id')} AS avatar
       FROM ranked_entries e JOIN players p ON p.id = e.player_id LEFT JOIN ranked_players r ON r.player_id = e.player_id
       WHERE e.group_id = ?`,
    )
    .bind(groupId)
    .all<GroupRow>();
  return rows.results;
}

/**
 * Classificação de uma liga inteira na semana (todos os grupos juntos): quem está na liga hoje, com os
 * pontos da semana (sem partida na semana = 0). Mesma ordem do grupo (`ordenarGrupo`), feita no SQL.
 */
export async function leagueRows(db: D1Database, league: number, week: string, limit = 100, division?: number): Promise<GroupRow[]> {
  const rows = await db
    .prepare(
      `SELECT r.player_id AS playerId, p.nickname AS nickname, COALESCE(e.points, 0) AS points, COALESCE(e.games, 0) AS games,
              COALESCE(e.wins, 0) AS wins, r.rating AS rating, r.division AS division, ${avatarSql('r.player_id')} AS avatar
       FROM ranked_players r JOIN players p ON p.id = r.player_id
       LEFT JOIN ranked_entries e ON e.player_id = r.player_id AND e.week = ?2
       WHERE r.league = ?1 AND (?4 IS NULL OR r.division = ?4) AND p.banned_until IS NULL AND p.nickname_key <> '${DONO_KEY}'
       ORDER BY points DESC, wins DESC, rating DESC, games ASC, r.player_id ASC
       LIMIT ?3`,
    )
    .bind(league, week, limit, division ?? null)
    .all<GroupRow>();
  return rows.results.map((r) => ({ ...r, points: Number(r.points), games: Number(r.games), wins: Number(r.wins), rating: Number(r.rating) }));
}

/** Quantos jogadores há em cada liga (índice = liga). */
export async function leagueCounts(db: D1Database, ligas: number): Promise<number[]> {
  const rows = await db
    .prepare(`SELECT league, COUNT(*) AS n FROM ranked_players WHERE league IS NOT NULL AND ${NAO_DONO} GROUP BY league`)
    .all<{ league: number; n: number }>();
  const out = Array.from({ length: ligas }, () => 0);
  for (const r of rows.results) if (r.league >= 0 && r.league < ligas) out[r.league] = Number(r.n);
  return out;
}

/** Jogadores em cada divisão de uma liga (índice 0 = divisão 1). O Radiante tem uma só. */
export async function divisionCounts(db: D1Database, league: number, divisoes: number): Promise<number[]> {
  const rows = await db
    .prepare('SELECT division AS d, COUNT(*) AS n FROM ranked_players WHERE league = ? GROUP BY division')
    .bind(league)
    .all<{ d: number; n: number }>();
  const out = Array.from({ length: divisoes }, () => 0);
  for (const r of rows.results) if (r.d >= 1 && r.d <= divisoes) out[r.d - 1] = Number(r.n);
  return out;
}

/** A última semana fechada em que o jogador esteve num grupo (para mostrar "você subiu/caiu"). */
export async function lastClosedEntry(db: D1Database, playerId: string, before: string): Promise<RankedEntry | null> {
  return db
    .prepare(`SELECT ${ENTRY_COLS} FROM ranked_entries WHERE player_id = ? AND week < ? AND result IS NOT NULL ORDER BY week DESC LIMIT 1`)
    .bind(playerId, before)
    .first<RankedEntry>();
}

// ------------------------------------------------------------------ fim de partida

export interface RankedMatchInput {
  matchId: string;
  /** Os dois jogadores, na ordem dos assentos. */
  players: [string, string];
  /** Assento vencedor, ou null (empate / os dois abandonaram). */
  winner: number | null;
  /** Itens da partida (chaves "f:"/"c:"), para o sorteio das próximas evitar. */
  items: string[];
  /** As rodadas de foto da partida, para a maestria por mapa dos dois (ver ranked/maestria.ts). */
  maestria?: RodadaMaestria[];
  now: number;
}

export interface RankedMatchResult {
  applied: boolean;
  deltas: [number, number];
  points: [number, number];
}

/**
 * Aplica uma partida ranked: rating dos dois, vitórias/derrotas, pontos da semana (para quem já
 * tem liga), liga inicial ao fim da colocação e os itens vistos. Idempotente pela partida: a
 * linha em `ranked_matches` entra no mesmo lote e, se já existir, nada é aplicado de novo.
 */
export async function applyRankedMatch(db: D1Database, m: RankedMatchInput): Promise<RankedMatchResult> {
  const week = semanaDe(new Date(m.now));
  const [a, b] = await Promise.all(m.players.map((id) => rankedPlayer(db, id)));
  const res = (seat: number): 0 | 0.5 | 1 => (m.winner === null ? 0.5 : m.winner === seat ? 1 : 0);
  const out = (seat: number) => (m.winner === null ? 'draw' : m.winner === seat ? 'win' : 'loss') as 'win' | 'loss' | 'draw';
  const deltas: [number, number] = [deltaRating(a.rating, a.games, b.rating, res(0)), deltaRating(b.rating, b.games, a.rating, res(1))];

  // Pontos da semana: só para quem já tem liga, e só nas primeiras partidas contra o mesmo adversário.
  const repetidas = await db
    .prepare('SELECT COUNT(*) AS n FROM ranked_matches WHERE week = ? AND ((player_a = ? AND player_b = ?) OR (player_a = ? AND player_b = ?))')
    .bind(week, a.playerId, b.playerId, b.playerId, a.playerId)
    .first<{ n: number }>();
  const pontua = Number(repetidas?.n ?? 0) < MAX_PONTUADAS_MESMO_ADVERSARIO;
  const ps = [a, b];
  const points: [number, number] = [0, 0];
  // O dono do site joga, mas não entra em grupo nem soma pontos da semana (o adversário pontua normalmente).
  const dono = await Promise.all(ps.map((p) => ehDono(db, p.playerId)));
  for (const seat of [0, 1]) {
    const p = ps[seat];
    if (p.league === null || dono[seat]) continue;
    await ensureEntry(db, week, p.playerId, p.league);
    if (pontua) points[seat] = pontosDaPartida(out(seat), p.league, ps[1 - seat].league);
  }

  const stmts = [
    db
      .prepare('INSERT INTO ranked_matches (match_id, week, player_a, player_b, winner, delta_a, delta_b, points_a, points_b, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(m.matchId, week, a.playerId, b.playerId, m.winner === null ? null : m.players[m.winner], deltas[0], deltas[1], points[0], points[1], m.now),
  ];
  for (const seat of [0, 1]) {
    const p = ps[seat];
    const o = out(seat);
    stmts.push(
      db
        .prepare(
          `INSERT INTO ranked_players (player_id, rating, games, wins, losses, draws, last_opponent, updated_at) VALUES (?, ?, 1, ?, ?, ?, ?, ?)
           ON CONFLICT(player_id) DO UPDATE SET rating = rating + ?, games = games + 1, wins = wins + excluded.wins,
             losses = losses + excluded.losses, draws = draws + excluded.draws, last_opponent = excluded.last_opponent, updated_at = excluded.updated_at`,
        )
        .bind(p.playerId, RATING_INICIAL + deltas[seat], o === 'win' ? 1 : 0, o === 'loss' ? 1 : 0, o === 'draw' ? 1 : 0, ps[1 - seat].playerId, m.now, deltas[seat]),
    );
    if (p.league !== null && !dono[seat]) {
      stmts.push(
        db
          .prepare('UPDATE ranked_entries SET points = MAX(0, points + ?), games = games + 1, wins = wins + ? WHERE week = ? AND player_id = ?')
          .bind(points[seat], o === 'win' ? 1 : 0, week, p.playerId),
      );
    }
    for (const item of m.items) {
      stmts.push(
        db
          .prepare('INSERT INTO ranked_seen (player_id, item, seen_at) VALUES (?, ?, ?) ON CONFLICT(player_id, item) DO UPDATE SET seen_at = excluded.seen_at')
          .bind(p.playerId, item, m.now),
      );
    }
  }
  // A maestria vai no fim do lote; sem a tabela (migração pendente), a partida é gravada sem ela.
  const maestria = m.maestria?.length ? ([0, 1] as const).flatMap((seat) => stmtsMaestria(db, ps[seat].playerId, seat, m.maestria!, m.now)) : [];
  try {
    await db.batch([...stmts, ...maestria]);
  } catch (e) {
    if (isUniqueViolation(e)) return { applied: false, deltas: [0, 0], points: [0, 0] };
    if (!maestria.length || !/map_mastery/i.test(String((e as Error)?.message ?? e))) throw e;
    try {
      await db.batch(stmts);
    } catch (e2) {
      if (isUniqueViolation(e2)) return { applied: false, deltas: [0, 0], points: [0, 0] };
      throw e2;
    }
  }
  // Fim da colocação: a liga inicial sai do rating (só uma vez — `league IS NULL`).
  for (const [seat, p] of ps.entries()) {
    if (p.league !== null || p.games + 1 < PARTIDAS_COLOCACAO) continue;
    const agora = await rankedPlayer(db, p.playerId);
    if (agora.league === null && agora.games >= PARTIDAS_COLOCACAO) {
      const liga = ligaDaColocacao(agora.rating);
      await db.prepare('UPDATE ranked_players SET league = ?, placed_at = ? WHERE player_id = ? AND league IS NULL').bind(liga, m.now, p.playerId).run();
      // Já entra num grupo da semana (com 0 ponto): a aba Grupo aparece assim que a colocação acaba.
      if (!dono[seat]) await ensureEntry(db, week, p.playerId, liga);
    }
  }
  return { applied: true, deltas, points };
}

// ------------------------------------------------------------------ histórico do jogador

/** Resultado e variação do rating de todas as partidas ranked do jogador, da mais antiga para a mais nova. */
export async function rankedLog(db: D1Database, playerId: string): Promise<{ outcome: Resultado; delta: number }[]> {
  const { results } = await db
    .prepare(
      `SELECT winner, CASE WHEN player_a = ? THEN delta_a ELSE delta_b END AS delta
       FROM ranked_matches WHERE player_a = ? OR player_b = ? ORDER BY created_at ASC, match_id ASC`,
    )
    .bind(playerId, playerId, playerId)
    .all<{ winner: string | null; delta: number }>();
  return results.map((r) => ({ outcome: r.winner === null ? 'draw' : r.winner === playerId ? 'win' : 'loss', delta: r.delta }));
}

/** Resultados de todas as partidas ranked do jogador, da mais antiga para a mais nova. */
export const rankedOutcomes = async (db: D1Database, playerId: string): Promise<Resultado[]> => (await rankedLog(db, playerId)).map((r) => r.outcome);

export interface TopRow {
  nickname: string;
  league: number;
  division: number;
  rating: number;
  games: number;
  wins: number;
  avatar: string | null;
}

export interface BuscaRow {
  nickname: string;
  avatar: string | null;
  league: number | null;
  division: number | null;
}

/**
 * Busca de jogadores pelo começo do apelido (`key` = chave normalizada, só a–z e 0–9), em ordem alfabética.
 * A faixa `>= key AND < key + U+FFFF` usa o índice de `nickname_key`; as contas juntadas (chave "~…") nunca entram.
 */
export async function buscarPorApelido(db: D1Database, key: string, limit = 8): Promise<BuscaRow[]> {
  const { results } = await db
    .prepare(
      `SELECT p.nickname AS nickname, ${avatarSql('p.id')} AS avatar, r.league AS league, r.division AS division
       FROM players p LEFT JOIN ranked_players r ON r.player_id = p.id
       WHERE p.nickname_key >= ?1 AND p.nickname_key < ?2 AND p.banned_until IS NULL
       ORDER BY p.nickname_key LIMIT ?3`,
    )
    .bind(key, `${key}\uffff`, limit)
    .all<BuscaRow>();
  return results;
}

/** Ranking global por rating: só quem já está na liga `ligaMin` ou acima (o rating deles é visível). */
export async function rankedTop(db: D1Database, ligaMin: number, limit = 50): Promise<TopRow[]> {
  const { results } = await db
    .prepare(
      `SELECT p.nickname AS nickname, r.league AS league, r.division AS division, r.rating AS rating, r.games AS games, r.wins AS wins,
              ${avatarSql('r.player_id')} AS avatar
       FROM ranked_players r JOIN players p ON p.id = r.player_id
       WHERE r.league IS NOT NULL AND r.league >= ? AND p.banned_until IS NULL AND p.nickname_key <> '${DONO_KEY}'
       ORDER BY r.rating DESC, r.wins DESC, r.games ASC, p.nickname ASC LIMIT ?`,
    )
    .bind(ligaMin, limit)
    .all<TopRow>();
  return results;
}

export interface GeralRow {
  nickname: string;
  league: number;
  division: number;
  points: number;
  games: number;
  wins: number;
  avatar: string | null;
}

/**
 * Todos os que já têm liga, juntos: da liga e divisão mais altas para as mais baixas e, dentro da
 * mesma divisão, pelos pontos da semana (sem partida = 0). O rating só desempata; não sai na linha.
 */
export async function rankedGeral(db: D1Database, week: string, limit = 50): Promise<GeralRow[]> {
  const { results } = await db
    .prepare(
      `SELECT p.nickname AS nickname, r.league AS league, COALESCE(r.division, 1) AS division, COALESCE(e.points, 0) AS points,
              COALESCE(e.games, 0) AS games, COALESCE(e.wins, 0) AS wins, ${avatarSql('r.player_id')} AS avatar
       FROM ranked_players r JOIN players p ON p.id = r.player_id
       LEFT JOIN ranked_entries e ON e.player_id = r.player_id AND e.week = ?1
       WHERE r.league IS NOT NULL AND p.banned_until IS NULL AND p.nickname_key <> '${DONO_KEY}'
       ORDER BY r.league DESC, COALESCE(r.division, 1) DESC, points DESC, wins DESC, r.rating DESC, games ASC, r.player_id ASC
       LIMIT ?2`,
    )
    .bind(week, limit)
    .all<GeralRow>();
  return results.map((r) => ({ ...r, points: Number(r.points), games: Number(r.games), wins: Number(r.wins) }));
}

/** Uma partida ranked vista por um dos dois jogadores; null se não existe ou ele não jogou nela. */
export async function rankedMatchOf(db: D1Database, matchId: string, playerId: string): Promise<RankedHistoryRow | null> {
  const r = await db
    .prepare(
      `SELECT m.match_id AS matchId, m.created_at AS at, m.winner AS winner,
              CASE WHEN m.player_a = ? THEN m.points_a ELSE m.points_b END AS points,
              CASE WHEN m.player_a = ? THEN m.delta_a ELSE m.delta_b END AS delta,
              p.nickname AS opponent, ${avatarSql('p.id')} AS opponentAvatar, l.reason AS reason, l.data AS data
       FROM ranked_matches m
       JOIN players p ON p.id = CASE WHEN m.player_a = ? THEN m.player_b ELSE m.player_a END
       LEFT JOIN live_results l ON l.match_id = m.match_id AND l.player_id = ?
       WHERE m.match_id = ? AND (m.player_a = ? OR m.player_b = ?)`,
    )
    .bind(playerId, playerId, playerId, playerId, matchId, playerId, playerId)
    .first<Omit<RankedHistoryRow, 'outcome'> & { winner: string | null }>();
  if (!r) return null;
  const { winner, ...resto } = r;
  return { ...resto, outcome: winner === null ? 'draw' : winner === playerId ? 'win' : 'loss' };
}

export interface RankedHistoryRow {
  matchId: string;
  at: number;
  opponent: string;
  /** Foto do adversário (avatar do site ou do login); null sem foto. */
  opponentAvatar: string | null;
  outcome: Resultado;
  /** Pontos da semana que a partida valeu para o jogador (0 na colocação ou sem pontuar). */
  points: number;
  /** Variação do rating do jogador na partida. */
  delta: number;
  /** Como a partida acabou (do resultado do 1x1); null se o resultado não foi achado. */
  reason: string | null;
  /** JSON da partida gravado no 1x1 (assento, rodadas, vida); null se não foi achado. */
  data: string | null;
}

/** As últimas partidas ranked do jogador, da mais nova para a mais antiga. */
export async function rankedHistory(db: D1Database, playerId: string, limit = 30): Promise<RankedHistoryRow[]> {
  const { results } = await db
    .prepare(
      `SELECT m.match_id AS matchId, m.created_at AS at, m.winner AS winner,
              CASE WHEN m.player_a = ? THEN m.points_a ELSE m.points_b END AS points,
              CASE WHEN m.player_a = ? THEN m.delta_a ELSE m.delta_b END AS delta,
              p.nickname AS opponent, ${avatarSql('p.id')} AS opponentAvatar, l.reason AS reason, l.data AS data
       FROM ranked_matches m
       JOIN players p ON p.id = CASE WHEN m.player_a = ? THEN m.player_b ELSE m.player_a END
       LEFT JOIN live_results l ON l.match_id = m.match_id AND l.player_id = ?
       WHERE m.player_a = ? OR m.player_b = ?
       ORDER BY m.created_at DESC, m.match_id DESC LIMIT ?`,
    )
    .bind(playerId, playerId, playerId, playerId, playerId, playerId, limit)
    .all<Omit<RankedHistoryRow, 'outcome'> & { winner: string | null }>();
  return results.map(({ winner, ...r }) => ({ ...r, outcome: winner === null ? 'draw' : winner === playerId ? 'win' : 'loss' }));
}

// ------------------------------------------------------------------ virada da semana

/**
 * Fecha uma semana: em cada grupo os primeiros sobem e os últimos caem; quem já tinha liga
 * antes da semana começar e não jogou nenhuma ranked nela cai uma divisão. Idempotente
 * (`ranked_weeks`): rodar de novo não muda nada.
 */
export async function closeRankedWeek(db: D1Database, week: string, now: number): Promise<{ closed: boolean; subiram: number; cairam: number }> {
  if (now < fimDaSemana(week)) return { closed: false, subiram: 0, cairam: 0 };
  if (await db.prepare('SELECT 1 AS x FROM ranked_weeks WHERE week = ?').bind(week).first()) return { closed: false, subiram: 0, cairam: 0 };
  const grupos = await db.prepare('SELECT id, league FROM ranked_groups WHERE week = ?').bind(week).all<{ id: number; league: number }>();
  const stmts = [db.prepare('INSERT INTO ranked_weeks (week, closed_at) VALUES (?, ?)').bind(week, now)];
  let subiram = 0;
  let cairam = 0;
  for (const g of grupos.results) {
    for (const f of fecharGrupo(await groupRows(db, g.id), g.league)) {
      if (f.result === 'subiu') subiram++;
      if (f.result === 'caiu') cairam++;
      stmts.push(
        db.prepare('UPDATE ranked_entries SET result = ?, new_league = ?, new_division = ? WHERE week = ? AND player_id = ?').bind(f.result, f.newLeague, f.newDivision, week, f.playerId),
      );
      // A liga só muda se ainda for a da semana (não desfaz nada que tenha mudado depois).
      if (f.result !== 'ficou')
        stmts.push(db.prepare('UPDATE ranked_players SET league = ?, division = ? WHERE player_id = ? AND league = ?').bind(f.newLeague, f.newDivision, f.playerId, g.league));
    }
  }
  // Quem não jogou na semana (e já tinha liga quando ela começou) cai uma divisão (da 1, para a 3 da liga de baixo).
  const inicio = fimDaSemana(week) - 7 * 86_400_000;
  stmts.push(
    db
      .prepare(
        `UPDATE ranked_players SET
           league = CASE WHEN division > 1 THEN league ELSE league - 1 END,
           division = CASE WHEN division > 1 THEN division - 1 ELSE ${DIVISOES} END
         WHERE (league > 0 OR division > 1) AND league <= ? AND placed_at IS NOT NULL AND placed_at < ?
           AND player_id NOT IN (SELECT player_id FROM ranked_entries WHERE week = ?)`,
      )
      .bind(LIGA_MAX, inicio, week),
  );
  try {
    await db.batch(stmts);
  } catch (e) {
    if (isUniqueViolation(e)) return { closed: false, subiram: 0, cairam: 0 }; // outra execução fechou antes
    throw e;
  }
  return { closed: true, subiram, cairam };
}

/** Fecha todas as semanas passadas ainda abertas (a virada e, de reserva, o cron diário). */
export async function closePendingRankedWeeks(db: D1Database, now: Date): Promise<string[]> {
  const atual = semanaDe(now);
  const rows = await db
    .prepare('SELECT DISTINCT week FROM ranked_matches WHERE week < ? AND week NOT IN (SELECT week FROM ranked_weeks) ORDER BY week')
    .bind(atual)
    .all<{ week: string }>();
  const fechadas: string[] = [];
  for (const r of rows.results) if ((await closeRankedWeek(db, r.week, now.getTime())).closed) fechadas.push(r.week);
  if (fechadas.length) await registrarPrimeiros(db, fechadas[fechadas.length - 1], now.getTime());
  await gravarTemporada(db, now.getTime());
  return fechadas;
}

// ------------------------------------------------------------------ selos e temporada

/**
 * "1º a chegar": para cada liga de Platina para cima que ainda não tem dono, o jogador que está nela
 * (ou acima) agora fica com ela. Empate na mesma virada: a liga e a divisão mais altas, depois o rating.
 * Idempotente (`INSERT OR IGNORE`, uma linha por liga).
 */
export async function registrarPrimeiros(db: D1Database, week: string, now: number): Promise<number[]> {
  const ja = await db.prepare('SELECT league FROM ranked_firsts').all<{ league: number }>();
  const tem = new Set(ja.results.map((r) => Number(r.league)));
  const novas: number[] = [];
  for (let liga = PRIMEIRA_LIGA_COM_SELO; liga <= LIGA_MAX; liga++) {
    if (tem.has(liga)) continue;
    const quem = await db
      .prepare('SELECT player_id AS id FROM ranked_players WHERE league >= ? ORDER BY league DESC, division DESC, rating DESC, player_id ASC LIMIT 1')
      .bind(liga)
      .first<{ id: string }>();
    if (!quem) break; // ninguém aqui, ninguém acima
    await db.prepare('INSERT OR IGNORE INTO ranked_firsts (league, player_id, week, at) VALUES (?, ?, ?, ?)').bind(liga, quem.id, week, now).run();
    novas.push(liga);
  }
  return novas;
}

/** Quando a temporada acaba, grava o elo de todo mundo que tem liga. Idempotente. */
export async function gravarTemporada(db: D1Database, now: number): Promise<boolean> {
  if (now < FIM_TEMPORADA) return false;
  if (await db.prepare('SELECT 1 AS x FROM ranked_seasons WHERE season = ? LIMIT 1').bind(TEMPORADA_ATUAL).first()) return false;
  await db
    .prepare(
      `INSERT OR IGNORE INTO ranked_seasons (season, player_id, league, division, rating, at)
       SELECT ?, player_id, league, division, rating, ? FROM ranked_players WHERE league IS NOT NULL`,
    )
    .bind(TEMPORADA_ATUAL, now)
    .run();
  return true;
}

export interface SelosJogador {
  /** Terminou a MD3 nas primeiras semanas. */
  fundador: boolean;
  /** Ligas em que foi o primeiro a chegar. */
  primeiros: number[];
  /** Elo final de cada temporada que já acabou. */
  temporadas: { season: number; league: number; division: number }[];
}

export async function selosDe(db: D1Database, playerId: string): Promise<SelosJogador> {
  const [c, p, t] = await Promise.all([
    db.prepare('SELECT placed_at AS placedAt FROM ranked_players WHERE player_id = ?').bind(playerId).first<{ placedAt: number | null }>(),
    db.prepare('SELECT league FROM ranked_firsts WHERE player_id = ? ORDER BY league').bind(playerId).all<{ league: number }>(),
    db.prepare('SELECT season, league, division FROM ranked_seasons WHERE player_id = ? ORDER BY season DESC').bind(playerId).all<{ season: number; league: number; division: number }>(),
  ]);
  return {
    fundador: c?.placedAt != null && Number(c.placedAt) < FUNDADOR_ATE,
    primeiros: p.results.map((r) => Number(r.league)),
    temporadas: t.results.map((r) => ({ season: Number(r.season), league: Number(r.league), division: Number(r.division) })),
  };
}

/** Os donos do "1º a chegar" de cada liga, da mais alta para a mais baixa. */
export async function primeirosDasLigas(db: D1Database): Promise<{ league: number; nickname: string; avatar: string | null; at: number }[]> {
  const r = await db
    .prepare(`SELECT f.league AS league, p.nickname AS nickname, ${avatarSql('f.player_id')} AS avatar, f.at AS at FROM ranked_firsts f JOIN players p ON p.id = f.player_id ORDER BY f.league DESC`)
    .all<{ league: number; nickname: string; avatar: string | null; at: number }>();
  return r.results.map((x) => ({ ...x, league: Number(x.league), at: Number(x.at), avatar: x.avatar ?? null }));
}

/** Os que mais pontuaram na semana, em qualquer liga (a liga mais alta desempata). */
export async function topDaSemana(db: D1Database, week: string, limit = 3) {
  const r = await db
    .prepare(
      `SELECT p.nickname AS nickname, ${avatarSql('e.player_id')} AS avatar, r.league AS league, r.division AS division, e.points AS points, e.wins AS wins, e.games AS games
       FROM ranked_entries e JOIN players p ON p.id = e.player_id JOIN ranked_players r ON r.player_id = e.player_id
       WHERE e.week = ? AND e.points > 0 AND r.league IS NOT NULL
       ORDER BY e.points DESC, r.league DESC, r.division DESC, e.wins DESC, e.player_id ASC LIMIT ?`,
    )
    .bind(week, limit)
    .all<{ nickname: string; avatar: string | null; league: number; division: number; points: number; wins: number; games: number }>();
  return r.results.map((x) => ({ ...x, avatar: x.avatar ?? null, league: Number(x.league), division: Number(x.division), points: Number(x.points), wins: Number(x.wins), games: Number(x.games) }));
}

/** Quem trocou de liga para cima na última virada (a semana fechada mais recente), da liga mais alta para baixo. */
export async function subiramDeLiga(db: D1Database, limit = 6) {
  const ultima = await db.prepare('SELECT week FROM ranked_weeks ORDER BY week DESC LIMIT 1').first<{ week: string }>();
  if (!ultima) return { week: null as string | null, rows: [] };
  const r = await db
    .prepare(
      `SELECT p.nickname AS nickname, ${avatarSql('e.player_id')} AS avatar, e.league AS de, e.new_league AS para, e.new_division AS division
       FROM ranked_entries e JOIN players p ON p.id = e.player_id
       WHERE e.week = ? AND e.new_league > e.league
       ORDER BY e.new_league DESC, e.new_division DESC, e.points DESC, e.player_id ASC LIMIT ?`,
    )
    .bind(ultima.week, limit)
    .all<{ nickname: string; avatar: string | null; de: number; para: number; division: number }>();
  return { week: ultima.week, rows: r.results.map((x) => ({ ...x, avatar: x.avatar ?? null, de: Number(x.de), para: Number(x.para), division: Number(x.division) })) };
}
