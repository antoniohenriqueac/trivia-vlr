import { beforeEach, describe, expect, it } from 'vitest';
import { gabaritoRk } from '../../src/game/rankingdia';
import { createApp } from '../src/app';
import { loadCalendar } from '../src/core/calendar';
import { agenteDoDiaServer, armaDoDiaServer, fraseDoDiaServer, rankingDoDiaServer } from '../src/core/dailies';
import { desafioDoDia } from '../src/core/desafio-live';
import { createTestDb } from './d1-sqlite';

/** Desafio do dia na live: prévia só do dono; as respostas não saem antes de revelar. */

describe('desafio do dia na live', () => {
  let db: ReturnType<typeof createTestDb>;
  let env: any;
  let ipSeq = 0;
  const clock = Date.parse('2026-12-19T18:00:00Z');
  const date = '2026-12-19';
  const app = createApp({ now: () => new Date(clock) });

  beforeEach(() => {
    db = createTestDb();
    env = { DB: db.db, EXTRA_ORIGINS: '', SITE_URL: 'https://triviavlr.com.br' };
  });

  async function call(method: string, path: string, opts: { token?: string; body?: unknown } = {}) {
    const headers: Record<string, string> = { 'CF-Connecting-IP': `10.8.${Math.floor(++ipSeq / 250)}.${ipSeq % 250}` };
    if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
    if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
    const res = await app.request(`https://api.test${path}`, { method, headers, body: opts.body === undefined ? undefined : JSON.stringify(opts.body) }, env);
    return { status: res.status, json: (await res.json().catch(() => null)) as any };
  }
  const novo = async (nickname: string) => (await call('POST', '/api/players', { body: { nickname } })).json as { token: string };
  const desafio = async () => desafioDoDia(date, await loadCalendar(env.DB, new Date(clock)));

  it('só o dono vê e joga', async () => {
    const ana = await novo('Ana Clara');
    expect((await call('GET', '/api/desafio-live')).status).toBe(401);
    expect((await call('GET', '/api/desafio-live', { token: ana.token })).status).toBe(403);
    expect((await call('POST', '/api/desafio-live/palpite', { token: ana.token, body: { rodada: 0, palpite: 'jett' } })).status).toBe(403);
    expect((await call('POST', '/api/desafio-live/revelar', { token: ana.token, body: { rodada: 0 } })).status).toBe(403);
  });

  it('as rodadas não trazem a resposta, e os palpites são conferidos no servidor', async () => {
    const dono = await novo('OpalaTV');
    const d = await desafio();
    const r = await call('GET', '/api/desafio-live', { token: dono.token });
    expect(r.status).toBe(200);
    expect(r.json.date).toBe(date);
    expect(r.json.rodadas.map((x: any) => x.jogo)).toEqual(['agente', 'arma', 'frase', 'jogador', 'ranking']);
    const texto = JSON.stringify(r.json);
    expect(texto).not.toContain(`"${d.agente.id}"`);
    expect(texto).not.toContain(`"${d.jogador.id}"`);
    expect(r.json.rodadas[4].opcoes).toHaveLength(12);
    expect(r.json.rodadas[4].opcoes[0]).not.toHaveProperty('valor');

    const palpite = (rodada: number, p: string) => call('POST', '/api/desafio-live/palpite', { token: dono.token, body: { rodada, palpite: p } });
    expect((await palpite(0, d.agente.id)).json.acertou).toBe(true);
    const errado = await palpite(0, d.agente.id === 'jett' ? 'sova' : 'jett');
    expect(errado.json.acertou).toBe(false);
    expect(errado.json.linha).toBeTruthy();
    expect((await palpite(1, d.arma.id)).json.acertou).toBe(true);
    expect((await palpite(2, d.frase.agente)).json.acertou).toBe(true);
    expect((await palpite(2, 'nao-existe')).status).toBe(422);
    expect((await palpite(3, d.jogador.id)).json.acertou).toBe(true);
    const gab = gabaritoRk(d.ranking);
    expect((await palpite(4, String(gab[0]))).json.lugar).toBe(0);
    const fora = [...Array(12).keys()].find((i) => !gab.includes(i))!;
    expect((await palpite(4, String(fora))).json.lugar).toBe(-1);
    expect((await palpite(4, '12')).status).toBe(422);
    expect((await palpite(5, 'x')).status).toBe(400);

    expect((await call('POST', '/api/desafio-live/revelar', { token: dono.token, body: { rodada: 0 } })).json.nome).toBe(d.agente.nome);
    const rk = (await call('POST', '/api/desafio-live/revelar', { token: dono.token, body: { rodada: 4 } })).json;
    expect(rk.top5).toHaveLength(5);
    expect(rk.gabarito).toEqual(gab);
  });

  it('não repete as diárias de hoje', async () => {
    const cal = await loadCalendar(env.DB, new Date(clock));
    const d = desafioDoDia(date, cal);
    expect(d.agente.id).not.toBe(agenteDoDiaServer(date, cal).id);
    expect(d.arma.id).not.toBe(armaDoDiaServer(date, cal).id);
    expect(d.frase.id).not.toBe(fraseDoDiaServer(date, cal).id);
    expect(d.ranking.id).not.toBe(rankingDoDiaServer(date, cal).id);
  });
});
