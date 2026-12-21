import { afterEach, describe, expect, it, vi } from 'vitest';
import { emptyStore } from '../src/game/storage';

/** Hub (tela inicial): entrada do Modo streamer. */
async function menu(apiUrl: string) {
  vi.stubEnv('VITE_API_URL', apiUrl);
  vi.resetModules();
  const { modesMenu } = await import('../src/ui/modes');
  return modesMenu(emptyStore(), '2026-12-05');
}

afterEach(() => vi.unstubAllEnvs());

describe('hub: card do Modo streamer', () => {
  it('aparece com o online ligado e leva ao Campeonato (#/torneio), a página padrão do streamer', async () => {
    const html = await menu('https://api.exemplo.dev');
    expect(html).toContain('href="#/torneio"');
    expect(html).toContain('Modo streamer');
  });

  it('não expõe os links de palpite nem de overlay', async () => {
    const html = await menu('https://api.exemplo.dev');
    expect(html).not.toContain('#/palpite');
    expect(html).not.toContain('#/overlay');
  });

  it('some sem API (igual aos atalhos do 1x1)', async () => {
    const html = await menu('');
    expect(html).not.toContain('#/torneio');
    expect(html).not.toContain('#/1x1/novo');
  });
});

describe('hub: os 14 jogos iguais', () => {
  it('com a API: 14 cards do mesmo tipo, nenhum largo, na ordem', async () => {
    const html = await menu('https://api.exemplo.dev');
    expect(html).not.toContain('mode-wide');
    const ids = [...html.matchAll(/data-mode="([^"]+)"/g)].map((m) => m[1]);
    expect(ids).toEqual(['mapas', 'conexoes', 'flash', 'trivia', 'jogador', 'top5', 'maior-menor', 'linha-do-tempo', 'trajetoria', 'agente', 'habilidade', 'arma', 'frase', 'ranking-do-dia', 'stream', 'rally']);
  });

  it('Mapas tem 1x1 ao vivo e por link, como Trivia, Jogador e Top 5', async () => {
    const html = await menu('https://api.exemplo.dev');
    for (const m of ['trivia', 'jogador', 'top5', 'mapas']) {
      expect(html).toContain(`href="#/1x1/novo/${m}"`);
      expect(html).toContain(`href="#/1x1/novo/${m}/link"`);
    }
  });

  it('sem API: só os 13 jogos diários e o Dustline Rally', async () => {
    const html = await menu('');
    expect([...html.matchAll(/data-mode="([^"]+)"/g)].map((m) => m[1])).toEqual(['conexoes', 'flash', 'trivia', 'jogador', 'top5', 'maior-menor', 'linha-do-tempo', 'trajetoria', 'agente', 'habilidade', 'arma', 'frase', 'ranking-do-dia', 'rally']);
  });

  it('Dustline Rally: sempre no fim, abre a página do jogo (public/rally/)', async () => {
    for (const api of ['https://api.exemplo.dev', '']) {
      expect(await menu(api)).toContain('<a class="mode" href="/rally/" data-mode="rally">');
    }
  });
});

describe('hub: card da Trivia', () => {
  it('abre direto a diária', async () => {
    for (const api of ['https://api.exemplo.dev', '']) {
      expect(await menu(api)).toContain('<a class="mode" href="#/diaria" data-mode="trivia">');
    }
  });
});

describe('botão do card do hub', () => {
  it('diz o que acontece ao clicar, conforme a situação de hoje', async () => {
    const { ctaLabel } = await import('../src/ui/modes');
    expect(ctaLabel({ status: 'Diária #9 disponível' })).toBe('Jogar');
    expect(ctaLabel({ status: 'Em andamento · 3/8 palpites' })).toBe('Continuar');
    expect(ctaLabel({ status: 'Hoje: 4/8 ✓' })).toBe('Ver resultado');
    // Perdeu a diária de hoje: também já jogou, então não é "Jogar".
    expect(ctaLabel({ status: 'Hoje: X/8' })).toBe('Ver resultado');
  });

  it('todo jogo com a diária de hoje terminada, vencida ou perdida, mostra "Ver resultado"', async () => {
    const { MODES, ctaLabel } = await import('../src/ui/modes');
    const hoje = '2026-12-15';
    for (const won of [true, false]) {
      const store = emptyStore();
      const fim = { key: hoje, secretId: '', guesses: ['a', 'b', 'c'], won, finishedAt: 1 };
      for (const k of ['jogador', 'top5', 'linha', 'conexoes', 'trajetoria', 'agente', 'habilidade', 'arma', 'frase', 'rankingDia'] as const) store[k].dailies[hoje] = fim;
      store.maiorMenor.dailies[hoje] = { ...(store.maiorMenor.dailies[hoje] ?? {}), key: hoje, palpites: [], score: won ? 10 : 2, finishedAt: 1 } as never;
      store.dailies[hoje] = { score: 100 } as never; // Trivia
      store.flash.dailies[hoje] = { key: hoje, jogadas: [], acertos: won ? 5 : 0, erros: won ? 0 : 25, finishedAt: 1 };
      for (const m of MODES) expect(ctaLabel({ status: m.status(store, hoje) }), `${m.id} won=${won}: ${m.status(store, hoje)}`).toBe('Ver resultado');
    }
    // E sem jogar, todos convidam a jogar.
    for (const m of MODES) expect(ctaLabel({ status: m.status(emptyStore(), hoje) }), m.id).toBe('Jogar');
    expect(ctaLabel({ status: 'Para a sua live', cta: 'Abrir' })).toBe('Abrir');
  });
});
