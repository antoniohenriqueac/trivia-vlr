import { msUntilNextDaily } from '../game/daily';
import { esc } from './html';

/**
 * Faixa de "acabou por hoje", no fim de todo jogo diário: deixa claro que o desafio do dia terminou
 * e quanto falta para o próximo (vira à meia-noite de Brasília). O número é o `[data-countdown]`.
 */
export function fimDoDiaHtml(o: { feito: string; proximo: string }): string {
  return `<div class="fim-dia">
      <p class="fim-dia-ok"><span aria-hidden="true">✅</span> ${esc(o.feito)}</p>
      <p class="fim-dia-prox">${esc(o.proximo)} em <b data-countdown>--:--:--</b><small>à meia-noite de Brasília</small></p>
    </div>`;
}

export function textoContagem(ms: number): string {
  return [Math.floor(ms / 3600000), Math.floor((ms % 3600000) / 60000), Math.floor((ms % 60000) / 1000)].map((n) => String(n).padStart(2, '0')).join(':');
}

/** Mantém o `[data-countdown]` de `root` andando; para sozinho quando o elemento sai da página. */
export function ligarContagem(root: ParentNode): void {
  const cd = root.querySelector<HTMLElement>('[data-countdown]');
  if (!cd) return;
  const tick = () => {
    if (!cd.isConnected) return clearInterval(t);
    cd.textContent = textoContagem(msUntilNextDaily());
  };
  const t = setInterval(tick, 1000);
  tick();
}
