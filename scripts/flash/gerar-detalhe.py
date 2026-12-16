#!/usr/bin/env python3
"""
Mapa de "quanto tem para ver" de cada foto do modo Mapas, para o jogo Flash.

O Flash mostra um pedaço ampliado da foto, sorteado pelo servidor. Sem este mapa, o sorteio cai
às vezes num pedaço liso (só céu, só chão, só parede) e a carta vira chute. Aqui cada foto é
dividida numa grade de 16×9 e cada célula ganha uma nota de 0 a 15 (0 = lisa, 15 = cheia de
borda/contraste). O servidor usa as notas para descartar recortes vazios (src/game/flash.ts).

Saída: server/data/flash-detalhe.json, { "<código hex do nome neutro>": "<144 dígitos hex>" },
célula a célula, da esquerda para a direita e de cima para baixo.

Uso (precisa do Pillow): python3 scripts/flash/gerar-detalhe.py
Rode de novo quando entrarem fotos em public/mapas/f ou public/mapas/c. Foto sem nota (as
enviadas por jogadores, por exemplo) continua valendo: o recorte dela é só sorteado.
"""
import glob
import json
import os

from PIL import Image, ImageFilter, ImageStat

COLUNAS, LINHAS = 16, 9
RAIZ = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..'))


def notas(caminho):
    im = Image.open(caminho).convert('L').resize((COLUNAS * 40, LINHAS * 40), Image.BILINEAR)
    bordas = im.filter(ImageFilter.FIND_EDGES)
    cw, ch = im.width // COLUNAS, im.height // LINHAS
    brutas = []
    for ly in range(LINHAS):
        for cx in range(COLUNAS):
            # 1 px de margem: o filtro de bordas acende a moldura da imagem.
            caixa = (max(1, cx * cw), max(1, ly * ch), min(im.width - 1, (cx + 1) * cw), min(im.height - 1, (ly + 1) * ch))
            brutas.append(ImageStat.Stat(bordas.crop(caixa)).mean[0])
    # Escala fixa (não por foto): uma foto toda lisa fica com notas baixas em tudo.
    return ''.join('%x' % min(15, round(v / 2.2)) for v in brutas)


def main():
    out = {}
    for pasta in ('f', 'c'):
        for arq in sorted(glob.glob(os.path.join(RAIZ, 'public', 'mapas', pasta, '*.webp'))):
            out[os.path.splitext(os.path.basename(arq))[0]] = notas(arq)
    destino = os.path.join(RAIZ, 'server', 'data', 'flash-detalhe.json')
    with open(destino, 'w') as f:
        json.dump(out, f, separators=(',', ':'), sort_keys=True)
        f.write('\n')
    print(f'{len(out)} fotos -> {destino}')


if __name__ == '__main__':
    main()
