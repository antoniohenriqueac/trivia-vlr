import type { Context, Hono } from 'hono';
import type { D1Database, DurableObjectNamespace } from '@cloudflare/workers-types';
import type { PlayerRow } from '../db';
import { LIGA_MAX } from '../core/leagues';
import type { PapoAtt, PapoMsg } from '../papo/host';
import { registrarAcao } from '../core/admin-log';

/**
 * Chat global do site (as mensagens vivem no Durable Object GlobalChat; aqui ficam as regras de
 * quem pode escrever e as denúncias).
 *
 *   POST /api/chat/ticket          ingresso do WebSocket (sem conta: só leitura)
 *   POST /api/chat/report  {id}    denuncia uma mensagem (com conta)
 *   GET  /api/admin/chat           só o dono: denúncias abertas (a punição é o banimento, em /api/admin/users)
 *   POST /api/admin/chat/resolve {id}         só o dono: arquiva a denúncia
 */

interface ChatEnv {
  DB: D1Database;
  PAPO?: DurableObjectNamespace;
}
type C = Context<{ Bindings: ChatEnv; Variables: { player: PlayerRow | null } }>;

export interface ChatDeps {
  now: () => Date;
  writeLimit: (c: C, route: string, limit: number, windowSec: number) => Promise<boolean>;
  fotoDe: (db: D1Database, playerId: string) => Promise<string | null>;
  isOwner: (nickname: string) => boolean;
}

/**
 * Trava do chat: só escreve quem tem o Discord ou o Google vinculado (o dono do site escreve sempre, e ele
 * pode liberar contas sem vínculo no admin de usuários).
 * Quem é banido não volta na hora com outro apelido: precisaria de outro login de verdade.
 */
/** Dias de diários jogados para escrever (0 = liberado desde o cadastro). */
export const CHAT_DIARIOS = 0;

export function chatRoutes(app: Hono<{ Bindings: ChatEnv; Variables: { player: PlayerRow | null } }>, deps: ChatDeps) {
  const err = (c: C, status: 400 | 401 | 403 | 404 | 429 | 503, error: string) => c.json({ error }, status);
  const sala = (c: C) => c.env.PAPO!.get(c.env.PAPO!.idFromName('global'));
  const naSala = async (c: C, path: string, body?: unknown) => {
    const r = await sala(c).fetch(`https://papo${path}`, body === undefined ? undefined : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    return { status: r.status, json: (await r.json().catch(() => null)) as Record<string, unknown> | null };
  };
  const dono = (c: C) => {
    const p = c.get('player');
    return p && deps.isOwner(p.nickname) ? p : null;
  };
  /** O que a conta pode fazer no chat agora. */
  async function situacao(c: C, player: PlayerRow): Promise<PapoAtt> {
    const ehDono = deps.isOwner(player.nickname);
    const r = await c.env.DB.prepare(
      `SELECT p.created_at AS criada, p.chat_free AS livre,
              (SELECT COUNT(DISTINCT date) FROM results WHERE player_id = p.id) AS dias,
              (SELECT COUNT(*) FROM player_links WHERE player_id = p.id) AS vinculos,
              (SELECT league FROM ranked_players WHERE player_id = p.id) AS liga
       FROM players p WHERE p.id = ?`,
    )
      .bind(player.id)
      .first<{ criada: number; livre: number; dias: number; vinculos: number; liga: number | null }>();
    let motivo: string | undefined;
    if (!r) motivo = 'conta não encontrada';
    else if (!ehDono && !r.livre && Number(r.vinculos) === 0) motivo = 'Para escrever no chat, vincule o Discord ou o Google na sua conta.';
    else if (!ehDono && r.dias < CHAT_DIARIOS) motivo = `Jogue ${CHAT_DIARIOS} dias de jogos diários para escrever no chat (você tem ${r.dias}).`;
    return { role: 'jogador', pid: player.id, nick: player.nickname, avatar: await deps.fotoDe(c.env.DB, player.id), liga: ehDono ? LIGA_MAX : (r?.liga ?? null), pode: !motivo, motivo, dono: ehDono };
  }

  app.post('/api/chat/ticket', async (c) => {
    if (!c.env.PAPO) return err(c, 503, 'o chat está indisponível agora');
    if (!(await deps.writeLimit(c, 'chat-ticket', 120, 3600))) return err(c, 429, 'muitas tentativas, espere um pouco');
    const player = c.get('player');
    const att: PapoAtt = player ? await situacao(c, player) : { role: 'leitor' };
    const r = await naSala(c, '/ticket', { att });
    if (r.status !== 200 || typeof r.json?.ticket !== 'string') return err(c, 503, 'o chat está indisponível agora');
    return c.json({ ticket: r.json.ticket });
  });

  app.post('/api/chat/report', async (c) => {
    const player = c.get('player');
    if (!player) return err(c, 401, 'entre na sua conta para denunciar');
    if (!c.env.PAPO) return err(c, 503, 'o chat está indisponível agora');
    if (!(await deps.writeLimit(c, 'chat-report', 20, 3600))) return err(c, 429, 'muitas denúncias, espere um pouco');
    const b = (await c.req.json().catch(() => null)) as { id?: unknown } | null;
    const id = Number(b?.id);
    if (!Number.isInteger(id) || id <= 0) return err(c, 400, 'mensagem inválida');
    const r = await naSala(c, `/msg?id=${id}`);
    const m = r.json?.msg as PapoMsg | undefined;
    if (r.status !== 200 || !m) return err(c, 404, 'essa mensagem já saiu do chat');
    if (m.pid === player.id) return err(c, 400, 'essa mensagem é sua');
    await c.env.DB.prepare('INSERT OR IGNORE INTO chat_reports (msg_id, msg_at, text, author_id, reporter_id, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(m.id, m.at, m.text, m.pid, player.id, deps.now().getTime())
      .run();
    return c.json({ ok: true });
  });

  app.get('/api/admin/chat', async (c) => {
    if (!c.get('player')) return err(c, 401, 'entre na sua conta');
    if (!dono(c)) return err(c, 403, 'só o dono do site vê as denúncias');
    const den = await c.env.DB.prepare(
      `SELECT r.id AS id, r.text AS text, r.msg_at AS msgAt, r.created_at AS at, a.nickname AS author, q.nickname AS reporter,
              (SELECT COUNT(*) FROM chat_reports x WHERE x.author_id = r.author_id) AS total
       FROM chat_reports r JOIN players a ON a.id = r.author_id JOIN players q ON q.id = r.reporter_id
       WHERE r.status = 'aberta' ORDER BY r.created_at DESC LIMIT 100`,
    ).all();
    return c.json({ reports: den.results ?? [] });
  });

  app.post('/api/admin/chat/resolve', async (c) => {
    if (!c.get('player')) return err(c, 401, 'entre na sua conta');
    if (!dono(c)) return err(c, 403, 'só o dono do site julga as denúncias');
    const b = (await c.req.json().catch(() => null)) as { id?: unknown } | null;
    const id = Number(b?.id);
    if (!Number.isInteger(id)) return err(c, 400, 'denúncia inválida');
    const den = await c.env.DB.prepare('SELECT r.author_id AS id, p.nickname AS nickname FROM chat_reports r JOIN players p ON p.id = r.author_id WHERE r.id = ?').bind(id).first<{ id: string; nickname: string }>();
    await c.env.DB.prepare("UPDATE chat_reports SET status = 'resolvida' WHERE id = ?").bind(id).run();
    if (den) await registrarAcao(c.env.DB, { adminId: dono(c)!.id, action: 'chat-report-resolve', targetId: den.id, targetNick: den.nickname, detail: 'denúncia do chat arquivada sem punição', now: deps.now().getTime() });
    return c.json({ ok: true });
  });
}
