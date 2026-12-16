/**
 * O desenho do avatar de pessoa (estilo Adventurer, via DiceBear). Fica num pedaço separado do site:
 * só é baixado quando aparece um avatar de pessoa na tela ou no editor da conta.
 */
import { createAvatar } from '@dicebear/core';
import * as adventurer from '@dicebear/adventurer';
import { FUNDOS_AVATAR, PECAS_PESSOA, type Pessoa } from '../game/avatar';
import { ORDEM_SKIN, type Skin } from '../game/skins';
import { SKINS } from '../game/skins';
import { camadasDaSkin } from './avatar-skins';
import { QUADRO_BORDA, bordaSvg } from './avatar-bordas';
import type { BonecoPixel } from '../game/avatar-pixel';
import { pixelHtml } from './avatar-pixel';

const cache = new Map<string, string>();
/** O quadro do avatar (as skins são desenhadas nele); o boneco do Adventurer vem em 762 e é encaixado aqui. */
const QUADRO = 280;

/** O SVG da pessoa (sem a classe; quem usa põe). `semFundo` tira o fundo (miniaturas do editor). */
export function svgPessoa(p: Pessoa, semFundo = false, skin?: Skin): string {
  const chave = `${Object.values(p).join('.')}|${semFundo}|${skin ? ORDEM_SKIN.map((k) => skin[k]).join('.') : ''}`;
  const guardado = cache.get(chave);
  if (guardado) return guardado;
  const P = PECAS_PESSOA;
  const cabelo = P.cabelo[p.cabelo];
  const oculos = P.oculos[p.oculos];
  const brincos = P.brincos[p.brincos];
  const marca = P.marca[p.marca];
  const [c1, c2] = FUNDOS_AVATAR[p.fundo];
  const camadas = skin ? camadasDaSkin(skin) : { fundo: '', frente: '' };
  const boneco = createAvatar(adventurer, {
    seed: 'trivia-vlr',
    skinColor: [P.pele[p.pele]],
    hair: cabelo === 'sem' ? ['short01'] : [cabelo],
    hairProbability: cabelo === 'sem' ? 0 : 100,
    hairColor: [P.corCabelo[p.corCabelo]],
    eyes: [P.olhos[p.olhos]],
    eyebrows: [P.sobrancelhas[p.sobrancelhas]],
    mouth: [P.boca[p.boca]],
    glasses: oculos === 'sem' ? ['variant01'] : [oculos],
    glassesProbability: oculos === 'sem' ? 0 : 100,
    earrings: brincos === 'sem' ? ['variant01'] : [brincos],
    earringsProbability: brincos === 'sem' ? 0 : 100,
    features: marca === 'sem' ? ['blush'] : [marca],
    featuresProbability: marca === 'sem' ? 0 : 100,
  } as Parameters<typeof createAvatar<typeof adventurer>>[1])
    .toString()
    .replace(/^<svg[^>]*>/, '')
    .replace(/<metadata[\s\S]*?<\/metadata>/, '')
    .replace(/<\/svg>\s*$/, '');
  // Com acessório na cabeça, o boneco encolhe um pouco e desce, para o acessório caber no quadro.
  const e = (QUADRO / 762) * (skin?.acessorio ? 0.86 : 1);
  const dx = (QUADRO - 762 * e) / 2;
  const dy = QUADRO - 762 * e;
  const fundo = semFundo
    ? ''
    : camadas.fundo ||
      `<defs><linearGradient id="av-f" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></linearGradient></defs><rect width="${QUADRO}" height="${QUADRO}" fill="url(#av-f)"/>`;
  const dentro = `${fundo}<g transform="translate(${dx.toFixed(2)} ${dy.toFixed(2)}) scale(${e.toFixed(4)})">${boneco}</g>${camadas.frente}`;
  // Com borda, o quadro cresce: o avatar fica recortado em círculo no meio e a borda vai em volta.
  const borda = skin?.borda ? bordaSvg(SKINS.borda[skin.borda]?.id ?? '') : '';
  const m = (QUADRO_BORDA - QUADRO) / 2;
  const svg = borda
    ? `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${QUADRO_BORDA} ${QUADRO_BORDA}" fill="none" data-borda="1"><defs><clipPath id="av-bc"><circle cx="${QUADRO_BORDA / 2}" cy="${QUADRO_BORDA / 2}" r="${QUADRO / 2}"/></clipPath></defs><g clip-path="url(#av-bc)"><g transform="translate(${m} ${m})">${dentro}</g></g>${borda}</svg>`
    : `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${QUADRO} ${QUADRO}" fill="none">${dentro}</svg>`;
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
    .replace(/^<svg ([^>]*?) data-borda="1"/, '<svg $1 data-borda="1" data-cls=" av-com-borda"')
    .replace(/^<svg ([^>]*?)(?: data-cls="([^"]*)")?>/, (_m, resto: string, extra?: string) => `<svg class="${cls}${extra ?? ''}" aria-hidden="true" ${resto}>`);
}

/**
 * Uma FOTO (do Discord ou do Google) com uma borda em volta: o mesmo quadro das bordas do avatar desenhado,
 * com a foto recortada em círculo no meio. `cls` vai no <svg>, como em pessoaHtml. '' se a borda não existe.
 */
export function fotoComBordaHtml(url: string, borda: number, cls: string): string {
  const desenho = bordaSvg(SKINS.borda[borda]?.id ?? '');
  if (!desenho || !/^https:\/\/[^"'<>\s]+$/.test(url)) return '';
  const m = (QUADRO_BORDA - QUADRO) / 2;
  const c = QUADRO_BORDA / 2;
  // A foto vai num <img> de HTML (dentro de foreignObject), para pedir a imagem sem mandar o endereço do site.
  return `<svg class="${cls} av-com-borda" aria-hidden="true" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${QUADRO_BORDA} ${QUADRO_BORDA}" fill="none" data-borda="1"><circle cx="${c}" cy="${c}" r="${QUADRO / 2}" fill="#1a1e29"/><foreignObject x="${m}" y="${m}" width="${QUADRO}" height="${QUADRO}"><img xmlns="http://www.w3.org/1999/xhtml" src="${url.replace(/&/g, '&amp;')}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" style="display:block;width:100%;height:100%;border-radius:50%;object-fit:cover" onerror="this.remove()" /></foreignObject>${desenho}</svg>`;
}

/**
 * O avatar em pixel art (só o rosto) com a borda dele em volta, no mesmo quadro de fotoComBordaHtml. '' sem borda.
 * O rosto fica em HTML, ao lado do <svg> da borda, e não dentro de um <foreignObject>: no Safari/iOS as camadas
 * posicionadas do pixel saem do foreignObject sem a escala e sem o recorte (o rosto aparecia gigante, fora do aro).
 */
export function pixelComBordaHtml(b: BonecoPixel, cls: string): string {
  const desenho = bordaSvg(SKINS.borda[b.borda ?? 0]?.id ?? '');
  if (!desenho) return '';
  const pct = (n: number) => `${Math.round((n / QUADRO_BORDA) * 1e4) / 1e2}%`;
  const m = pct((QUADRO_BORDA - QUADRO) / 2);
  const rosto = pixelHtml(b, 'av-px-mini av-px-redondo');
  return `<span class="${cls} av-com-borda av-borda-px" aria-hidden="true" data-borda="1"><span class="av-borda-px-rosto" style="left:${m};top:${m};width:${pct(QUADRO)};height:${pct(QUADRO)}">${rosto}</span><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${QUADRO_BORDA} ${QUADRO_BORDA}" fill="none">${desenho}</svg></span>`;
}
