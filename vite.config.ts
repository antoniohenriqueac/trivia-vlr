/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import { bundleGuard } from './scripts/bundle-guard.ts';
import { rallyConfig } from './scripts/rally-config.ts';

// O site é publicado em https://triviavlr.com.br (raiz do domínio, via GitHub Pages).
// Para servir em um subcaminho (ex.: https://<usuario>.github.io/trivia-vlr/), rode o build com BASE_PATH=/trivia-vlr/
// A URL da API vem de VITE_API_URL. Os jogos (perguntas, respostas, jogador secreto…) vêm dessa API:
// sem ela o site mostra o aviso de que os jogos precisam de internet.
// rallyConfig() publica rally/config.js com a URL da API para a página do Dustline Rally (1x1 por link).
// bundleGuard() derruba o build se algum dado de resposta vazar para o bundle (ver scripts/bundle-guard.ts).
export default defineConfig({
  base: process.env.BASE_PATH ?? '/',
  build: { target: 'es2020' },
  plugins: [bundleGuard(), rallyConfig()],
  // Os testes da API (server/test) rodam com `npm --prefix server test`, que tem as dependências do Worker.
  test: { include: ['tests/**/*.test.ts'] },
});
