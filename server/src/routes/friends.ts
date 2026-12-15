import type { Context, Hono } from 'hono';
import type { AvisoTipo } from '../avisos/room';
import type { D1Database, DurableObjectNamespace } from '@cloudflare/workers-types';
import { LIGA_RATING_VISIVEL, degrau, semanaDe } from '../core/leagues';
import { nicknameKey } from '../core/nickname';
import { isLiveMode } from '../live/engine';
import { isRoomCode } from '../live/host';
import { avatarSql } from '../ranked/store';
import { DIAS_INDICADO } from '../../../src/game/skins';
import type { PlayerRow } from '../db';
import {
  ESTADOS_PRESENCA,
  MAX_AMIGOS,
  PRESENCA_BATIDA_MS,
  PRESENCA_ONLINE_MS,
  aceitarAmizade,
  amizade,
  amizadeDireta,
  codigoDeConvite,
  donoDoCodigo,
  amizadesDe,
  apagarConvite,
  baterPresenca,
  convidar,
  convitesPara,
  contarAmizades,
  pedidosRecebidos,
  pedirAmizade,
  removerAmizade,
  sairDoAr,
  amigosNoAr,
  type AmigoRow,
  type EstadoPresenca,
} from '../ranked/friends';

/**
 * Amigos do competitivo:
 *   GET    /api/friends            amigos (por liga, depois pontos da semana) e pedidos recebidos e feitos
 *   POST   /api/friends            { nickname }: pede amizade (se o outro já tinha pedido, vira amizade)
 *   POST   /api/friends/accept     { nickname }: aceita o pedido recebido
 *   POST   /api/friends/remove     { nickname }: desfaz a amizade, recusa ou cancela o pedido
 *   POST   /api/friends/invite     { nickname, code, mode }: chama o amigo para a sala 1x1 que você criou
 *   POST   /api/friends/invite/dismiss  { nickname }: some com o convite que esse amigo mandou (recusou ou já entrou)
 *   GET    /api/friends/link       { code }: o código do meu link de convite (#/convite/<código>)
 *   GET    /api/friends/link/:code (público) quem convidou: { nickname, avatar }
 *   POST   /api/friends/link/:code vira amigo de quem convidou na hora, sem pedido
 *   POST   /api/friends/chat/ticket  { nickname }: ingresso do WebSocket da conversa com esse amigo ({ ticket, room })
 *   POST   /api/me/avisos/ticket  ingresso do WebSocket de avisos em tempo real da conta ({ ticket, room })
 *   POST   /api/presence           { state, room?, ranked? }: "estou com o site aberto" (online | fila | partida | off); só os amigos veem
 */

interface FriendsEnv {
  DB: D1Database;
  DMS?: DurableObjectNamespace;
  AVISOS?: DurableObjectNamespace;
}
type C = Context<{ Bindings: FriendsEnv; Variables: { player: PlayerRow | null } }>;

/** Só conta como indicada a conta criada há no máximo 7 dias quando abre o link. */
export const JANELA_INDICACAO_MS = 7 * 86_400_000;

export interface FriendsDeps {
  now: () => Date;
  writeLimit: (c: C, route: string, limit: number, windowSec: number) => Promise<boolean>;
}

/** O que os outros veem de um jogador na lista: o rating só de quem já o tem visível. */
const publico = (r: AmigoRow) => ({
  nickname: r.nickname,
  avatar: r.avatar ?? null,
  league: r.league,
  division: r.league === null ? null : r.division,
  rating: r.league !== null && r.league >= LIGA_RATING_VISIVEL ? r.rating : null,
  games: r.games,
  wins: r.wins,
  weekPoints: Number(r.weekPoints),
});

export function friendsRoutes(app: Hono<{ Bindings: FriendsEnv; Variables: { player: PlayerRow | null } }>, deps: FriendsDeps) {
  const err = (c: C, status: 400 | 401 | 403 | 404 | 409 | 429 | 503, error: string) => c.json({ error }, status);

  /** Manda um aviso curto para as abas abertas de um jogador. */
  const avisar = (c: C, playerId: string, t: AvisoTipo) =>
    c.env.AVISOS!.get(c.env.AVISOS!.idFromName(playerId)).fetch('https://avisos/push', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ t }) });
  /**
   * Avisa "a lista de amigos mudou" a esses jogadores, sem segurar a resposta (depois dela, com
   * waitUntil). Falhar não faz mal: a lista também é conferida de tempos em tempos.
   */
  const avisarAmigos = async (c: C, ids: string[]) => {
    if (!c.env.AVISOS || !ids.length) return;
    const p = Promise.all(ids.map((id) => avisar(c, id, 'amigos').catch(() => null)));
    let ctx: { waitUntil(p: Promise<unknown>): void } | null = null;
    try {
      ctx = c.executionCtx;
    } catch {
      ctx = null;
    }
    if (ctx) ctx.waitUntil(p);
    else await p;
  };

  /** O jogador do apelido no corpo do pedido (null se não existe). */
  async function alvo(c: C, corpo?: { nickname?: unknown } | null): Promise<{ id: string; nickname: string; fechado: number } | null> {
    const b = corpo !== undefined ? corpo : ((await c.req.json().catch(() => null)) as { nickname?: unknown } | null);
    const key = typeof b?.nickname === 'string' ? nicknameKey(b.nickname.slice(0, 64)) : '';
    // Contas juntadas ficam com uma chave que começa com "~": não são de ninguém.
    if (!key || key.startsWith('~')) return null;
    return c.env.DB.prepare('SELECT id, nickname, friend_requests_off AS fechado FROM players WHERE nickname_key = ?').bind(key).first<{ id: string; nickname: string; fechado: number }>();
  }

  /** A sala da conversa de dois amigos: a mesma para os dois lados. */
  const nomeDaSala = (a: string, b: string) => (a < b ? `${a}:${b}` : `${b}:${a}`);
  const salaId = (c: C, a: string, b: string) => c.env.DMS!.idFromName(nomeDaSala(a, b)).toString();
  const conversa = (c: C, a: string, b: string) => c.env.DMS!.get(c.env.DMS!.idFromName(nomeDaSala(a, b)));

  app.get('/api/friends', async (c) => {
    const player = c.get('player');
    if (!player) return err(c, 401, 'token ausente ou inválido');
    const [rows, convites, pref] = await Promise.all([
      amizadesDe(c.env.DB, player.id, semanaDe(deps.now())),
      convitesPara(c.env.DB, player.id, deps.now().getTime()),
      c.env.DB.prepare('SELECT friend_requests_off AS fechado FROM players WHERE id = ?').bind(player.id).first<{ fechado: number }>(),
    ]);
    const nivel = (r: AmigoRow) => (r.league === null ? -1 : degrau(r.league, r.division));
    const t = deps.now().getTime();
    // Presença: só de amigos aceitos. Offline mostra quando foi visto por último.
    const presenca = (r: AmigoRow) => {
      const online = r.seenAt !== null && r.seenAt > 0 && t - r.seenAt < PRESENCA_ONLINE_MS;
      const emPartida = online && r.state === 'partida';
      return { online, state: online ? (r.state ?? 'online') : null, lastSeen: !online && r.seenAt && r.seenAt > 0 ? r.seenAt : null, ...(emPartida && r.room ? { room: r.room } : {}) };
    };
    const amigos = rows.filter((r) => r.status === 'accepted').sort((a, b) => nivel(b) - nivel(a) || b.weekPoints - a.weekPoints || a.nickname.localeCompare(b.nickname));
    c.header('Cache-Control', 'no-store');
    return c.json({
      max: MAX_AMIGOS,
      /** O jogador aceita receber pedidos de amizade? (desligado, ninguém consegue pedir). */
      acceptRequests: !pref?.fechado,
      /** Convites para um 1x1 que ainda valem. */
      invites: convites.map((i) => ({ nickname: i.nickname, avatar: i.avatar ?? null, code: i.code, mode: i.mode, at: i.at, expiresAt: i.expiresAt })),
      friends: amigos.map((r) => ({ ...publico(r), ...presenca(r), ...(r.unread > 0 ? { unread: Math.min(99, Number(r.unread)) } : {}) })),
      incoming: rows.filter((r) => r.status === 'pending' && r.requestedBy !== player.id).map(publico),
      outgoing: rows.filter((r) => r.status === 'pending' && r.requestedBy === player.id).map(publico),
    });
  });

  app.post('/api/friends', async (c) => {
    const player = c.get('player');
    if (!player) return err(c, 401, 'token ausente ou inválido');
    if (!(await deps.writeLimit(c, 'friends', 30, 3600))) return err(c, 429, 'muitos pedidos de amizade, tente mais tarde');
    const outro = await alvo(c);
    if (!outro) return err(c, 404, 'não achamos nenhum jogador com esse apelido');
    if (outro.id === player.id) return err(c, 400, 'esse é você');
    if ((await contarAmizades(c.env.DB, player.id)) >= MAX_AMIGOS) return err(c, 409, `você já tem ${MAX_AMIGOS} amigos e pedidos; remova algum antes`);
    // Quem desligou os pedidos não recebe pedido novo (aceitar um pedido que ELE fez continua valendo).
    if (outro.fechado && !(await amizade(c.env.DB, player.id, outro.id))) return err(c, 409, `${outro.nickname} não está recebendo pedidos de amizade`);
    const r = await pedirAmizade(c.env.DB, player.id, outro.id, deps.now().getTime());
    await avisarAmigos(c, [outro.id]);
    return c.json({ nickname: outro.nickname, status: r.status });
  });

  /** Liga ou desliga o recebimento de pedidos de amizade. Com `clear`, também recusa os pedidos que estavam esperando. */
  app.post('/api/friends/settings', async (c) => {
    const player = c.get('player');
    if (!player) return err(c, 401, 'token ausente ou inválido');
    const b = (await c.req.json().catch(() => null)) as { acceptRequests?: unknown; clear?: unknown } | null;
    if (typeof b?.acceptRequests !== 'boolean') return err(c, 400, 'pedido inválido');
    await c.env.DB.prepare('UPDATE players SET friend_requests_off = ? WHERE id = ?').bind(b.acceptRequests ? 0 : 1, player.id).run();
    if (b.clear === true) await c.env.DB.prepare("DELETE FROM friendships WHERE (player_lo = ?1 OR player_hi = ?1) AND status = 'pending' AND requested_by <> ?1").bind(player.id).run();
    return c.json({ ok: true, acceptRequests: b.acceptRequests });
  });

  app.post('/api/friends/accept', async (c) => {
    const player = c.get('player');
    if (!player) return err(c, 401, 'token ausente ou inválido');
    const outro = await alvo(c);
    if (!outro || !(await aceitarAmizade(c.env.DB, player.id, outro.id, deps.now().getTime()))) return err(c, 404, 'esse pedido de amizade não existe mais');
    await avisarAmigos(c, [outro.id]);
    return c.json({ nickname: outro.nickname, status: 'accepted' });
  });

  app.get('/api/friends/link', async (c) => {
    const player = c.get('player');
    if (!player) return err(c, 401, 'token ausente ou inválido');
    c.header('Cache-Control', 'no-store');
    return c.json({ code: await codigoDeConvite(c.env.DB, player.id) });
  });

  /** Quem convidou (público: é o que a tela do convite mostra antes de a pessoa ter conta). */
  app.get('/api/friends/link/:code', async (c) => {
    const dono = await donoDoCodigo(c.env.DB, c.req.param('code').toLowerCase());
    if (!dono) return err(c, 404, 'esse convite não existe');
    c.header('Cache-Control', 'no-store');
    return c.json({ nickname: dono.nickname, avatar: dono.avatar ?? null });
  });

  /**
   * Aceita o convite do link: amizade na hora. Vale mesmo com os pedidos desligados (o dono mandou o
   * link de propósito); o limite de amigos vale para os dois.
   */
  app.post('/api/friends/link/:code', async (c) => {
    const player = c.get('player');
    if (!player) return err(c, 401, 'token ausente ou inválido');
    if (!(await deps.writeLimit(c, 'friends', 30, 3600))) return err(c, 429, 'muitos pedidos de amizade, tente mais tarde');
    const dono = await donoDoCodigo(c.env.DB, c.req.param('code').toLowerCase());
    if (!dono) return err(c, 404, 'esse convite não existe');
    if (dono.id === player.id) return err(c, 400, 'esse convite é seu');
    if (!(await amizade(c.env.DB, player.id, dono.id))) {
      if ((await contarAmizades(c.env.DB, player.id)) >= MAX_AMIGOS) return err(c, 409, `você já tem ${MAX_AMIGOS} amigos e pedidos; remova algum antes`);
      if ((await contarAmizades(c.env.DB, dono.id)) >= MAX_AMIGOS) return err(c, 409, `${dono.nickname} já está com a lista de amigos cheia`);
    }
    const agora = deps.now().getTime();
    await amizadeDireta(c.env.DB, player.id, dono.id, agora);
    await avisarAmigos(c, [dono.id]);
    // Indique um amigo: só conta quem acabou de criar a conta (e cada conta é indicada por uma pessoa só).
    const eu = await c.env.DB.prepare('SELECT created_at AS criada FROM players WHERE id = ?').bind(player.id).first<{ criada: number }>();
    if (eu && agora - eu.criada <= JANELA_INDICACAO_MS)
      await c.env.DB.prepare('INSERT OR IGNORE INTO referrals (invited_id, inviter_id, created_at) VALUES (?, ?, ?)').bind(player.id, dono.id, agora).run();
    return c.json({ nickname: dono.nickname, status: 'accepted' });
  });

  /** Indique um amigo: o meu código, quem eu indiquei e quantos dias cada um já jogou. */
  app.get('/api/me/referrals', async (c) => {
    const player = c.get('player');
    if (!player) return err(c, 401, 'token ausente ou inválido');
    const [code, r] = await Promise.all([
      codigoDeConvite(c.env.DB, player.id),
      c.env.DB.prepare(
        `SELECT p.nickname AS nickname, ${avatarSql('p.id')} AS avatar, f.created_at AS at,
                (SELECT COUNT(DISTINCT date) FROM results WHERE player_id = f.invited_id) AS dias
         FROM referrals f JOIN players p ON p.id = f.invited_id WHERE f.inviter_id = ? ORDER BY f.created_at DESC LIMIT 100`,
      )
        .bind(player.id)
        .all<{ nickname: string; avatar: string | null; at: number; dias: number }>(),
    ]);
    const list = (r.results ?? []).map((x) => ({ nickname: x.nickname, avatar: x.avatar ?? null, at: x.at, days: Math.min(Number(x.dias), DIAS_INDICADO), valid: Number(x.dias) >= DIAS_INDICADO }));
    c.header('Cache-Control', 'no-store');
    return c.json({ code, list, valid: list.filter((x) => x.valid).length, needDays: DIAS_INDICADO });
  });

  /** Chama um amigo para a sala 1x1 que o jogador acabou de criar. Só entre amigos aceitos. */
  app.post('/api/friends/invite', async (c) => {
    const player = c.get('player');
    if (!player) return err(c, 401, 'token ausente ou inválido');
    if (!(await deps.writeLimit(c, 'invite', 60, 3600))) return err(c, 429, 'muitos convites, tente mais tarde');
    const b = (await c.req.json().catch(() => null)) as { nickname?: unknown; code?: unknown; mode?: unknown } | null;
    const code = typeof b?.code === 'string' ? b.code.toUpperCase() : '';
    // 'fila2v2' = entrar junto na fila de duplas: não há sala ainda, o convite leva para a fila.
    const fila = b?.mode === 'fila2v2';
    if (!fila && (!isRoomCode(code) || !isLiveMode(b?.mode))) return err(c, 400, 'convite inválido');
    const outro = await alvo(c, b);
    if (!outro || (await amizade(c.env.DB, player.id, outro.id))?.status !== 'accepted') return err(c, 404, 'vocês ainda não são amigos');
    await convidar(c.env.DB, player.id, outro.id, fila ? '' : code, fila ? 'fila2v2' : (b!.mode as string), deps.now().getTime());
    // Avisa as abas abertas do amigo na hora (elas conferem a lista e tocam o som). Se falhar, o
    // convite continua lá e aparece na próxima conferida da lista.
    if (c.env.AVISOS) await avisar(c, outro.id, 'convite').catch(() => null);
    return c.json({ ok: true, nickname: outro.nickname });
  });

  /** Ingresso do WebSocket de avisos da própria conta (um Durable Object por jogador). */
  app.post('/api/me/avisos/ticket', async (c) => {
    const player = c.get('player');
    if (!player) return err(c, 401, 'token ausente ou inválido');
    if (!c.env.AVISOS) return err(c, 503, 'avisos em tempo real indisponíveis agora');
    if (!(await deps.writeLimit(c, 'avisos-ticket', 120, 3600))) return err(c, 429, 'muitas tentativas, espere um pouco');
    const id = c.env.AVISOS.idFromName(player.id);
    const r = await c.env.AVISOS.get(id).fetch('https://avisos/ticket', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pid: player.id }) });
    const j = (await r.json().catch(() => null)) as { ticket?: unknown } | null;
    if (r.status !== 200 || typeof j?.ticket !== 'string') return err(c, 503, 'avisos em tempo real indisponíveis agora');
    c.header('Cache-Control', 'no-store');
    return c.json({ ticket: j.ticket, room: id.toString() });
  });

  app.post('/api/friends/invite/dismiss', async (c) => {
    const player = c.get('player');
    if (!player) return err(c, 401, 'token ausente ou inválido');
    const outro = await alvo(c);
    if (outro) {
      await apagarConvite(c.env.DB, outro.id, player.id, deps.now().getTime());
      await avisarAmigos(c, [outro.id]);
    }
    return c.json({ ok: true });
  });

  /** Ingresso da conversa com um amigo: só entre amigos aceitos. */
  app.post('/api/friends/chat/ticket', async (c) => {
    const player = c.get('player');
    if (!player) return err(c, 401, 'token ausente ou inválido');
    if (!c.env.DMS) return err(c, 503, 'o chat de amigos está indisponível agora');
    if (!(await deps.writeLimit(c, 'dm-ticket', 240, 3600))) return err(c, 429, 'muitas tentativas, espere um pouco');
    const outro = await alvo(c);
    if (!outro || outro.id === player.id) return err(c, 404, 'não achamos nenhum jogador com esse apelido');
    if ((await amizade(c.env.DB, player.id, outro.id))?.status !== 'accepted') return err(c, 403, 'vocês não são amigos');
    const sala = conversa(c, player.id, outro.id);
    const r = await sala.fetch('https://dm/ticket', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ att: { pid: player.id, outro: outro.id, pode: true } }),
    });
    const j = (await r.json().catch(() => null)) as { ticket?: unknown } | null;
    if (r.status !== 200 || typeof j?.ticket !== 'string') return err(c, 503, 'o chat de amigos está indisponível agora');
    c.header('Cache-Control', 'no-store');
    return c.json({ ticket: j.ticket, room: salaId(c, player.id, outro.id) });
  });

  /** Batida de presença. Devolve de quanto em quanto tempo bater e quantos pedidos de amizade esperam resposta. */
  app.post('/api/presence', async (c) => {
    const player = c.get('player');
    if (!player) return err(c, 401, 'token ausente ou inválido');
    const b = (await c.req.json().catch(() => null)) as { state?: unknown; room?: unknown; ranked?: unknown } | null;
    const agora = deps.now().getTime();
    let mudou: boolean;
    if (b?.state === 'off') mudou = await sairDoAr(c.env.DB, player.id, agora);
    else {
      const state = ESTADOS_PRESENCA.includes(b?.state as EstadoPresenca) ? (b!.state as EstadoPresenca) : 'online';
      // A sala só vale em partida (é ela que os amigos assistem).
      const room = state === 'partida' && typeof b?.room === 'string' && isRoomCode(b.room) ? b.room : null;
      mudou = await baterPresenca(c.env.DB, player.id, state, agora, room, b?.ranked === true);
    }
    // Entrou ou saiu do ar, ou de partida: os amigos no ar veem na hora.
    if (mudou && c.env.AVISOS) await avisarAmigos(c, await amigosNoAr(c.env.DB, player.id, agora));
    c.header('Cache-Control', 'no-store');
    return c.json({ everyMs: PRESENCA_BATIDA_MS, requests: await pedidosRecebidos(c.env.DB, player.id) });
  });

  app.post('/api/friends/remove', async (c) => {
    const player = c.get('player');
    if (!player) return err(c, 401, 'token ausente ou inválido');
    const outro = await alvo(c);
    if (outro && (await removerAmizade(c.env.DB, player.id, outro.id))) {
      // A conversa dos dois some junto (pedido recusado ou cancelado nunca teve conversa: não custa nada).
      await c.env.DB.prepare('DELETE FROM dm_unread WHERE (player_id = ?1 AND from_id = ?2) OR (player_id = ?2 AND from_id = ?1)').bind(player.id, outro.id).run();
      if (c.env.DMS) await conversa(c, player.id, outro.id).fetch('https://dm/fim', { method: 'POST', body: '{}' }).catch(() => null);
      await avisarAmigos(c, [outro.id]);
    }
    return c.json({ ok: true });
  });
}
