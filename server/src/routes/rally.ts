import type { Context, Hono } from 'hono';
import type { D1Database } from '@cloudflare/workers-types';
import { RALLY_PINTURAS, RALLY_PRAZO_MS, amostrasDoFantasma, fantasmaCombina, isCarro, isEtapa, lerParciais, tempoValido } from '../core/rally';
import type { PlayerRow } from '../db';

/**
 * Valorun Rally · 1x1 por link. Ver core/rally.ts.
 *
 *   POST /api/rally/desafios                  {etapa, carro, pintura, tempo (ms), parciais?, fantasma} → {code}
 *                                             (precisa de conta)
 *   GET  /api/rally/desafios/:code            o desafio (com a gravação) e os resultados de quem já correu
 *   POST /api/rally/desafios/:code/resultado  {tempo} → os resultados. Guarda o melhor tempo de cada conta.
 *   GET  /api/admin/rally                     só o dono: os números do 1x1 (por link e ao vivo) e os mais recentes
 */
type Env = { Bindings: { DB: D1Database }; Variables: { player: PlayerRow | null } };
type C = Context<Env>;

export const RALLY_CRIAR_PATH = '/api/rally/desafios';
/** O corpo de criar leva a gravação da volta: aceita mais que os 16 KB de sempre. */
export const RALLY_CORPO_MAX = 64 * 1024;

const ALFABETO = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const novoCodigo = () => [...crypto.getRandomValues(new Uint8Array(6))].map((b) => ALFABETO[b % ALFABETO.length]).join('');
const isCodigo = (s: string) => /^[A-HJ-NP-Z2-9]{6}$/.test(s);

interface DesafioRow {
  code: string;
  player_id: string;
  nickname: string;
  etapa: string;
  carro: string;
  pintura: number;
  tempo_ms: number;
  parciais: string;
  fantasma: string;
  criado_em: number;
  expira_em: number;
}

export function rallyRoutes(
  app: Hono<Env>,
  deps: { now: () => Date; limite: (c: C, rota: string, limite: number, janelaS: number) => Promise<boolean>; isOwner?: (nickname: string) => boolean },
) {
  const err = (c: C, status: 400 | 401 | 403 | 404 | 409 | 410 | 429, error: string) => c.json({ error }, status);

  async function lerDesafio(c: C, code: string): Promise<DesafioRow | Response> {
    if (!isCodigo(code)) return err(c, 404, 'desafio não encontrado');
    const d = await c.env.DB.prepare('SELECT * FROM rally_desafios WHERE code = ?').bind(code).first<DesafioRow>();
    if (!d) return err(c, 404, 'desafio não encontrado');
    if (d.expira_em <= deps.now().getTime()) return err(c, 410, 'este desafio expirou');
    return d;
  }

  async function resultados(c: C, code: string, eu: string | null) {
    const { results } = await c.env.DB.prepare(
      'SELECT player_id, nickname, tempo_ms, tentativas FROM rally_resultados WHERE code = ? ORDER BY tempo_ms, criado_em LIMIT 50',
    )
      .bind(code)
      .all<{ player_id: string; nickname: string; tempo_ms: number; tentativas: number }>();
    return results.map((r) => ({ nick: r.nickname, tempo: r.tempo_ms, tentativas: r.tentativas, ...(r.player_id === eu ? { voce: true } : {}) }));
  }

  app.post(RALLY_CRIAR_PATH, async (c) => {
    const player = c.get('player');
    if (!player) return err(c, 401, 'entre na sua conta para desafiar alguém');
    if (!(await deps.limite(c, 'rally-desafio', 30, 3600))) return err(c, 429, 'muitos desafios criados, tente mais tarde');
    const b = ((await c.req.json().catch(() => null)) ?? {}) as Record<string, unknown>;
    if (!isEtapa(b.etapa)) return err(c, 400, 'especial inválido');
    if (!isCarro(b.carro)) return err(c, 400, 'carro inválido');
    const pintura = b.pintura ?? 0;
    if (typeof pintura !== 'number' || !Number.isInteger(pintura) || pintura < 0 || pintura >= RALLY_PINTURAS) return err(c, 400, 'pintura inválida');
    if (!tempoValido(b.etapa, b.tempo)) return err(c, 400, 'tempo inválido');
    const amostras = amostrasDoFantasma(b.fantasma);
    if (amostras === null || !fantasmaCombina(amostras, b.tempo)) return err(c, 400, 'gravação da volta inválida');
    const parciais = lerParciais(b.parciais, b.tempo).join(',');
    const t = deps.now().getTime();
    await c.env.DB.prepare('DELETE FROM rally_desafios WHERE expira_em < ?').bind(t).run();
    for (let i = 0; i < 5; i++) {
      const code = novoCodigo();
      const r = await c.env.DB.prepare(
        `INSERT OR IGNORE INTO rally_desafios (code, player_id, nickname, etapa, carro, pintura, tempo_ms, parciais, fantasma, criado_em, expira_em)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
        .bind(code, player.id, player.nickname, b.etapa, b.carro, pintura, b.tempo, parciais, b.fantasma as string, t, t + RALLY_PRAZO_MS)
        .run();
      if (r.meta.changes) return c.json({ code, expira: t + RALLY_PRAZO_MS }, 201);
    }
    return err(c, 409, 'não deu para criar o desafio, tente de novo');
  });

  app.get('/api/rally/desafios/:code', async (c) => {
    const d = await lerDesafio(c, c.req.param('code').toUpperCase());
    if (d instanceof Response) return d;
    const eu = c.get('player')?.id ?? null;
    c.header('Cache-Control', 'no-store');
    return c.json({
      code: d.code,
      etapa: d.etapa,
      carro: d.carro,
      pintura: d.pintura,
      tempo: d.tempo_ms,
      parciais: d.parciais ? d.parciais.split(',').map(Number) : [],
      fantasma: d.fantasma,
      criador: d.nickname,
      souCriador: eu === d.player_id,
      expira: d.expira_em,
      resultados: await resultados(c, d.code, eu),
    });
  });

  app.post('/api/rally/desafios/:code/resultado', async (c) => {
    const player = c.get('player');
    if (!player) return err(c, 401, 'entre na sua conta para registrar o seu tempo');
    if (!(await deps.limite(c, 'rally-resultado', 60, 3600))) return err(c, 429, 'muitas tentativas, tente mais tarde');
    const d = await lerDesafio(c, c.req.param('code').toUpperCase());
    if (d instanceof Response) return d;
    if (d.player_id === player.id) return err(c, 403, 'o desafio é seu: mande o link para alguém');
    const b = ((await c.req.json().catch(() => null)) ?? {}) as Record<string, unknown>;
    if (!tempoValido(d.etapa, b.tempo)) return err(c, 400, 'tempo inválido');
    await c.env.DB.prepare(
      `INSERT INTO rally_resultados (code, player_id, nickname, tempo_ms, tentativas, criado_em) VALUES (?, ?, ?, ?, 1, ?)
       ON CONFLICT (code, player_id) DO UPDATE SET
         tentativas = tentativas + 1,
         nickname = excluded.nickname,
         criado_em = CASE WHEN excluded.tempo_ms < tempo_ms THEN excluded.criado_em ELSE criado_em END,
         tempo_ms = MIN(tempo_ms, excluded.tempo_ms)`,
    )
      .bind(d.code, player.id, player.nickname, b.tempo, deps.now().getTime())
      .run();
    return c.json({ resultados: await resultados(c, d.code, player.id) });
  });

  /** Painel do dono (#/admin/rally). Os desafios por link somem do D1 quando vencem (30 dias). */
  app.get('/api/admin/rally', async (c) => {
    const p = c.get('player');
    if (!p) return err(c, 401, 'token ausente ou inválido');
    if (!deps.isOwner?.(p.nickname)) return err(c, 403, 'só o dono do site vê estes números');
    const t = deps.now().getTime();
    const semana = t - 7 * 24 * 3600 * 1000;
    const db = c.env.DB;
    const [des, res, viv, pilotos, etapasD, etapasV, recentesD, recentesV] = await Promise.all([
      db.prepare('SELECT COUNT(*) AS n, SUM(criado_em >= ?) AS semana FROM rally_desafios').bind(semana).first<{ n: number; semana: number | null }>(),
      db.prepare('SELECT COUNT(*) AS n, COALESCE(SUM(tentativas), 0) AS tentativas FROM rally_resultados').first<{ n: number; tentativas: number }>(),
      db
        .prepare('SELECT COUNT(*) AS n, SUM(terminou_em >= ?) AS semana, SUM((p1_tempo_ms IS NULL) + (p2_tempo_ms IS NULL)) AS abandonos FROM rally_ao_vivo')
        .bind(semana)
        .first<{ n: number; semana: number | null; abandonos: number | null }>(),
      db
        .prepare(
          `SELECT COUNT(*) AS n FROM (SELECT player_id AS id FROM rally_desafios UNION SELECT player_id FROM rally_resultados
             UNION SELECT p1_id FROM rally_ao_vivo UNION SELECT p2_id FROM rally_ao_vivo)`,
        )
        .first<{ n: number }>(),
      db.prepare('SELECT etapa, COUNT(*) AS n FROM rally_desafios GROUP BY etapa').all<{ etapa: string; n: number }>(),
      db.prepare('SELECT etapa, COUNT(*) AS n FROM rally_ao_vivo GROUP BY etapa').all<{ etapa: string; n: number }>(),
      db
        .prepare(
          `SELECT d.code, d.nickname, d.etapa, d.carro, d.tempo_ms, d.criado_em, d.expira_em,
                  COUNT(r.player_id) AS aceites, COALESCE(SUM(r.tentativas), 0) AS tentativas,
                  (SELECT nickname FROM rally_resultados WHERE code = d.code ORDER BY tempo_ms, criado_em LIMIT 1) AS melhor_nick,
                  MIN(r.tempo_ms) AS melhor_tempo
             FROM rally_desafios d LEFT JOIN rally_resultados r ON r.code = d.code
            GROUP BY d.code ORDER BY d.criado_em DESC LIMIT 30`,
        )
        .all<{ code: string; nickname: string; etapa: string; carro: string; tempo_ms: number; criado_em: number; expira_em: number; aceites: number; tentativas: number; melhor_nick: string | null; melhor_tempo: number | null }>(),
      db
        .prepare('SELECT * FROM rally_ao_vivo ORDER BY terminou_em DESC, id DESC LIMIT 30')
        .all<{ code: string; rodada: number; etapa: string; carro: string; p1_id: string; p1_nick: string; p1_tempo_ms: number | null; p2_id: string; p2_nick: string; p2_tempo_ms: number | null; vencedor_id: string | null; terminou_em: number }>(),
    ]);
    const porEtapa = new Map<string, { etapa: string; desafios: number; corridas: number }>();
    const da = (e: string) => porEtapa.get(e) ?? porEtapa.set(e, { etapa: e, desafios: 0, corridas: 0 }).get(e)!;
    for (const r of etapasD.results) da(r.etapa).desafios = r.n;
    for (const r of etapasV.results) da(r.etapa).corridas = r.n;
    return c.json({
      resumo: {
        desafios: des?.n ?? 0,
        desafiosSemana: des?.semana ?? 0,
        aceites: res?.n ?? 0,
        tentativas: res?.tentativas ?? 0,
        corridas: viv?.n ?? 0,
        corridasSemana: viv?.semana ?? 0,
        abandonos: viv?.abandonos ?? 0,
        pilotos: pilotos?.n ?? 0,
      },
      porEtapa: [...porEtapa.values()].sort((a, b) => b.desafios + b.corridas - (a.desafios + a.corridas) || a.etapa.localeCompare(b.etapa)),
      desafios: recentesD.results.map((d) => ({
        code: d.code,
        nick: d.nickname,
        etapa: d.etapa,
        carro: d.carro,
        tempo: d.tempo_ms,
        criadoEm: d.criado_em,
        expiraEm: d.expira_em,
        aceites: d.aceites,
        tentativas: d.tentativas,
        melhor: d.melhor_nick && d.melhor_tempo != null ? { nick: d.melhor_nick, tempo: d.melhor_tempo } : null,
      })),
      corridas: recentesV.results.map((r) => ({
        code: r.code,
        rodada: r.rodada,
        etapa: r.etapa,
        carro: r.carro,
        pilotos: [
          { nick: r.p1_nick, tempo: r.p1_tempo_ms, venceu: r.vencedor_id === r.p1_id },
          { nick: r.p2_nick, tempo: r.p2_tempo_ms, venceu: r.vencedor_id === r.p2_id },
        ],
        quando: r.terminou_em,
      })),
    });
  });
}
