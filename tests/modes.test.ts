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
  it('aparece com o online ligado e leva ao lobby #/stream', async () => {
    const html = await menu('https://api.exemplo.dev');
    expect(html).toContain('href="#/stream"');
    expect(html).toContain('Modo streamer');
  });

  it('não expõe os links de palpite nem de overlay', async () => {
    const html = await menu('https://api.exemplo.dev');
    expect(html).not.toContain('#/palpite');
    expect(html).not.toContain('#/overlay');
  });

  it('some sem API (igual aos atalhos do 1x1)', async () => {
    const html = await menu('');
    expect(html).not.toContain('#/stream');
    expect(html).not.toContain('#/1x1/novo');
  });
});

describe('hub: os 6 jogos iguais', () => {
  it('com a API: 6 cards do mesmo tipo, nenhum largo, na ordem', async () => {
    const html = await menu('https://api.exemplo.dev');
    expect(html).not.toContain('mode-wide');
    const ids = [...html.matchAll(/data-mode="([^"]+)"/g)].map((m) => m[1]);
    expect(ids).toEqual(['mapas', 'trivia', 'jogador', 'top5', 'maior-menor', 'stream']);
  });

  it('Mapas tem 1x1 ao vivo e por link, como Trivia, Jogador e Top 5', async () => {
    const html = await menu('https://api.exemplo.dev');
    for (const m of ['trivia', 'jogador', 'top5', 'mapas']) {
      expect(html).toContain(`href="#/1x1/novo/${m}"`);
      expect(html).toContain(`href="#/1x1/novo/${m}/link"`);
    }
  });

  it('sem API: só os 4 jogos diários', async () => {
    const html = await menu('');
    expect([...html.matchAll(/data-mode="([^"]+)"/g)].map((m) => m[1])).toEqual(['trivia', 'jogador', 'top5', 'maior-menor']);
  });
});

describe('hub: card da Trivia', () => {
  it('abre direto a diária e guarda um atalho para os outros modos', async () => {
    for (const api of ['https://api.exemplo.dev', '']) {
      const html = await menu(api);
      expect(html).toContain('<a class="mode" href="#/diaria" data-mode="trivia">');
      expect(html).toContain('<a class="mode-duel" href="#/trivia"');
    }
  });
});

describe('botão do card do hub', () => {
  it('diz o que acontece ao clicar, conforme a situação de hoje', async () => {
    const { ctaLabel } = await import('../src/ui/modes');
    expect(ctaLabel({ status: 'Diária #9 disponível' })).toBe('Jogar');
    expect(ctaLabel({ status: 'Em andamento · 3/8 palpites' })).toBe('Continuar');
    expect(ctaLabel({ status: 'Hoje: 4/8 ✓' })).toBe('Ver resultado');
    expect(ctaLabel({ status: 'Para a sua live', cta: 'Abrir' })).toBe('Abrir');
  });
});
