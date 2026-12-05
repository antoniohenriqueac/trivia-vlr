/**
 * Ingressos das salas (modo streamer e modo subathon): ids aleatórios, hash dos
 * ingressos de host e assinatura HMAC dos ingressos anônimos (viewer/overlay/feeder).
 * O segredo de cada sala nunca sai do Durable Object.
 */

const enc = new TextEncoder();

export const b64url = (bytes: Uint8Array) => {
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

export const fromB64url = (s: string) => {
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/'));
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
};

export async function sha256(text: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', enc.encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export const randomId = (n: number) => b64url(crypto.getRandomValues(new Uint8Array(n)));

/** HMAC-SHA-256 com a chave importada uma vez por segredo (cacheada no objeto). */
export class Signer {
  private key: { secret: string; key: CryptoKey } | null = null;
  async sign(secret: string, data: string): Promise<string> {
    if (this.key?.secret !== secret) {
      const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
      this.key = { secret, key };
    }
    const sig = await crypto.subtle.sign('HMAC', this.key.key, enc.encode(data));
    return b64url(new Uint8Array(sig)).slice(0, 32);
  }
}
