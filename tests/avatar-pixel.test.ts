import { describe, expect, it } from 'vitest';
import { existsSync } from 'node:fs';
import { avatarDoSite, lerPessoa, lerSkin, skinDoAvatar } from '../src/game/avatar';
import { SKINS, skinsFaltando, idSkin } from '../src/game/skins';
import { CONJUNTOS_PIXEL, EXCLUSIVOS_PIXEL, vestirConjunto, ESPECIAIS_PIXEL, ORDEM_PIXEL, PECAS_PIXEL, PIXEL_PADRAO, POSES_PIXEL, camadasPixel, codigoPixel, combinaComEspecial, lerPixel, pixelAleatorio } from '../src/game/avatar-pixel';
import { pixelGiroHtml } from '../src/ui/avatar-pixel';

describe('avatar em pixel art', () => {
  it('guarda a borda no final do código, e o servidor confere se ela foi ganha', () => {
    const b = { ...PIXEL_PADRAO, borda: 2 };
    const c = codigoPixel(b);
    expect(c).toBe('av:x:6.0.0.0.0.0.0.0~2');
    expect(lerPixel(c)).toEqual(b);
    expect(avatarDoSite(c)).toBe(true);
    // ~0 é o mesmo que sem borda; borda que não existe não vale.
    expect(lerPixel('av:x:6.0.0.0.0.0.0.0~0')).toEqual(PIXEL_PADRAO);
    expect(lerPixel(`av:x:6.0.0.0.0.0.0.0~${SKINS.borda.length}`)).toBeNull();
    expect(codigoPixel({ ...PIXEL_PADRAO, borda: 0 })).toBe('av:x:6.0.0.0.0.0.0.0');
    const skin = skinDoAvatar(c)!;
    expect(skinsFaltando(skin, new Set())).toEqual([idSkin('borda', 2)]);
    expect(skinsFaltando(skin, new Set([idSkin('borda', 2)]))).toEqual([]);
    expect(skinDoAvatar(codigoPixel(PIXEL_PADRAO))).toBeNull();
  });

  it('o código vai e volta', () => {
    for (let i = 0; i < 50; i++) {
      const b = pixelAleatorio();
      expect(lerPixel(codigoPixel(b))).toEqual(b);
    }
    expect(codigoPixel(PIXEL_PADRAO)).toBe('av:x:6.0.0.0.0.0.0.0');
  });

  it('o servidor aceita o código, que não vira pessoa nem skin', () => {
    const c = codigoPixel(PIXEL_PADRAO);
    expect(avatarDoSite(c)).toBe(true);
    expect(lerPessoa(c)).toBeNull();
    expect(lerSkin(c)).toBeNull();
  });

  it('recusa peças fora da lista, número errado de peças e lixo', () => {
    expect(lerPixel('av:x:99.0.0.0.0.0.0.0')).toBeNull();
    expect(lerPixel(`av:x:0.${PECAS_PIXEL.cabelo.length}.0.0.0.0.0.0`)).toBeNull();
    expect(lerPixel(`av:x:0.0.0.0.0.0.0.${PECAS_PIXEL.pele.length}`)).toBeNull();
    expect(lerPixel('av:x:0.0.0.0.0.0.0')).toBeNull();
    expect(lerPixel('av:x:0.0.0.0.0.0.0.0.0')).toBeNull();
    expect(lerPixel('av:x:0.0.0.0.0.0.0.0<script>')).toBeNull();
    expect(lerPixel(null)).toBeNull();
    expect(avatarDoSite('av:x:abc')).toBe(false);
  });

  it('o capuz de sapo esconde o cabelo; os outros chapéus não', () => {
    const sapo = PECAS_PIXEL.cabeca.findIndex((x) => x.arq === 'cabeca-capuz-sapo');
    const bone = PECAS_PIXEL.cabeca.findIndex((x) => x.arq === 'cabeca-bone');
    expect(camadasPixel({ ...PIXEL_PADRAO, cabeca: sapo })).not.toContain('cabelo-castanho');
    expect(camadasPixel({ ...PIXEL_PADRAO, cabeca: bone })).toContain('cabelo-castanho');
    expect(camadasPixel(PIXEL_PADRAO)[0]).toBe('corpo');
  });

  it('toda peça tem o arquivo da camada', () => {
    for (const k of ORDEM_PIXEL)
      for (const it of PECAS_PIXEL[k]) for (const a of arquivos(it)) expect(existsSync(`public/pixel/avatar/${a}.png`), a).toBe(true);
  });
});

describe('personagens do avatar pixel', () => {
  it('cada peça de cada conjunto existe no catálogo', async () => {
    const { CONJUNTOS_PIXEL } = await import('../src/game/avatar-pixel');
    for (const c of CONJUNTOS_PIXEL)
      for (const [k, arq] of Object.entries(c.pecas)) expect(PECAS_PIXEL[k as keyof typeof PECAS_PIXEL].some((x) => x.arq === arq), `${c.id}: ${arq}`).toBe(true);
  });
  it('vestir um conjunto mantém pele e fundo', async () => {
    const { CONJUNTOS_PIXEL, vestirConjunto } = await import('../src/game/avatar-pixel');
    const b = { ...PIXEL_PADRAO, pele: 4, fundo: 2 };
    const v = vestirConjunto(b, CONJUNTOS_PIXEL[0]);
    expect(v.pele).toBe(4);
    expect(v.fundo).toBe(2);
    expect(PECAS_PIXEL.cabeca[v.cabeca].arq).toBe(CONJUNTOS_PIXEL[0].pecas.cabeca);
    expect(lerPixel(codigoPixel(v))).toEqual(v);
  });
});

const arquivos = (it: { arq: string }) => (it.arq ? [it.arq] : []);

describe('avatar pixel girando e nas poses', () => {
  it('toda camada tem a tira de 8 ângulos e a de cada pose', () => {
    const pastas = ['giro', ...POSES_PIXEL.slice(1).filter((p) => !p.soEspecial).map((p) => `pose-${p.id}`)];
    for (const pasta of pastas)
      for (const k of ORDEM_PIXEL)
        for (const it of PECAS_PIXEL[k]) for (const a of arquivos(it)) expect(existsSync(`public/pixel/avatar/${pasta}/${a}.png`), `${pasta}/${a}`).toBe(true);
  });


  it('corpo especial: vai no código, troca as camadas e existe em todo tom, ângulo e pose', () => {
    const b = { ...PIXEL_PADRAO, especial: 1 };
    expect(codigoPixel(b)).toBe('av:x:6.0.0.0.0.0.0.0~0.0.1');
    expect(lerPixel(codigoPixel(b))).toEqual(b);
    const c = { ...PIXEL_PADRAO, pele: 2, borda: 1, pose: 1, especial: 1 };
    expect(lerPixel(codigoPixel(c))).toEqual(c);
    expect(camadasPixel(c)).toEqual(['especial-marombeiro-pele-3']);
    expect(lerPixel(`av:x:6.0.0.0.0.0.0.0~0.0.${ESPECIAIS_PIXEL.length}`)).toBeNull();
    // Um tom só (o da pessoa): a pele não muda o desenho.
    expect(camadasPixel({ ...PIXEL_PADRAO, pele: 4, especial: 2 })).toEqual(['especial-soca-fofo']);
    for (const e of ESPECIAIS_PIXEL.slice(1))
      for (let t = 0; t < (e.semTons ? 1 : PECAS_PIXEL.pele.length); t++)
        for (const pasta of ['', 'giro/', ...POSES_PIXEL.slice(1).filter((p) => !p.soEspecial || p.soEspecial === e.id).map((p) => `pose-${p.id}/`)]) {
          const a = `public/pixel/avatar/${pasta}especial-${e.id}${t ? `-pele-${t + 1}` : ''}.png`;
          expect(existsSync(a), a).toBe(true);
        }
  });

  it('corpo especial veste cabelo, cabeça e costas que combinam (desenhos próprios em todo ângulo e pose)', () => {
    const soca = ESPECIAIS_PIXEL.findIndex((e) => e.id === 'soca-fofo');
    const cartola = PECAS_PIXEL.cabeca.findIndex((x) => x.arq === 'cabeca-cartola');
    const asas = PECAS_PIXEL.costas.findIndex((x) => x.arq === 'costas-asas');
    const b = { ...PIXEL_PADRAO, especial: soca, cabeca: cartola, costas: asas, veste: 2 | 4 };
    expect(lerPixel(codigoPixel(b))).toEqual(b);
    expect(camadasPixel(b)).toEqual(['especial-soca-fofo', 'costas-asas-em-soca-fofo', 'cabeca-cartola-em-soca-fofo']);
    // Código antigo (sem "veste"): o especial não veste nada, mesmo com peças guardadas.
    expect(camadasPixel({ ...b, veste: undefined })).toEqual(['especial-soca-fofo']);
    // "veste" sem corpo especial não é código válido.
    expect(lerPixel('av:x:6.0.0.0.0.0.0.0~0.0.0.2')).toBeNull();
    // A barra combina (o marombeiro com o peso); roupa, calça e calçado não servem.
    expect(combinaComEspecial('costas', 'costas-barra')).toBe(true);
    expect(combinaComEspecial('roupa', 'roupa-camiseta')).toBe(false);
    for (const e of ESPECIAIS_PIXEL.slice(1))
      for (const k of ['cabelo', 'cabeca', 'costas'] as const)
        for (const it of PECAS_PIXEL[k])
          if (it.arq && combinaComEspecial(k, it.arq))
            for (const pasta of ['', 'giro/', ...POSES_PIXEL.slice(1).filter((p) => !p.soEspecial || p.soEspecial === e.id).map((p) => `pose-${p.id}/`)]) {
              const a = `public/pixel/avatar/${pasta}${it.arq}-em-${e.id}.png`;
              expect(existsSync(a), a).toBe(true);
            }
  });

  it('pose de um corpo especial: só ele faz (a "E daança" do Soca Fofo); os outros giram', () => {
    const i = POSES_PIXEL.findIndex((p) => p.id === 'edaanca');
    const soca = ESPECIAIS_PIXEL.findIndex((e) => e.id === 'soca-fofo');
    expect(pixelGiroHtml({ ...PIXEL_PADRAO, especial: soca, pose: i }, 'x')).toContain('pose-edaanca/especial-soca-fofo.png');
    expect(pixelGiroHtml({ ...PIXEL_PADRAO, pose: i }, 'x')).toContain('giro/');
    expect(pixelGiroHtml({ ...PIXEL_PADRAO, pose: i }, 'x')).not.toContain('edaanca');
  });

  it('a pose vai no código junto da borda', () => {
    const b = { ...PIXEL_PADRAO, pose: 1 };
    expect(codigoPixel(b)).toBe('av:x:6.0.0.0.0.0.0.0~0.1');
    expect(lerPixel(codigoPixel(b))).toEqual(b);
    const c = { ...PIXEL_PADRAO, borda: 3, pose: 1 };
    expect(codigoPixel(c)).toBe('av:x:6.0.0.0.0.0.0.0~3.1');
    expect(lerPixel(codigoPixel(c))).toEqual(c);
    expect(lerPixel(`av:x:6.0.0.0.0.0.0.0~0.${POSES_PIXEL.length}`)).toBeNull();
    expect(avatarDoSite('av:x:6.0.0.0.0.0.0.0~0.1')).toBe(true);
    expect(skinDoAvatar('av:x:6.0.0.0.0.0.0.0~0.1')).toBeNull();
  });
});

import { bonecoDe, codigoPessoa, pessoaDoNick, pixelDoNick, pixelParaMostrar } from '../src/game/avatar';

describe('avatar pixel no lugar dos antigos', () => {
  it('boneco antigo vira o pixel do apelido com a mesma borda; foto continua foto', () => {
    const antigo = codigoPessoa(pessoaDoNick('Bia'), { fundo: 0, acessorio: 0, moldura: 0, mascote: 0, borda: 3 });
    expect(pixelParaMostrar(antigo, 'Ana')).toEqual({ ...pixelDoNick('Ana'), borda: 3 });
    expect(pixelParaMostrar(null, 'Ana')).toEqual(pixelDoNick('Ana'));
    expect(pixelParaMostrar('https://cdn.exemplo.com/a.png', 'Ana')).toBeNull();
    expect(lerPixel(codigoPixel(pixelDoNick('Qualquer Um')))).toEqual(pixelDoNick('Qualquer Um'));
    // O boneco inteiro: até quem usa foto tem um (o do apelido).
    expect(bonecoDe('https://cdn.exemplo.com/a.png', 'Ana')).toEqual(pixelDoNick('Ana'));
    // Com o avatar pixel salvo, quem usa foto aparece com ele (o mesmo do perfil).
    const salvo = 'av:x:4.7.10.8.1.2.4.0~28';
    expect(bonecoDe('https://cdn.exemplo.com/a.png', 'Ana', salvo)).toEqual(lerPixel(salvo));
    // Quem está com um avatar pixel agora usa ele, não o salvo antes.
    expect(bonecoDe('av:x:1.0.0.0.0.0.0.0', 'Ana', salvo)).toEqual(lerPixel('av:x:1.0.0.0.0.0.0.0'));
  });
  it('o Soca Fofo vem com a "E daança", que sai quando troca de personagem', () => {
    const soca = CONJUNTOS_PIXEL.find((c) => c.id === 'soca-fofo')!;
    const maromba = CONJUNTOS_PIXEL.find((c) => c.id === 'marombeiro')!;
    const com = vestirConjunto({ ...PIXEL_PADRAO }, soca);
    expect(POSES_PIXEL[com.pose ?? 0].id).toBe('edaanca');
    expect(vestirConjunto(com, maromba).pose ?? 0).toBe(0);
    expect(EXCLUSIVOS_PIXEL.find((x) => x.id === 'exclusivo:soca-fofo')?.poses).toEqual(['E daança']);
  });
});
