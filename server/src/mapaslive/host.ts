import type { HostSocket } from '../live/host';
import { isRoomCode } from '../live/host';
import { Signer, randomId, sha256 } from '../core/tickets';

/**
 * Sala do "Mapas no chat" com sobreposição no OBS (e streamer contra o chat). É SÓ REPASSE:
 * o jogo roda na página do streamer (que lê o chat e fala com /api/play/mapas/chat); ela
 * publica aqui o estado que deve aparecer na live e a sobreposição recebe. Nada vai para o D1.
 *
 * - Duas chaves: a do streamer (publica) e a da sobreposição (só lê). Guardamos só o hash.
 * - As chaves nunca vão em URL: o Worker troca a chave (no corpo) por um ingresso assinado
 *   de 60 s, que é o que vai na URL do WebSocket.
 * - O estado é um JSON de até MAX_ESTADO bytes; quem conecta depois recebe o último.
 * - Sem publicação por 12 h, a sala some.
 */

export type MlRole = 'host' | 'overlay';
export interface MlAtt {
  role: MlRole;
  seen?: number;
}

export interface MlState {
  code: string;
  hostKeyHash: string;
  viewKeyHash: string;
  secret: string;
  estado: unknown;
  criadaEm: number;
  atualizadaEm: number;
}

export interface MlPlatform {
  load(): Promise<MlState | undefined>;
  save(s: MlState): Promise<void>;
  clear(): Promise<void>;
  setAlarm(at: number): Promise<void>;
  sockets(role?: MlRole): { ws: HostSocket; att: MlAtt }[];
  now(): number;
}

export const ML_TTL_MS = 12 * 3_600_000;
export const ML_TICKET_MS = 60_000;
export const ML_MAX_ESTADO = 16_000;
/** No máximo 3 abas do streamer e 3 sobreposições ao mesmo tempo. */
export const ML_MAX_SOCKETS = 3;

const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
const safeSend = (ws: HostSocket, data: string) => {
  try {
    ws.send(data);
  } catch {
    /* socket fechando */
  }
};

export class MapasLiveHost {
  private state: MlState | undefined;
  private signer = new Signer();
  constructor(private p: MlPlatform) {}

  private async room(): Promise<MlState | undefined> {
    this.state ??= await this.p.load();
    return this.state;
  }

  private expirada(s: MlState, now: number) {
    return now - s.atualizadaEm >= ML_TTL_MS;
  }

  private overlaysMsg() {
    return JSON.stringify({ t: 'overlays', n: this.p.sockets('overlay').length });
  }

  async handle(req: Request): Promise<Response> {
    const url = new URL(req.url);
    const now = this.p.now();
    const body = req.method === 'POST' ? ((await req.json().catch(() => null)) as Record<string, unknown> | null) : null;
    if (req.method === 'POST' && url.pathname === '/init') {
      const code = typeof body?.code === 'string' ? body.code : '';
      if (!isRoomCode(code)) return json({ error: 'pedido inválido' }, 400);
      const existing = await this.room();
      if (existing && !this.expirada(existing, now)) return json({ error: 'código em uso' }, 409);
      const hostKey = randomId(24);
      const viewKey = randomId(18);
      const s: MlState = {
        code,
        hostKeyHash: await sha256(hostKey),
        viewKeyHash: await sha256(viewKey),
        secret: randomId(32),
        estado: null,
        criadaEm: now,
        atualizadaEm: now,
      };
      this.state = s;
      await this.p.save(s);
      await this.p.setAlarm(now + ML_TTL_MS);
      return json({ code, hostKey, viewKey }, 201);
    }
    const s = await this.room();
    if (!s || this.expirada(s, now)) return json({ error: 'sala não encontrada ou expirada' }, 404);
    if (req.method === 'POST' && url.pathname === '/ticket') {
      const key = typeof body?.key === 'string' ? body.key : '';
      const h = key ? await sha256(key) : '';
      const role: MlRole | null = h === s.hostKeyHash ? 'host' : h === s.viewKeyHash ? 'overlay' : null;
      if (!role) return json({ error: 'chave inválida — copie o link de novo na página do Mapas no chat' }, 403);
      const exp = now + ML_TICKET_MS;
      const ticket = `${role}.${exp}.${await this.signer.sign(s.secret, `${s.code}|${role}|${exp}`)}`;
      return json({ code: s.code, role, ticket });
    }
    if (req.method === 'GET' && url.pathname === '/info') {
      return json({ code: s.code, overlays: this.p.sockets('overlay').length, temEstado: s.estado !== null });
    }
    return json({ error: 'rota não encontrada' }, 404);
  }

  async authorize(ticket: string | null): Promise<MlAtt | null> {
    if (!ticket || ticket.length > 200) return null;
    const s = await this.room();
    const now = this.p.now();
    if (!s || this.expirada(s, now)) return null;
    const [role, expRaw, sig] = ticket.split('.');
    const exp = Number(expRaw);
    if ((role !== 'host' && role !== 'overlay') || !Number.isFinite(exp) || exp < now || !sig) return null;
    if ((await this.signer.sign(s.secret, `${s.code}|${role}|${exp}`)) !== sig) return null;
    return { role, seen: now };
  }

  async connected(ws: HostSocket, att: MlAtt) {
    const s = await this.room();
    if (!s) return ws.close(4404, 'sala não encontrada');
    if (this.p.sockets(att.role).length > ML_MAX_SOCKETS) return ws.close(4409, 'conexões demais nesta sala');
    if (att.role === 'overlay') safeSend(ws, JSON.stringify({ t: 'state', s: s.estado }));
    else safeSend(ws, JSON.stringify({ t: 'ok', code: s.code }));
    const msg = this.overlaysMsg();
    for (const x of this.p.sockets('host')) safeSend(x.ws, msg);
  }

  async message(ws: HostSocket, att: MlAtt, raw: string | ArrayBuffer) {
    if (att.role !== 'host') return; // a sobreposição só lê
    const s = await this.room();
    if (!s) return ws.close(4404, 'sala não encontrada');
    const text = typeof raw === 'string' ? raw : new TextDecoder().decode(raw);
    if (text.length > ML_MAX_ESTADO) return safeSend(ws, JSON.stringify({ t: 'erro', error: 'estado grande demais' }));
    let m: { t?: unknown; s?: unknown };
    try {
      m = JSON.parse(text);
    } catch {
      return safeSend(ws, JSON.stringify({ t: 'erro', error: 'mensagem inválida' }));
    }
    if (m?.t !== 'state' || typeof m.s !== 'object') return;
    s.estado = m.s ?? null;
    s.atualizadaEm = this.p.now();
    await this.p.save(s);
    const out = JSON.stringify({ t: 'state', s: s.estado });
    for (const x of this.p.sockets('overlay')) safeSend(x.ws, out);
  }

  async closed(_ws: HostSocket, _att: MlAtt) {
    const msg = this.overlaysMsg();
    for (const x of this.p.sockets('host')) safeSend(x.ws, msg);
  }

  async alarm() {
    const s = await this.room();
    if (!s) return;
    const now = this.p.now();
    if (!this.expirada(s, now)) return this.p.setAlarm(s.atualizadaEm + ML_TTL_MS);
    for (const x of this.p.sockets()) x.ws.close(4410, 'sala expirada');
    this.state = undefined;
    await this.p.clear();
  }
}
