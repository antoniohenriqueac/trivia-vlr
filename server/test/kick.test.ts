import { describe, expect, it } from 'vitest';
import { cleanKickSlug, importKickKey, kickFresh, matchesPrefix, parseKickChat, verifyKick } from '../src/kick/core';
import { IDLE_MS, KickRelay, cleanRelayPrefix, type RelayListener, type RelayState } from '../src/kick/relay';
import { cleanChannel } from '../src/subathon/engine';

const corpo = (o: Record<string, unknown> = {}) => ({
  message_id: 'm1',
  broadcaster: { user_id: 10, username: 'TCK', channel_slug: 'tck' },
  sender: { user_id: 77, username: 'Fulano', is_anonymous: false, identity: { badges: [{ text: 'Subscriber', type: 'subscriber' }] } },
  content: '!r jett',
  created_at: '2026-01-14T16:08:06Z',
  ...o,
});

describe('Kick: peças puras', () => {
  it('limpa o nome do canal', () => {
    expect(cleanKickSlug('https://kick.com/TCK?x=1')).toBe('tck');
    expect(cleanKickSlug('kick:some-name_1')).toBe('some-name_1');
    expect(cleanKickSlug('@tck')).toBe('tck');
    expect(cleanKickSlug('a b')).toBeNull();
    expect(cleanKickSlug('ab')).toBeNull();
  });

  it('o canal das salas aceita Twitch e Kick', () => {
    expect(cleanChannel('twitch.tv/Opala_TV')).toBe('opala_tv');
    expect(cleanChannel('kick.com/TCK')).toBe('kick:tck');
    expect(cleanChannel('kick:some-name')).toBe('kick:some-name');
    expect(cleanChannel('kick:a')).toBeNull();
    expect(cleanChannel('some-name')).toBeNull();
  });

  it('lê a mensagem do webhook', () => {
    const r = parseKickChat(corpo(), 5000)!;
    expect(r.slug).toBe('tck');
    expect(r.msg).toEqual({ id: 'm1', userId: '77', login: 'fulano', name: 'Fulano', text: '!r jett', ts: 5000, mod: false });
    expect(parseKickChat(corpo({ sender: { user_id: 10, username: 'TCK' } }), 1)!.msg.mod).toBe(true);
    expect(parseKickChat(corpo({ sender: { user_id: 5, username: 'Mod', identity: { badges: [{ type: 'moderator' }] } } }), 1)!.msg.mod).toBe(true);
    expect(parseKickChat(corpo({ content: '   ' }), 1)).toBeNull();
    expect(parseKickChat(corpo({ sender: { username: 'x' } }), 1)).toBeNull();
    expect(parseKickChat(null, 1)).toBeNull();
  });

  it('filtra pelo comando', () => {
    expect(matchesPrefix('!r jett', '!r')).toBe(true);
    expect(matchesPrefix('  !R Jett', '!r')).toBe(true);
    expect(matchesPrefix('!rjett', '!r')).toBe(false);
    expect(matchesPrefix('oi', '!r')).toBe(false);
    expect(matchesPrefix('oi', '')).toBe(true);
    expect(matchesPrefix('!pular', '!*')).toBe(true);
    expect(matchesPrefix('oi !pular', '!*')).toBe(false);
    expect(cleanRelayPrefix(' !R x ')).toBe('!r');
  });

  it('confere a assinatura da Kick e a idade do aviso', async () => {
    const par = (await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify'])) as CryptoKeyPair;
    const spki = Buffer.from(await crypto.subtle.exportKey('spki', par.publicKey)).toString('base64');
    const pem = `-----BEGIN PUBLIC KEY-----\n${spki.match(/.{1,64}/g)!.join('\n')}\n-----END PUBLIC KEY-----\n`;
    const key = await importKickKey(pem);
    const raw = JSON.stringify(corpo());
    const sig = Buffer.from(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', par.privateKey, new TextEncoder().encode(`id1.2026-01-14T16:08:06Z.${raw}`))).toString('base64');
    expect(await verifyKick(key, 'id1', '2026-01-14T16:08:06Z', raw, sig)).toBe(true);
    expect(await verifyKick(key, 'id2', '2026-01-14T16:08:06Z', raw, sig)).toBe(false);
    expect(await verifyKick(key, 'id1', '2026-01-14T16:08:06Z', raw + ' ', sig)).toBe(false);
    expect(await verifyKick(key, 'id1', '2026-01-14T16:08:06Z', raw, 'lixo!!')).toBe(false);
    const t = Date.parse('2026-01-14T16:08:06Z');
    expect(kickFresh('2026-01-14T16:08:06Z', t + 60_000)).toBe(true);
    expect(kickFresh('2026-01-14T16:08:06Z', t + 6 * 60_000)).toBe(false);
    expect(kickFresh('ontem', t)).toBe(false);
  });
});

function ponte(o: { canal?: boolean; creds?: boolean } = {}) {
  let estado: RelayState | null = null;
  let agora = 1_000_000_000_000;
  const ouvintes: (RelayListener & { got: string[] })[] = [];
  const pedidos: { url: string; method: string; body: string }[] = [];
  let alarme: number | null = null;
  const fetchFalso = (async (input: unknown, init?: { method?: string; body?: unknown }) => {
    const url = String(input);
    pedidos.push({ url, method: init?.method ?? 'GET', body: String(init?.body ?? '') });
    const j = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status });
    if (url.endsWith('/oauth/token')) return j({ access_token: 'tok', expires_in: 3600, token_type: 'Bearer' });
    if (url.includes('/public/v1/channels')) return j({ data: o.canal === false ? [] : [{ broadcaster_user_id: 10, slug: 'tck' }] });
    if (url.includes('/events/subscriptions') && init?.method === 'POST') return j({ data: [{ name: 'chat.message.sent', version: 1, subscription_id: 'sub1' }] });
    if (url.includes('/events/subscriptions') && init?.method === 'DELETE') return new Response(null, { status: 204 });
    return j({ data: [] });
  }) as typeof fetch;
  const r = new KickRelay({
    load: async () => estado,
    save: async (s) => void (estado = structuredClone(s)),
    listeners: () => ouvintes,
    setAlarm: async (at) => void (alarme = at),
    now: () => agora,
    fetch: fetchFalso,
    clientId: o.creds === false ? undefined : 'id',
    clientSecret: o.creds === false ? undefined : 'seg',
  });
  const ouvir = (prefix: string) => {
    const l = { prefix, got: [] as string[], send: (d: string) => void l.got.push(d) };
    ouvintes.push(l);
    return l;
  };
  return { r, pedidos, ouvir, ouvintes, estado: () => estado, alarme: () => alarme, passa: (ms: number) => void (agora += ms) };
}

describe('Kick: ponte do chat de um canal', () => {
  it('sem o app configurado, avisa que a Kick não está ligada', async () => {
    const p = ponte({ creds: false });
    expect(await p.r.ticket('tck')).toMatchObject({ ok: false, status: 503 });
    expect(p.pedidos).toHaveLength(0);
  });

  it('canal que não existe: erro claro, sem inscrição', async () => {
    const p = ponte({ canal: false });
    expect(await p.r.ticket('naoexiste')).toMatchObject({ ok: false, status: 404 });
    expect(p.pedidos.some((x) => x.method === 'POST' && x.url.includes('subscriptions'))).toBe(false);
  });

  it('inscreve no chat uma vez, dá ingresso e só aceita ingresso válido e dentro do prazo', async () => {
    const p = ponte();
    const a = await p.r.ticket('kick.com/TCK');
    expect(a.ok).toBe(true);
    const sub = p.pedidos.find((x) => x.method === 'POST' && x.url.includes('subscriptions'))!;
    expect(JSON.parse(sub.body)).toEqual({ broadcaster_user_id: 10, events: [{ name: 'chat.message.sent', version: 1 }], method: 'webhook' });
    expect(p.estado()!.subIds).toEqual(['sub1']);
    expect(p.alarme()).toBe(1_000_000_000_000 + IDLE_MS);
    const n = p.pedidos.length;
    const b = await p.r.ticket('tck');
    expect(p.pedidos.length).toBe(n);
    if (!a.ok || !b.ok) throw new Error('sem ingresso');
    expect(await p.r.authorize(a.ticket)).toBe(true);
    expect(await p.r.authorize(a.ticket.slice(0, -2) + 'xx')).toBe(false);
    expect(await p.r.authorize(null)).toBe(false);
    p.passa(61_000);
    expect(await p.r.authorize(a.ticket)).toBe(false);
  });

  it('repassa só o comando que cada ouvinte quer e conta os comandos em uso', async () => {
    const p = ponte();
    const a = p.ouvir('!r');
    const b = p.ouvir('');
    const msg = (text: string) => ({ id: 'x', userId: '1', login: 'a', name: 'A', text, ts: 1, mod: false });
    expect(p.r.message(msg('!r jett'))).toEqual({ listeners: 2, prefixes: ['!r', ''] });
    p.r.message(msg('bom dia'));
    expect(a.got).toHaveLength(1);
    expect(b.got).toHaveLength(2);
    expect(JSON.parse(a.got[0])).toEqual({ t: 'chat', m: msg('!r jett') });
  });

  it('sem ninguém ouvindo, o alarme cancela a inscrição; com alguém, não', async () => {
    const p = ponte();
    await p.r.ticket('tck');
    const l = p.ouvir('!r');
    await p.r.left();
    expect(p.alarme()).toBe(1_000_000_000_000 + IDLE_MS);
    await p.r.alarm();
    expect(p.estado()!.subIds).toEqual(['sub1']);
    p.ouvintes.splice(p.ouvintes.indexOf(l), 1);
    await p.r.alarm();
    expect(p.estado()!.subIds).toEqual([]);
    expect(p.pedidos.some((x) => x.method === 'DELETE' && x.url.includes('id=sub1'))).toBe(true);
  });
});
