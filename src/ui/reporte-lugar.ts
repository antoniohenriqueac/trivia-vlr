import { getAccount, reportarLugar } from '../online/api';
import type { Ponto } from '../game/mapas';
import { esc } from './html';
import { mapaDe, urlAsset } from './mapas';
import { minimapaHtml, montarMinimapa, type Minimapa } from './minimapa';

/**
 * "📍 Lugar errado?" na revelação de uma rodada de detalhe: abre uma janela por cima do jogo com a foto, o ponto
 * vermelho e o minimapa (com o lugar que valia). A pessoa clica onde acha que fica o ponto e envia; o dono vê os
 * reportes no admin Detalhes. A janela fica no <body>: a partida pode seguir atrás sem fechar o reporte.
 */

export interface DadosReporte {
  foto: string;
  mapa: string;
  det: [number, number];
  certo: [number, number];
}

const NOTA_MAX = 200;
const pct = (n: number) => `${Math.round(n * 1e4) / 1e2}%`;

/** Os dados do botão (data-*) da revelação; null se faltar algo. */
export function lerBotaoReporte(b: HTMLElement): DadosReporte | null {
  const d = b.dataset;
  const n = (s?: string) => (s === undefined || s === '' ? NaN : Number(s));
  const [fx, fy, cx, cy] = [n(d.fx), n(d.fy), n(d.cx), n(d.cy)];
  if (!d.foto || !d.mapa || ![fx, fy, cx, cy].every(Number.isFinite)) return null;
  return { foto: d.foto, mapa: d.mapa, det: [fx, fy], certo: [cx, cy] };
}

export function reporteHtml(r: DadosReporte, logado: boolean): string {
  const mapa = mapaDe(r.mapa);
  const corpo = logado
    ? `<div class="rl-grade">
        <figure class="mp-foto rl-foto"><img src="${esc(urlAsset(r.foto))}" width="1280" height="720" alt="A foto da rodada, com o ponto vermelho" />
          <i class="mp-foto-det" style="left:${pct(r.det[0])};top:${pct(r.det[1])}" aria-hidden="true"></i></figure>
        <div class="rl-mapa">${minimapaHtml(mapa, urlAsset(mapa.minimapa))}
          <p class="fine muted rl-leg"><span><i class="rl-ponto rl-ponto-certo"></i>valia aqui</span><span><i class="rl-ponto rl-ponto-meu"></i>onde você acha</span></p></div>
      </div>
      <label class="rl-nota">Quer explicar? <small>(opcional)</small>
        <textarea data-rl-nota maxlength="${NOTA_MAX}" rows="2" placeholder="Ex.: a janela fica no lado de cima do pátio"></textarea></label>
      <p class="rl-msg" role="status" data-rl-msg>Clique no mapa <b>onde fica o ponto vermelho</b>.</p>
      <div class="rl-acoes"><button type="button" class="btn" data-rl-fechar>Cancelar</button><button type="button" class="btn primary" data-rl-enviar disabled>Enviar reporte</button></div>`
    : `<p class="lead">Entre com o seu apelido para reportar um lugar errado.</p>
      <div class="rl-acoes"><button type="button" class="btn" data-rl-fechar>Fechar</button><a class="btn primary" href="#/conta" data-rl-fechar>Entrar</a></div>`;
  return `<div class="rl-caixa"><header class="rl-topo"><h2>📍 Onde fica o ponto vermelho?</h2><span class="muted">${esc(mapa.nome)}</span></header>${corpo}</div>`;
}

let aberto: HTMLDialogElement | null = null;

export function abrirReporteLugar(r: DadosReporte) {
  aberto?.close();
  const dlg = document.createElement('dialog');
  dlg.className = 'rl-dialog';
  dlg.setAttribute('aria-label', 'Reportar lugar errado');
  dlg.innerHTML = reporteHtml(r, !!getAccount());
  document.body.append(dlg);
  aberto = dlg;
  let mm: Minimapa | null = null;
  let p: Ponto | null = null;
  const fechar = () => dlg.close();
  dlg.addEventListener('close', () => {
    mm?.destroy();
    dlg.remove();
    if (aberto === dlg) aberto = null;
  });
  // Clique fora da caixa fecha.
  dlg.addEventListener('click', (e) => {
    if (e.target === dlg || (e.target as HTMLElement).closest('[data-rl-fechar]')) fechar();
  });
  const msg = (html: string) => {
    const el = dlg.querySelector<HTMLElement>('[data-rl-msg]');
    if (el) el.innerHTML = html;
  };
  const enviar = dlg.querySelector<HTMLButtonElement>('[data-rl-enviar]');
  const el = dlg.querySelector<HTMLElement>('[data-minimapa]');
  if (el) {
    mm = montarMinimapa(el, {
      fixas: [{ p: { x: r.certo[0], y: r.certo[1] }, tipo: 'certo', rotulo: 'valia' }],
      onPalpite: (q) => {
        p = q;
        if (enviar) enviar.disabled = false;
        msg('Marcado. Se estiver certo, envie; se não, clique de novo no mapa.');
      },
    });
  }
  enviar?.addEventListener('click', async () => {
    if (!p) return;
    enviar.disabled = true;
    msg('Enviando…');
    const nota = dlg.querySelector<HTMLTextAreaElement>('[data-rl-nota]')?.value.trim() ?? '';
    const res = await reportarLugar({ foto: r.foto, fx: r.det[0], fy: r.det[1], certoX: r.certo[0], certoY: r.certo[1], x: p.x, y: p.y, ...(nota ? { note: nota } : {}) });
    if (res.ok) {
      msg('✓ <b>Reporte enviado.</b> Obrigado! O dono vai conferir esse detalhe.');
      setTimeout(fechar, 1600);
      return;
    }
    enviar.disabled = false;
    msg(`<span class="bad">${res.status === 409 ? 'Você já reportou este detalhe.' : esc(res.error)}</span>`);
  });
  dlg.showModal();
}

/** Liga os botões "Lugar errado?" de qualquer revelação (a tela do jogo é redesenhada; o clique é delegado). */
export function iniciarReporteLugar() {
  document.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-reporte-lugar]');
    if (!b) return;
    const r = lerBotaoReporte(b);
    if (r) abrirReporteLugar(r);
  });
}
