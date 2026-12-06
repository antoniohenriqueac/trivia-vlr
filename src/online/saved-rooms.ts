import { getAccount } from './api';

/**
 * Salas que o streamer criou neste navegador (ingresso do host e chave do overlay):
 * só no localStorage, nunca em link. Comum ao modo subathon e ao x1 streamer vs chat.
 * Cada conta só vê as próprias; ficam as 10 mais recentes.
 */
export interface SavedRoom {
  ticket: string;
  playerId: string;
  at: number;
  channel?: string;
  key?: string;
}

export function savedRooms(storageKey: string, isCode: (code: string) => boolean) {
  type Saved = Record<string, SavedRoom>;
  const read = (): Saved => {
    try {
      return (JSON.parse(localStorage.getItem(storageKey) ?? '{}') ?? {}) as Saved;
    } catch {
      return {};
    }
  };
  const write = (all: Saved) => {
    for (const k of Object.keys(all).sort((a, b) => all[b].at - all[a].at).slice(10)) delete all[k];
    try {
      localStorage.setItem(storageKey, JSON.stringify(all));
    } catch {
      /* modo privado */
    }
  };
  const save = (code: string, patch: Partial<SavedRoom>) => {
    const acc = getAccount();
    if (!acc) return;
    const all = read();
    const cur = all[code]?.playerId === acc.playerId ? all[code] : undefined;
    all[code] = { ticket: '', ...cur, ...patch, playerId: acc.playerId, at: Date.now() };
    write(all);
  };
  const mine = (code: string) => {
    const t = read()[code];
    const acc = getAccount();
    return t && acc && t.playerId === acc.playerId ? t : null;
  };
  const list = (): { code: string; channel: string; at: number }[] => {
    const acc = getAccount();
    if (!acc) return [];
    const all = read();
    return Object.entries(all)
      .filter(([code, t]) => t.playerId === acc.playerId && isCode(code))
      .map(([code, t]) => ({ code, channel: t.channel ?? '', at: t.at }))
      .sort((a, b) => b.at - a.at);
  };
  return { save, mine, list };
}
