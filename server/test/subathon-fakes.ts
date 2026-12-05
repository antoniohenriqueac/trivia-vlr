import { SubathonHost, type SubathonAtt, type SubathonPlatform } from '../src/subathon/host';
import type { Board, SubathonRole, SubathonState } from '../src/subathon/engine';
import type { Calendar } from '../src/core/calendar';

/** WebSocket de mentira do modo subathon (guarda o que o servidor mandou e o último "ping"). */
export class SubSocket {
  sent: any[] = [];
  raw: string[] = [];
  open = true;
  closeCode: number | null = null;
  /** Último "ping" respondido pela Cloudflare (sem acordar o objeto). */
  pingAt = 0;
  constructor(public att: SubathonAtt) {}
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
  all(t: string) {
    return this.sent.filter((m) => m.t === t);
  }
}

/** Gerador determinístico (mulberry32) para a fila. */
export function seeded(seed = 1) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Uma sala (SubathonHost) com storage, alarme e sockets em memória — o que o SubathonRoom faz na Cloudflare. */
export class FakeSubathon {
  stored: SubathonState | undefined;
  board: Board | undefined;
  alarmAt: number | null = null;
  sockets: SubSocket[] = [];
  host: SubathonHost;
  saves = 0;
  boardSaves = 0;
  alarmsSet = 0;
  /** Quantas vezes o objeto "acordou" (alarme ou mensagem/conexão). */
  wakes = 0;
  private platform: SubathonPlatform;
  constructor(
    private clock: () => number,
    cal: Calendar | null = null,
    rand = seeded(7),
  ) {
    this.platform = {
      load: async () => (this.stored ? structuredClone(this.stored) : undefined),
      save: async (s) => {
        this.saves++;
        this.stored = structuredClone(s);
      },
      loadBoard: async () => (this.board ? structuredClone(this.board) : undefined),
      saveBoard: async (b) => {
        this.boardSaves++;
        this.board = structuredClone(b);
      },
      clear: async () => {
        this.stored = undefined;
        this.board = undefined;
        this.alarmAt = null;
      },
      setAlarm: async (at) => {
        this.alarmsSet++;
        this.alarmAt = at;
      },
      sockets: (role?: SubathonRole) =>
        this.sockets.filter((s) => s.open && (!role || s.att.role === role)).map((ws) => ({ ws, att: structuredClone(ws.att) })),
      attach: (ws, att) => {
        (ws as SubSocket).att = structuredClone(att);
      },
      lastSeen: (ws, att) => Math.max(att.seen ?? 0, (ws as SubSocket).pingAt),
      calendar: async () => cal,
      rand,
      now: clock,
    };
    this.host = new SubathonHost(this.platform);
  }

  call(path: string, body?: unknown) {
    return this.host.handle(
      new Request(`https://subathon/${path}`, {
        method: body === undefined ? 'GET' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
      }),
    );
  }

  async connect(ticket: string): Promise<SubSocket | null> {
    const att = await this.host.authorize(ticket);
    if (!att) return null;
    const ws = new SubSocket(structuredClone(att));
    this.sockets.push(ws);
    this.wakes++;
    await this.host.connected(ws, structuredClone(att));
    return ws;
  }

  async send(ws: SubSocket, msg: unknown) {
    this.wakes++;
    await this.host.message(ws, structuredClone(ws.att), typeof msg === 'string' ? msg : JSON.stringify(msg));
  }

  /** "ping" do overlay: a Cloudflare responde sem acordar o objeto (não conta em `wakes`). */
  ping(ws: SubSocket) {
    ws.pingAt = this.clock();
  }

  async drop(ws: SubSocket) {
    ws.open = false;
    await this.host.closed(ws, structuredClone(ws.att));
  }

  /** Hibernação: o objeto some da memória e volta só com o storage e os attachments. */
  hibernate() {
    this.host = new SubathonHost(this.platform);
  }

  /** Dispara o alarme se já passou da hora. */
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
export function fakeSubathons(clock: () => number) {
  const rooms = new Map<string, FakeSubathon>();
  const room = (code: string) => {
    if (!rooms.has(code)) rooms.set(code, new FakeSubathon(clock));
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
