import { describe, expect, it } from 'vitest';
import { ENVIO_ALTURA, ENVIO_LARGURA } from '../src/game/envios';
import { codigoFoto, registrarVista } from '../src/game/mapas';
import type { EnvioAdmin } from '../src/online/envios';
import { ABAS_ADMIN, isAbaAdmin } from '../src/ui/admin';
import { MOTIVOS_PRONTOS, analisadaHtml } from '../src/ui/admin-envios';
import { ARQUIVO_MAX_BYTES, problemaDaImagem, problemaDoArquivo, recorte169 } from '../src/ui/foto-mapa';
import { pistaHtml, urlAsset } from '../src/ui/mapas';
import { envioHtml, regrasEnvioHtml } from '../src/ui/mapas-enviar';

describe('preparo da foto de mapa', () => {
  it('corta o meio da imagem para 16:9', () => {
    expect(recorte169(1920, 1080)).toEqual({ x: 0, y: 0, w: 1920, h: 1080 });
    // Ultrawide: sobram as laterais.
    expect(recorte169(2560, 1080)).toEqual({ x: 320, y: 0, w: 1920, h: 1080 });
    // 16:10: sobram em cima e embaixo.
    expect(recorte169(1920, 1200)).toEqual({ x: 0, y: 60, w: 1920, h: 1080 });
    const r = recorte169(1280, 1024);
    expect(r.w / r.h).toBeCloseTo(ENVIO_LARGURA / ENVIO_ALTURA, 6);
  });

  it('recusa arquivo de outro tipo ou grande demais', () => {
    expect(problemaDoArquivo('image/png', 1000)).toBeNull();
    expect(problemaDoArquivo('image/gif', 1000)).toContain('PNG, JPG ou WebP');
    expect(problemaDoArquivo('image/jpeg', ARQUIVO_MAX_BYTES + 1)).toContain('grande demais');
  });

  it('recusa imagem que, cortada, fica menor que 1280×720', () => {
    expect(problemaDaImagem(1920, 1080)).toBeNull();
    expect(problemaDaImagem(1280, 720)).toBeNull();
    expect(problemaDaImagem(1024, 768)).toContain('pequena demais');
    // Larga o bastante, mas o corte 16:9 fica com 1280×720? 1280×800 → 1280×720: serve.
    expect(problemaDaImagem(1280, 800)).toBeNull();
    // Alta, mas estreita: o corte fica com 1000 de largura.
    expect(problemaDaImagem(1000, 2000)).toContain('pequena demais');
  });
});

describe('fotos servidas pela API', () => {
  const foto = 'https://api.triviavlr.com.br/api/mapas/fotos/0123456789abcdef.jpg';
  it('endereço completo passa como está; caminho do site ganha a base', () => {
    expect(urlAsset(foto)).toBe(foto);
    expect(urlAsset('mapas/f/0123456789abcdef.webp')).toBe(`${import.meta.env.BASE_URL}mapas/f/0123456789abcdef.webp`);
  });
  it('o código da foto (para não repetir no solo) sai também do endereço completo e do JPEG', () => {
    expect(codigoFoto(foto)).toBe('0123456789abcdef');
    expect(codigoFoto('mapas/c/fedcba9876543210.webp')).toBe('fedcba9876543210');
    expect(codigoFoto('https://x/api/avatars/abc/123.png')).toBeNull();
    expect(registrarVista([], foto)).toEqual(['0123456789abcdef']);
  });
  it('o crédito aparece só quando a rodada traz o autor, com o apelido escapado', () => {
    const sem = pistaHtml({ mapa: 'ascent', foto });
    expect(sem).not.toContain('mp-foto-autor');
    const com = pistaHtml({ mapa: 'ascent', foto, autor: 'Ana <b>' });
    expect(com).toContain('Foto enviada por <a href="#/perfil/Ana%20%3Cb%3E">Ana &lt;b&gt;</a>');
    expect(com).toContain(`src="${foto}"`);
  });
});

describe('telas do envio', () => {
  const base = { id: '0123456789abcdef', map: 'ascent', mapName: 'Ascent', photo: 'https://api.test/api/mapas/fotos/0123456789abcdef.webp', at: Date.parse('2026-12-15T15:00:00Z'), reviewedAt: null };
  it('minhas fotos: o estado de cada envio e o motivo da recusa', () => {
    expect(envioHtml({ ...base, status: 'pendente', reason: null })).toContain('Em análise');
    expect(envioHtml({ ...base, status: 'aprovada', reason: null })).toContain('já é uma foto do jogo');
    const rec = envioHtml({ ...base, status: 'recusada', reason: 'HUD <na> frente' });
    expect(rec).toContain('motivo: HUD &lt;na&gt; frente');
    // A imagem recusada foi apagada: não tenta carregar.
    expect(rec).not.toContain('<img');
    expect(envioHtml({ ...base, status: 'pendente', reason: null })).toContain('15/12');
    expect(regrasEnvioHtml()).toContain('1280×720');
  });
  it('admin: a aba existe e as analisadas mostram quem mandou e o id da foto no jogo', () => {
    expect(ABAS_ADMIN).toContain('envios');
    expect(isAbaAdmin('envios')).toBe(true);
    const e: EnvioAdmin = { ...base, status: 'aprovada', reason: null, reviewedAt: base.at, nickname: 'Ana', x: 0.4, y: 0.6, photoId: 'com-0123456789abcdef' };
    const h = analisadaHtml(e);
    expect(h).toContain('#/perfil/Ana');
    expect(h).toContain('com-0123456789abcdef');
    expect(analisadaHtml({ ...e, status: 'recusada', reason: MOTIVOS_PRONTOS[0] })).toContain(MOTIVOS_PRONTOS[0]);
  });
});
