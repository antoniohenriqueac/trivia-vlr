import { loadEnv, type Plugin } from 'vite';

/**
 * O Dustline Rally (public/rally/index.html) é uma página estática, fora do bundle: não lê o
 * `import.meta.env`. Este plugin serve e publica `rally/config.js` com o endereço da API
 * (VITE_API_URL), que a página carrega antes do jogo para o 1x1 por link.
 */
export const RALLY_CONFIG_PATH = 'rally/config.js';

export const rallyConfigJs = (api: string) => `window.TRIVIA_VLR = ${JSON.stringify({ api: api.trim().replace(/\/+$/, '') })};\n`;

export function rallyConfig(): Plugin {
  let api = '';
  let base = '/';
  const servir = (req: { url?: string }, res: { setHeader: (k: string, v: string) => void; end: (s: string) => void }, next: () => void) => {
    if ((req.url ?? '').split('?')[0] !== base + RALLY_CONFIG_PATH) return next();
    res.setHeader('Content-Type', 'text/javascript; charset=utf-8');
    res.end(rallyConfigJs(api));
  };
  return {
    name: 'rally-config',
    configResolved(cfg) {
      api = process.env.VITE_API_URL ?? loadEnv(cfg.mode, process.cwd(), 'VITE_').VITE_API_URL ?? '';
      base = cfg.base;
    },
    configureServer(server) {
      server.middlewares.use(servir);
    },
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: RALLY_CONFIG_PATH, source: rallyConfigJs(api) });
    },
  };
}
