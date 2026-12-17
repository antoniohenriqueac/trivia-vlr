import { api } from './api';

/**
 * Painel de usuários do dono do site: procurar contas, ver a ficha e agir (banir,
 * suspender do competitivo, trocar o apelido, tirar a foto, zerar pontos). Tudo conferido no servidor.
 */

/** "Para sempre": o instante que o servidor usa para um prazo que não acaba. */
export const SEMPRE = 9_999_999_999_999;

export interface AdminUserRow {
  nickname: string;
  avatar: string | null;
  createdAt: number;
  league: number | null;
  division: number | null;
  /** Prazos em vigor (null = sem punição). */
  bannedUntil: number | null;
  suspendedUntil: number | null;
}

export interface AdminUser {
  nickname: string;
  /** É a conta do dono (não dá para punir). */
  owner: boolean;
  avatar: string | null;
  createdAt: number;
  hasEmail: boolean;
  hasPassword: boolean;
  links: { provider: string; name: string | null }[];
  ranked: { league: number | null; division: number | null; rating: number | null; games: number; wins: number; losses: number };
  daily: { results: number; days: number; lastAt: number | null };
  reports: { chat: number; ranked: number };
  bannedUntil: number | null;
  suspendedUntil: number | null;
  /** Foto que o próprio jogador enviou (null = não enviou) e se novos envios estão bloqueados. */
  upload?: string | null;
  uploadBlocked?: boolean;
  /** O chat está liberado para a conta mesmo sem login vinculado; falta em servidor antigo. */
  chatFree?: boolean;
  allUnlocked?: boolean;
  /** As skins exclusivas (de pessoas reais) e se a conta tem cada uma; falta em servidor antigo. */
  /** extras: as poses que vão junto com a skin (a "E daança" do Soca Fofo). */
  exclusives?: { id: string; name: string; extras?: string[]; granted: boolean }[];
}

/** Uma ação do dono no registro. */
export interface AdminLogRow {
  at: number;
  admin: string;
  action: string;
  /** A conta afetada: o apelido de agora e o que ela tinha na hora da ação. */
  target: string | null;
  targetThen: string | null;
  detail: string | null;
}

/** `log` e `unlocked` (as contas com tudo liberado) faltam em servidor antigo. */
export type AdminUsersList = { found: AdminUserRow[] } | { punished: AdminUserRow[]; recent: AdminUserRow[]; unlocked?: AdminUserRow[]; log?: AdminLogRow[] };

export type AcaoAdmin = 'ban' | 'unban' | 'suspend' | 'unsuspend' | 'rename' | 'clear-avatar' | 'remove-upload' | 'block-upload' | 'unblock-upload' | 'chat-free' | 'chat-unfree' | 'unlock-all' | 'lock-all' | 'reset-daily' | 'reset-ranked' | 'grant-skin' | 'revoke-skin';

export const getAdminUsers = (q = '') => api<AdminUsersList>(`/api/admin/users${q ? `?q=${encodeURIComponent(q)}` : ''}`);
export const getAdminUser = (nick: string) => api<{ user: AdminUser; log?: AdminLogRow[] }>(`/api/admin/users/${encodeURIComponent(nick)}`);
/** `days` 0 = para sempre (banir); suspender pede de 1 a 365. */
export const adminAct = (nickname: string, action: AcaoAdmin, extra: { days?: number; newNickname?: string; skin?: string } = {}) =>
  api<{ ok: true; user: AdminUser; log?: AdminLogRow[] }>('/api/admin/users', { method: 'POST', body: { nickname, action, ...extra } });

export const hrefAdminUser = (nick: string) => `#/admin/usuarios/${encodeURIComponent(nick)}`;
