import type { D1Database } from '@cloudflare/workers-types';
import { pixelDoNick } from '../../../src/game/avatar';
import { lerPixel } from '../../../src/game/avatar-pixel';
import { addDays, msUntilNextDaily } from '../../../src/game/daily';
import {
  MARCA_LEGADO,
  PONTOS_MISSAO_DIA,
  PONTOS_MISSAO_SEMANA,
  PONTOS_POR_NIVEL,
  TODOS_PREMIOS,
  NIVEL_DO_PREMIO,
  premiosAteNivel,
  idPremio,
  missoesDaSemana,
  missoesDoDia,
  nivelDoPasse,
  premiosDoBoneco,
  progressoMissao,
  type FeitoPasse,
  JOGOS_DE_ACERTO,
  type JogoDeAcerto,
  type Missao,
} from '../../../src/game/passe';
import { RANKED_DUPLAS_RESULT_MODE, RANKED_RESULT_MODE } from '../live/engine';
import { todayBRT, weekRange } from './dates';
import { MODES_POR_ENVIO as MODES } from './modes';

/**
 * Passe no servidor: as missões completadas (tabela passe_missoes), os pontos (a soma dela) e os
 * prêmios liberados (player_skins, ids "px:…"). Nada é contado no aparelho: o progresso sai dos
 * jogos diários (results) e das partidas ao vivo (live_results) do jogador, e a missão completa é
 * gravada quando ele abre o passe (as de ontem e da semana passada ainda valem, para não perder
 * o que foi feito perto da virada).
 */

interface Conta {
  id: string;
  nickname: string;
}

/**
 * Guarda, uma vez por conta, as peças do passe que ela já vestia antes de ele existir: as do avatar
 * salvo (o de agora e o último pixel) ou, sem nenhum, as do boneco sorteado pelo apelido. Ninguém
 * perde a roupa que já usava. Tem que rodar antes de qualquer troca de avatar.
 */
export async function garantirLegado(db: D1Database, conta: Conta, agora: number): Promise<void> {
  if (await db.prepare('SELECT 1 AS x FROM player_skins WHERE player_id = ? AND skin = ?').bind(conta.id, MARCA_LEGADO).first()) return;
  const r = await db.prepare('SELECT avatar_custom, avatar_pixel FROM players WHERE id = ?').bind(conta.id).first<{ avatar_custom: string | null; avatar_pixel: string | null }>();
  const salvos = [lerPixel(r?.avatar_custom), lerPixel(r?.avatar_pixel)].filter((b) => !!b);
  const bonecos = salvos.length ? salvos : [pixelDoNick(conta.nickname)];
  const ids = [...new Set(bonecos.flatMap((b) => premiosDoBoneco(b!))), MARCA_LEGADO];
  await db.batch(ids.map((id) => db.prepare("INSERT OR IGNORE INTO player_skins (player_id, skin, origem, created_at) VALUES (?, ?, 'legado', ?)").bind(conta.id, id, agora)));
}

/** Os prêmios do passe que a conta tem (liberados pelo passe ou guardados de antes dele). */
export async function premiosDe(db: D1Database, playerId: string): Promise<string[]> {
  const r = await db.prepare("SELECT skin FROM player_skins WHERE player_id = ? AND (skin LIKE 'px:%' OR skin LIKE 'exclusivo:%')").bind(playerId).all<{ skin: string }>();
  // O personagem que o dono liberou pelo painel ("exclusivo:…") vale como o prêmio do passe dele.
  const ids = (r.results ?? []).map((x) => (x.skin.startsWith('exclusivo:') ? `px:especial:${x.skin.slice('exclusivo:'.length)}` : x.skin));
  const eram = new Set((r.results ?? []).map((x) => x.skin));
  return [...new Set(ids)].filter((s) => s !== MARCA_LEGADO && (eram.has(s) || NIVEL_DO_PREMIO.has(s)));
}

/** Modo do ranking → jogo das missões de acerto (Trivia e Mapas não têm acerto). */
const JOGO_DO_MODO: Partial<Record<string, JogoDeAcerto>> = { jogador_do_dia: 'jogador', top5: 'top5' };
const isJogoDeAcerto = (s: string): s is JogoDeAcerto => Object.hasOwn(JOGOS_DE_ACERTO, s);

/** Grava o acerto (ou erro) de um jogo diário fora do ranking; a primeira partida do dia é a que vale. */
export async function anotarAcerto(db: D1Database, playerId: string, jogo: Exclude<JogoDeAcerto, 'jogador' | 'top5'> | 'maiormenor' | 'flash', date: string, won: boolean, t: number) {
  await db.prepare('INSERT OR IGNORE INTO acertos_diarios (player_id, jogo, date, won, created_at) VALUES (?, ?, ?, ?, ?)').bind(playerId, jogo, date, won ? 1 : 0, t).run();
}

/** O que o jogador fez de `desde` (dia) para cá: jogos diários enviados (com o acerto) e partidas ao vivo que ele jogou até o fim. */
async function feitosDesde(db: D1Database, playerId: string, desde: string): Promise<FeitoPasse[]> {
  const [diarias, outras, partidas] = await Promise.all([
    db
      .prepare(`SELECT date, mode, won FROM results WHERE player_id = ? AND mode IN (${MODES.map(() => '?').join(', ')}) AND date >= ?`)
      .bind(playerId, ...MODES, desde)
      .all<{ date: string; mode: string; won: number | null }>(),
    db.prepare('SELECT date, jogo, won FROM acertos_diarios WHERE player_id = ? AND date >= ?').bind(playerId, desde).all<{ date: string; jogo: string; won: number }>(),
    db
      .prepare("SELECT date, mode, outcome FROM live_results WHERE player_id = ? AND date >= ? AND status NOT IN ('abandono', 'desistiu')")
      .bind(playerId, desde)
      .all<{ date: string; mode: string; outcome: string }>(),
  ]);
  return [
    ...(diarias.results ?? []).map((x): FeitoPasse => ({ dia: x.date, tipo: 'diaria', venceu: x.won === 1, ...(JOGO_DO_MODO[x.mode] ? { jogo: JOGO_DO_MODO[x.mode] } : {}) })),
    ...(outras.results ?? []).filter((x) => isJogoDeAcerto(x.jogo)).map((x): FeitoPasse => ({ dia: x.date, tipo: 'diaria', venceu: x.won === 1, jogo: x.jogo as JogoDeAcerto })),
    ...(partidas.results ?? []).map((x): FeitoPasse => ({ dia: x.date, tipo: 'partida', venceu: x.outcome === 'win', rank: x.mode === RANKED_RESULT_MODE || x.mode === RANKED_DUPLAS_RESULT_MODE })),
  ];
}

interface Periodo {
  chave: string;
  de: string;
  ate: string;
  pontos: number;
  missoes: Missao[];
}

const missaoJson = (p: Periodo, feitos: FeitoPasse[], feitas: ReadonlySet<string>) =>
  p.missoes.map((ms) => {
    const done = feitas.has(`${p.chave}:${ms.id}`);
    return { id: ms.id, text: ms.texto, n: ms.n, progress: done ? ms.n : progressoMissao(ms, feitos, p.de, p.ate), done, points: p.pontos };
  });

/**
 * O passe do jogador, já gravando as missões que ele acabou de completar e os prêmios dos níveis
 * que alcançou. `tudo`: o dono do site tem todos os prêmios (para testar e mostrar).
 */
export async function passeDe(db: D1Database, conta: Conta, agora: Date, tudo = false) {
  const t = agora.getTime();
  await garantirLegado(db, conta, t);
  const hoje = todayBRT(agora);
  const semana = weekRange(hoje);
  const ontem = addDays(hoje, -1);
  const passada = weekRange(addDays(semana.from, -1));
  const dia = (d: string): Periodo => ({ chave: `d:${d}`, de: d, ate: d, pontos: PONTOS_MISSAO_DIA, missoes: missoesDoDia(d) });
  const sem = (s: { from: string; to: string }): Periodo => ({ chave: `s:${s.from}`, de: s.from, ate: s.to, pontos: PONTOS_MISSAO_SEMANA, missoes: missoesDaSemana(s.from) });
  const periodos = [dia(hoje), dia(ontem), sem(semana), sem(passada)];
  const chaves = periodos.flatMap((p) => p.missoes.map((ms) => `${p.chave}:${ms.id}`));

  const [feitos, ja] = await Promise.all([
    feitosDesde(db, conta.id, passada.from),
    db
      .prepare(`SELECT chave FROM passe_missoes WHERE player_id = ? AND chave IN (${chaves.map(() => '?').join(', ')})`)
      .bind(conta.id, ...chaves)
      .all<{ chave: string }>(),
  ]);
  const feitas = new Set((ja.results ?? []).map((x) => x.chave));
  const agoraFeitas: { text: string; points: number }[] = [];
  for (const p of periodos)
    for (const ms of p.missoes) {
      const chave = `${p.chave}:${ms.id}`;
      if (feitas.has(chave) || progressoMissao(ms, feitos, p.de, p.ate) < ms.n) continue;
      // Dois pedidos ao mesmo tempo: só um grava (a chave é única), então os pontos não dobram.
      const nova = await db.prepare('INSERT OR IGNORE INTO passe_missoes (player_id, chave, pontos, created_at) VALUES (?, ?, ?, ?) RETURNING chave').bind(conta.id, chave, p.pontos, t).first();
      feitas.add(chave);
      if (nova) agoraFeitas.push({ text: ms.texto, points: p.pontos });
    }

  const soma = await db.prepare('SELECT COALESCE(SUM(pontos), 0) AS p FROM passe_missoes WHERE player_id = ?').bind(conta.id).first<{ p: number }>();
  const points = soma?.p ?? 0;
  const level = nivelDoPasse(points);
  const tinha = new Set(await premiosDe(db, conta.id));
  const liberados = premiosAteNivel(level).map(idPremio).filter((id) => !tinha.has(id));
  if (liberados.length)
    await db.batch(liberados.map((id) => db.prepare("INSERT OR IGNORE INTO player_skins (player_id, skin, origem, created_at) VALUES (?, ?, 'passe', ?)").bind(conta.id, id, t)));

  return {
    points,
    level,
    perLevel: PONTOS_POR_NIVEL,
    /** Os prêmios do passe que a conta tem (ids "px:…"), incluindo os que já vestia antes do passe. */
    owned: tudo ? [...TODOS_PREMIOS] : [...tinha, ...liberados],
    /** Liberados agora (para o site comemorar). */
    unlocked: liberados,
    /** Missões completadas agora. */
    earned: agoraFeitas,
    daily: { date: hoje, endsIn: msUntilNextDaily(agora), missions: missaoJson(periodos[0], feitos, feitas) },
    weekly: { from: semana.from, to: semana.to, endsIn: msUntilNextDaily(agora) + (Date.parse(semana.to) - Date.parse(hoje)), missions: missaoJson(periodos[2], feitos, feitas) },
  };
}
