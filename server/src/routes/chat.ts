import type { Context, Hono } from 'hono';
import type { D1Database, DurableObjectNamespace } from '@cloudflare/workers-types';
import type { PlayerRow } from '../db';
import { LIGA_MAX } from '../core/leagues';
import { nicknameKey } from '../core/nickname';
import type { PapoAtt, PapoMsg } from '../papo/host';
import { prazoTexto, registrarAcao } from '../core/admin-log';

/**
 * Chat global do site (as mensagens vivem no Durable Object GlobalChat; aqui ficam as regras de
 * quem pode escrever, as denúncias e os silenciados).
 *
 *   POST /api/chat/ticket          ingresso do WebSocket (sem conta: só leitura)
 *   POST /api/chat/report  {id}    denuncia uma mensagem (com conta)
 *   POST /api/chat/mute    {nickname, days}   só o dono: silencia (days 0 = para sempre)
 *   POST /api/chat/unmute  {nickname}         só o dono
 *   GET  /api/admin/chat           só o dono: denúncias abertas e silenciados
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
 * Trava de conta nova: quem é silenciado ou banido não volta na hora com outro apelido. A conta escreve
 * depois de CHAT_IDADE_MS de criada, ou já, se tem o Discord ou o Google vinculado.
 */
/** Tempo mínimo de conta para escrever sem login vinculado (0 = liberado desde o cadastro). */
export const CHAT_IDADE_MS = 86_400_000;
/** Dias de diários jogados para escrever (0 = liberado desde o cadastro). */
export const CHAT_DIARIOS = 0;
/** "Para sempre" = um instante que não chega. */
export const CHAT_SEMPRE = 9_999_999_999_999;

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
  const porApelido = (c: C, nickname: unknown) => {
    const key = typeof nickname === 'string' ? nicknameKey(nickname.slice(0, 64)) : '';
    if (!key || key.startsWith('~')) return null;
    return c.env.DB.prepare('SELECT id, nickname FROM players WHERE nickname_key = ?').bind(key).first<{ id: string; nickname: string }>();
  };

  /** O que a conta pode fazer no chat agora. */
  async function situacao(c: C, player: PlayerRow): Promise<PapoAtt> {
    const agora = deps.now().getTime();
    const ehDono = deps.isOwner(player.nickname);
    const r = await c.env.DB.prepare(
      `SELECT p.created_at AS criada,
              (SELECT COUNT(DISTINCT date) FROM results WHERE player_id = p.id) AS dias,
              (SELECT until FROM chat_mutes WHERE player_id = p.id) AS mudo,
              (SELECT COUNT(*) FROM player_links WHERE player_id = p.id) AS vinculos,
              (SELECT league FROM ranked_players WHERE player_id = p.id) AS liga
       FROM players p WHERE p.id = ?`,
    )
      .bind(player.id)
      .first<{ criada: number; dias: number; mudo: number | null; vinculos: number; liga: number | null }>();
    let motivo: string | undefined;
    if (!r) motivo = 'conta não encontrada';
    else if (r.mudo !== null && r.mudo > agora) motivo = r.mudo >= CHAT_SEMPRE ? 'Você foi silenciado no chat.' : `Você foi silenciado no chat até ${new Date(r.mudo).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit' })}.`;
    else if (!ehDono && Number(r.vinculos) === 0 && agora - r.criada < CHAT_IDADE_MS)
      motivo = 'Contas novas escrevem no chat depois de 1 dia. Para escrever já, vincule o Discord ou o Google na sua conta.';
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

  app.post('/api/chat/mute', async (c) => {
    if (!c.get('player')) return err(c, 401, 'entre na sua conta');
    if (!dono(c)) return err(c, 403, 'só o dono do site silencia no chat');
    const b = (await c.req.json().catch(() => null)) as { nickname?: unknown; days?: unknown } | null;
    const dias = Number(b?.days);
    if (!Number.isFinite(dias) || dias < 0 || dias > 365) return err(c, 400, 'prazo inválido');
    const alvo = await porApelido(c, b?.nickname);
    if (!alvo) return err(c, 404, 'jogador não encontrado');
    if (deps.isOwner(alvo.nickname)) return err(c, 400, 'não dá para silenciar o dono');
    const agora = deps.now().getTime();
    const ate = dias === 0 ? CHAT_SEMPRE : agora + Math.round(dias * 86_400_000);
    await c.env.DB.prepare('INSERT INTO chat_mutes (player_id, until, created_at) VALUES (?, ?, ?) ON CONFLICT (player_id) DO UPDATE SET until = excluded.until, created_at = excluded.created_at')
      .bind(alvo.id, ate, agora)
      .run();
    // Quem foi silenciado tem as denúncias contra ele dadas por resolvidas.
    await c.env.DB.prepare("UPDATE chat_reports SET status = 'resolvida' WHERE author_id = ? AND status = 'aberta'").bind(alvo.id).run();
    if (c.env.PAPO) await naSala(c, '/mudo', { pid: alvo.id }).catch(() => null);
    await registrarAcao(c.env.DB, { adminId: dono(c)!.id, action: 'mute', targetId: alvo.id, targetNick: alvo.nickname, detail: prazoTexto(dias), now: agora });
    return c.json({ ok: true, nickname: alvo.nickname, until: ate });
  });

  app.post('/api/chat/unmute', async (c) => {
    if (!c.get('player')) return err(c, 401, 'entre na sua conta');
    if (!dono(c)) return err(c, 403, 'só o dono do site mexe nos silenciados');
    const b = (await c.req.json().catch(() => null)) as { nickname?: unknown } | null;
    const alvo = await porApelido(c, b?.nickname);
    if (!alvo) return err(c, 404, 'jogador não encontrado');
    await c.env.DB.prepare('DELETE FROM chat_mutes WHERE player_id = ?').bind(alvo.id).run();
    await registrarAcao(c.env.DB, { adminId: dono(c)!.id, action: 'unmute', targetId: alvo.id, targetNick: alvo.nickname, now: deps.now().getTime() });
    return c.json({ ok: true });
  });

  app.get('/api/admin/chat', async (c) => {
    if (!c.get('player')) return err(c, 401, 'entre na sua conta');
    if (!dono(c)) return err(c, 403, 'só o dono do site vê as denúncias');
    const agora = deps.now().getTime();
    const [den, mud] = await Promise.all([
      c.env.DB.prepare(
        `SELECT r.id AS id, r.text AS text, r.msg_at AS msgAt, r.created_at AS at, a.nickname AS author, q.nickname AS reporter,
                (SELECT COUNT(*) FROM chat_reports x WHERE x.author_id = r.author_id) AS total
         FROM chat_reports r JOIN players a ON a.id = r.author_id JOIN players q ON q.id = r.reporter_id
         WHERE r.status = 'aberta' ORDER BY r.created_at DESC LIMIT 100`,
      ).all(),
      c.env.DB.prepare('SELECT p.nickname AS nickname, m.until AS until, m.created_at AS at FROM chat_mutes m JOIN players p ON p.id = m.player_id WHERE m.until > ? ORDER BY m.created_at DESC LIMIT 200')
        .bind(agora)
        .all<{ nickname: string; until: number; at: number }>(),
    ]);
    return c.json({ reports: den.results ?? [], mutes: (mud.results ?? []).map((m) => ({ nickname: m.nickname, at: m.at, until: m.until >= CHAT_SEMPRE ? null : m.until })) });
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
