import { describe, expect, it } from 'vitest';
import { MapasLiveHost, ML_MAX_ESTADO, ML_TTL_MS, type MlAtt, type MlState } from '../src/mapaslive/host';

class Sock {
  sent: any[] = [];
  open = true;
  closeCode: number | null = null;
  constructor(public att: MlAtt) {}
  send(d: string) {
    this.sent.push(JSON.parse(d));
  }
  close(code?: number) {
    this.open = false;
    this.closeCode = code ?? 1000;
  }
  last(t: string) {
    return [...this.sent].reverse().find((m) => m.t === t);
  }
}

function sala() {
  let clock = Date.parse('2026-12-05T18:00:00Z');
  let stored: MlState | undefined;
  const socks: Sock[] = [];
  const f = {
    alarmAt: null as number | null,
    tick: (ms: number) => (clock += ms),
    get stored() {
      return stored;
    },
    host: null as unknown as MapasLiveHost,
    call: (path: string, body?: unknown) =>
      f.host.handle(new Request(`https://mapaslive/${path}`, { method: body === undefined ? 'GET' : 'POST', body: body === undefined ? undefined : JSON.stringify(body) })),
    async connect(key: string) {
      const r = await f.call('ticket', { key });
      if (r.status !== 200) return null;
      const { ticket } = (await r.json()) as { ticket: string };
      const att = await f.host.authorize(ticket);
      if (!att) return null;
      const s = new Sock(att);
      socks.push(s);
      await f.host.connected(s as any, att);
      return s;
    },
  };
  f.host = new MapasLiveHost({
    load: async () => (stored ? structuredClone(stored) : undefined),
    save: async (s) => void (stored = structuredClone(s)),
    clear: async () => void (stored = undefined),
    setAlarm: async (at) => void (f.alarmAt = at),
    sockets: (role) => socks.filter((s) => s.open && (!role || s.att.role === role)).map((ws) => ({ ws: ws as any, att: ws.att })),
    now: () => clock,
  });
  return f;
}

async function criar(f: ReturnType<typeof sala>) {
  const r = await f.call('init', { code: 'ABC234' });
  expect(r.status).toBe(201);
  return (await r.json()) as { code: string; hostKey: string; viewKey: string };
}

describe('MapasLiveHost', () => {
  it('cria a sala com duas chaves; guarda só os hashes; código repetido = 409', async () => {
    const f = sala();
    const k = await criar(f);
    expect(k.hostKey).not.toBe(k.viewKey);
    expect(JSON.stringify(f.stored)).not.toContain(k.hostKey);
    expect(JSON.stringify(f.stored)).not.toContain(k.viewKey);
    expect((await f.call('init', { code: 'ABC234' })).status).toBe(409);
  });

  it('chave errada é recusada; ingresso adulterado ou vencido não conecta', async () => {
    const f = sala();
    const k = await criar(f);
    expect((await f.call('ticket', { key: 'errada' })).status).toBe(403);
    const { ticket } = (await (await f.call('ticket', { key: k.viewKey })).json()) as { ticket: string };
    expect(ticket.startsWith('overlay.')).toBe(true);
    expect(await f.host.authorize(ticket.replace('overlay.', 'host.'))).toBeNull();
    f.tick(61_000);
    expect(await f.host.authorize(ticket)).toBeNull();
  });

  it('host publica e a sobreposição recebe; quem conecta depois ganha o último estado; sobreposição não publica', async () => {
    const f = sala();
    const k = await criar(f);
    const host = (await f.connect(k.hostKey))!;
    const ov = (await f.connect(k.viewKey))!;
    expect(ov.last('state').s).toBeNull();
    expect(host.last('overlays').n).toBe(1);
    await f.host.message(host as any, host.att, JSON.stringify({ t: 'state', s: { fase: 'rodada', rodada: 1 } }));
    expect(ov.last('state').s).toEqual({ fase: 'rodada', rodada: 1 });
    await f.host.message(ov as any, ov.att, JSON.stringify({ t: 'state', s: { fase: 'hack' } }));
    expect(ov.last('state').s).toEqual({ fase: 'rodada', rodada: 1 });
    const ov2 = (await f.connect(k.viewKey))!;
    expect(ov2.last('state').s).toEqual({ fase: 'rodada', rodada: 1 });
    await f.host.message(host as any, host.att, 'x'.repeat(ML_MAX_ESTADO + 1));
    expect(host.last('erro')).toBeTruthy();
  });

  it('expira 12 h depois da última publicação', async () => {
    const f = sala();
    const k = await criar(f);
    f.tick(ML_TTL_MS - 1000);
    await f.host.alarm();
    expect(f.stored).toBeTruthy();
    f.tick(2000);
    await f.host.alarm();
    expect(f.stored).toBeUndefined();
    expect((await f.call('ticket', { key: k.hostKey })).status).toBe(404);
  });
});
