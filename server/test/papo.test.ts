import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { PapoHost, PAPO_INTERVALO_MS, PAPO_LIGAS_MS, PAPO_MAX_HISTORICO, PAPO_MAX_JANELA, PAPO_TETO_DIA, type PapoAtt, type PapoState } from '../src/papo/host';
import { filtrar } from '../src/papo/filtro';
import { createTestDb } from './d1-sqlite';

/** Chat global: a sala (limites, filtro, teto do dia) e as rotas (conta nova, denúncia, silenciar). */

class Sock {
  sent: any[] = [];
  open = true;
  closeCode: number | null = null;
  constructor(public att: PapoAtt) {}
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
  all(t: string) {
    return this.sent.filter((m) => m.t === t);
  }
}

let clock = Date.parse('2026-12-10T18:00:00Z');

/** A liga de cada conta "no banco" (o que a sala lê para conferir quem mudou de liga). */
const ligasNoBanco = new Map<string, number>();

function sala() {
  let stored: PapoState | undefined;
  const socks: Sock[] = [];
  const host = new PapoHost({
    load: async () => (stored ? structuredClone(stored) : undefined),
    save: async (s) => void (stored = structuredClone(s)),
    sockets: (role) => socks.filter((s) => s.open && (!role || s.att.role === role)).map((s) => ({ ws: s as any, att: s.att })),
    now: () => clock,
    ligas: async () => new Map(ligasNoBanco),
  });
  const f = {
    host,
    get stored() {
      return stored!;
    },
    set stored(v: PapoState) {
      stored = v;
    },
    async connect(att: PapoAtt) {
      const r = await host.handle(new Request('https://papo/ticket', { method: 'POST', body: JSON.stringify({ att }) }));
      const { ticket } = (await r.json()) as { ticket: string };
      const ok = await host.authorize(ticket);
      if (!ok) return null;
      const s = new Sock(ok);
      socks.push(s);
      await host.connected(s as any, ok);
      return s;
    },
    say: (s: Sock, text: string) => host.message(s as any, s.att, JSON.stringify({ t: 'msg', text })),
  };
  return f;
}
const jog = (pid: string, extra: Partial<PapoAtt> = {}): PapoAtt => ({ role: 'jogador', pid, nick: pid.toUpperCase(), avatar: null, liga: null, pode: true, ...extra });

beforeEach(() => {
  ligasNoBanco.clear();
  clock = Date.parse('2026-12-10T18:00:00Z');
});

describe('sala do chat', () => {
  it('quem lê recebe o histórico e as mensagens novas, sem o id da conta', async () => {
    const f = sala();
    const a = (await f.connect(jog('ana')))!;
    await f.say(a, '  oi   gente  ');
    const l = (await f.connect({ role: 'leitor' }))!;
    expect(l.last('oi')).toMatchObject({ pode: false, dono: false, cheio: false });
    expect(l.last('oi').msgs).toEqual([{ id: 1, nick: 'ANA', avatar: null, liga: null, text: 'oi gente', at: clock }]);
    await f.say(l, 'posso?');
    expect(l.last('erro').text).toMatch(/Entre na sua conta/);
    clock += PAPO_INTERVALO_MS;
    await f.say(a, 'segunda');
    expect(l.last('msg').m).toMatchObject({ id: 2, text: 'segunda' });
    expect(l.last('msg').m.pid).toBeUndefined();
  });

  it('ingresso falso ou vencido não entra', async () => {
    const f = sala();
    expect(await f.host.authorize('abc.999.def')).toBeNull();
    const r = await f.host.handle(new Request('https://papo/ticket', { method: 'POST', body: JSON.stringify({ att: jog('ana') }) }));
    const { ticket } = (await r.json()) as { ticket: string };
    clock += 61_000;
    expect(await f.host.authorize(ticket)).toBeNull();
  });

  it('conta que ainda não pode escrever recebe o motivo', async () => {
    const f = sala();
    const n = (await f.connect(jog('novo', { pode: false, motivo: 'Contas novas podem escrever no chat depois de 1 dia.' })))!;
    expect(n.last('oi')).toMatchObject({ pode: false, motivo: 'Contas novas podem escrever no chat depois de 1 dia.' });
    await f.say(n, 'oi');
    expect(n.last('erro').text).toMatch(/depois de 1 dia/);
    expect(f.stored.hist).toEqual([]);
  });

  it('intervalo, repetida, tamanho e o limite de 20 em 5 minutos', async () => {
    const f = sala();
    const a = (await f.connect(jog('ana')))!;
    await f.say(a, 'um');
    await f.say(a, 'dois');
    expect(a.last('erro').text).toMatch(/espere uns segundos/);
    clock += PAPO_INTERVALO_MS;
    await f.say(a, 'UM');
    expect(a.last('erro').text).toMatch(/já mandou/);
    await f.say(a, 'x'.repeat(201));
    expect(a.last('erro').text).toMatch(/no máximo 200/);
    for (let i = 2; i <= PAPO_MAX_JANELA; i++) {
      await f.say(a, `msg ${i}`);
      clock += PAPO_INTERVALO_MS;
    }
    expect(f.stored.hist.length).toBe(PAPO_MAX_JANELA);
    await f.say(a, 'mais uma');
    expect(a.last('erro').text).toMatch(/muitas mensagens/);
    clock += 5 * 60_000;
    await f.say(a, 'voltei');
    expect(f.stored.hist.at(-1)!.text).toBe('voltei');
  });

  it('palavrão vira asterisco e o histórico guarda só as últimas', async () => {
    expect(filtrar('que merda de jogo')).toBe('que ***** de jogo');
    expect(filtrar('P0RR4, vai  tomar no cu!')).toBe('*****, ********!');
    expect(filtrar('bom jogo, parabéns')).toBe('bom jogo, parabéns');
    expect(filtrar('TCK ARROMBA MEU CU')).toBe('TCK ******* MEU **');
    expect(filtrar('seus putas, que jogo fodido')).toBe('seus *****, que jogo ******');
    expect(filtrar('o viaduto de Boston caiu, que cura rápida, escutou?')).toBe('o viaduto de Boston caiu, que cura rápida, escutou?');
    const f = sala();
    const d = (await f.connect(jog('dono', { dono: true })))!;
    for (let i = 0; i < PAPO_MAX_HISTORICO + 5; i++) await f.say(d, `m${i}`);
    expect(f.stored.hist.length).toBe(PAPO_MAX_HISTORICO);
    expect(f.stored.hist[0].text).toBe('m5');
  });

  it('no teto do dia o chat vira só leitura e volta no dia seguinte', async () => {
    const f = sala();
    const a = (await f.connect(jog('ana')))!;
    await f.say(a, 'oi');
    f.stored = { ...f.stored, usadas: PAPO_TETO_DIA - 1 };
    const f2 = f; // a sala relê o estado guardado só ao acordar; simula com outra sala no mesmo estado
    const g = sala();
    g.stored = f2.stored;
    const b = (await g.connect(jog('bia')))!;
    await g.say(b, 'última');
    expect(b.last('cheio')).toBeTruthy();
    clock += PAPO_INTERVALO_MS;
    await g.say(b, 'não cabe');
    expect(b.last('erro').text).toMatch(/limite de mensagens de hoje/);
    const h = sala();
    h.stored = g.stored;
    clock += 24 * 3_600_000;
    const c = (await h.connect(jog('caio')))!;
    expect(c.last('oi').cheio).toBe(false);
    await h.say(c, 'bom dia');
    expect(c.last('msg').m.text).toBe('bom dia');
  });

  it('o dono apaga uma mensagem; silenciar tira as mensagens e derruba as abas', async () => {
    const f = sala();
    const a = (await f.connect(jog('ana')))!;
    const d = (await f.connect(jog('dono', { dono: true })))!;
    await f.say(a, 'uma');
    clock += PAPO_INTERVALO_MS;
    await f.say(a, 'duas');
    await f.host.message(a as any, a.att, JSON.stringify({ t: 'apaga', mid: 1 }));
    expect(f.stored.hist.length).toBe(2);
    await f.host.message(d as any, d.att, JSON.stringify({ t: 'apaga', mid: 1 }));
    expect(a.last('apaga')).toEqual({ t: 'apaga', ids: [1] });
    const r = await f.host.handle(new Request('https://papo/mudo', { method: 'POST', body: JSON.stringify({ pid: 'ana' }) }));
    expect(await r.json()).toEqual({ ok: true, apagadas: 1 });
    expect(a.closeCode).toBe(4403);
    expect(d.last('apaga')).toEqual({ t: 'apaga', ids: [2] });
  });

  it('trocou a foto: as mensagens dele no chat e as próximas saem com a foto nova, para todos', async () => {
    const f = sala();
    const a = (await f.connect(jog('ana', { avatar: 'foto#borda=1' })))!;
    const b = (await f.connect(jog('bia')))!;
    await f.say(a, 'antes');
    await f.say(b, 'oi');
    const r = await f.host.handle(new Request('https://papo/perfil', { method: 'POST', body: JSON.stringify({ pid: 'ana', avatar: 'foto#borda=2' }) }));
    expect(await r.json()).toEqual({ ok: true });
    expect(b.last('perfil')).toEqual({ t: 'perfil', nick: 'ANA', avatar: 'foto#borda=2' });
    expect(f.stored.hist.map((m) => m.avatar)).toEqual(['foto#borda=2', null]);
    clock += PAPO_INTERVALO_MS;
    await f.say(a, 'depois');
    expect(b.last('msg').m).toMatchObject({ text: 'depois', avatar: 'foto#borda=2' });
    // Quem chega depois já recebe o histórico com a foto nova.
    const c = (await f.connect({ role: 'leitor' }))!;
    expect(c.last('oi').msgs.map((m: any) => m.avatar)).toEqual(['foto#borda=2', null, 'foto#borda=2']);
  });
});

describe('ingresso antigo depois do silêncio', () => {
  it('um ingresso tirado antes do silêncio não entra mais; um tirado depois entra', async () => {
    const f = sala();
    const tirar = async (att: PapoAtt) => ((await (await f.host.handle(new Request('https://papo/ticket', { method: 'POST', body: JSON.stringify({ att }) }))).json()) as { ticket: string }).ticket;
    const guardado = await tirar(jog('ana'));
    const daBia = await tirar(jog('bia'));
    clock += 5_000;
    await f.host.handle(new Request('https://papo/mudo', { method: 'POST', body: JSON.stringify({ pid: 'ana' }) }));
    clock += 1_000;
    expect(await f.host.authorize(guardado)).toBeNull();
    // Os outros não são afetados, e o ingresso novo dela (já sem poder escrever) entra.
    expect(await f.host.authorize(daBia)).toMatchObject({ pid: 'bia' });
    expect(await f.host.authorize(await tirar(jog('ana', { pode: false })))).toMatchObject({ pid: 'ana', pode: false });
  });
});

describe('liga no chat', () => {
  it('mudou de liga: as mensagens dele no chat e as próximas saem com o emblema novo; o dono não muda', async () => {
    const f = sala();
    ligasNoBanco.set('ana', 1);
    const a = (await f.connect(jog('ana', { liga: 1 })))!;
    const d = (await f.connect(jog('dono', { dono: true, liga: 8 })))!;
    await f.say(a, 'no bronze');
    await f.say(d, 'oi');
    ligasNoBanco.set('ana', 2);
    // Dentro do mesmo minuto a sala não confere de novo.
    clock += PAPO_INTERVALO_MS;
    await f.say(a, 'ainda bronze');
    expect(d.last('msg').m).toMatchObject({ text: 'ainda bronze', liga: 1 });
    expect(d.last('perfil')).toBeUndefined();
    clock += PAPO_LIGAS_MS;
    await f.say(a, 'subi');
    expect(d.last('perfil')).toEqual({ t: 'perfil', nick: 'ANA', liga: 2 });
    expect(d.last('msg').m).toMatchObject({ text: 'subi', liga: 2 });
    expect(f.stored.hist.map((m) => m.liga)).toEqual([2, 8, 2, 2]);
  });

  it('quem abre o chat já recebe o histórico com a liga de agora, mesmo de quem saiu', async () => {
    const f = sala();
    const a = (await f.connect(jog('ana')))!;
    await f.say(a, 'na colocação');
    a.open = false;
    ligasNoBanco.set('ana', 3);
    clock += PAPO_LIGAS_MS;
    const l = (await f.connect({ role: 'leitor' }))!;
    expect(l.last('oi').msgs[0]).toMatchObject({ text: 'na colocação', liga: 3 });
  });
});

describe('rotas do chat', () => {
  let db: ReturnType<typeof createTestDb>;
  let env: any;
  let f: ReturnType<typeof sala>;
  let ipSeq = 0;
  const app = createApp({ now: () => new Date(clock) });

  beforeEach(() => {
    db = createTestDb();
    f = sala();
    const ns = { idFromName: (n: string) => n, get: () => ({ fetch: (url: string, init?: RequestInit) => f.host.handle(new Request(url, init)) }) };
    env = { DB: db.db, EXTRA_ORIGINS: '', SITE_URL: 'https://triviavlr.com.br', PAPO: ns };
  });

  async function call(method: string, path: string, opts: { token?: string; body?: unknown } = {}) {
    const headers: Record<string, string> = { 'CF-Connecting-IP': `10.9.${Math.floor(++ipSeq / 250)}.${ipSeq % 250}` };
    if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
    if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
    const res = await app.request(`https://api.test${path}`, { method, headers, body: opts.body === undefined ? undefined : JSON.stringify(opts.body) }, env);
    return { status: res.status, json: (await res.json().catch(() => null)) as any };
  }
  async function novo(nickname: string) {
    const r = await call('POST', '/api/players', { body: { nickname } });
    expect(r.status).toBe(201);
    return r.json as { playerId: string; token: string; nickname: string };
  }
  const jogou = (id: string, dias: number) => {
    for (let i = 0; i < dias; i++) db.raw.prepare("INSERT INTO results (player_id, mode, date, score, data, created_at) VALUES (?, 'trivia_daily', ?, 500, '{}', 1)").run(id, `2026-12-0${i + 1}`);
  };
  /** Entra na sala com o ingresso da rota. */
  async function entra(token?: string) {
    const r = await call('POST', '/api/chat/ticket', { token });
    expect(r.status).toBe(200);
    const att = (await f.host.authorize(r.json.ticket))!;
    const s = new Sock(att);
    await f.host.connected(s as any, att);
    return s;
  }

  it('o dono libera o chat para uma conta sem vínculo, e tira a liberação; desvincular o login fecha o chat de novo', async () => {
    const dono = await novo('OpalaTV');
    const a = await novo('Ana Clara');
    expect((await entra(a.token)).att.pode).toBe(false);
    const agir = (action: string, token = dono.token) => call('POST', '/api/admin/users', { token, body: { nickname: 'Ana Clara', action } });
    // Só o dono libera.
    expect((await agir('chat-free', a.token)).status).toBe(403);
    expect((await agir('chat-free')).json.user.chatFree).toBe(true);
    const s = await entra(a.token);
    expect(s.att).toMatchObject({ pode: true, dono: false });
    expect(s.att.motivo).toBeUndefined();
    expect((await agir('chat-unfree')).json.user.chatFree).toBe(false);
    expect((await entra(a.token)).att.pode).toBe(false);

    // Com o Google vinculado escreve; desvinculou, volta a só ler.
    db.raw.prepare("INSERT INTO player_links (player_id, provider, external_id, name, linked_at) VALUES (?, 'google', 'g9', 'ana', 1)").run(a.playerId);
    expect((await entra(a.token)).att.pode).toBe(true);
    expect((await call('POST', '/api/me/unlink', { body: { provider: 'google' } })).status).toBe(401);
    expect((await call('POST', '/api/me/unlink', { token: a.token, body: { provider: 'twitch' } })).status).toBe(400);
    expect((await call('POST', '/api/me/unlink', { token: a.token, body: { provider: 'discord' } })).status).toBe(404);
    expect((await call('POST', '/api/me/unlink', { token: a.token, body: { provider: 'google' } })).json).toEqual({ ok: true });
    expect((await call('GET', '/api/me/login', { token: a.token })).json.google.linked).toBe(false);
    expect((await entra(a.token)).att.pode).toBe(false);
  });

  it('sem conta só lê; conta sem login vinculado também, por mais antiga que seja; com o Discord ou o Google, escreve', async () => {
    expect((await entra()).att).toEqual({ role: 'leitor' });
    const a = await novo('Ana Clara');
    const b = await novo('Beto Vlr');
    let s = await entra(a.token);
    expect(s.att).toMatchObject({ role: 'jogador', nick: 'Ana Clara', pode: false, dono: false });
    expect(s.att.motivo).toMatch(/vincule o Discord ou o Google/);
    await f.say(s, 'oi');
    expect(s.last('erro').text).toMatch(/vincule o Discord ou o Google/);
    expect(f.stored.hist).toEqual([]);
    // Com login vinculado, escreve na hora.
    db.raw.prepare("INSERT INTO player_links (player_id, provider, external_id, name, linked_at) VALUES (?, 'discord', 'd1', 'beto', 1)").run(b.playerId);
    expect((await entra(b.token)).att).toMatchObject({ pode: true });
    // Sem vínculo, a idade da conta não libera mais.
    clock += 30 * 86_400_000;
    s = await entra(a.token);
    expect(s.att.pode).toBe(false);
    // Vinculou o Google: escreve.
    db.raw.prepare("INSERT INTO player_links (player_id, provider, external_id, name, linked_at) VALUES (?, 'google', 'g1', 'ana', 1)").run(a.playerId);
    s = await entra(a.token);
    expect(s.att.pode).toBe(true);
    expect(s.att.motivo).toBeUndefined();
  });

  it('o dono escreve desde o começo', async () => {
    const d = await novo('OpalaTV');
    expect((await entra(d.token)).att).toMatchObject({ pode: true, dono: true });
  });

  it('sem a sala configurada responde indisponível', async () => {
    delete env.PAPO;
    expect((await call('POST', '/api/chat/ticket')).status).toBe(503);
  });

  it('denunciar guarda o texto; o dono vê e bane (silenciar não existe mais)', async () => {
    const d = await novo('OpalaTV');
    const a = await novo('Ana Clara');
    const b = await novo('Beto Vlr');
    jogou(a.playerId, 3);
    db.raw.prepare("INSERT INTO player_links (player_id, provider, external_id, name, linked_at) VALUES (?, 'discord', 'd-ana', 'ana', 1)").run(a.playerId);
    const sa = await entra(a.token);
    await f.say(sa, 'mensagem feia');
    expect((await call('POST', '/api/chat/report', { body: { id: 1 } })).status).toBe(401);
    expect((await call('POST', '/api/chat/report', { token: a.token, body: { id: 1 } })).status).toBe(400);
    expect((await call('POST', '/api/chat/report', { token: b.token, body: { id: 99 } })).status).toBe(404);
    expect((await call('POST', '/api/chat/report', { token: b.token, body: { id: 1 } })).json).toEqual({ ok: true });
    // Denunciar de novo a mesma mensagem não duplica.
    await call('POST', '/api/chat/report', { token: b.token, body: { id: 1 } });
    expect((await call('GET', '/api/admin/chat', { token: b.token })).status).toBe(403);
    let adm = (await call('GET', '/api/admin/chat', { token: d.token })).json;
    expect(adm.reports).toHaveLength(1);
    expect(adm.reports[0]).toMatchObject({ text: 'mensagem feia', author: 'Ana Clara', reporter: 'Beto Vlr', total: 1 });

    // Silenciar não existe mais; um silêncio antigo guardado também não vale.
    expect((await call('POST', '/api/chat/mute', { token: d.token, body: { nickname: 'Ana Clara', days: 7 } })).status).toBe(404);
    db.raw.prepare('INSERT INTO chat_mutes (player_id, until, created_at) VALUES (?, ?, 1)').run(a.playerId, clock + 86_400_000);
    expect((await entra(a.token)).att.pode).toBe(true);
    // A punição é o banimento: as mensagens somem, as denúncias fecham e a conta não entra mais no chat.
    expect((await call('POST', '/api/admin/users', { token: b.token, body: { nickname: 'Ana Clara', action: 'ban', days: 7 } })).status).toBe(403);
    expect((await call('POST', '/api/admin/users', { token: d.token, body: { nickname: 'ana clara', action: 'ban', days: 7 } })).status).toBe(200);
    expect(f.stored.hist).toEqual([]);
    adm = (await call('GET', '/api/admin/chat', { token: d.token })).json;
    expect(adm).toEqual({ reports: [] });
    expect((await call('POST', '/api/chat/ticket', { token: a.token })).status).toBe(403);
    // O prazo vence sozinho.
    clock += 8 * 86_400_000;
    expect((await entra(a.token)).att.pode).toBe(true);
  });
});
