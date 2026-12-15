import type { DurableObjectNamespace, DurableObjectState } from '@cloudflare/workers-types';
import { ChatRoomObject, basePlatform, type ChatRoomEnv } from '../chat/room-do';
import { DmHost, type DmAtt, type DmState } from './host';

/**
 * Durable Object de UMA conversa entre dois amigos (binding DMS, nome "<id menor>:<id maior>",
 * migration "v8-chat-amigos", SQLite como o plano gratuito exige). A lógica fica em ./host.ts.
 */

const ROLES = ['amigo'] as const;

export class FriendChat extends ChatRoomObject<'amigo', DmAtt> {
  protected logic: DmHost;

  constructor(ctx: DurableObjectState, env: ChatRoomEnv & { AVISOS?: DurableObjectNamespace }) {
    super(ctx, ROLES);
    const p = basePlatform<DmState, 'amigo', DmAtt>(ctx, env, 'dm', ROLES);
    this.logic = new DmHost({
      load: p.load,
      save: p.save,
      clear: p.clear,
      sockets: () => p.sockets(),
      now: p.now,
      naoLida: async (para, de, at) => {
        await env.DB.prepare('INSERT INTO dm_unread (player_id, from_id, count, at) VALUES (?, ?, 1, ?) ON CONFLICT (player_id, from_id) DO UPDATE SET count = count + 1, at = excluded.at').bind(para, de, at).run();
        // Avisa na hora as abas de quem recebeu (elas conferem a lista: aviso de mensagem nova e o "plim").
        await env.AVISOS?.get(env.AVISOS.idFromName(para))
          .fetch('https://avisos/push', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ t: 'mensagem' }) })
          .catch(() => null);
      },
      lida: async (quem, de) => {
        await env.DB.prepare('DELETE FROM dm_unread WHERE player_id = ? AND from_id = ?').bind(quem, de).run();
      },
    });
  }
}
