import { contaDuelo, fmtMult } from '../game/duelo';
import { nomeExibido } from '../game/mapas';
import { formatPoints } from '../game/scoring';
import { getAccount, onlineEnabled } from '../online/api';
import {
  MAX_NOTA_DENUNCIA,
  avatarHtml,
  fotoGuardada,
  MOTIVOS_DENUNCIA,
  ROTULO_MOTIVO,
  fmtQuando,
  getAdminReport,
  getRankedMatch,
  getRankedMatchOf,
  hrefPerfil,
  reportMatch,
  type AdminReport,
  type MotivoDenuncia,
  type RankedMatch,
  type RankedMatchRound,
  type RankedOutcome,
} from '../online/ranked';
import { denunciaHtml, wireDenuncias } from './admin-denuncias';
import { meioPlacarHtml, painelPlacarHtml } from './duelo';
import { esc } from './html';
import { mapaDe, pistaHtml, urlAsset } from './mapas';
import { minimapaHtml, montarMinimapa, type Marca, type Minimapa } from './minimapa';

/**
 * Resultados de uma partida do competitivo (#/ranked/partida/<id>): rodada a rodada, a foto (ou o nome
 * do callout), o lugar certo e os dois palpites no minimapa, os pontos, o dano e a vida depois da rodada.
 * Com "/replay" no fim da rota (ou o botão), as rodadas passam sozinhas. Quem jogou pode denunciar o adversário.
 * Com `denuncia` (#/admin/denuncias/<id>, só o dono), mostra a partida de uma denúncia, vista por quem denunciou.
 * Com `de` (#/perfil/<apelido>/partida/<id>), é a partida de outro jogador, vista do lado dele: pública, sem conta e sem denúncia.
 */

/** Tempo de cada rodada no replay. */
export const REPLAY_MS = 3500;

const TITULO: Record<RankedOutcome, string> = { win: 'Vitória', loss: 'Derrota', draw: 'Empate' };

const distTexto = (r: Pick<RankedMatchRound, 'dist' | 'mapaErrado'>) =>
  r.mapaErrado ? `mapa errado (${esc(mapaDe(r.mapaErrado).nome)})` : r.dist === null ? 'sem palpite' : `a ${r.dist} px`;
const tempoTexto = (ms: number | null) => (ms === null ? '' : ` <small class="muted">em ${(ms / 1000).toFixed(1).replace('.', ',')} s</small>`);

/** O formulário de denúncia do adversário (fechado, aberto ou já enviado). */
export function denunciarHtml(o: { enviada: boolean; aberta: boolean; motivo: MotivoDenuncia | null; nota: string; erro: string; oponente: string }): string {
  if (o.enviada) return '<p class="rkp-den-ok muted" role="status">🚩 Denúncia enviada. O dono do site vai rever esta partida.</p>';
  if (!o.aberta) return `<p class="rkp-den-abrir"><button type="button" class="link-btn" data-rkp-den="abrir">🚩 Denunciar ${esc(o.oponente)}</button></p>`;
  return `<form class="rkp-den" data-rkp-den-form>
      <h2>Denunciar ${esc(o.oponente)}</h2>
      <p class="muted">A denúncia vai para o dono do site, que revê a partida inteira. Denunciar não muda o resultado.</p>
      <fieldset><legend class="sr-only">Motivo</legend>
        ${MOTIVOS_DENUNCIA.map((m) => `<label><input type="radio" name="motivo" value="${m}"${o.motivo === m ? ' checked' : ''} required /> ${esc(ROTULO_MOTIVO[m])}</label>`).join('')}
      </fieldset>
      <textarea name="nota" rows="2" maxlength="${MAX_NOTA_DENUNCIA}" placeholder="O que aconteceu? (opcional)" aria-label="O que aconteceu?">${esc(o.nota)}</textarea>
      <p class="rkp-den-fb" role="alert">${o.erro ? `<span class="bad">${esc(o.erro)}</span>` : ''}</p>
      <div class="rkp-den-acoes"><button type="submit" class="btn small primary">Enviar denúncia</button><button type="button" class="btn small" data-rkp-den="fechar">Cancelar</button></div>
    </form>`;
}

export function mountRankedPartida(main: HTMLElement, matchId: string, replay = false, denuncia?: number, de?: string): () => void {
  let alive = true;
  let partida: RankedMatch | null = null;
  let i = 0;
  let tocando = false;
  let timer: number | undefined;
  let mm: Minimapa | null = null;
  // Revisão do dono: a denúncia desta partida (os nomes na tela são os dos dois jogadores).
  let revisao: { report: AdminReport; dias: number[] } | null = null;
  const den = { enviada: false, aberta: false, motivo: null as MotivoDenuncia | null, nota: '', erro: '' };

  const casca = (corpo: string) => `<section class="card ranked rkp"><p class="eyebrow">Competitivo · ${denuncia ? 'Revisão de denúncia' : 'Partida'}</p>${corpo}
      <p class="rkp-voltar"><a class="btn" href="${denuncia ? '#/admin/denuncias' : de ? hrefPerfil(de) : '#/ranked'}">← ${denuncia ? 'Voltar às denúncias' : de ? `Perfil de ${esc(de)}` : 'Voltar ao competitivo'}</a></p></section>`;

  if (!onlineEnabled() || (!de && !getAccount())) {
    main.innerHTML = casca('<h1>Partida</h1><p class="muted">Entre na sua conta para rever as suas partidas.</p>');
    return () => {};
  }

  const parar = () => {
    tocando = false;
    window.clearTimeout(timer);
  };

  function agendar() {
    window.clearTimeout(timer);
    if (!tocando || !partida) return;
    timer = window.setTimeout(() => {
      if (!alive || !partida) return;
      if (i >= partida.rounds.length - 1) {
        parar();
        draw();
        return;
      }
      i++;
      draw();
      agendar();
    }, REPLAY_MS);
  }

  function draw() {
    const p = partida;
    if (!alive || !p) return;
    mm?.destroy();
    mm = null;
    // Partida de outra pessoa (revisão de denúncia ou perfil): o lado "me" leva o nome dela, não "Você".
    const outro = revisao ? revisao.report.reporter : de ? (p.player ?? de) : null;
    const eu = outro ?? getAccount()?.nickname ?? 'Você';
    const euTxt = outro ? esc(eu) : 'Você';
    const painel = revisao ? `<div data-rkp-revisao>${denunciaHtml(revisao.report, revisao.dias)}</div>` : '';
    const rodape = outro ? '' : `<div data-rkp-denuncia>${denunciarHtml({ ...den, oponente: p.opponent })}</div>`;
    const cabeca = `<div class="rkp-topo">
        <h1 class="rkp-tit rkp-${p.outcome}">${outro ? `${esc(eu)}: ${TITULO[p.outcome].toLowerCase()}` : TITULO[p.outcome]} <small>contra ${esc(p.opponent)}</small></h1>
        <span class="muted">${esc(fmtQuando(p.at))}${p.points ? ` · ${p.points > 0 ? '+' : '−'}${formatPoints(Math.abs(p.points))} pts na semana` : ''}</span>
      </div>`;
    if (!p.rounds.length) {
      main.innerHTML = casca(`${painel}${cabeca}<p class="muted">Nenhuma rodada foi jogada nesta partida.</p>${rodape}`);
      wireExtras();
      return;
    }
    const r = p.rounds[i];
    const mapa = mapaDe(r.mapa);
    const ultima = i === p.rounds.length - 1;
    const golpe =
      r.target === null
        ? 'Empate na rodada: ninguém perdeu vida.'
        : r.target === 'opp'
          ? `${euTxt} tirou <b>${formatPoints(r.damage)}</b> de vida de ${esc(p.opponent)}`
          : `${esc(p.opponent)} tirou <b>${formatPoints(r.damage)}</b> ${outro ? `da vida de ${esc(eu)}` : 'da sua vida'}`;
    const conta = r.target === null ? '' : ` <small>(${contaDuelo(r.damage, r.mult, r.pontos - r.opp.pontos)})</small>`;
    const selo = r.kind === 'nome' ? 'só o nome' : r.hidden ? 'mapa oculto' : r.zoom > 1 ? 'detalhe com zoom' : '';
    const pontos = p.rounds
      .map(
        (x, n) =>
          `<li><button type="button" class="rkp-dot${n === i ? ' rkp-dot-on' : ''} ${x.target === 'opp' ? 'rkp-dot-bom' : x.target === 'me' ? 'rkp-dot-ruim' : ''}" data-rkp-ir="${n}" aria-label="Rodada ${n + 1}"${n === i ? ' aria-current="step"' : ''}>${n + 1}</button></li>`,
      )
      .join('');
    main.innerHTML = casca(`${painel}${cabeca}
      <div class="mapas live-mapas duelo rkp-jogo">
        <div class="sb">
          ${painelPlacarHtml('me', { nome: `${esc(eu)}${outro ? '' : ' <small class="sb-sua">(você)</small>'}`, rotulo: eu, vida: r.life.me, max: p.startLife, golpe: r.target === 'me' ? r.damage : 0, retrato: avatarHtml(revisao ? null : de ? (p.playerAvatar ?? null) : (fotoGuardada() ?? null), eu, 'sb-foto') })}
          ${meioPlacarHtml(`Rodada ${i + 1}`, `<small>de ${p.rounds.length}</small>`)}
          ${painelPlacarHtml('opp', { nome: esc(p.opponent), rotulo: p.opponent, vida: r.life.opp, max: p.startLife, golpe: r.target === 'opp' ? r.damage : 0, retrato: avatarHtml(p.opponentAvatar ?? null, p.opponent, 'sb-foto') })}
        </div>
        <p class="sb-sub">
          <span class="sb-pe sb-pe-me"><span class="du-vida-st${r.target === 'opp' ? ' du-st-ok' : ''}">${formatPoints(r.pontos)} pts<span class="sb-so-pc"> na rodada</span></span></span>
          <span class="sb-mult${r.mult > 1 ? ' sb-mult-on' : ''}" title="Multiplicador do dano nesta rodada">${fmtMult(r.mult)}</span>
          <span class="sb-pe sb-pe-opp"><span class="du-vida-st${r.target === 'me' ? ' du-st-ok' : ''}">${formatPoints(r.opp.pontos)} pts<span class="sb-so-pc"> na rodada</span></span></span>
        </p>
        <div class="rkp-controles">
          <button type="button" class="btn small" data-rkp="antes"${i === 0 ? ' disabled' : ''} aria-label="Rodada anterior">←</button>
          <ol class="rkp-dots" aria-label="Rodadas">${pontos}</ol>
          <button type="button" class="btn small" data-rkp="depois"${ultima ? ' disabled' : ''} aria-label="Próxima rodada">→</button>
          <button type="button" class="btn small ${tocando ? '' : 'primary'}" data-rkp="replay">${tocando ? '⏸ Pausar' : ultima ? '↻ Replay do início' : '▶ Replay'}</button>
        </div>
        ${tocando ? `<span class="rkp-progresso" aria-hidden="true"><span style="animation-duration:${REPLAY_MS}ms"></span></span>` : ''}
        <div class="mp-jogo">
          <div class="mp-pista">${pistaHtml(r.foto ? { mapa: r.mapa, foto: r.foto, det: r.det } : { mapa: r.mapa, nome: r.nome, nomePt: r.nomePt })}</div>
          <div class="mp-lado"><p class="mp-mapa">Rodada <b>${i + 1}</b> de ${p.rounds.length} · Mapa: <b>${esc(mapa.nome)}</b>${selo ? ` <small class="rk-selo">${selo}</small>` : ''}</p>
            ${minimapaHtml(mapa, urlAsset(mapa.minimapa))}
            <div class="mp-acoes"><div class="mp-revela du-revela">
              <p class="mp-revela-nome">${esc(nomeExibido(r))} <span class="muted">· ${esc(mapa.nome)}</span></p>
              <p class="mp-revela-num"><span>${euTxt}: <b>${distTexto(r)}</b>${tempoTexto(r.timeMs)}</span><span class="mp-revela-pts">${formatPoints(r.pontos)} pts</span></p>
              <p class="mp-revela-num"><span>${esc(p.opponent)}: <b>${distTexto(r.opp)}</b>${tempoTexto(r.opp.timeMs)}</span><span class="mp-revela-pts">${formatPoints(r.opp.pontos)} pts</span></p>
              <p class="du-golpe-txt${r.target === 'me' ? ' bad' : ''}">${golpe}${conta}</p>
            </div></div>
          </div>
        </div>
      </div>${rodape}`);
    wireExtras();

    const el = main.querySelector<HTMLElement>('[data-minimapa]');
    if (el) {
      mm = montarMinimapa(el);
      const marcas: Marca[] = [];
      // Palpite em outro mapa (mapa escondido) não tem lugar neste minimapa.
      if (r.opp.palpite && !r.opp.mapaErrado) marcas.push({ p: { x: r.opp.palpite[0], y: r.opp.palpite[1] }, tipo: 'outro', rotulo: p.opponent });
      if (r.palpite && !r.mapaErrado) marcas.push({ p: { x: r.palpite[0], y: r.palpite[1] }, tipo: 'palpite', rotulo: outro ? eu : 'Você' });
      mm.revelar(r, marcas);
    }
    const ir = (n: number) => {
      parar();
      i = Math.max(0, Math.min(p.rounds.length - 1, n));
      draw();
    };
    main.querySelector('[data-rkp="antes"]')?.addEventListener('click', () => ir(i - 1));
    main.querySelector('[data-rkp="depois"]')?.addEventListener('click', () => ir(i + 1));
    main.querySelectorAll<HTMLButtonElement>('[data-rkp-ir]').forEach((b) => b.addEventListener('click', () => ir(Number(b.dataset.rkpIr))));
    main.querySelector('[data-rkp="replay"]')?.addEventListener('click', () => {
      if (tocando) parar();
      else {
        if (i >= p.rounds.length - 1) i = 0;
        tocando = true;
        agendar();
      }
      draw();
    });
  }

  /** A denúncia do jogador (formulário) e, na revisão do dono, os botões de julgar. */
  function wireExtras() {
    const caixa = main.querySelector<HTMLElement>('[data-rkp-denuncia]');
    if (!caixa || !partida) return;
    const redesenhar = () => {
      caixa.innerHTML = denunciarHtml({ ...den, oponente: partida!.opponent });
      wireExtras();
    };
    caixa.querySelector('[data-rkp-den="abrir"]')?.addEventListener('click', () => {
      parar();
      den.aberta = true;
      draw();
      main.querySelector<HTMLElement>('[data-rkp-den-form] input')?.focus();
    });
    caixa.querySelector('[data-rkp-den="fechar"]')?.addEventListener('click', () => {
      den.aberta = false;
      den.erro = '';
      redesenhar();
    });
    const form = caixa.querySelector<HTMLFormElement>('[data-rkp-den-form]');
    if (!form) return;
    // Guarda o que foi escolhido: trocar de rodada redesenha a tela.
    form.addEventListener('input', () => {
      const f = new FormData(form);
      den.motivo = (f.get('motivo') as MotivoDenuncia | null) ?? null;
      den.nota = String(f.get('nota') ?? '');
    });
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!den.motivo) return;
      if (den.motivo === 'outro' && !den.nota.trim()) {
        den.erro = 'Conte em poucas palavras o que aconteceu.';
        return redesenhar();
      }
      form.querySelectorAll<HTMLButtonElement>('button').forEach((b) => (b.disabled = true));
      const r = await reportMatch(matchId, den.motivo, den.nota);
      if (!alive) return;
      // 409: já tinha denunciado (em outra aba, por exemplo).
      if (r.ok || r.status === 409) den.enviada = true;
      else den.erro = r.status === 0 ? 'Sem conexão com o servidor agora.' : r.error.charAt(0).toUpperCase() + r.error.slice(1) + '.';
      redesenhar();
    });
  }
  const desligarRevisao = denuncia
    ? wireDenuncias(main, (rep) => {
        if (revisao) revisao = { ...revisao, report: rep };
        draw();
      })
    : () => {};

  const teclas = (e: KeyboardEvent) => {
    if (!partida || e.altKey || e.ctrlKey || e.metaKey || (e.target as HTMLElement | null)?.closest?.('[data-minimapa], input, textarea, select')) return;
    if (e.key === 'ArrowLeft') main.querySelector<HTMLButtonElement>('[data-rkp="antes"]')?.click();
    else if (e.key === 'ArrowRight') main.querySelector<HTMLButtonElement>('[data-rkp="depois"]')?.click();
  };
  document.addEventListener('keydown', teclas);

  async function load() {
    main.innerHTML = casca('<h1>Partida</h1><p class="muted">Carregando a partida…</p>');
    let r: Awaited<ReturnType<typeof getRankedMatch>>;
    if (denuncia) {
      const a = await getAdminReport(denuncia);
      if (!alive) return;
      if (a.ok && a.data.match) {
        revisao = { report: a.data.report, dias: [1, 7, 30] };
        r = { ...a, data: a.data.match };
      } else r = a.ok ? { ok: false, status: 404, error: 'a partida desta denúncia não foi encontrada' } : a;
    } else r = de ? await getRankedMatchOf(de, matchId) : await getRankedMatch(matchId);
    if (!alive) return;
    if (!r.ok) {
      main.innerHTML = casca(`<h1>Partida</h1><p class="muted">${esc(r.status === 0 ? 'Sem conexão com o servidor agora.' : r.status === 404 ? (de ? 'Essa partida não foi encontrada.' : 'Essa partida não foi encontrada entre as suas.') : r.error)}</p>
        ${r.status === 404 ? '' : '<button class="btn primary" data-rkp-retry>Tentar de novo</button>'}`);
      main.querySelector('[data-rkp-retry]')?.addEventListener('click', () => void load());
      return;
    }
    partida = r.data;
    den.enviada = !!partida.reported;
    if (replay && partida.rounds.length > 1) {
      tocando = true;
      agendar();
    }
    draw();
  }

  void load();
  return () => {
    alive = false;
    parar();
    mm?.destroy();
    desligarRevisao();
    document.removeEventListener('keydown', teclas);
  };
}
