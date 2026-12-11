import { DONO_KEY, FORA_DOS_RANKINGS } from '../core/nickname';
import type { Context, Hono } from 'hono';
import type { D1Database } from '@cloudflare/workers-types';
import { addDays } from '../../../src/game/daily';
import { DIFICULDADES, estadoMapas, revelar, rodadaPublica } from '../../../src/game/mapas';
import { loadCalendar } from '../core/calendar';
import { GRACE_HOURS, isDateKey, msSinceMidnightBRT, todayBRT, weekRange } from '../core/dates';
import { SEMANAL_INICIO, idsMapas, mapasDaSemanaJogo } from '../core/mapas';
import { insertResult, isUniqueViolation } from '../db';
import { avatarSql } from '../ranked/store';

/**
 * Desafio semanal de mapas (regras da Extrema: mapa escondido, palpite [x, y, mapa]).
 * As mesmas 5 fotos para todo mundo de segunda a domingo (Brasília). Uma tentativa por
 * apelido. Durante a semana nada é revelado: a rodada vem sem mapa e sem posição, e o envio
 * devolve só o total e a posição. Com a semana fechada sai a revelação (respostas, os seus
 * palpites e o mapa de calor). Fica fora do Geral e das contagens das diárias.
 */

export const MODO_SEMANAL = 'mapas_semanal';
const MULT = DIFICULDADES.extrema.mult;
const GRACE_MS = GRACE_HOURS * 3_600_000;

type Env = { Bindings: { DB: D1Database }; Variables: any };
type Player = { id: string; nickname: string } | null;

export interface SemanalDeps {
  now: () => Date;
  memoryLimit: (c: Context, route: string, limit: number, windowMs: number) => Promise<boolean>;
  writeLimit: (c: Context, route: string, limit: number, windowSec: number, cost?: number) => Promise<boolean>;
}

/** Situação de uma semana agora: inválida, futura, aberta (aceita jogo e envio) ou fechada (revelada). */
export function situacaoSemana(semana: string, now: Date): 'invalida' | 'futura' | 'aberta' | 'fechada' {
  if (!isDateKey(semana) || weekRange(semana).from !== semana || semana < SEMANAL_INICIO) return 'invalida';
  const hoje = todayBRT(now);
  const atual = weekRange(hoje).from;
  if (semana > atual) return 'futura';
  if (semana === atual) return 'aberta';
  // Tolerância na virada (segunda de madrugada) para quem estava no meio.
  if (addDays(semana, 7) === hoje && msSinceMidnightBRT(now) < GRACE_MS) return 'aberta';
  return 'fechada';
}

const err = (c: Context, status: 400 | 401 | 403 | 404 | 409 | 422 | 429, msg: string) => c.json({ error: msg }, status);

async function posicao(db: D1Database, semana: string, raw: number, criado: number) {
  const r = await db
    .prepare(`SELECT COUNT(*) AS n FROM results WHERE mode = ? AND date = ? AND player_id ${FORA_DOS_RANKINGS} AND (raw_score > ? OR (raw_score = ? AND created_at < ?))`)
    .bind(MODO_SEMANAL, semana, raw, raw, criado)
    .first<{ n: number }>();
  return Number(r?.n ?? 0) + 1;
}

const contar = async (db: D1Database, semana: string) =>
  Number((await db.prepare('SELECT COUNT(*) AS n FROM results WHERE mode = ? AND date = ?').bind(MODO_SEMANAL, semana).first<{ n: number }>())?.n ?? 0);

async function meu(db: D1Database, player: Player, semana: string) {
  if (!player) return null;
  return db
    .prepare('SELECT raw_score, score, data, created_at FROM results WHERE player_id = ? AND mode = ? AND date = ?')
    .bind(player.id, MODO_SEMANAL, semana)
    .first<{ raw_score: number; score: number; data: string; created_at: number }>();
}

export function semanalRoutes(app: Hono<Env>, deps: SemanalDeps) {
  const cal = (c: Context) => loadCalendar(c.env.DB, deps.now());

  /** Semana corrente (para o cliente não depender do próprio relógio). */
  app.get('/api/mapas/semanal', async (c) => {
    const now = deps.now();
    const semana = weekRange(todayBRT(now)).from;
    const player = c.get('player') as Player;
    const m = await meu(c.env.DB, player, semana);
    const anterior = addDays(semana, -7);
    return c.json({
      semana,
      fimEm: Date.parse(`${addDays(semana, 7)}T03:00:00Z`),
      jogadores: await contar(c.env.DB, semana),
      anterior: anterior >= SEMANAL_INICIO && situacaoSemana(anterior, now) === 'fechada' ? anterior : null,
      meu: m ? { raw: m.raw_score, score: m.score, rank: await posicao(c.env.DB, semana, m.raw_score, m.created_at) } : null,
    });
  });

  /** Uma rodada (foto sem mapa e sem posição). Só a semana aberta. */
  app.post('/api/play/mapas/semanal', async (c) => {
    if (!(await deps.memoryLimit(c, 'msemanal', 90, 60_000))) return err(c, 429, 'muitas jogadas, espere um pouco');
    const body = ((await c.req.json().catch(() => null)) ?? {}) as { semana?: unknown; rodada?: unknown };
    const semana = typeof body.semana === 'string' ? body.semana : '';
    const sit = situacaoSemana(semana, deps.now());
    if (sit !== 'aberta') return err(c, sit === 'fechada' ? 422 : 404, sit === 'fechada' ? 'essa semana já fechou' : 'semana inexistente');
    const locais = mapasDaSemanaJogo(semana, await cal(c));
    const i = typeof body.rodada === 'number' && Number.isInteger(body.rodada) ? body.rodada : -1;
    if (i < 0 || i >= locais.length) return err(c, 404, 'rodada inexistente');
    return c.json({ semana, total: locais.length, rodada: i, atual: rodadaPublica(locais[i], true) });
  });

  /** Envio dos 5 palpites [x, y, mapa]. Devolve SÓ o total e a posição. */
  app.post('/api/mapas/semanal/:semana/submit', async (c) => {
    const player = c.get('player') as Player;
    if (!player) return err(c, 401, 'crie um apelido antes de enviar');
    if (!(await deps.writeLimit(c, 'submit', 40, 3600))) return err(c, 429, 'muitos envios deste IP, tente mais tarde');
    const semana = c.req.param('semana');
    const now = deps.now();
    const sit = situacaoSemana(semana, now);
    if (sit !== 'aberta') return err(c, 422, sit === 'fechada' ? 'essa semana já fechou' : 'semana inválida');
    const db = c.env.DB;
    if (await meu(db, player, semana)) return err(c, 409, 'você já jogou o desafio desta semana');
    const body = (await c.req.json().catch(() => null)) as { palpites?: unknown } | null;
    const locais = mapasDaSemanaJogo(semana, await cal(c));
    const v = estadoMapas(locais, 'foto', body?.palpites, idsMapas);
    if (!v.ok) return err(c, 422, v.error);
    if (!v.view.done) return err(c, 422, `envie os ${locais.length} palpites`);
    if (v.view.rodadas.some((r) => r.palpite !== null && r.palpite.length !== 3)) return err(c, 422, 'cada palpite precisa do mapa escolhido');
    const raw = v.view.score * MULT;
    const t = now.getTime();
    try {
      await insertResult(db, {
        playerId: player.id,
        mode: MODO_SEMANAL as never,
        date: semana,
        score: Math.round(raw / 10),
        rawScore: raw,
        won: null,
        attempts: null,
        data: { ids: locais.map((l) => l.id), palpites: v.view.rodadas.map((r) => r.palpite), pontos: v.view.rodadas.map((r) => r.pontos * MULT) },
        final: true,
        now: t,
      });
    } catch (e) {
      if (isUniqueViolation(e)) return err(c, 409, 'você já jogou o desafio desta semana');
      throw e;
    }
    return c.json({ semana, raw, score: Math.round(raw / 10), rank: await posicao(db, semana, raw, t), jogadores: await contar(db, semana) }, 201);
  });

  /** Ranking da semana (top 50) e a posição de quem pede. */
  app.get('/api/mapas/semanal/:semana/ranking', async (c) => {
    const semana = c.req.param('semana');
    const sit = situacaoSemana(semana, deps.now());
    if (sit === 'invalida' || sit === 'futura') return err(c, 404, 'semana inexistente');
    const db = c.env.DB;
    const rows = await db
      .prepare(
        `SELECT p.nickname, r.raw_score, ${avatarSql('p.id')} AS avatar FROM results r JOIN players p ON p.id = r.player_id
         WHERE r.mode = ? AND r.date = ? AND p.nickname_key <> '${DONO_KEY}' ORDER BY r.raw_score DESC, r.created_at ASC LIMIT 50`,
      )
      .bind(MODO_SEMANAL, semana)
      .all<{ nickname: string; raw_score: number; avatar: string | null }>();
    const m = await meu(db, c.get('player') as Player, semana);
    c.header('Cache-Control', 'private, no-store'); // depende de quem pede (o token)
    return c.json({
      semana,
      fechada: sit === 'fechada',
      jogadores: await contar(db, semana),
      top: (rows.results ?? []).map((r, i) => ({ rank: i + 1, nickname: r.nickname, raw: r.raw_score, avatar: r.avatar ?? null })),
      meu: m ? { raw: m.raw_score, rank: await posicao(db, semana, m.raw_score, m.created_at) } : null,
    });
  });

  /** Revelação: só com a semana fechada. Respostas, os palpites de quem pede e o mapa de calor. */
  app.get('/api/mapas/semanal/:semana/revelacao', async (c) => {
    const semana = c.req.param('semana');
    const sit = situacaoSemana(semana, deps.now());
    if (sit === 'invalida' || sit === 'futura') return err(c, 404, 'semana inexistente');
    if (sit !== 'fechada') return err(c, 403, 'a revelação sai quando a semana fechar');
    const db = c.env.DB;
    const locais = mapasDaSemanaJogo(semana, await cal(c));
    const ids = locais.map((l) => l.id).join();
    const linhas = await db
      .prepare('SELECT data FROM results WHERE mode = ? AND date = ? ORDER BY id DESC LIMIT 300')
      .bind(MODO_SEMANAL, semana)
      .all<{ data: string }>();
    const pal: [number, number][][] = locais.map(() => []);
    const acertouMapa = locais.map(() => 0);
    for (const l of linhas.results ?? []) {
      try {
        const d = JSON.parse(l.data) as { ids?: string[]; palpites?: unknown[] };
        if (!Array.isArray(d.palpites) || d.ids?.join() !== ids) continue;
        d.palpites.forEach((p, i) => {
          if (!Array.isArray(p) || typeof p[0] !== 'number' || typeof p[1] !== 'number' || !pal[i]) return;
          if (p[2] !== locais[i].mapa) return; // mapa errado: o ponto não é deste minimapa
          acertouMapa[i]++;
          pal[i].push([Math.round(p[0] * 1000) / 1000, Math.round(p[1] * 1000) / 1000]);
        });
      } catch {
        /* linha corrompida: ignora */
      }
    }
    const m = await meu(db, c.get('player') as Player, semana);
    let meus: unknown = null;
    if (m) {
      try {
        const d = JSON.parse(m.data) as { ids?: string[]; palpites?: unknown };
        if (d.ids?.join() === ids) meus = locais.map((l, i) => revelar(l, ((d.palpites as unknown[])?.[i] ?? null) as never));
      } catch {
        meus = null;
      }
    }
    c.header('Cache-Control', 'private, no-store'); // traz os palpites de quem pede: nada de cache por URL
    return c.json({
      semana,
      jogadores: await contar(db, semana),
      rodadas: locais.map((l, i) => ({ ...revelar(l, null), palpite: undefined, dist: undefined, pontos: undefined, palpites: pal[i], acertaramMapa: acertouMapa[i] })),
      meus,
      meu: m ? { raw: m.raw_score, rank: await posicao(db, semana, m.raw_score, m.created_at) } : null,
    });
  });
}
