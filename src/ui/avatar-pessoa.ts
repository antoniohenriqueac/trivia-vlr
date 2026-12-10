/**
 * O desenho do avatar de pessoa (estilo Avataaars, via DiceBear). Fica num pedaço separado do site:
 * só é baixado quando aparece um avatar de pessoa na tela ou no editor da conta.
 */
import { createAvatar } from '@dicebear/core';
import * as avataaars from '@dicebear/avataaars';
import { FUNDOS_AVATAR, PECAS_PESSOA, type Pessoa } from '../game/avatar';
import { ORDEM_SKIN, type Skin } from '../game/skins';
import { camadasDaSkin } from './avatar-skins';

const cache = new Map<string, string>();

/** O SVG da pessoa (sem a classe; quem usa põe). `semFundo` tira o fundo (miniaturas do editor). */
export function svgPessoa(p: Pessoa, semFundo = false, skin?: Skin): string {
  const chave = `${Object.values(p).join('.')}|${semFundo}|${skin ? ORDEM_SKIN.map((k) => skin[k]).join('.') : ''}`;
  const guardado = cache.get(chave);
  if (guardado) return guardado;
  const P = PECAS_PESSOA;
  const cabelo = P.cabelo[p.cabelo];
  const barba = P.barba[p.barba];
  const oculos = P.oculos[p.oculos];
  const [c1, c2] = FUNDOS_AVATAR[p.fundo];
  const camadas = skin ? camadasDaSkin(skin) : { fundo: '', frente: '' };
  const fundoNormal = !semFundo && !camadas.fundo;
  let svg = createAvatar(avataaars, {
    seed: 'trivia-vlr',
    style: ['default'],
    skinColor: [P.pele[p.pele]],
    top: cabelo === 'sem' ? ['shortFlat'] : [cabelo],
    topProbability: cabelo === 'sem' ? 0 : 100,
    hairColor: [P.corCabelo[p.corCabelo]],
    hatColor: [P.corRoupa[p.corRoupa]],
    eyes: [P.olhos[p.olhos]],
    eyebrows: [P.sobrancelhas[p.sobrancelhas]],
    mouth: [P.boca[p.boca]],
    facialHair: barba === 'sem' ? ['beardLight'] : [barba],
    facialHairProbability: barba === 'sem' ? 0 : 100,
    facialHairColor: [P.corCabelo[p.corCabelo]],
    accessories: oculos === 'sem' ? ['round'] : [oculos],
    accessoriesProbability: oculos === 'sem' ? 0 : 100,
    accessoriesColor: ['262e33'],
    clothing: [P.roupa[p.roupa]],
    clothesColor: [P.corRoupa[p.corRoupa]],
    clothingGraphic: [P.estampa[p.estampa]],
    ...(!fundoNormal ? {} : { backgroundColor: [c1.slice(1), c2.slice(1)], backgroundType: ['gradientLinear' as const], backgroundRotation: [135] }),
  } as Parameters<typeof createAvatar<typeof avataaars>>[1]).toString();
  // A skin entra no mesmo quadro: o fundo especial logo no começo (atrás do boneco) e o resto no fim (na frente).
  if (camadas.fundo && !semFundo) svg = svg.replace('</metadata>', `</metadata>${camadas.fundo}`);
  if (camadas.frente) svg = svg.replace(/<\/svg>\s*$/, `${camadas.frente}</svg>`);
  cache.set(chave, svg);
  return svg;
}

let serie = 0;
/**
 * O SVG com a classe no elemento raiz. Os ids internos (máscaras, degradês) ganham um sufixo novo a cada
 * cópia: a mesma pessoa aparece várias vezes na página, e um id repetido faria uma cópia escondida apagar as outras.
 */
export function pessoaHtml(p: Pessoa, cls: string, semFundo = false, skin?: Skin): string {
  const n = (++serie).toString(36);
  return svgPessoa(p, semFundo, skin)
    .replace(/id="([^"]+)"/g, `id="$1-${n}"`)
    .replace(/url\(#([^)]+)\)/g, `url(#$1-${n})`)
    .replace(/(xlink:)?href="#([^"]+)"/g, (_m, x, id) => `${x ?? ''}href="#${id}-${n}"`)
    .replace('<svg ', `<svg class="${cls}" aria-hidden="true" `);
}
