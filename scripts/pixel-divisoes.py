#!/usr/bin/env python3
"""
Brasões pixel por divisão: para cada liga com divisão (Ferro a Imortal), desenha 1, 2 ou 3 estrelinhas
pixel na base do brasão de `public/pixel/ligas/<liga>.png` e grava `<liga>-<n>.png` ao lado.
O Radiante não tem divisão e fica só com o brasão da liga.

Uso: python3 scripts/pixel-divisoes.py   (Pillow; sobrescreve os <liga>-<n>.png)
"""
from pathlib import Path

from PIL import Image

PASTA = Path(__file__).resolve().parent.parent / 'public' / 'pixel' / 'ligas'
LIGAS = ['ferro', 'bronze', 'prata', 'ouro', 'platina', 'diamante', 'ascendente', 'imortal']

# Estrela 7x7: X = miolo, o = brilho (canto de cima).
ESTRELA = [
    '...o...',
    '..oXX..',
    'oXXXXXX',
    '.XXXXX.',
    '..XXX..',
    '.XX.XX.',
    'XX...XX',
]
MIOLO = (255, 214, 74, 255)
BRILHO = (255, 250, 214, 255)
CONTORNO = (24, 14, 28, 255)
LARG = len(ESTRELA[0])
GAP = 2  # pixels entre as estrelas (sem contar o contorno)


def estrela(img: Image.Image, x0: int, y0: int) -> None:
    px = img.load()
    cheios = {(x, y) for y, linha in enumerate(ESTRELA) for x, c in enumerate(linha) if c != '.'}
    # Contorno de 1 px (8 vizinhos) em volta do desenho, para ler sobre qualquer cor do brasão.
    for x, y in cheios:
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                if (x + dx, y + dy) not in cheios:
                    px[x0 + x + dx, y0 + y + dy] = CONTORNO
    for x, y in cheios:
        px[x0 + x, y0 + y] = BRILHO if ESTRELA[y][x] == 'o' else MIOLO


def main() -> None:
    for liga in LIGAS:
        base = Image.open(PASTA / f'{liga}.png').convert('RGBA')
        w, h = base.size
        for n in (1, 2, 3):
            img = base.copy()
            total = n * LARG + (n - 1) * GAP
            x = (w - total) // 2
            y = h - len(ESTRELA) - 2  # 1 px de contorno + 1 px de folga até a borda
            for _ in range(n):
                estrela(img, x, y)
                x += LARG + GAP
            img.save(PASTA / f'{liga}-{n}.png', optimize=True)
            print(f'{liga}-{n}.png')


if __name__ == '__main__':
    main()
