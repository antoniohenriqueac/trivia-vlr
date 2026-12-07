import { afterEach, describe, expect, it, vi } from 'vitest';
import { chartSvg, countValue, dayTooltip, hubStatsText, niceMax, renderNumbers } from '../src/ui/numeros';
import { nextChangeText, renameForm } from '../src/ui/ranking';
import type { PublicDay, PublicStats } from '../src/online/api';

function days(totals: number[]): PublicDay[] {
  return totals.map((total, i) => {
    const d = new Date(Date.UTC(2026, 10, 6 + i));
    return { date: d.toISOString().slice(0, 10), daily: total - (total > 0 ? 1 : 0), duels: total > 0 ? 1 : 0, total };
  });
}

const stats = (over: Partial<PublicStats> = {}): PublicStats => ({
  today: '2026-12-05',
  generatedAt: '2026-12-05T18:00:00.000Z',
  totals: { matches: 12345, dailyMatches: 12000, duels: 345, players: 1500 },
  activePlayers: { today: 210, last7Days: 900 },
  record: { date: '2026-12-01', players: 480 },
  todayByMode: { trivia_daily: 150, jogador_do_dia: 120, top5: 1 },
  matchesPerDay: days(Array.from({ length: 30 }, (_, i) => (i === 12 ? 90 : i % 5))),
  ...over,
});

describe('números públicos: faixa do hub', () => {
  it('texto com milhar em pt-BR e singular/plural', () => {
    expect(hubStatsText(stats())).toBe('12.345 partidas jogadas · 210 jogadores hoje · 345 duelos 1x1');
    const one = stats({ totals: { matches: 1, dailyMatches: 1, duels: 1, players: 1 }, activePlayers: { today: 1, last7Days: 1 } });
    expect(hubStatsText(one)).toBe('1 partida jogada · 1 jogador hoje · 1 duelo 1x1');
  });

  it('contagem anima de 0 ao valor final, sem passar do alvo', () => {
    expect(countValue(1000, 0)).toBe(0);
    expect(countValue(1000, 0.5)).toBe(875);
    expect(countValue(1000, 1)).toBe(1000);
    expect(countValue(1000, 3)).toBe(1000);
    expect(countValue(1000, -1)).toBe(0);
    const seq = [0, 0.1, 0.3, 0.6, 0.9, 1].map((t) => countValue(777, t));
    expect(seq).toEqual([...seq].sort((a, b) => a - b));
  });
});

describe('números públicos: gráfico de partidas por dia', () => {
  it('teto redondo do eixo', () => {
    expect(niceMax(0)).toBe(3);
    expect(niceMax(3)).toBe(3);
    expect(niceMax(7)).toBe(9);
    expect(niceMax(90)).toBe(90);
    expect(niceMax(91)).toBe(120);
    expect(niceMax(1234)).toBe(1500);
  });

  it('uma barra por dia com partidas, área de toque em todos os 30 dias e rótulos seletivos', () => {
    const d = stats().matchesPerDay;
    const svg = chartSvg(d);
    expect(svg.match(/class="ch-hit"/g)).toHaveLength(30);
    expect(svg.match(/class="ch-bar"/g)).toHaveLength(d.filter((x) => x.total > 0).length);
    // Só o maior dia e hoje ganham número em cima da barra.
    expect(svg.match(/class="ch-val"/g)).toHaveLength(2);
    expect(svg).toContain('>90</text>');
    expect(svg).toContain('>hoje</text>');
    expect(svg).toContain('aria-label="Partidas por dia nos últimos 30 dias"');
    expect(svg).not.toMatch(/NaN|Infinity/);
  });

  it('30 dias sem partida não quebra o gráfico', () => {
    const svg = chartSvg(days(Array(30).fill(0)));
    expect(svg).not.toMatch(/NaN|Infinity/);
    expect(svg).not.toContain('class="ch-bar"');
    expect(svg.match(/class="ch-hit"/g)).toHaveLength(30);
  });

  it('tooltip do dia com o detalhe diárias × duelos', () => {
    expect(dayTooltip({ date: '2026-12-05', daily: 3, duels: 1, total: 4 })).toBe('05/12/2026: 4 partidas (3 diárias · 1 duelo 1x1)');
  });
});

describe('números públicos: página #/numeros', () => {
  it('cards grandes com os totais, recorde e diária de hoje por modo', () => {
    const html = renderNumbers(stats());
    for (const n of [12345, 1500, 210, 900, 345, 480, 150, 120, 1]) expect(html).toContain(`data-count="${n}"`);
    expect(html).toContain('12.000 diárias · 345 duelos 1x1');
    expect(html).toContain('jogadores em 01/12/2026');
    expect(html).toContain('Ver em tabela');
    expect(html.match(/<tr><td>/g)).toHaveLength(30);
  });

  it('sem recorde ainda', () => {
    expect(renderNumbers(stats({ record: null }))).toContain('ainda sem recorde');
  });
});

describe('trocar apelido: tela', () => {
  it('formulário já vem com o apelido atual (escapado) e explica o limite de 24h', () => {
    const html = renderForm('Ana <b>');
    expect(html).toContain('value="Ana &lt;b&gt;"');
    expect(html).toContain('uma vez a cada 24 horas');
    expect(html).toContain('maxlength="20"');
  });

  it('quando dá para trocar de novo, no horário de Brasília', () => {
    const now = new Date('2026-12-05T18:00:00Z'); // 15h BRT
    expect(nextChangeText('2026-12-06T18:00:00Z', now)).toBe('amanhã às 15:00');
    expect(nextChangeText('2026-12-05T23:30:00Z', now)).toBe('hoje às 20:30');
    expect(nextChangeText('2026-12-08T13:05:00Z', now)).toBe('em 08/12/2026 às 10:05');
  });
});

const renderForm = renameForm;

describe('trocar apelido: cliente da API', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  async function setup(response: { status: number; body: unknown }) {
    const mem = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => void mem.set(k, v),
      removeItem: (k: string) => void mem.delete(k),
    });
    const fetchMock = vi.fn(async () => new Response(JSON.stringify(response.body), { status: response.status }));
    vi.stubGlobal('fetch', fetchMock);
    vi.stubEnv('VITE_API_URL', 'https://api.exemplo.dev');
    vi.resetModules();
    const api = await import('../src/online/api');
    mem.set('triviavlr:conta', JSON.stringify({ playerId: 'p1', token: 'tok_'.padEnd(30, 'x'), nickname: 'Antigo' }));
    return { api, fetchMock };
  }

  it('PATCH /api/me com o token e guarda o nome novo (mesmo id e token)', async () => {
    const { api, fetchMock } = await setup({ status: 200, body: { playerId: 'p1', nickname: 'Novo', nextChangeAt: '2026-12-06T18:00:00.000Z' } });
    const r = await api.renameAccount('Novo');
    expect(r).toEqual({ ok: true, account: { playerId: 'p1', token: 'tok_'.padEnd(30, 'x'), nickname: 'Novo' }, nextChangeAt: '2026-12-06T18:00:00.000Z' });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.exemplo.dev/api/me');
    expect(init.method).toBe('PATCH');
    expect((init.headers as Record<string, string>).Authorization).toMatch(/^Bearer tok_/);
    expect(JSON.parse(String(init.body))).toEqual({ nickname: 'Novo' });
    expect(api.getAccount()).toEqual({ playerId: 'p1', token: 'tok_'.padEnd(30, 'x'), nickname: 'Novo' });
  });

  it('erro (24h) mantém o nome antigo e devolve quando pode trocar', async () => {
    const { api } = await setup({ status: 429, body: { error: 'você só pode trocar de apelido uma vez a cada 24 horas', nextChangeAt: '2026-12-06T18:00:00.000Z' } });
    const r = await api.renameAccount('Novo');
    expect(r).toEqual({ ok: false, error: 'você só pode trocar de apelido uma vez a cada 24 horas', nextChangeAt: '2026-12-06T18:00:00.000Z' });
    expect(api.getAccount()?.nickname).toBe('Antigo');
  });

  it('contador vai com o token (só o dono do site recebe os números)', async () => {
    const { api, fetchMock } = await setup({ status: 200, body: stats() });
    const r = await api.getPublicStats();
    expect(r.ok).toBe(true);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.exemplo.dev/api/stats/public');
    expect((init.headers as Record<string, string>).Authorization).toMatch(/^Bearer tok_/);
  });
});
