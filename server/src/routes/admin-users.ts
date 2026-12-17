import type { Context, Hono } from 'hono';
import type { D1Database, DurableObjectNamespace, R2Bucket } from '@cloudflare/workers-types';
import type { PlayerRow } from '../db';
import { isUniqueViolation, ZERAR_TOTAIS } from '../db';
import { semanaDe } from '../core/leagues';
import { DONO_KEY, nicknameKey, validateNickname } from '../core/nickname';
import { suspender } from '../ranked/reports';
import { prazoTexto, registrarAcao, ultimasAcoes } from '../core/admin-log';
import { avatarSql } from '../ranked/store';
import { apagarFotoEnviada } from './foto';
import { CONJUNTOS_PIXEL, EXCLUSIVOS_PIXEL, PIXEL_PADRAO, codigoPixel, exclusivoDoAvatar, exclusivoDoConjunto, lerPixel, semPoseAlheia, vestirConjunto } from '../../../src/game/avatar-pixel';

/**
 * Painel de usuários (só o dono do site): procurar qualquer conta, ver a situação dela e agir.
 *
 *   GET  /api/admin/users?q=        com `q` (2+ letras): contas cujo apelido começa assim;
 *                                   sem `q`: quem está punido agora e as contas mais novas
 *   GET  /api/admin/users/:nick     a ficha de uma conta, com as ações do dono sobre ela
 *   POST /api/admin/users           {nickname, action, ...}: age sobre a conta e devolve a ficha nova
 *
 * Ações: ban {days} (0 = para sempre) / unban ·
 * suspend {days} (1–365, só o competitivo) / unsuspend · rename {newNickname} · clear-avatar (tudo: foto enviada,
 * avatar do site, borda, e esconde a do login) · remove-upload (só a foto enviada) · block-upload / unblock-upload
 * (impede ou libera novos envios de foto) ·
 * reset-daily (apaga os resultados das diárias) · reset-ranked (volta o competitivo ao começo) ·
 * grant-skin / revoke-skin {skin} (libera ou tira uma skin exclusiva, de EXCLUSIVOS_PIXEL; tirar a que está em uso
 * volta o avatar para o corpo normal) · unlock-all / lock-all (a conta passa a ter todas as skins e prêmios do passe,
 * como a do dono, ou volta a ter só o que ganhou).
 * Banir e suspender não valem contra o próprio dono.
 * Toda ação fica no registro (admin_log), que sai junto da lista (`log`, as últimas do site) e da ficha.
 */

interface AdminEnv {
  DB: D1Database;
  PAPO?: DurableObjectNamespace;
  QUEUE?: DurableObjectNamespace;
  AVATARS?: R2Bucket;
}
type C = Context<{ Bindings: AdminEnv; Variables: { player: PlayerRow | null } }>;

export interface AdminUsersDeps {
  now: () => Date;
  isOwner: (nickname: string) => boolean;
  fotoDe: (db: D1Database, playerId: string) => Promise<string | null>;
  /** Algo que os rankings mostram mudou (apelido, banimento, pontos): limpa os caches. */
  onChanged?: () => void;
}

/** "Para sempre" = um instante que não chega. */
export const BAN_SEMPRE = 9_999_999_999_999;
const DIA_MS = 86_400_000;
export const ACOES_ADMIN = ['ban', 'unban', 'suspend', 'unsuspend', 'rename', 'clear-avatar', 'remove-upload', 'block-upload', 'unblock-upload', 'chat-free', 'chat-unfree', 'unlock-all', 'lock-all', 'reset-daily', 'reset-ranked', 'grant-skin', 'revoke-skin'] as const;
export type AcaoAdmin = (typeof ACOES_ADMIN)[number];
const isAcao = (v: unknown): v is AcaoAdmin => (ACOES_ADMIN as readonly unknown[]).includes(v);

/** Uma conta na lista do painel. Os prazos já vencidos saem como null. */
const LISTA_SQL = `SELECT p.nickname AS nickname, ${avatarSql('p.id')} AS avatar, p.created_at AS createdAt, p.banned_until AS bannedUntil,
    r.league AS league, r.division AS division, r.suspended_until AS suspendedUntil
  FROM players p LEFT JOIN ranked_players r ON r.player_id = p.id
  WHERE substr(p.nickname_key, 1, 1) <> '~'`;
interface ListaRow {
  nickname: string;
  avatar: string | null;
  createdAt: number;
  bannedUntil: number | null;
  league: number | null;
  division: number | null;
  suspendedUntil: number | null;
}

export function adminUsersRoutes(app: Hono<{ Bindings: AdminEnv; Variables: { player: PlayerRow | null } }>, deps: AdminUsersDeps) {
  const err = (c: C, status: 400 | 401 | 403 | 404 | 409, error: string) => c.json({ error }, status);
  const dono = (c: C) => {
    const p = c.get('player');
    if (!p) return err(c, 401, 'entre na sua conta');
    return deps.isOwner(p.nickname) ? p : err(c, 403, 'só o dono do site administra as contas');
  };
  const ativo = (ate: number | null | undefined, agora: number) => (ate && ate > agora ? ate : null);
  const linha = (r: ListaRow, agora: number) => ({
    nickname: r.nickname,
    avatar: r.avatar ?? null,
    createdAt: r.createdAt,
    league: r.league ?? null,
    division: r.division ?? null,
    bannedUntil: ativo(r.bannedUntil, agora),
    suspendedUntil: ativo(r.suspendedUntil, agora),
  });
  const porApelido = (c: C, nickname: unknown) => {
    const key = typeof nickname === 'string' ? nicknameKey(nickname.slice(0, 64)) : '';
    if (!key || key.startsWith('~')) return null;
    return c.env.DB.prepare('SELECT id, nickname FROM players WHERE nickname_key = ?').bind(key).first<{ id: string; nickname: string }>();
  };
  const naSala = (c: C, path: string, body: unknown) =>
    c.env.PAPO
      ? c.env.PAPO.get(c.env.PAPO.idFromName('global'))
          .fetch(`https://papo${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
          .catch(() => null)
      : null;
  const sairDaFila = (c: C, playerId: string) =>
    c.env.QUEUE
      ? c.env.QUEUE.get(c.env.QUEUE.idFromName('fila'))
          .fetch('https://fila/leave', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ playerId }) })
          .catch(() => null)
      : null;

  /** A ficha completa de uma conta. */
  async function ficha(c: C, id: string) {
    const agora = deps.now().getTime();
    const [p, links, exclusivas] = await Promise.all([
      c.env.DB.prepare(
        `SELECT p.nickname AS nickname, p.created_at AS createdAt, p.banned_until AS bannedUntil, p.email IS NOT NULL AS temEmail, p.password_hash IS NOT NULL AS temSenha,
                p.avatar_upload AS fotoEnviada, p.avatar_upload_blocked AS envioBloqueado, p.chat_free AS chatLivre, p.all_unlocked AS tudoLiberado,
                r.league AS league, r.division AS division, r.rating AS rating, r.games AS games, r.wins AS wins, r.losses AS losses, r.suspended_until AS suspendedUntil,
                (SELECT COUNT(*) FROM results WHERE player_id = p.id) AS resultados,
                (SELECT COUNT(DISTINCT date) FROM results WHERE player_id = p.id) AS dias,
                (SELECT MAX(created_at) FROM results WHERE player_id = p.id) AS ultimaDiaria,
                (SELECT COUNT(*) FROM chat_reports WHERE author_id = p.id) AS denunciasChat,
                (SELECT COUNT(*) FROM ranked_reports WHERE reported_id = p.id) AS denunciasRanked
         FROM players p LEFT JOIN ranked_players r ON r.player_id = p.id WHERE p.id = ?`,
      )
        .bind(id)
        .first<Record<string, number | string | null>>(),
      c.env.DB.prepare('SELECT provider, name FROM player_links WHERE player_id = ? ORDER BY provider').bind(id).all<{ provider: string; name: string | null }>(),
      c.env.DB.prepare("SELECT skin FROM player_skins WHERE player_id = ? AND skin LIKE 'exclusivo:%'").bind(id).all<{ skin: string }>(),
    ]);
    if (!p) return null;
    const temExclusiva = new Set((exclusivas.results ?? []).map((x) => x.skin));
    const n = (k: string) => (p[k] === null || p[k] === undefined ? null : Number(p[k]));
    return {
      nickname: String(p.nickname),
      owner: deps.isOwner(String(p.nickname)),
      avatar: await deps.fotoDe(c.env.DB, id),
      /** A foto que o próprio jogador enviou (sem borda; aparece mesmo se ele a escondeu), e se novos envios estão bloqueados. */
      upload: p.fotoEnviada ? String(p.fotoEnviada) : null,
      uploadBlocked: !!p.envioBloqueado,
      /** O dono liberou o chat para esta conta mesmo sem Discord/Google vinculado. */
      chatFree: !!p.chatLivre,
      /** O dono liberou tudo para esta conta: todas as skins e todos os prêmios do passe. */
      allUnlocked: !!p.tudoLiberado,
      createdAt: Number(p.createdAt),
      hasEmail: !!p.temEmail,
      hasPassword: !!p.temSenha,
      // O nome do login do Google é um e-mail: só o do Discord aparece.
      links: (links.results ?? []).map((l) => ({ provider: l.provider, name: l.provider === 'discord' ? (l.name ?? null) : null })),
      ranked: { league: n('league'), division: n('division'), rating: n('rating'), games: n('games') ?? 0, wins: n('wins') ?? 0, losses: n('losses') ?? 0 },
      daily: { results: n('resultados') ?? 0, days: n('dias') ?? 0, lastAt: n('ultimaDiaria') },
      reports: { chat: n('denunciasChat') ?? 0, ranked: n('denunciasRanked') ?? 0 },
      bannedUntil: ativo(n('bannedUntil'), agora),
      suspendedUntil: ativo(n('suspendedUntil'), agora),
      /** As skins exclusivas e se a conta tem cada uma. */
      exclusives: EXCLUSIVOS_PIXEL.map((x) => ({ id: x.id, name: x.nome, extras: x.poses, granted: temExclusiva.has(x.id) })),
    };
  }

  app.get('/api/admin/users', async (c) => {
    const p = dono(c);
    if (p instanceof Response) return p;
    const agora = deps.now().getTime();
    const key = nicknameKey((c.req.query('q') ?? '').slice(0, 64));
    c.header('Cache-Control', 'private, no-store');
    if (key.length >= 2 && !key.startsWith('~')) {
      const r = await c.env.DB.prepare(`${LISTA_SQL} AND p.nickname_key >= ?1 AND p.nickname_key < ?2 ORDER BY p.nickname_key LIMIT 30`).bind(key, `${key}￿`).all<ListaRow>();
      return c.json({ found: (r.results ?? []).map((x) => linha(x, agora)) });
    }
    const [punidos, novos, liberados] = await Promise.all([
      c.env.DB.prepare(
        `${LISTA_SQL} AND (p.banned_until > ?1 OR r.suspended_until > ?1)
         ORDER BY p.nickname_key LIMIT 200`,
      )
        .bind(agora)
        .all<ListaRow>(),
      c.env.DB.prepare(`${LISTA_SQL} ORDER BY p.created_at DESC LIMIT 20`).all<ListaRow>(),
      c.env.DB.prepare(`${LISTA_SQL} AND p.all_unlocked = 1 ORDER BY p.nickname_key LIMIT 200`).all<ListaRow>(),
    ]);
    return c.json({ punished: (punidos.results ?? []).map((x) => linha(x, agora)), recent: (novos.results ?? []).map((x) => linha(x, agora)), unlocked: (liberados.results ?? []).map((x) => linha(x, agora)), log: await ultimasAcoes(c.env.DB, { limit: 50 }) });
  });

  app.get('/api/admin/users/:nick', async (c) => {
    const p = dono(c);
    if (p instanceof Response) return p;
    const alvo = await porApelido(c, c.req.param('nick'));
    const f = alvo ? await ficha(c, alvo.id) : null;
    if (!f) return err(c, 404, 'jogador não encontrado');
    c.header('Cache-Control', 'private, no-store');
    return c.json({ user: f, log: await ultimasAcoes(c.env.DB, { targetId: alvo!.id, limit: 30 }) });
  });

  app.post('/api/admin/users', async (c) => {
    const p = dono(c);
    if (p instanceof Response) return p;
    const b = ((await c.req.json().catch(() => null)) ?? {}) as { nickname?: unknown; action?: unknown; days?: unknown; newNickname?: unknown; skin?: unknown };
    if (!isAcao(b.action)) return err(c, 400, 'ação inválida');
    const alvo = await porApelido(c, b.nickname);
    if (!alvo) return err(c, 404, 'jogador não encontrado');
    const db = c.env.DB;
    const agora = deps.now().getTime();
    const ehDono = deps.isOwner(alvo.nickname);
    const dias = Number(b.days);
    const prazo = (min: number) => Number.isFinite(dias) && dias >= min && dias <= 365;
    const ate = dias === 0 ? BAN_SEMPRE : agora + Math.round(dias * DIA_MS);

    /** O que fica no registro além da ação: o prazo ou o apelido novo. */
    let detalhe: string | null = null;

    switch (b.action) {
      case 'ban': {
        if (ehDono) return err(c, 400, 'não dá para banir o dono');
        if (!prazo(0)) return err(c, 400, 'prazo inválido');
        detalhe = prazoTexto(dias);
        await db.prepare('UPDATE players SET banned_until = ? WHERE id = ?').bind(ate, alvo.id).run();
        // Sai do chat (as mensagens somem) e da fila do competitivo na hora.
        await Promise.all([naSala(c, '/mudo', { pid: alvo.id }), sairDaFila(c, alvo.id)]);
        // Banido: as denúncias de chat abertas contra a conta ficam resolvidas.
        await db.prepare("UPDATE chat_reports SET status = 'resolvida' WHERE author_id = ? AND status = 'aberta'").bind(alvo.id).run();
        break;
      }
      case 'unban':
        await db.prepare('UPDATE players SET banned_until = NULL WHERE id = ?').bind(alvo.id).run();
        break;
      case 'suspend': {
        if (ehDono) return err(c, 400, 'não dá para suspender o dono');
        if (!prazo(1)) return err(c, 400, 'prazo inválido (de 1 a 365 dias)');
        detalhe = prazoTexto(dias);
        await suspender(db, alvo.id, agora + Math.round(dias * DIA_MS), agora);
        await sairDaFila(c, alvo.id);
        break;
      }
      case 'unsuspend':
        await suspender(db, alvo.id, null, agora);
        break;
      case 'rename': {
        if (ehDono) return err(c, 400, 'o apelido do dono não muda por aqui');
        const v = validateNickname(b.newNickname);
        if (!v.ok) return err(c, 400, v.error);
        if (v.key === DONO_KEY) return err(c, 409, 'esse apelido já está em uso');
        if (v.nickname === alvo.nickname) return err(c, 400, 'esse já é o apelido da conta');
        detalhe = `de “${alvo.nickname}” para “${v.nickname}”`;
        try {
          // A troca feita pelo dono não mexe no prazo de 24 h do próprio jogador.
          await db.prepare('UPDATE players SET nickname = ?, nickname_key = ? WHERE id = ?').bind(v.nickname, v.key, alvo.id).run();
        } catch (e) {
          if (isUniqueViolation(e)) return err(c, 409, 'esse apelido já está em uso');
          throw e;
        }
        break;
      }
      case 'clear-avatar':
        // Tira a foto enviada (apaga do R2), o avatar do site (e o pixel guardado para o perfil) e a borda, e esconde a foto do login vinculado.
        await apagarFotoEnviada(db, c.env.AVATARS, alvo.id);
        await db.prepare('UPDATE players SET avatar_custom = NULL, avatar_pixel = NULL, avatar_source = NULL, avatar_hidden = 1, photo_border = 0 WHERE id = ?').bind(alvo.id).run();
        await naSala(c, '/perfil', { pid: alvo.id, avatar: null });
        break;
      case 'remove-upload':
        // Só a foto enviada (apaga do R2): volta a valer a do login vinculado, se houver.
        await apagarFotoEnviada(db, c.env.AVATARS, alvo.id);
        await naSala(c, '/perfil', { pid: alvo.id, avatar: await deps.fotoDe(db, alvo.id) });
        break;
      case 'block-upload':
        if (ehDono) return err(c, 400, 'não dá para bloquear o dono');
        await db.prepare('UPDATE players SET avatar_upload_blocked = 1 WHERE id = ?').bind(alvo.id).run();
        break;
      case 'unblock-upload':
        await db.prepare('UPDATE players SET avatar_upload_blocked = 0 WHERE id = ?').bind(alvo.id).run();
        break;
      case 'chat-free':
        await db.prepare('UPDATE players SET chat_free = 1 WHERE id = ?').bind(alvo.id).run();
        break;
      case 'chat-unfree':
        await db.prepare('UPDATE players SET chat_free = 0 WHERE id = ?').bind(alvo.id).run();
        break;
      case 'unlock-all':
        await db.prepare('UPDATE players SET all_unlocked = 1 WHERE id = ?').bind(alvo.id).run();
        break;
      case 'lock-all':
        await db.prepare('UPDATE players SET all_unlocked = 0 WHERE id = ?').bind(alvo.id).run();
        break;
      case 'reset-daily':
        // Os totais dos rankings "desde sempre" são refeitos na próxima leitura (senão os pontos apagados continuariam lá).
        await db.batch([
          db.prepare('DELETE FROM results WHERE player_id = ?').bind(alvo.id),
          db.prepare('DELETE FROM trivia_answers WHERE player_id = ?').bind(alvo.id),
          ...ZERAR_TOTAIS.map((q) => db.prepare(q)),
        ]);
        break;
      case 'grant-skin':
      case 'revoke-skin': {
        const sk = EXCLUSIVOS_PIXEL.find((x) => x.id === b.skin);
        if (!sk) return err(c, 400, 'skin inválida');
        detalhe = sk.nome;
        if (b.action === 'grant-skin') {
          await db.prepare("INSERT OR IGNORE INTO player_skins (player_id, skin, origem, created_at) VALUES (?, ?, 'admin', ?)").bind(alvo.id, sk.id, agora).run();
          // Já entra vestida: a pessoa abre o site com o personagem, sem precisar escolher (fundo e borda ficam os dela).
          const conj = CONJUNTOS_PIXEL.find((x) => exclusivoDoConjunto(x) === sk.id);
          if (conj) {
            const tem = await db.prepare('SELECT avatar_custom AS a, avatar_pixel AS g FROM players WHERE id = ?').bind(alvo.id).first<{ a: string | null; g: string | null }>();
            const vestido = codigoPixel(vestirConjunto(lerPixel(tem?.a) ?? lerPixel(tem?.g) ?? { ...PIXEL_PADRAO }, conj));
            await db.prepare("UPDATE players SET avatar_custom = ?1, avatar_pixel = ?1, avatar_source = 'custom', avatar_hidden = 0 WHERE id = ?2").bind(vestido, alvo.id).run();
            await naSala(c, '/perfil', { pid: alvo.id, avatar: await deps.fotoDe(db, alvo.id) });
          }
          break;
        }
        // Vai junto o prêmio do passe do mesmo personagem (se a conta chegou ao nível dele, o passe devolve).
        await db.prepare('DELETE FROM player_skins WHERE player_id = ? AND skin IN (?, ?)').bind(alvo.id, sk.id, `px:especial:${sk.id.slice('exclusivo:'.length)}`).run();
        // Se estava usando, o avatar volta para o boneco com as peças dele (fundo, borda e pose ficam).
        const atual = await db.prepare('SELECT avatar_custom AS a, avatar_pixel AS g FROM players WHERE id = ?').bind(alvo.id).first<{ a: string | null; g: string | null }>();
        const semEle = (s: string | null | undefined) => {
          const px = exclusivoDoAvatar(s) === sk.id ? lerPixel(s) : null;
          if (!px) return null;
          delete px.especial;
          // A pose só dele (a "E daança") sai junto.
          return codigoPixel(semPoseAlheia(px));
        };
        // O pixel guardado para o perfil também perde o personagem.
        const guardado = semEle(atual?.g);
        if (guardado) await db.prepare('UPDATE players SET avatar_pixel = ? WHERE id = ?').bind(guardado, alvo.id).run();
        const novo = semEle(atual?.a);
        if (novo) {
          await db.prepare('UPDATE players SET avatar_custom = ? WHERE id = ?').bind(novo, alvo.id).run();
          await naSala(c, '/perfil', { pid: alvo.id, avatar: await deps.fotoDe(db, alvo.id) });
        }
        break;
      }
      case 'reset-ranked': {
        // Volta à colocação: rating, vitórias e liga zerados; os pontos desta semana saem do grupo.
        // A suspensão (se houver) e as partidas já jogadas no histórico ficam.
        const semana = semanaDe(deps.now());
        await db.batch([
          db.prepare('UPDATE ranked_groups SET size = MAX(0, size - 1) WHERE id IN (SELECT group_id FROM ranked_entries WHERE week = ? AND player_id = ?)').bind(semana, alvo.id),
          db.prepare('DELETE FROM ranked_entries WHERE week = ? AND player_id = ?').bind(semana, alvo.id),
          db
            .prepare('UPDATE ranked_players SET rating = 1000, games = 0, wins = 0, losses = 0, draws = 0, league = NULL, division = 1, placed_at = NULL, last_opponent = NULL, updated_at = ? WHERE player_id = ?')
            .bind(agora, alvo.id),
          db.prepare('UPDATE duplas_players SET rating = 1000, games = 0, wins = 0, losses = 0, draws = 0, updated_at = ? WHERE player_id = ?').bind(agora, alvo.id),
        ]);
        await sairDaFila(c, alvo.id);
        break;
      }
    }
    await registrarAcao(db, { adminId: p.id, action: b.action, targetId: alvo.id, targetNick: alvo.nickname, detail: detalhe, now: agora });
    deps.onChanged?.();
    return c.json({ ok: true, user: await ficha(c, alvo.id), log: await ultimasAcoes(db, { targetId: alvo.id, limit: 30 }) });
  });
}
