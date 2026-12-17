import { beforeEach, describe, expect, it } from 'vitest';
import { pixelDoNick } from '../../src/game/avatar';
import { PECAS_PIXEL, codigoPixel, PIXEL_PADRAO, type ItemPixel } from '../../src/game/avatar-pixel';
import { JOGOS_DE_ACERTO, PONTOS_MISSAO_DIA, PONTOS_MISSAO_SEMANA, TODOS_PREMIOS, TRILHA, idPremio, jogosDoDia, missoesDaSemana, missoesDoDia, premiosDoBoneco, type JogoDeAcerto, type Missao } from '../../src/game/passe';
import { loadCalendar } from '../src/core/calendar';
import { mmSementeDoDia, mmTemaDoDia, trajetoriaDoDiaServer } from '../src/core/dailies';
import { RODADAS_DIARIA, respostaCerta, sequencia } from '../../src/game/maiormenor';
import { trajJogadores } from '../data/trajetoria';
import { createApp } from '../src/app';
import { createTestDb } from './d1-sqlite';

/** Passe: missões contadas pelo servidor, pontos, níveis, prêmios e a trava das peças no avatar. */

// Terça-feira, 15h em Brasília.
let clock = Date.parse('2026-12-15T18:00:00Z');
const HOJE = '2026-12-15';
const SEGUNDA = '2026-12-14';
let db: ReturnType<typeof createTestDb>;
let env: any;
let ipSeq = 0;
const app = createApp({ now: () => new Date(clock) });

beforeEach(() => {
  clock = Date.parse('2026-12-15T18:00:00Z');
  db = createTestDb();
  env = { DB: db.db, EXTRA_ORIGINS: '', SITE_URL: 'https://triviavlr.com.br' };
});

async function call(method: string, path: string, opts: { token?: string; body?: unknown } = {}) {
  const headers: Record<string, string> = { 'CF-Connecting-IP': `10.9.0.${++ipSeq % 250}` };
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await app.request(`https://api.test${path}`, { method, headers, body: opts.body === undefined ? undefined : JSON.stringify(opts.body) }, env);
  return { status: res.status, json: (await res.json().catch(() => null)) as any };
}
async function novo(nickname: string) {
  const r = await call('POST', '/api/players', { body: { nickname } });
  expect(r.status).toBe(201);
  return r.json as { playerId: string; token: string };
}
let seq = 0;
const partida = (id: string, dia: string, o: { win?: boolean; rank?: boolean; status?: string } = {}) =>
  db.raw
    .prepare("INSERT INTO live_results (match_id, player_id, opponent_id, mode, date, outcome, reason, status, score, attempts, time_ms, data, created_at) VALUES (?, ?, ?, ?, ?, ?, 'pontos', ?, 0, 0, 0, '{}', 1)")
    .run(`m${++seq}`, id, id, o.rank ? 'ranked_duelo' : '1x1_duelo', dia, o.win ? 'win' : 'loss', o.status ?? 'ok');
/** Um acerto num jogo diário, onde o servidor guarda: no ranking (Jogador do dia, Top 5) ou em acertos_diarios. */
const acertar = (id: string, jogo: JogoDeAcerto, dia: string, won = true) =>
  (jogo === 'jogador' || jogo === 'top5'
    ? db.raw.prepare("INSERT OR IGNORE INTO results (player_id, mode, date, score, won, data, created_at) VALUES (?, ?, ?, 500, ?, '{}', 1)").run(id, jogo === 'jogador' ? 'jogador_do_dia' : 'top5', dia, won ? 1 : 0)
    : db.raw.prepare('INSERT OR IGNORE INTO acertos_diarios (player_id, jogo, date, won, created_at) VALUES (?, ?, ?, ?, 1)').run(id, jogo, dia, won ? 1 : 0)
  ).changes > 0;
/** Faz o que a missão pede no período dela. */
const cumprir = (id: string, ms: Missao, dias: string[]) => {
  if (ms.tipo === 'acertos') {
    // Acertos nos jogos que a missão pede (a do dia: os 2 jogos do dia; a da semana: qualquer um).
    let falta = ms.n;
    for (const d of dias)
      for (const jogo of ms.jogos ?? (Object.keys(JOGOS_DE_ACERTO) as JogoDeAcerto[])) {
        if (falta <= 0) break;
        if (acertar(id, jogo, d)) falta--;
      }
  } else if (ms.tipo === 'dias') dias.slice(0, ms.n).forEach((d) => partida(id, d, { win: true }));
  else for (let i = 0; i < ms.n; i++) partida(id, dias[0], { win: true, rank: ms.tipo === 'vrank' });
};
const passe = async (token: string) => (await call('GET', '/api/passe', { token })).json;
const peca = (k: 'roupa' | 'tenis', arq: string) => (PECAS_PIXEL[k] as readonly ItemPixel[]).findIndex((x) => x.arq === arq);

describe('passe', () => {
  it('precisa de conta; conta nova começa do zero com as missões do dia e da semana', async () => {
    expect((await call('GET', '/api/passe')).status).toBe(401);
    const a = await novo('Ana Clara');
    const p = await passe(a.token);
    expect(p).toMatchObject({ points: 0, level: 0, perLevel: 100, unlocked: [], earned: [] });
    expect(p.daily.date).toBe(HOJE);
    expect(p.daily.missions.map((m: { id: string }) => m.id)).toEqual(missoesDoDia(HOJE).map((m) => m.id));
    expect(p.weekly).toMatchObject({ from: SEGUNDA, to: '2026-12-20' });
    expect(p.weekly.missions.map((m: { id: string }) => m.id)).toEqual(missoesDaSemana(SEGUNDA).map((m) => m.id));
    expect(p.daily.missions.every((m: { done: boolean; progress: number; points: number }) => !m.done && m.progress === 0 && m.points === PONTOS_MISSAO_DIA)).toBe(true);
    // Até a meia-noite de Brasília: 9 horas; a semana acaba no domingo.
    expect(p.daily.endsIn).toBe(9 * 3_600_000);
    expect(p.weekly.endsIn).toBe(9 * 3_600_000 + 5 * 86_400_000);
    // O que ela "tem" é só o que o boneco sorteado pelo apelido já vestia.
    expect(p.owned.sort()).toEqual(premiosDoBoneco(pixelDoNick('Ana Clara')).sort());
  });

  it('completar a missão dá os pontos uma vez só, e o que foi ganho não se perde depois', async () => {
    const a = await novo('Ana Clara');
    const [m1] = missoesDoDia(HOJE);
    cumprir(a.playerId, m1, [HOJE]);
    const p = await passe(a.token);
    expect(p.points).toBe(PONTOS_MISSAO_DIA);
    expect(p.earned).toEqual([{ text: m1.texto, points: PONTOS_MISSAO_DIA }]);
    expect(p.daily.missions[0]).toMatchObject({ done: true, progress: m1.n });
    const de_novo = await passe(a.token);
    expect(de_novo).toMatchObject({ points: PONTOS_MISSAO_DIA, earned: [] });
    // Uma semana depois as missões são outras, mas os pontos continuam.
    clock += 8 * 86_400_000;
    expect(await passe(a.token)).toMatchObject({ points: PONTOS_MISSAO_DIA, earned: [] });
  });

  it('jogar sem vencer não conta, nem vitória por abandono próprio; a missão de ontem ainda entra no dia seguinte', async () => {
    const a = await novo('Ana Clara');
    const alvo = missoesDoDia(HOJE)[1];
    for (let i = 0; i < 5; i++) partida(a.playerId, HOJE);
    for (let i = 0; i < 5; i++) partida(a.playerId, HOJE, { win: true, status: 'abandono' });
    db.raw.prepare("INSERT INTO results (player_id, mode, date, score, won, data, created_at) VALUES (?, 'jogador_do_dia', ?, 0, 0, '{}', 1)").run(a.playerId, HOJE);
    db.raw.prepare("INSERT INTO results (player_id, mode, date, score, data, created_at) VALUES (?, 'trivia_daily', ?, 900, '{}', 1)").run(a.playerId, HOJE);
    expect((await passe(a.token)).points).toBe(0);
    for (let i = 0; i < alvo.n; i++) partida(a.playerId, HOJE, { win: true });
    clock += 86_400_000;
    const p = await passe(a.token);
    expect(p.earned.map((e: { text: string }) => e.text)).toContain(alvo.texto);
    expect(p.points).toBeGreaterThanOrEqual(PONTOS_MISSAO_DIA);
  });

  it('os pontos viram nível e o nível libera o prêmio, que passa a valer no avatar', async () => {
    const a = await novo('Ana Clara');
    const coturno = idPremio(TRILHA[0]);
    expect(coturno).toBe('px:tenis:tenis-coturno');
    const COD = codigoPixel({ ...PIXEL_PADRAO, tenis: peca('tenis', 'tenis-coturno') });
    const usar = (cod: string) => call('POST', '/api/me/avatar', { token: a.token, body: { custom: cod } });
    // O boneco básico salva sempre.
    expect((await usar(codigoPixel(PIXEL_PADRAO))).status).toBe(200);
    const tinha = (await passe(a.token)).owned.includes(coturno);
    if (!tinha) expect((await usar(COD)).status).toBe(403);
    // As três do dia (75) e uma da semana (75): 150 pontos = nível 1.
    for (const ms of missoesDoDia(HOJE)) cumprir(a.playerId, ms, [HOJE]);
    const semanal = missoesDaSemana(SEGUNDA).find((m) => m.tipo !== 'dias')!;
    cumprir(a.playerId, semanal, [HOJE, SEGUNDA, '2026-12-16', '2026-12-17', '2026-12-18']);
    const p = await passe(a.token);
    expect(p.points).toBeGreaterThanOrEqual(3 * PONTOS_MISSAO_DIA + PONTOS_MISSAO_SEMANA);
    expect(p.level).toBe(Math.floor(p.points / 100));
    expect(p.owned).toContain(coturno);
    if (!tinha) expect(p.unlocked).toContain(coturno);
    expect((await passe(a.token)).unlocked).toEqual([]);
    expect((await usar(COD)).status).toBe(200);
    // O editor recebe a mesma lista.
    const sk = (await call('GET', '/api/me/skins', { token: a.token })).json;
    expect(sk.passe).toContain(coturno);
    expect(sk.owned.some((s: string) => s.startsWith('px:'))).toBe(false);
    // Peça de um nível que ela ainda não alcançou continua fora.
    const longe = TRILHA.slice(p.level).find((x) => x.tipo === 'peca' && x.peca === 'roupa' && !p.owned.includes(idPremio(x)))!;
    expect(longe.tipo).toBe('peca');
    expect((await usar(codigoPixel({ ...PIXEL_PADRAO, roupa: peca('roupa', (longe as { arq: string }).arq) }))).status).toBe(403);
  });

  it('quem já vestia uma peça do passe fica com ela (e só com ela)', async () => {
    const a = await novo('Ana Clara');
    const blazer = codigoPixel({ ...PIXEL_PADRAO, roupa: peca('roupa', 'roupa-blazer') });
    const sobretudo = codigoPixel({ ...PIXEL_PADRAO, roupa: peca('roupa', 'roupa-sobretudo') });
    // O avatar salvo antes de o passe existir.
    db.raw.prepare('UPDATE players SET avatar_custom = ?, avatar_pixel = ? WHERE id = ?').run(blazer, blazer, a.playerId);
    const usar = (cod: string) => call('POST', '/api/me/avatar', { token: a.token, body: { custom: cod } });
    // Trocar por outra peça do passe não passa, e a tentativa não apaga o que ela já tinha.
    expect((await usar(sobretudo)).status).toBe(403);
    expect((await usar(codigoPixel(PIXEL_PADRAO))).status).toBe(200);
    expect((await usar(blazer)).status).toBe(200);
    expect((await passe(a.token)).owned).toEqual(['px:roupa:roupa-blazer']);
    // Voltar para a foto e depois para o boneco: continua valendo.
    expect((await call('POST', '/api/me/avatar', { token: a.token, body: { custom: null } })).status).toBe(200);
    expect((await usar(blazer)).status).toBe(200);
  });

  it('o Soca Fofo é o prêmio do nível 100: trancado até lá, e quem chega pode vestir', async () => {
    const a = await novo('Ana Clara');
    const SOCA = 'av:x:6.0.0.0.0.0.0.0~0.5.2';
    const usar = () => call('POST', '/api/me/avatar', { token: a.token, body: { custom: SOCA } });
    const pontos = (n: number) => db.raw.prepare("INSERT OR REPLACE INTO passe_missoes (player_id, chave, pontos, created_at) VALUES (?, 'teste', ?, 0)").run(a.playerId, n);
    expect((await usar()).status).toBe(403);
    // No nível 99 ainda não: os níveis depois do fim da trilha não liberam nada.
    pontos(99 * 100);
    const p99 = await passe(a.token);
    expect(p99.level).toBe(99);
    expect(p99.owned).not.toContain('px:especial:soca-fofo');
    expect((await usar()).status).toBe(403);
    pontos(100 * 100);
    const p100 = await passe(a.token);
    expect(p100.level).toBe(100);
    expect(p100.unlocked).toEqual(['px:especial:soca-fofo']);
    expect((await call('GET', '/api/me/skins', { token: a.token })).json.owned).toContain('exclusivo:soca-fofo');
    expect((await usar()).status).toBe(200);
  });

  it('o dono tem tudo', async () => {
    const d = await novo('OpalaTV');
    const p = await passe(d.token);
    expect(p.owned).toHaveLength(TODOS_PREMIOS.length);
    const tudo = codigoPixel({ ...PIXEL_PADRAO, roupa: peca('roupa', 'roupa-astronauta'), especial: 1, pose: 1 });
    expect((await call('POST', '/api/me/avatar', { token: d.token, body: { custom: tudo } })).status).toBe(200);
    expect((await call('GET', '/api/me/skins', { token: d.token })).json.passe).toHaveLength(TODOS_PREMIOS.length);
  });
});

describe('missão de acerto: 2 jogos que mudam a cada dia', () => {
  /** A missão de acerto do dia, já com os 2 jogos e o texto montados. */
  const missaoAcerto = (dia: string) => missoesDoDia(dia).find((m) => m.tipo === 'acertos')!;

  it('só contam os 2 jogos do dia; acerto em outro jogo não vale', async () => {
    const a = await novo('Ana Clara');
    const ms = missaoAcerto(HOJE);
    const [j1, j2] = jogosDoDia(HOJE);
    expect(ms.jogos).toEqual([j1, j2]);
    expect(ms.texto).toBe(`Acerte ${JOGOS_DE_ACERTO[j1]} ${ms.n === 2 ? 'e' : 'ou'} ${JOGOS_DE_ACERTO[j2]} de hoje`);
    const fora = (Object.keys(JOGOS_DE_ACERTO) as JogoDeAcerto[]).filter((j) => j !== j1 && j !== j2);
    for (const j of fora) acertar(a.playerId, j, HOJE);
    // Errar um dos jogos do dia também não conta.
    acertar(a.playerId, j1, HOJE, false);
    const antes = (await passe(a.token)).daily.missions.find((m: { id: string }) => m.id === ms.id);
    expect(antes).toMatchObject({ progress: 0, done: false, text: ms.texto });
    acertar(a.playerId, j2, HOJE);
    const depois = (await passe(a.token)).daily.missions.find((m: { id: string }) => m.id === ms.id);
    expect(depois.progress).toBe(1);
    expect(depois.done).toBe(ms.n === 1);
  });

  it('fim da Trajetória do dia com conta: o servidor refaz a partida e anota o acerto uma vez', async () => {
    const a = await novo('Ana Clara');
    const secreto = trajetoriaDoDiaServer(HOJE, await loadCalendar(env.DB, new Date(clock)));
    const outro = trajJogadores.find((j) => j.id !== secreto.id)!;
    const anotar = (body: object, token?: string) => call('POST', '/api/play/acerto', { token, body: { jogo: 'trajetoria', date: HOJE, ...body } });
    expect((await anotar({ guesses: [secreto.id] })).status).toBe(401);
    expect((await anotar({ guesses: [outro.id] }, a.token)).status).toBe(422); // ainda não acabou
    expect((await anotar({ seed: 'traj.x', guesses: [secreto.id] }, a.token)).status).toBe(400);
    expect((await call('POST', '/api/play/acerto', { token: a.token, body: { jogo: 'trivia', date: HOJE } })).status).toBe(400);
    expect((await anotar({ date: '2026-12-01', guesses: [secreto.id] }, a.token)).status).toBe(404);
    const ok = await anotar({ guesses: [outro.id, secreto.id] }, a.token);
    expect(ok).toMatchObject({ status: 200, json: { won: true } });
    // A primeira partida anotada é a que vale.
    const linhas = () => db.raw.prepare('SELECT jogo, date, won FROM acertos_diarios WHERE player_id = ?').all(a.playerId);
    expect(linhas()).toEqual([{ jogo: 'trajetoria', date: HOJE, won: 1 }]);
    expect((await anotar({ guesses: Array(6).fill(outro.id) }, a.token)).status).toBe(422); // palpite repetido
    expect(linhas()).toEqual([{ jogo: 'trajetoria', date: HOJE, won: 1 }]);
  });
});

describe('Maior ou menor no foguinho', () => {
  it('fim da diária com conta é anotado (sem errar = acertou) e conta como dia jogado, mas não nas missões de acerto', async () => {
    const a = await novo('Ana Clara');
    const k = await loadCalendar(env.DB, new Date(clock));
    const tema = mmTemaDoDia(HOJE, k);
    const seq = sequencia(tema, mmSementeDoDia(HOJE, k), RODADAS_DIARIA + 1);
    const certos = Array.from({ length: seq.length - 1 }, (_, i) => respostaCerta(seq, i));
    const anotar = (palpites: string[]) => call('POST', '/api/play/acerto', { token: a.token, body: { jogo: 'maiormenor', date: HOJE, palpites } });
    expect((await anotar(certos.slice(0, 2))).status).toBe(422); // ainda não acabou
    const errado = certos[2] === 'maior' ? 'menor' : 'maior';
    expect(await anotar([...certos.slice(0, 2), errado])).toMatchObject({ status: 200, json: { won: false } });
    expect(db.raw.prepare('SELECT jogo, won FROM acertos_diarios WHERE player_id = ?').all(a.playerId)).toEqual([{ jogo: 'maiormenor', won: 0 }]);
    expect((await call('GET', '/api/me/streak', { token: a.token })).json).toMatchObject({ current: 1, last: HOJE });
    const p = await passe(a.token);
    expect(p.daily.missions.find((m: { id: string }) => m.id.startsWith('d-acerto')).progress).toBe(0);
  });
});
