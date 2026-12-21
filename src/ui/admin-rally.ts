import { getRallyAdmin, type RallyAdmin } from '../online/admin-rally';
import { fmtQuando, hrefPerfil } from '../online/ranked';
import { esc } from './html';

/**
 * #/admin/rally — só o dono: o 1x1 do Valorun Rally (public/rally/). As voltas de quem joga sozinho ficam só no
 * navegador de cada um; aqui aparecem os desafios por link e as corridas ao vivo.
 */

const PAISES: Record<string, string> = { fi: 'Finlândia', it: 'Itália', ke: 'Quênia', se: 'Suécia', wa: 'País de Gales', ma: 'Marrocos', jp: 'Japão' };
const ESPECIAIS: Record<string, string> = {
  fi1: 'Koivula', fi2: 'Mustalampi', fi3: 'Hirvikangas',
  it1: 'Vigna Alta', it2: 'Borgo San Lupo', it3: 'Passo del Falco',
  ke1: 'Planície das Acácias', ke2: 'Mto Mwekundu', ke3: 'Kopje Run',
  se1: 'Frostviken', se2: 'Isfjärden', se3: 'Norrsken',
  wa1: 'Coed Mawr', wa2: 'Bwlch y Defaid', wa3: 'Castell Du',
  ma1: 'Erg Sahra', ma2: 'Oued Kasbah', ma3: 'Bab el Atlas',
  jp1: 'Sakura Ridge', jp2: 'Kawa Valley', jp3: 'Midnight Touge',
};
const CARROS: Record<string, string> = { pikku: 'Pikku 1300', volpe: 'Volpe GT', tundra: 'Tundra 4x4', kestrel: 'Kestrel RS', sabre: 'Sabre S4', hopper: 'Dune Hopper' };

export const nomeEspecial = (id: string) => `${PAISES[id.slice(0, 2)] ?? id} · SS${id.slice(2)} ${ESPECIAIS[id] ?? ''}`.trim();
const nomeCarro = (id: string) => CARROS[id] ?? id;

/** 83450 → "1:23.45", como no jogo. */
export function fmtTempo(ms: number | null): string {
  if (ms === null) return 'abandonou';
  const cs = Math.round(ms / 10);
  const min = Math.floor(cs / 6000);
  const s = (cs % 6000) / 100;
  return `${min}:${s.toFixed(2).padStart(5, '0')}`;
}

const card = (label: string, valor: number, sub = '') =>
  `<div class="nm-card"><span class="nm-label">${esc(label)}</span><span class="nm-value">${valor.toLocaleString('pt-BR')}</span>${sub ? `<span class="nm-sub">${esc(sub)}</span>` : ''}</div>`;
const perfil = (nick: string) => `<a href="${hrefPerfil(nick)}">${esc(nick)}</a>`;

export function adminRallyHtml(d: RallyAdmin | null, erro = '', now = Date.now()): string {
  if (erro) return `<p class="muted">${esc(erro)}</p>`;
  if (!d) return '<p class="muted">Carregando…</p>';
  const r = d.resumo;
  const resumo = `<div class="nm-grid">
      ${card('Corridas ao vivo', r.corridas, `${r.corridasSemana} nos últimos 7 dias · ${r.abandonos} abandonos`)}
      ${card('Desafios por link', r.desafios, `${r.desafiosSemana} nos últimos 7 dias`)}
      ${card('Aceitaram desafios', r.aceites, `${r.tentativas} voltas mandadas`)}
      ${card('Pilotos no 1x1', r.pilotos, 'contas diferentes')}
    </div>`;
  const corridas = d.corridas.length
    ? `<table class="ar-tabela"><thead><tr><th>Quando</th><th>Especial</th><th>Pilotos</th></tr></thead><tbody>${d.corridas
        .map(
          (c) => `<tr><td class="muted">${esc(fmtQuando(c.quando, now))}</td>
            <td>${esc(nomeEspecial(c.etapa))}<br><span class="muted">${esc(nomeCarro(c.carro))} · sala ${esc(c.code)}${c.rodada > 1 ? ` · rodada ${c.rodada}` : ''}</span></td>
            <td>${c.pilotos.map((p) => `<span class="${p.venceu ? 'ar-venceu' : ''}">${p.venceu ? '🏆 ' : ''}${perfil(p.nick)} <span class="muted">${esc(fmtTempo(p.tempo))}</span></span>`).join('<br>')}</td></tr>`,
        )
        .join('')}</tbody></table>`
    : '<p class="muted">Nenhuma corrida ao vivo ainda.</p>';
  const desafios = d.desafios.length
    ? `<table class="ar-tabela"><thead><tr><th>Criado</th><th>Especial</th><th>Quem criou</th><th>Aceitaram</th><th>Melhor</th></tr></thead><tbody>${d.desafios
        .map(
          (x) => `<tr><td class="muted">${esc(fmtQuando(x.criadoEm, now))}</td>
            <td>${esc(nomeEspecial(x.etapa))}<br><span class="muted">${esc(nomeCarro(x.carro))} · ${esc(x.code)}</span></td>
            <td>${perfil(x.nick)} <span class="muted">${esc(fmtTempo(x.tempo))}</span></td>
            <td>${x.aceites}${x.tentativas > x.aceites ? ` <span class="muted">(${x.tentativas} voltas)</span>` : ''}</td>
            <td>${x.melhor ? `${perfil(x.melhor.nick)} <span class="muted">${esc(fmtTempo(x.melhor.tempo))}</span>${x.melhor.tempo < x.tempo ? ' ✓' : ''}` : '<span class="muted">—</span>'}</td></tr>`,
        )
        .join('')}</tbody></table>`
    : '<p class="muted">Nenhum desafio por link no ar.</p>';
  const etapas = d.porEtapa.length
    ? `<details class="nm-table"><summary>Por especial</summary><table><thead><tr><th>Especial</th><th>Desafios</th><th>Ao vivo</th></tr></thead><tbody>${d.porEtapa
        .map((e) => `<tr><td>${esc(nomeEspecial(e.etapa))}</td><td>${e.desafios}</td><td>${e.corridas}</td></tr>`)
        .join('')}</tbody></table></details>`
    : '';
  return `<section class="adm-rally"><h2>🏁 Valorun Rally · 1x1</h2>${resumo}${etapas}
    <h3>Corridas ao vivo recentes</h3>${corridas}
    <h3>Desafios por link recentes</h3>${desafios}
    <p class="muted">As voltas de quem joga sozinho ficam só no navegador de cada um. Os desafios por link somem daqui quando vencem (30 dias).</p></section>`;
}

export function mountAdminRallyPage(el: HTMLElement): () => void {
  let alive = true;
  el.innerHTML = adminRallyHtml(null);
  void getRallyAdmin().then((r) => {
    if (!alive) return;
    el.innerHTML = r.ok ? adminRallyHtml(r.data) : adminRallyHtml(null, r.status === 0 ? 'Sem conexão com o servidor agora.' : r.error);
  });
  return () => {
    alive = false;
  };
}
