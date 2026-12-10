import { api, getAccount } from './api';

/**
 * Link de convite de amigo (#/convite/<código>): quem abre vira amigo de quem mandou na hora,
 * sem pedido. Quem ainda não tem conta cria uma e já entra com o amigo adicionado: o código fica
 * guardado neste navegador até existir uma conta (o login por Google/Discord sai do site e volta).
 */

const CHAVE = 'triviavlr:convite';
export const CODIGO_RE = /^[a-z0-9]{10}$/;

/** Evento em `window` quando um convite guardado vira amizade (detail: o apelido do amigo). */
export const CONVITE_EVENT = 'trivia-vlr:convite';

export interface Convite {
  nickname: string;
  avatar: string | null;
}

export const getConvite = (code: string) => api<Convite>(`/api/friends/link/${encodeURIComponent(code)}`, { auth: false });
export const resgatarConvite = (code: string) => api<{ nickname: string; status: 'accepted' }>(`/api/friends/link/${encodeURIComponent(code)}`, { method: 'POST', body: {} });

export const urlDoConvite = (code: string, base = `${location.origin}${location.pathname}`) => `${base}#/convite/${code}`;

let meu: { conta: string; code: string } | null = null;
/** O link de convite da conta deste navegador (o código vem do servidor uma vez e fica na memória). */
export async function linkDeConvite(): Promise<string | null> {
  const conta = getAccount()?.playerId;
  if (!conta) return null;
  if (meu?.conta !== conta) {
    const r = await api<{ code: string }>('/api/friends/link');
    if (!r.ok) return null;
    meu = { conta, code: r.data.code };
  }
  return urlDoConvite(meu.code);
}

export function guardarPendente(code: string) {
  try {
    localStorage.setItem(CHAVE, code);
  } catch {
    /* modo privado */
  }
}
export function lerPendente(): string | null {
  try {
    const v = localStorage.getItem(CHAVE);
    return v && CODIGO_RE.test(v) ? v : null;
  } catch {
    return null;
  }
}
export function limparPendente() {
  try {
    localStorage.removeItem(CHAVE);
  } catch {
    /* ignore */
  }
}

let resgatando: Promise<string | null> | null = null;
/**
 * Com conta e um convite guardado, vira amigo de quem convidou. Devolve o apelido do amigo, ou null.
 * Sem conexão, o convite continua guardado para a próxima vez; recusado de vez, é esquecido.
 */
export function resgatarPendente(): Promise<string | null> {
  if (resgatando) return resgatando;
  const code = lerPendente();
  if (!code || !getAccount()) return Promise.resolve(null);
  resgatando = (async () => {
    const r = await resgatarConvite(code);
    // 401 = a conta deste navegador não vale mais: o convite espera a próxima.
    if (r.ok || (r.status !== 0 && r.status !== 401 && r.status !== 429 && r.status < 500)) limparPendente();
    if (!r.ok) return null;
    try {
      window.dispatchEvent(new CustomEvent(CONVITE_EVENT, { detail: r.data.nickname }));
    } catch {
      /* fora do navegador (testes) */
    }
    return r.data.nickname;
  })().finally(() => {
    resgatando = null;
  });
  return resgatando;
}

/** Copia o link de convite. Devolve o HTML do aviso para mostrar ao jogador. */
/** Mostra no próprio botão que o link foi copiado (✓ verde por uns segundos) e depois volta o texto. */
export function marcarCopiado(b: HTMLButtonElement) {
  const antes = b.dataset.txt ?? b.textContent ?? '';
  b.dataset.txt = antes;
  b.textContent = '✓ Link copiado!';
  b.classList.add('btn-copiado');
  window.setTimeout(() => {
    b.textContent = antes;
    b.classList.remove('btn-copiado');
  }, 2500);
}

/** Copia o link de convite. Devolve '' quando copiou (o botão avisa) ou o HTML do aviso (sem conexão, ou o link para copiar à mão). */
export async function copiarLinkDeConvite(esc: (s: string) => string): Promise<string> {
  const url = await linkDeConvite();
  if (!url) return '<span class="bad">Sem conexão agora.</span>';
  try {
    await navigator.clipboard.writeText(url);
    return '';
  } catch {
    return `Seu link de convite: <a href="${esc(url)}">${esc(url)}</a>`;
  }
}
