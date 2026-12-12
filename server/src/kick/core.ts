/**
 * Chat da KICK pelas vias oficiais (API pública de desenvolvedor, docs.kick.com):
 * o Trivia VLR tem um "Kick App"; com o token do app ele se inscreve no evento
 * `chat.message.sent` do canal do streamer e a Kick manda cada mensagem para o nosso
 * webhook (POST /api/kick/webhook), assinada com a chave privada dela.
 *
 * Aqui ficam as peças PURAS (testadas em Node): nome do canal, leitura do corpo do
 * webhook, conferência da assinatura e o filtro por comando.
 */

/** O "slug" do canal: o que vem depois de kick.com/ (minúsculo). */
export const KICK_SLUG_RE = /^[a-z0-9_-]{3,25}$/;

/** Aceita "canal", "@canal", "kick:canal" ou "kick.com/canal". */
export function cleanKickSlug(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const c = raw
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/^(www\.|m\.)?kick\.com\//, '')
    .replace(/^kick:/, '')
    .replace(/^[#@]/, '')
    .replace(/[/?].*$/, '');
  return KICK_SLUG_RE.test(c) ? c : null;
}

/** Uma mensagem do chat, no mesmo formato que o overlay já usa para a Twitch. */
export interface KickMsg {
  id: string;
  userId: string;
  login: string;
  name: string;
  text: string;
  /** Instante (ms) em que o nosso servidor recebeu: o `created_at` da Kick só tem segundos. */
  ts: number;
  /** Moderador ou o dono do canal. */
  mod: boolean;
}

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '');

/** Corpo do webhook `chat.message.sent` → canal e mensagem; null se não for uma mensagem aproveitável. */
export function parseKickChat(body: unknown, now: number): { slug: string; msg: KickMsg } | null {
  const o = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  const b = (o.broadcaster && typeof o.broadcaster === 'object' ? o.broadcaster : {}) as Record<string, unknown>;
  const s = (o.sender && typeof o.sender === 'object' ? o.sender : {}) as Record<string, unknown>;
  const slug = cleanKickSlug(b.channel_slug);
  const uid = typeof s.user_id === 'number' && Number.isSafeInteger(s.user_id) && s.user_id > 0 ? String(s.user_id) : '';
  const name = str(s.username, 40).trim();
  const text = str(o.content, 500);
  if (!slug || !uid || !name || !text.trim() || s.is_anonymous === true) return null;
  const identity = (s.identity && typeof s.identity === 'object' ? s.identity : {}) as { badges?: unknown };
  const badges = Array.isArray(identity.badges) ? identity.badges : [];
  const mod =
    s.user_id === b.user_id ||
    badges.some((x) => x && typeof x === 'object' && ['moderator', 'broadcaster'].includes(String((x as { type?: unknown }).type)));
  return { slug, msg: { id: str(o.message_id, 80), userId: uid, login: name.toLowerCase(), name, text, ts: now, mod } };
}

/** A mensagem começa com o comando? (comando vazio = qualquer mensagem; "!*" = tudo que começa com "!") */
export function matchesPrefix(text: string, prefix: string): boolean {
  if (!prefix) return true;
  const t = text.trimStart().toLowerCase();
  if (prefix.endsWith('*')) return t.startsWith(prefix.slice(0, -1));
  if (!t.startsWith(prefix)) return false;
  const rest = t.slice(prefix.length);
  return !rest || /^\s/.test(rest);
}

const b64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

/** Chave pública da Kick (PEM "PUBLIC KEY") → chave do WebCrypto. */
export async function importKickKey(pem: string): Promise<CryptoKey> {
  const der = b64(pem.replace(/-----(BEGIN|END) PUBLIC KEY-----/g, '').replace(/\s+/g, ''));
  return crypto.subtle.importKey('spki', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
}

/** Assinatura do webhook: RSA PKCS#1 v1.5 + SHA-256 sobre "<id>.<timestamp>.<corpo cru>". */
export async function verifyKick(key: CryptoKey, messageId: string, timestamp: string, rawBody: string, signature: string): Promise<boolean> {
  if (!messageId || !timestamp || !signature) return false;
  try {
    return await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64(signature.trim()), new TextEncoder().encode(`${messageId}.${timestamp}.${rawBody}`));
  } catch {
    return false;
  }
}

/** Webhook velho demais (reenvio ou repetição maliciosa): fora. */
export const KICK_MAX_AGE_MS = 5 * 60_000;
export function kickFresh(timestamp: string, now: number): boolean {
  const t = Date.parse(timestamp);
  return Number.isFinite(t) && Math.abs(now - t) <= KICK_MAX_AGE_MS;
}
