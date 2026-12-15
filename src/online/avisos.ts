import { API_URL, api } from './api';
import { RoomSocket } from './live';

/**
 * Avisos em tempo real da conta (WebSocket com o servidor): "chegou convite de partida", "chegou mensagem
 * privada" e "a lista de amigos mudou" (pedido de amizade, amizade aceita ou desfeita, amigo que entrou ou
 * saiu do ar ou de partida).
 * O aviso não traz conteúdo; quem recebe confere a lista de amigos na hora. Sem o servidor de avisos
 * (ou sem conexão), tudo continua funcionando pela conferida periódica da lista.
 */
export type Aviso = { t: 'convite' } | { t: 'mensagem' } | { t: 'amigos' };

export async function conectarAvisos(o: { onAviso(a: Aviso): void; onConectou(): void }): Promise<RoomSocket<Aviso> | null> {
  const ticket = async () => {
    const r = await api<{ ticket: string; room: string }>('/api/me/avisos/ticket', { method: 'POST', body: {} });
    return r.ok ? `room=${encodeURIComponent(r.data.room)}&ticket=${encodeURIComponent(r.data.ticket)}` : null;
  };
  const t = await ticket();
  if (!t) return null;
  return new RoomSocket<Aviso>(t, {
    url: (q) => `${API_URL.replace(/^http/, 'ws')}/api/me/avisos/ws?${q}`,
    pingMs: 30_000,
    onMessage: (m) => {
      if (m.t === 'convite' || m.t === 'mensagem' || m.t === 'amigos') o.onAviso(m);
    },
    // Reconectou (ex.: a aba voltou ou a rede caiu): o que chegou nesse meio-tempo vem na conferida.
    onStatus: (s) => {
      if (s === 'online') o.onConectou();
    },
    refresh: ticket,
  });
}
