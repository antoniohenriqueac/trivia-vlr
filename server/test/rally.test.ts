import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { amostrasDoFantasma, fantasmaCombina, lerParciais, tempoValido } from '../src/core/rally';
import { RallySalaHost } from '../src/rally/host';
import { createTestDb } from './d1-sqlite';

/** Valorun Rally · 1x1 por link. */

/** Uma gravação no formato do jogo (packGhost): primeira amostra à parte, depois Int16 em base64. */
function fantasma(amostras: number): string {
  const bytes = Buffer.alloc(amostras * 6);
  for (let i = 0; i < amostras * 3; i++) bytes.writeInt16LE((i % 7) - 3, i * 2);
  return `120,-340,157|${bytes.toString('base64')}`;
}

describe('rally: conferência do desafio', () => {
  it('tempo: nem rápido demais para o especial, nem com mais de 15 min', () => {
    expect(tempoValido('fi1', 50_000)).toBe(true);
    expect(tempoValido('fi1', 30_000)).toBe(false); // bot faz 44,3 s: abaixo de 80% disso não é humano
    expect(tempoValido('fi1', 16 * 60_000)).toBe(false);
    expect(tempoValido('fi1', 50_000.5)).toBe(false);
    expect(tempoValido('fi1', '50000')).toBe(false);
  });

  it('gravação: formato do jogo, e do tamanho da volta', () => {
    expect(amostrasDoFantasma(fantasma(500))).toBe(500);
    expect(amostrasDoFantasma('1,2,3|abc')).toBeNull();
    expect(amostrasDoFantasma('oi')).toBeNull();
    expect(amostrasDoFantasma(123)).toBeNull();
    expect(fantasmaCombina(500, 50_000)).toBe(true);
    expect(fantasmaCombina(500, 53_000)).toBe(true); // uma punição de 3 s não entra na gravação
    expect(fantasmaCombina(500, 30_000)).toBe(false); // gravação mais longa que o tempo: tempo inventado
  });

  it('parciais: em ordem e antes da chegada, senão nenhuma', () => {
    expect(lerParciais([10_000, 25_000], 50_000)).toEqual([10_000, 25_000]);
    expect(lerParciais([25_000, 10_000], 50_000)).toEqual([]);
    expect(lerParciais([10_000, 60_000], 50_000)).toEqual([]);
    expect(lerParciais('x', 50_000)).toEqual([]);
  });
});

describe('rally: rotas do 1x1 por link', () => {
  let db: ReturnType<typeof createTestDb>;
  let env: any;
  let ipSeq = 0;
  let clock = Date.parse('2026-12-21T18:00:00Z');
  const app = createApp({ now: () => new Date(clock) });

  beforeEach(() => {
    db = createTestDb();
    env = { DB: db.db, EXTRA_ORIGINS: '', SITE_URL: 'https://triviavlr.com.br' };
    clock = Date.parse('2026-12-21T18:00:00Z');
  });

  async function call(method: string, path: string, opts: { token?: string; body?: unknown } = {}) {
    const headers: Record<string, string> = { 'CF-Connecting-IP': `10.9.${Math.floor(++ipSeq / 250)}.${ipSeq % 250}` };
    if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
    if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
    const res = await app.request(`https://api.test${path}`, { method, headers, body: opts.body === undefined ? undefined : JSON.stringify(opts.body) }, env);
    return { status: res.status, json: (await res.json().catch(() => null)) as any };
  }
  const novo = async (nickname: string) => (await call('POST', '/api/players', { body: { nickname } })).json as { token: string };
  const corpo = (o: object = {}) => ({ etapa: 'fi1', carro: 'kestrel', pintura: 2, tempo: 50_000, parciais: [12_000, 30_000], fantasma: fantasma(500), ...o });

  it('criar pede conta e confere especial, carro, tempo e gravação', async () => {
    expect((await call('POST', '/api/rally/desafios', { body: corpo() })).status).toBe(401);
    const ana = await novo('Ana Clara');
    const criar = (o: object) => call('POST', '/api/rally/desafios', { token: ana.token, body: corpo(o) });
    expect((await criar({ etapa: 'xx9' })).status).toBe(400);
    expect((await criar({ carro: 'fusca' })).status).toBe(400);
    expect((await criar({ pintura: 9 })).status).toBe(400);
    expect((await criar({ tempo: 20_000 })).status).toBe(400);
    expect((await criar({ fantasma: 'nada' })).status).toBe(400);
    expect((await criar({ tempo: 20 * 60_000 })).status).toBe(400);
    const ok = await criar({});
    expect(ok.status).toBe(201);
    expect(ok.json.code).toMatch(/^[A-HJ-NP-Z2-9]{6}$/);
  });

  it('aceita a gravação de uma volta longa (acima dos 16 KB de corpo de sempre)', async () => {
    const ana = await novo('Ana Clara');
    const r = await call('POST', '/api/rally/desafios', { token: ana.token, body: corpo({ etapa: 'se3', tempo: 180_000, fantasma: fantasma(1800) }) });
    expect(r.status).toBe(201);
  });

  it('quem abre o link vê o desafio; o melhor tempo de cada um fica na lista', async () => {
    const ana = await novo('Ana Clara');
    const bia = await novo('Bia Rally');
    const { code } = (await call('POST', '/api/rally/desafios', { token: ana.token, body: corpo() })).json;

    const visto = await call('GET', `/api/rally/desafios/${code}`);
    expect(visto.status).toBe(200);
    expect(visto.json).toMatchObject({ code, etapa: 'fi1', carro: 'kestrel', pintura: 2, tempo: 50_000, parciais: [12_000, 30_000], criador: 'Ana Clara', souCriador: false, resultados: [] });
    expect(visto.json.fantasma).toBe(fantasma(500));
    expect((await call('GET', `/api/rally/desafios/${code}`, { token: ana.token })).json.souCriador).toBe(true);
    expect((await call('GET', `/api/rally/desafios/${code.toLowerCase()}`)).status).toBe(200);

    const tempo = (t: number, token = bia.token) => call('POST', `/api/rally/desafios/${code}/resultado`, { token, body: { tempo: t } });
    expect((await call('POST', `/api/rally/desafios/${code}/resultado`, { body: { tempo: 49_000 } })).status).toBe(401);
    expect((await tempo(49_000, ana.token)).status).toBe(403); // o desafio é dela
    expect((await tempo(10)).status).toBe(400);
    expect((await tempo(52_000)).json.resultados).toEqual([{ nick: 'Bia Rally', tempo: 52_000, tentativas: 1, voce: true }]);
    await tempo(48_500);
    const r = await tempo(51_000); // pior: não troca o melhor
    expect(r.json.resultados).toEqual([{ nick: 'Bia Rally', tempo: 48_500, tentativas: 3, voce: true }]);
    expect((await call('GET', `/api/rally/desafios/${code}`, { token: ana.token })).json.resultados).toEqual([{ nick: 'Bia Rally', tempo: 48_500, tentativas: 3 }]);
  });

  it('código que não existe, mal formado ou vencido', async () => {
    expect((await call('GET', '/api/rally/desafios/ZZZZZZ')).status).toBe(404);
    expect((await call('GET', '/api/rally/desafios/../x')).status).toBe(404);
    const ana = await novo('Ana Clara');
    const { code } = (await call('POST', '/api/rally/desafios', { token: ana.token, body: corpo() })).json;
    clock += 31 * 24 * 3600 * 1000;
    expect((await call('GET', `/api/rally/desafios/${code}`)).status).toBe(410);
  });

  it('painel do dono: números do 1x1 por link e ao vivo', async () => {
    const ana = await novo('Ana Clara');
    const bia = await novo('Bia Rally');
    const { code } = (await call('POST', '/api/rally/desafios', { token: ana.token, body: corpo() })).json;
    await call('POST', `/api/rally/desafios/${code}/resultado`, { token: bia.token, body: { tempo: 52_000 } });
    await call('POST', `/api/rally/desafios/${code}/resultado`, { token: bia.token, body: { tempo: 49_000 } });
    await db.db
      .prepare(
        `INSERT INTO rally_ao_vivo (code, rodada, etapa, carro, p1_id, p1_nick, p1_tempo_ms, p2_id, p2_nick, p2_tempo_ms, vencedor_id, terminou_em)
         VALUES ('SALA22', 1, 'jp3', 'sabre', 'a', 'Ana Clara', 80000, 'b', 'Bia Rally', NULL, 'a', ?)`,
      )
      .bind(clock)
      .run();
    expect((await call('GET', '/api/admin/rally')).status).toBe(401);
    expect((await call('GET', '/api/admin/rally', { token: ana.token })).status).toBe(403);
    const dono = await novo('OpalaTV');
    const r = await call('GET', '/api/admin/rally', { token: dono.token });
    expect(r.status).toBe(200);
    expect(r.json.resumo).toEqual({ desafios: 1, desafiosSemana: 1, aceites: 1, tentativas: 2, corridas: 1, corridasSemana: 1, abandonos: 1, pilotos: 4 });
    expect(r.json.desafios[0]).toMatchObject({ code, nick: 'Ana Clara', etapa: 'fi1', aceites: 1, tentativas: 2, melhor: { nick: 'Bia Rally', tempo: 49_000 } });
    expect(r.json.corridas[0]).toMatchObject({ etapa: 'jp3', pilotos: [{ nick: 'Ana Clara', tempo: 80_000, venceu: true }, { nick: 'Bia Rally', tempo: null, venceu: false }] });
    expect(r.json.porEtapa.map((e: any) => [e.etapa, e.desafios, e.corridas])).toEqual([
      ['fi1', 1, 0],
      ['jp3', 0, 1],
    ]);
  });
});

describe('rally: rotas do 1x1 ao vivo', () => {
  let env: any;
  let ipSeq = 0;
  const app = createApp({ now: () => new Date('2026-12-21T18:00:00Z') });

  /** Namespace de Durable Objects em memória: uma RallySalaHost por código. */
  function salas() {
    const hosts = new Map<string, RallySalaHost>();
    return {
      idFromName: (n: string) => n,
      get(id: string) {
        if (!hosts.has(id)) {
          let st: any;
          hosts.set(id, new RallySalaHost({ load: async () => st, save: async (s) => void (st = s), clear: async () => void (st = undefined), setAlarm: async () => {}, sockets: () => [], now: () => Date.now() }));
        }
        const h = hosts.get(id)!;
        return { fetch: (url: string, init: RequestInit) => h.handle(new Request(url, init)) };
      },
    };
  }

  beforeEach(() => {
    env = { DB: createTestDb().db, EXTRA_ORIGINS: '', SITE_URL: 'https://triviavlr.com.br', RALLYSALAS: salas() };
  });

  async function call(method: string, path: string, opts: { token?: string; body?: unknown } = {}) {
    const headers: Record<string, string> = { 'CF-Connecting-IP': `10.8.${Math.floor(++ipSeq / 250)}.${ipSeq % 250}` };
    if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
    if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
    const res = await app.request(`https://api.test${path}`, { method, headers, body: opts.body === undefined ? undefined : JSON.stringify(opts.body) }, env);
    return { status: res.status, json: (await res.json().catch(() => null)) as any };
  }
  const novo = async (nickname: string) => (await call('POST', '/api/players', { body: { nickname } })).json as { token: string };

  it('criar e entrar pedem conta; a sala tem vaga para dois', async () => {
    expect((await call('POST', '/api/rally/rooms', { body: { etapa: 'fi1', carro: 'kestrel' } })).status).toBe(401);
    const ana = await novo('Ana Clara');
    expect((await call('POST', '/api/rally/rooms', { token: ana.token, body: { etapa: 'nada', carro: 'kestrel' } })).status).toBe(400);
    const r = await call('POST', '/api/rally/rooms', { token: ana.token, body: { etapa: 'fi1', carro: 'kestrel' } });
    expect(r.status).toBe(201);
    const code = r.json.code as string;
    expect((await call('POST', `/api/rally/rooms/${code}/ticket`)).status).toBe(401);
    const bia = await novo('Bia Rally');
    const t = await call('POST', `/api/rally/rooms/${code}/ticket`, { token: bia.token });
    expect(t.status).toBe(200);
    expect(typeof t.json.ticket).toBe('string');
    const caio = await novo('Caio Pé');
    expect((await call('POST', `/api/rally/rooms/${code}/ticket`, { token: caio.token })).status).toBe(409);
    const info = await call('GET', `/api/rally/rooms/${code.toLowerCase()}`);
    expect(info.json).toMatchObject({ etapa: 'fi1', carro: 'kestrel', fase: 'espera' });
    expect(info.json.jogadores.map((j: any) => j.nick)).toEqual(['Ana Clara', 'Bia Rally']);
  });

  it('sem o Durable Object configurado: 503', async () => {
    delete env.RALLYSALAS;
    const ana = await novo('Ana Clara');
    expect((await call('POST', '/api/rally/rooms', { token: ana.token, body: { etapa: 'fi1', carro: 'kestrel' } })).status).toBe(503);
  });
});
