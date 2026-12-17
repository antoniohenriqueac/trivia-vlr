import type { D1Database } from '@cloudflare/workers-types';
import { DIAS_INDICADO, TODAS_SKINS, idSkin, skinsBatidas, type ProgressoSkins } from '../../src/game/skins';
import { sequenciaDe } from '../../src/game/streak';
import { EXCLUSIVOS_PIXEL } from '../../src/game/avatar-pixel';
import { todayBRT } from './core/dates';
import { degrau } from './core/leagues';

/**
 * Skins do avatar no servidor: os números do jogador que as metas olham e o que ele já ganhou
 * (tabela player_skins). As metas em si ficam em src/game/skins.ts, que o site também usa.
 */

/**
 * Dias em que a conta terminou pelo menos um jogo diário (o foguinho): os do ranking (Trivia, Jogador do
 * dia, Top 5, Mapas) e os anotados em acertos_diarios (Linha do tempo, Conexões, Trajetória, Maior ou menor, Flash), vencidos ou não.
 */
export function diasJogados(db: D1Database, playerId: string) {
  return db.prepare('SELECT date FROM results WHERE player_id = ?1 UNION SELECT date FROM acertos_diarios WHERE player_id = ?1').bind(playerId).all<{ date: string }>();
}

export async function progressoDe(db: D1Database, playerId: string, agora: number): Promise<ProgressoSkins> {
  const datas = diasJogados(db, playerId);
  const r = await db
    .prepare(
      `SELECT (SELECT COUNT(DISTINCT date) FROM results WHERE player_id = ?1) AS dias,
              (SELECT COUNT(*) FROM live_results WHERE player_id = ?1 AND outcome = 'win') AS v1x1,
              (SELECT games FROM ranked_players WHERE player_id = ?1) AS jrank,
              (SELECT wins FROM ranked_players WHERE player_id = ?1) AS vrank,
              (SELECT league FROM ranked_players WHERE player_id = ?1) AS liga,
              (SELECT division FROM ranked_players WHERE player_id = ?1) AS divisao,
              (SELECT COUNT(*) FROM friendships WHERE (player_lo = ?1 OR player_hi = ?1) AND status = 'accepted') AS amigos,
              (SELECT COUNT(*) FROM referrals f WHERE f.inviter_id = ?1
                 AND (SELECT COUNT(DISTINCT date) FROM results WHERE player_id = f.invited_id) >= ${DIAS_INDICADO}) AS indicados`,
    )
    .bind(playerId)
    .first<Record<Exclude<keyof ProgressoSkins, 'seguidos' | 'degrau'> | 'divisao', number | null>>();
  // O recorde de dias seguidos (o foguinho): uma vez batido, não se perde.
  const seguidos = sequenciaDe(((await datas).results ?? []).map((x) => x.date), todayBRT(new Date(agora))).best;
  return { dias: r?.dias ?? 0, seguidos, v1x1: r?.v1x1 ?? 0, jrank: r?.jrank ?? 0, vrank: r?.vrank ?? 0, liga: r?.liga ?? -1, degrau: r?.liga == null ? -1 : degrau(r.liga, r.divisao ?? 1), amigos: r?.amigos ?? 0, indicados: r?.indicados ?? 0 };
}

/** O dono do site liberou tudo para esta conta (skins e prêmios do passe), como na conta dele. */
export const tudoLiberado = async (db: D1Database, playerId: string) =>
  !!(await db.prepare('SELECT all_unlocked AS x FROM players WHERE id = ?').bind(playerId).first<{ x: number }>())?.x;

/**
 * O progresso e as skins do jogador, já guardando as que ele acabou de ganhar (`novas`).
 * `tudo`: o dono do site tem todas (para testar e mostrar), e as contas que ele liberou (`tudoLiberado`).
 */
export async function skinsDe(db: D1Database, playerId: string, agora: number, tudo = false): Promise<{ progress: ProgressoSkins; owned: string[]; novas: string[] }> {
  const [progress, r] = await Promise.all([progressoDe(db, playerId, agora), db.prepare('SELECT skin FROM player_skins WHERE player_id = ?').bind(playerId).all<{ skin: string }>()]);
  // As peças do passe ("px:…") ficam na mesma tabela, mas têm a sua própria lista (core/passe.ts).
  const tinha = new Set((r.results ?? []).map((x) => x.skin).filter((s) => !s.startsWith('px:')));
  // O personagem exclusivo que também é prêmio do passe: quem liberou pelo passe ("px:especial:…") tem a skin.
  for (const x of r.results ?? []) {
    const ex = x.skin.startsWith('px:especial:') ? `exclusivo:${x.skin.slice('px:especial:'.length)}` : '';
    if (ex && EXCLUSIVOS_PIXEL.some((e) => e.id === ex)) tinha.add(ex);
  }
  const novas = skinsBatidas(progress).filter((s) => !tinha.has(s));
  if (novas.length) await db.batch(novas.map((s) => db.prepare("INSERT OR IGNORE INTO player_skins (player_id, skin, origem, created_at) VALUES (?, ?, 'meta', ?)").bind(playerId, s, agora)));
  // As exclusivas (liberadas pelo dono no painel) também ficam em player_skins, com origem 'admin'.
  const owned = tudo ? [...TODAS_SKINS.map((x) => idSkin(x.peca, x.i)), ...EXCLUSIVOS_PIXEL.map((x) => x.id)] : [...tinha, ...novas];
  return { progress, owned, novas };
}
