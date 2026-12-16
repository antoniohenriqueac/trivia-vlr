import { API_URL, api, getAccount, onlineEnabled, setAccount, type Account, type ApiResponse } from './api';

/**
 * Formas de entrar na conta: senha (usuário = apelido, ou e-mail), Google e Discord.
 * A conta continua a mesma (apelido + chave salva no aparelho); cada login só dá uma chave nova
 * para este aparelho. O ranked segue exigindo o Discord (ver online/ranked.ts).
 */

export type Provider = 'google' | 'discord';
export const PROVIDER_NAME: Record<Provider, string> = { google: 'Google', discord: 'Discord' };
export const isProvider = (p: string | undefined): p is Provider => p === 'google' || p === 'discord';

export const PASSWORD_MIN = 8;

const semConexao = (r: { status: number; error: string }) => (r.status === 0 ? 'Sem conexão com o servidor agora. Tente mais tarde.' : r.error);
const frase = (s: string) => s.charAt(0).toUpperCase() + s.slice(1) + (/[.!?]$/.test(s) ? '' : '.');

type LoginResp = { playerId: string; token: string; nickname: string; merged?: boolean };
const entrou = (d: LoginResp) => setAccount({ playerId: d.playerId, token: d.token, nickname: d.nickname });

export type AuthResult<T = Account> = { ok: true; account: T; merged: boolean } | { ok: false; error: string };

/** Cria a conta já com senha (e, se quiser, e-mail). O apelido vira o usuário. */
export async function registerWithPassword(nickname: string, password: string, email: string): Promise<AuthResult> {
  const r = await api<LoginResp>('/api/players', { method: 'POST', auth: false, body: { nickname, password, ...(email.trim() ? { email } : {}) } });
  if (!r.ok) return { ok: false, error: frase(semConexao(r)) };
  entrou(r.data);
  return { ok: true, account: getAccount()!, merged: false };
}

/** Entra com usuário (apelido) ou e-mail + senha. `merge` junta o histórico da conta atual deste aparelho. */
export async function loginWithPassword(login: string, password: string, merge: boolean): Promise<AuthResult> {
  const r = await api<LoginResp>('/api/auth/login', { method: 'POST', body: { login, password, merge } });
  if (!r.ok) return { ok: false, error: frase(semConexao(r)) };
  entrou(r.data);
  return { ok: true, account: getAccount()!, merged: !!r.data.merged };
}

export interface LoginInfo {
  nickname: string;
  email: string | null;
  hasPassword: boolean;
  google: { configured: boolean; linked: boolean; name: string | null };
  discord: { configured: boolean; linked: boolean; name: string | null };
  /** Foto de perfil (enviada, do Discord ou do Google): o endereço que os outros veem, se há foto guardada e se está escondida. */
  avatar?: AvatarInfo;
  /** O envio de foto própria está ligado no servidor. */
  photoUpload?: boolean;
}
export interface AvatarInfo {
  url: string | null;
  has: boolean;
  hidden: boolean;
  /** Avatar montado no site (código "av:…"); null = vale a foto do login vinculado. */
  custom?: string | null;
  /** O último avatar pixel montado (fica mesmo com foto); null = nunca montou. */
  pixel?: string | null;
  /** Borda em volta da foto (enviada ou do login vinculado): posição na lista de bordas; ausente = sem. */
  photoBorder?: number;
  /** Endereço da foto que o jogador enviou (sem borda); null/ausente = não enviou. Vem na frente da do login. */
  upload?: string | null;
  /** O dono do site bloqueou novos envios de foto desta conta. */
  uploadBlocked?: boolean;
  /** A última escolha do jogador: 'upload', 'custom' ou o provedor do login cuja foto ele usa; null = nunca escolheu. */
  source?: string | null;
  /** Os logins vinculados com foto guardada: dá para usar a foto sem abrir o login do provedor. */
  linkPhotos?: string[];
}
/** Envia a foto de perfil já recortada (256x256, WebP ou JPEG). Uma troca a cada envio: até 5 por dia. */
export async function uploadAvatar(foto: Blob): Promise<ApiResponse<{ avatar: AvatarInfo }>> {
  if (!onlineEnabled()) return { ok: false, status: 0, error: 'ranking desativado' };
  const acc = getAccount();
  if (!acc) return { ok: false, status: 401, error: 'entre na sua conta' };
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 30_000);
  try {
    const res = await fetch(`${API_URL}/api/me/avatar/upload`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${acc.token}`, 'Content-Type': foto.type },
      body: foto,
      signal: ctrl.signal,
    });
    const data = (await res.json().catch(() => null)) as ({ avatar: AvatarInfo } & { error?: string }) | null;
    if (res.ok && data) return { ok: true, status: res.status, data };
    return { ok: false, status: res.status, error: data?.error ?? `erro ${res.status}` };
  } catch {
    return { ok: false, status: 0, error: 'sem conexão com o servidor' };
  } finally {
    clearTimeout(timer);
  }
}
/** Tira a foto enviada (volta a valer a do login vinculado, se houver). */
export const removeUploadedAvatar = () => api<{ avatar: AvatarInfo }>('/api/me/avatar/upload', { method: 'DELETE' });
/** Troca a foto por um avatar montado no site, ou (null) volta para a foto do login vinculado. */
export const setAvatarCustom = (custom: string | null) => api<{ avatar: AvatarInfo }>('/api/me/avatar', { method: 'POST', body: { custom } });
/** Esconde ou volta a mostrar a foto de perfil. */
/** As skins do avatar que a conta já ganhou e os números das metas (`novas`: ganhas agora). */
/** `passe`: as peças do passe que a conta tem ("px:…"); ausente em servidor antigo. */
export const getMinhasSkins = () => api<{ progress: import('../game/skins').ProgressoSkins; owned: string[]; novas: string[]; passe?: string[] }>('/api/me/skins');
/** Põe (ou tira, com 0) uma borda em volta da foto do login vinculado. */
export const setPhotoBorder = (photoBorder: number) => api<{ avatar: AvatarInfo }>('/api/me/avatar', { method: 'POST', body: { photoBorder } });
/** Passa a usar a foto guardada de um login já vinculado (não abre o login do provedor). */
export const setAvatarSource = (source: Provider) => api<{ avatar: AvatarInfo }>('/api/me/avatar', { method: 'POST', body: { source } });
export const setAvatarHidden = (hidden: boolean) => api<{ avatar: AvatarInfo }>('/api/me/avatar', { method: 'POST', body: { hidden } });
export const getLoginInfo = () => api<LoginInfo>('/api/me/login');
/** Desvincula o Google ou o Discord da conta. */
export const unlinkProvider = (provider: Provider) => api<{ ok: true }>('/api/me/unlink', { method: 'POST', body: { provider } });

/** Define (ou troca, com a atual) a senha. Ao trocar, os outros aparelhos saem e este ganha chave nova. */
export async function savePassword(password: string, currentPassword: string): Promise<{ ok: true; changed: boolean } | { ok: false; error: string }> {
  const r = await api<{ ok: true; changed: boolean; token?: string }>('/api/me/password', {
    method: 'POST',
    body: { password, ...(currentPassword ? { currentPassword } : {}) },
  });
  if (!r.ok) return { ok: false, error: frase(semConexao(r)) };
  const acc = getAccount();
  if (r.data.token && acc) setAccount({ ...acc, token: r.data.token });
  return { ok: true, changed: r.data.changed };
}

/** Põe, troca ou tira (vazio) o e-mail. Com senha definida, pede a senha atual. */
export async function saveEmail(email: string, currentPassword: string): Promise<{ ok: true; email: string | null } | { ok: false; error: string }> {
  const r = await api<{ email: string | null }>('/api/me/email', {
    method: 'POST',
    body: { email: email.trim() || null, ...(currentPassword ? { currentPassword } : {}) },
  });
  return r.ok ? { ok: true, email: r.data.email } : { ok: false, error: frase(semConexao(r)) };
}

// ------------------------------------------------------------------ Google / Discord

let provs: Record<Provider, boolean> | null = null;
/** Quais logins externos o servidor oferece (guardado enquanto a página estiver aberta). */
export async function getProviders(): Promise<Record<Provider, boolean>> {
  if (provs) return provs;
  const r = await api<Record<Provider, boolean>>('/api/auth/providers', { auth: false });
  if (!r.ok) return { google: false, discord: false };
  provs = { google: !!r.data.google, discord: !!r.data.discord };
  return provs;
}

const VOLTA_KEY = 'triviavlr:voltar';
/** Guarda a página de onde a pessoa saiu para logar (Google/Discord), para voltar a ela depois. */
export function guardarVolta(hash: string): void {
  try {
    if (hash && !/^#\/?conta(\/|$)/.test(hash)) sessionStorage.setItem(VOLTA_KEY, JSON.stringify({ hash, at: Date.now() }));
    else sessionStorage.removeItem(VOLTA_KEY);
  } catch {
    /* sem sessionStorage: a pessoa fica na página da conta */
  }
}
/** Lê (e apaga) a página guardada por `guardarVolta`; null se não há ou se passou de 15 minutos. */
export function pegarVolta(): string | null {
  try {
    const raw = sessionStorage.getItem(VOLTA_KEY);
    sessionStorage.removeItem(VOLTA_KEY);
    const v = raw ? (JSON.parse(raw) as { hash?: unknown; at?: unknown }) : null;
    return v && typeof v.hash === 'string' && v.hash.startsWith('#') && typeof v.at === 'number' && Date.now() - v.at < 15 * 60_000 ? v.hash : null;
  } catch {
    return null;
  }
}

/** Começa o login pelo provedor: devolve a URL para onde mandar o navegador. A volta cai em #/<view>/<provider>/<motivo>. */
export const startOAuth = (p: Provider, view: 'conta' | 'ranked', photo = false) =>
  api<{ url: string }>(`/api/auth/${p}/start`, { method: 'POST', body: { view, ...(photo ? { photo: true } : {}) } });

/** A volta do login traz "entrar-<código>" (já tem conta) ou "novo-<código>" (falta escolher o apelido). */
export function codigoDaVolta(motivo: string | undefined): { tipo: 'entrar' | 'novo'; code: string } | null {
  const m = /^(entrar|novo)-([A-Za-z0-9_-]{20,100})$/.exec(motivo ?? '');
  return m ? { tipo: m[1] as 'entrar' | 'novo', code: m[2] } : null;
}

export interface OAuthPendente {
  provider: Provider;
  /** true = esse login ainda não tem conta: criar, escolhendo o apelido. */
  isNew: boolean;
  /** Apelido da conta dona do login (null se é novo). */
  nickname: string | null;
  /** Nome/e-mail no provedor (só para a pessoa conferir). */
  name: string | null;
  /** Apelido da conta deste aparelho (null = sem conta). */
  current: string | null;
  /** Quantos resultados a conta deste aparelho tem (o que "juntar" levaria). */
  history: number;
}
export const oauthPending = (p: Provider, code: string) => api<OAuthPendente>(`/api/auth/${p}/pending`, { method: 'POST', body: { code } });

export async function oauthLogin(p: Provider, code: string, merge: boolean): Promise<AuthResult> {
  const r = await api<LoginResp>(`/api/auth/${p}/login`, { method: 'POST', body: { code, merge } });
  if (!r.ok) return { ok: false, error: frase(semConexao(r)) };
  entrou(r.data);
  return { ok: true, account: getAccount()!, merged: !!r.data.merged };
}

export async function oauthSignup(p: Provider, code: string, nickname: string): Promise<AuthResult> {
  const r = await api<LoginResp>(`/api/auth/${p}/signup`, { method: 'POST', body: { code, nickname } });
  if (!r.ok) return { ok: false, error: frase(semConexao(r)) };
  entrou(r.data);
  return { ok: true, account: getAccount()!, merged: false };
}

/** Mensagem da volta do login (#/conta/<provider>/<motivo>). */
export function mensagemOAuth(p: Provider, motivo: string): { ok: boolean; text: string } {
  const nome = PROVIDER_NAME[p];
  switch (motivo) {
    case 'ok':
      return { ok: true, text: `${nome} vinculado, com a foto de perfil atualizada. Você pode entrar na conta com ele em qualquer aparelho.` };
    case 'em-uso':
      return { ok: false, text: `Esse ${nome} já está vinculado a outra conta do Trivia VLR.` };
    case 'cancelado':
      return { ok: false, text: `O login com ${nome} foi cancelado.` };
    case 'expirou':
      return { ok: false, text: 'O pedido de login expirou. Tente de novo.' };
    default:
      return { ok: false, text: `Não deu para falar com o ${nome} agora. Tente de novo em instantes.` };
  }
}
