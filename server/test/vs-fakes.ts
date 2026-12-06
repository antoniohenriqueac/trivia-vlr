import { VsHost, type VsAtt, type VsPlatform } from '../src/vs/host';
import type { VsRole, VsState } from '../src/vs/engine';
import type { Calendar } from '../src/core/calendar';
import { seeded } from './subathon-fakes';

/** WebSocket de mentira do x1 streamer vs chat (guarda o que o servidor mandou e o último "ping"). */
export class VsSocket {
  sent: any[] = [];
  raw: string[] = [];
  open = true;
  closeCode: number | null = null;
  pingAt = 0;
  constructor(public att: VsAtt) {}
  send(data: string) {
    this.raw.push(data);
    this.sent.push(JSON.parse(data));
  }
  close(code?: number) {
    this.open = false;
    this.closeCode = code ?? 1000;
  }
  get state() {
    return this.last('state');
  }
  last(t: string) {
    return [...this.sent].reverse().find((m) => m.t === t);
  }
}

/** Uma sala (VsHost) com storage, alarme e sockets em memória — o que o VsRoom faz na Cloudflare. */
export class FakeVs {
  stored: VsState | undefined;
  alarmAt: number | null = null;
  sockets: VsSocket[] = [];
  host: VsHost;
  wakes = 0;
  private platform: VsPlatform;
  constructor(
    private clock: () => number,
    cal: Calendar | null = null,
    rand = seeded(11),
  ) {
    this.platform = {
      load: async () => (this.stored ? structuredClone(this.stored) : undefined),
      save: async (s) => {
        this.stored = structuredClone(s);
      },
      clear: async () => {
        this.stored = undefined;
        this.alarmAt = null;
      },
      setAlarm: async (at) => {
        this.alarmAt = at;
      },
      sockets: (role?: VsRole) =>
        this.sockets.filter((s) => s.open && (!role || s.att.role === role)).map((ws) => ({ ws, att: structuredClone(ws.att) })),
      attach: (ws, att) => {
        (ws as VsSocket).att = structuredClone(att);
      },
      lastSeen: (ws, att) => Math.max(att.seen ?? 0, (ws as VsSocket).pingAt),
      calendar: async () => cal,
      rand,
      now: clock,
    };
    this.host = new VsHost(this.platform);
  }

  call(path: string, body?: unknown) {
    return this.host.handle(
      new Request(`https://vs/${path}`, {
        method: body === undefined ? 'GET' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
      }),
    );
  }

  async connect(ticket: string): Promise<VsSocket | null> {
    const att = await this.host.authorize(ticket);
    if (!att) return null;
    const ws = new VsSocket(structuredClone(att));
    this.sockets.push(ws);
    this.wakes++;
    await this.host.connected(ws, structuredClone(att));
    return ws;
  }

  async send(ws: VsSocket, msg: unknown) {
    this.wakes++;
    await this.host.message(ws, structuredClone(ws.att), typeof msg === 'string' ? msg : JSON.stringify(msg));
  }

  ping(ws: VsSocket) {
    ws.pingAt = this.clock();
  }

  async drop(ws: VsSocket) {
    ws.open = false;
    await this.host.closed(ws, structuredClone(ws.att));
  }

  /** Hibernação: o objeto some da memória e volta só com o storage e os attachments. */
  hibernate() {
    this.host = new VsHost(this.platform);
  }

  async runAlarm() {
    if (this.alarmAt !== null && this.clock() >= this.alarmAt) {
      this.alarmAt = null;
      this.wakes++;
      await this.host.alarm();
      return true;
    }
    return false;
  }
}

/** DurableObjectNamespace de mentira para as rotas do Worker. */
export function fakeVsRooms(clock: () => number) {
  const rooms = new Map<string, FakeVs>();
  const room = (code: string) => {
    if (!rooms.has(code)) rooms.set(code, new FakeVs(clock));
    return rooms.get(code)!;
  };
  const ns = {
    idFromName: (name: string) => name,
    get: (id: string) => ({
      fetch: (url: string, init?: RequestInit) => room(id).host.handle(new Request(url, init)),
    }),
  };
  return { ns: ns as any, room, rooms };
}
