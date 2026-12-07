/**
 * Senhas e e-mails da conta.
 *
 * Hash: PBKDF2-SHA256 do WebCrypto (o que existe nos Workers; o limite deles é 100 mil iterações).
 * O número de iterações vai junto no hash salvo, então dá para mudar o padrão (var PASSWORD_ITERATIONS)
 * sem invalidar as senhas antigas: cada uma é conferida com as iterações com que foi criada.
 */

export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 128;
export const EMAIL_MAX = 254;
/** Padrão e teto (o WebCrypto dos Workers recusa mais de 100 mil). */
export const DEFAULT_ITERATIONS = 100_000;
const MAX_ITERATIONS = 100_000;
const MIN_ITERATIONS = 1_000;

const enc = new TextEncoder();

export function iterationsFrom(raw: string | undefined): number {
  const n = Number(raw);
  return Number.isInteger(n) && n >= MIN_ITERATIONS && n <= MAX_ITERATIONS ? n : DEFAULT_ITERATIONS;
}

export type PasswordCheck = { ok: true; password: string } | { ok: false; error: string };

export function validatePassword(raw: unknown): PasswordCheck {
  if (typeof raw !== 'string' || raw === '') return { ok: false, error: 'senha obrigatória' };
  // Conta caracteres de verdade (emoji = 1), não unidades UTF-16.
  const len = [...raw].length;
  if (len < PASSWORD_MIN) return { ok: false, error: `a senha precisa ter pelo menos ${PASSWORD_MIN} caracteres` };
  if (len > PASSWORD_MAX) return { ok: false, error: `a senha pode ter no máximo ${PASSWORD_MAX} caracteres` };
  return { ok: true, password: raw };
}

export type EmailCheck = { ok: true; email: string } | { ok: false; error: string };

/** E-mail minúsculo e sem espaços nas pontas. Validação simples (não é confirmado por mensagem). */
export function validateEmail(raw: unknown): EmailCheck {
  if (typeof raw !== 'string') return { ok: false, error: 'e-mail inválido' };
  const email = raw.trim().toLowerCase();
  if (email.length > EMAIL_MAX || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { ok: false, error: 'e-mail inválido' };
  return { ok: true, email };
}

const b64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
function unb64(s: string): Uint8Array {
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(bin, (ch) => ch.charCodeAt(0));
}

async function derive(password: string, salt: Uint8Array, iterations: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', enc.encode(password.normalize('NFC')), 'PBKDF2', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, 256));
}

export async function hashPassword(password: string, iterations = DEFAULT_ITERATIONS): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return `pbkdf2-sha256$${iterations}$${b64(salt)}$${b64(await derive(password, salt, iterations))}`;
}

/** Hash de mentira, para gastar o mesmo tempo quando o usuário não existe (não entrega quem tem conta). */
const DUMMY_SALT = new Uint8Array(16);
export async function burnPasswordTime(password: string, iterations = DEFAULT_ITERATIONS): Promise<void> {
  await derive(password, DUMMY_SALT, iterations);
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [alg, it, salt, hash] = stored.split('$');
  const iterations = Number(it);
  if (alg !== 'pbkdf2-sha256' || !salt || !hash || !(iterations >= MIN_ITERATIONS && iterations <= MAX_ITERATIONS)) return false;
  const got = await derive(password, unb64(salt), iterations);
  const want = unb64(hash);
  if (got.length !== want.length) return false;
  let diff = 0;
  for (let i = 0; i < got.length; i++) diff |= got[i] ^ want[i];
  return diff === 0;
}
