import { bonecoDe } from '../game/avatar';
import { indicePose } from '../game/avatar-pixel';
import { pixelGiroHtml } from './avatar-pixel';
import { esc } from './html';
import { tocar } from './som';

/**
 * A tela de vitória no fim da partida (1x1, Duo): o boneco de quem venceu bem grande, fazendo o double bíceps,
 * com "VITÓRIA!" e o apelido. No empate, os dois lados. Fecha com um clique, uma tecla ou sozinha.
 * Aparece uma vez por partida (`chave`), mesmo se a página redesenhar o resultado.
 */

export interface Vencedor {
  nick: string;
  avatar?: string | null;
  /** O último avatar pixel salvo (o boneco, mesmo com foto). */
  pixel?: string | null;
}

const VISTAS_KEY = 'trivia-vlr:vitorias-vistas';
const DURACAO_MS = 5200;

function jaVista(chave: string): boolean {
  try {
    const vistas = JSON.parse(sessionStorage.getItem(VISTAS_KEY) ?? '[]') as string[];
    if (vistas.includes(chave)) return true;
    sessionStorage.setItem(VISTAS_KEY, JSON.stringify([...vistas, chave].slice(-30)));
  } catch {
    /* sem sessionStorage: mostra assim mesmo */
  }
  return false;
}

/** O HTML da tela (sem o comportamento): `vencedores` vazio = empate entre `empatados`. */
export function vitoriaHtml(o: { vencedores: Vencedor[]; voce: boolean; empatados?: Vencedor[] }): string {
  const empate = !o.vencedores.length;
  const gente = empate ? (o.empatados ?? []) : o.vencedores;
  const bonecos = gente
    .map((g) => pixelGiroHtml({ ...bonecoDe(g.avatar, g.nick, g.pixel), pose: indicePose(empate ? 'acenar' : 'comemorar') }, 'vit-boneco', `Avatar de ${g.nick}`))
    .join('');
  const titulo = empate ? 'EMPATE!' : o.voce ? 'VITÓRIA!' : gente.length > 1 ? 'VENCEDORES!' : 'VENCEDOR!';
  const nomes = gente.map((g) => esc(g.nick)).join(empate ? ' × ' : ' e ');
  return `<div class="vit${empate ? ' vit-empate' : ''}${o.voce ? ' vit-voce' : ''}" role="dialog" aria-label="${esc(`${titulo} ${gente.map((g) => g.nick).join(', ')}`)}">
      <div class="vit-raios" aria-hidden="true"></div>
      <div class="vit-palco">${bonecos}</div>
      <p class="vit-titulo${titulo.length > 9 ? ' vit-titulo-longo' : ''}" aria-hidden="true">${titulo}</p>
      <p class="vit-nome">${nomes}</p>
      <p class="vit-dica">toque para continuar</p>
    </div>`;
}

/** Mostra a tela por cima de tudo (uma vez por `chave`). `perdeu`: quem olha jogou e perdeu (o som de derrota). */
export function mostrarVitoria(chave: string, o: { vencedores: Vencedor[]; voce: boolean; perdeu?: boolean; empatados?: Vencedor[] }): void {
  if (typeof document === 'undefined' || jaVista(chave)) return;
  const caixa = document.createElement('div');
  caixa.innerHTML = vitoriaHtml(o);
  const el = caixa.firstElementChild as HTMLElement;
  document.body.append(el);
  if (o.voce) tocar('vitoria');
  else if (o.perdeu) tocar('derrota');
  let fechada = false;
  const fechar = () => {
    if (fechada) return;
    fechada = true;
    clearTimeout(timer);
    removeEventListener('keydown', fechar);
    el.classList.add('vit-sai');
    setTimeout(() => el.remove(), 350);
  };
  const timer = setTimeout(fechar, DURACAO_MS);
  el.addEventListener('click', fechar);
  addEventListener('keydown', fechar);
}
