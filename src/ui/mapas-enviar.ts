import { ENVIOS_PENDENTES_MAX, ENVIOS_POR_DIA } from '../game/envios';
import type { MapaInfo, Ponto } from '../game/mapas';
import { getAccount, onlineEnabled } from '../online/api';
import { enviarFotoDeMapa, getMeusEnvios, type MeuEnvio, type MeusEnvios } from '../online/envios';
import { abrirImagem, prepararFotoDeMapa, problemaDaImagem, problemaDoArquivo, TIPOS_DE_ARQUIVO } from './foto-mapa';
import { esc } from './html';
import { withAccount } from './live';
import { urlAsset } from './mapas';
import { minimapaHtml, montarMinimapa, type Minimapa } from './minimapa';

/**
 * #/mapas/enviar — o jogador manda um screenshot de um lugar de um mapa para entrar no jogo:
 * escolhe a imagem (o site corta para 16:9 e reduz para 1280×720), diz o mapa e marca no minimapa
 * onde estava quando tirou a foto. O dono do site analisa; a página lista os envios e a decisão de cada um.
 */

const ROTULO: Record<MeuEnvio['status'], string> = { pendente: 'Em análise', aprovada: 'Aprovada', recusada: 'Recusada' };
const dataCurta = (ms: number) => new Date(ms).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', timeZone: 'America/Sao_Paulo' });

/** As regras do que serve como foto (a lista que o jogador lê antes de mandar). */
export const regrasEnvioHtml = () => `<ul class="env-regras">
    <li><b>Screenshot seu, tirado no jogo</b>, de um lugar de um dos mapas. Uma partida personalizada sozinho é o jeito mais fácil.</li>
    <li><b>Sem nada na frente:</b> esconda o HUD e a arma (Configurações → Geral → "Ocultar interface do usuário" e "Ocultar o modelo em primeira pessoa"), sem agentes, habilidades, placar ou chat.</li>
    <li><b>16:9, em Full HD ou mais.</b> O site corta o meio da imagem e reduz para 1280×720.</li>
    <li><b>Um lugar que dê para reconhecer</b>, mas que ainda não esteja no jogo: um ângulo novo vale mais que mais uma foto do meio do site.</li>
    <li>Nada de nome de jogador, rosto, texto ou marca d'água na imagem.</li>
  </ul>`;

/** Um envio na lista "Minhas fotos". */
export function envioHtml(e: MeuEnvio): string {
  return `<li class="env-item env-${e.status}">
      ${e.status === 'recusada' ? '<span class="env-mini env-mini-vazia" aria-hidden="true">✕</span>' : `<img class="env-mini" src="${esc(e.photo)}" alt="" width="160" height="90" loading="lazy" decoding="async" />`}
      <div class="env-item-txt"><span class="env-linha"><b>${esc(e.mapName)}</b> <span class="env-selo">${ROTULO[e.status]}</span></span>
        <small>enviada em ${dataCurta(e.at)}${
          e.status === 'aprovada' ? ' · já é uma foto do jogo' : e.status === 'recusada' && e.reason ? ` · motivo: ${esc(e.reason)}` : e.status === 'pendente' ? ' · esperando a análise' : ''
        }</small></div>
    </li>`;
}

export function mountMapasEnviar(main: HTMLElement): () => void {
  let alive = true;
  let mm: Minimapa | null = null;
  let dados: MeusEnvios | null = null;
  /** A foto já preparada (1280×720) e o endereço da prévia. */
  let foto: Blob | null = null;
  let previa = '';
  let mapa = '';
  let ponto: Ponto | null = null;
  let enviando = false;
  let msg: { texto: string; ok: boolean } | null = null;

  const casca = (corpo: string) => `<section class="card env-page">
      <p class="eyebrow">Mapas · Comunidade</p>
      <h1>📸 Enviar uma foto</h1>
      ${corpo}
      <p class="rkp-voltar"><a class="btn" href="#/mapas">← Jogos de mapas</a></p>
    </section>`;
  const soltarPrevia = () => {
    if (previa) URL.revokeObjectURL(previa);
    previa = '';
  };

  if (!onlineEnabled()) {
    main.innerHTML = casca('<p class="muted">O envio de fotos precisa do servidor do Trivia VLR.</p>');
    return () => {};
  }

  const mapaDe = (id: string): MapaInfo | undefined => dados?.maps.find((m) => m.id === id);
  const podeEnviar = () => !!foto && !!mapaDe(mapa) && !!ponto && !enviando;

  function draw() {
    if (!alive || !dados) return;
    mm?.destroy();
    mm = null;
    if (!dados.open) {
      main.innerHTML = casca('<p class="muted">O envio de fotos ainda não está ligado neste servidor.</p>');
      return;
    }
    const cheio = dados.counts.pending >= dados.limits.pendingMax;
    const m = mapaDe(mapa);
    const lista = dados.submissions;
    main.innerHTML = casca(`
      <p class="lead">As fotos do jogo vêm da comunidade: cada foto aprovada vira um lugar novo para todo mundo adivinhar. Tem um canto de mapa que só você conhece? Mande a foto: ela entra no jogo com o seu apelido nos créditos.</p>
      ${regrasEnvioHtml()}
      ${
        cheio
          ? `<p class="rk-aviso rk-aviso-erro" role="status">Você já tem ${dados.limits.pendingMax} fotos esperando análise. Quando saírem as decisões, dá para mandar mais.</p>`
          : `<div class="env-form">
        <div class="env-passo">
          <h2>1. A foto</h2>
          <div class="env-foto">${previa ? `<img src="${esc(previa)}" alt="Prévia da foto como vai para o jogo" width="1280" height="720" />` : '<p class="muted">Nenhuma foto escolhida.</p>'}</div>
          <label class="btn${previa ? '' : ' primary'} env-arquivo">${previa ? 'Trocar a foto' : 'Escolher a foto'}
            <input type="file" accept="${TIPOS_DE_ARQUIVO.join(',')}" data-env-arquivo hidden /></label>
        </div>
        <div class="env-passo">
          <h2>2. O mapa e o lugar</h2>
          <label class="env-mapa">Mapa
            <select data-env-mapa><option value="">Escolha o mapa…</option>${dados.maps.map((x) => `<option value="${esc(x.id)}"${x.id === mapa ? ' selected' : ''}>${esc(x.nome)}</option>`).join('')}</select></label>
          ${
            m
              ? `<p class="fine">Clique no minimapa <b>onde você estava</b> quando tirou a foto (a posição da câmera).</p>${minimapaHtml(m, urlAsset(m.minimapa))}`
              : '<p class="muted env-sem-mapa">Escolha o mapa para marcar o lugar.</p>'
          }
        </div>
      </div>
      <div class="env-enviar">
        <button type="button" class="btn primary big" data-env-enviar${podeEnviar() ? '' : ' disabled'}>${enviando ? 'Enviando…' : 'Enviar para análise'}</button>
        <p class="feedback" role="status" data-env-msg>${msg ? `<span class="${msg.ok ? 'good' : 'bad'}">${esc(msg.texto)}</span>` : ''}</p>
        <p class="fine">Até ${ENVIOS_POR_DIA} fotos por dia e ${ENVIOS_PENDENTES_MAX} em análise ao mesmo tempo. Ao enviar, você confirma que a imagem é sua e autoriza o uso dela no jogo.</p>
      </div>`
      }
      <h2 class="env-minhas-tit">Minhas fotos${dados.counts.approved ? ` <small>${dados.counts.approved} no jogo</small>` : ''}</h2>
      ${lista.length ? `<ul class="env-lista">${lista.map(envioHtml).join('')}</ul>` : '<p class="muted">Você ainda não enviou nenhuma foto.</p>'}`);
    wire();
  }

  function atualizarBotao() {
    const b = main.querySelector<HTMLButtonElement>('[data-env-enviar]');
    if (b) b.disabled = !podeEnviar();
  }
  const avisar = (texto: string, ok = false) => {
    msg = { texto, ok };
    const el = main.querySelector<HTMLElement>('[data-env-msg]');
    if (el) el.innerHTML = `<span class="${ok ? 'good' : 'bad'}">${esc(texto)}</span>`;
  };

  async function escolher(arquivo: File) {
    const p1 = problemaDoArquivo(arquivo.type, arquivo.size);
    if (p1) return avisar(p1);
    let img: HTMLImageElement;
    try {
      img = await abrirImagem(arquivo);
    } catch {
      return avisar('Não deu para abrir essa imagem. Tente outra.');
    }
    if (!alive) return;
    const p2 = problemaDaImagem(img.naturalWidth, img.naturalHeight);
    if (p2) return avisar(p2);
    const pronta = await prepararFotoDeMapa(img);
    if (!alive) return;
    if (!pronta) return avisar('Não deu para preparar a foto neste navegador.');
    soltarPrevia();
    foto = pronta;
    previa = URL.createObjectURL(pronta);
    msg = null;
    draw();
  }

  async function enviar() {
    const m = mapaDe(mapa);
    if (!foto || !m || !ponto || enviando) return;
    enviando = true;
    draw();
    const r = await enviarFotoDeMapa(foto, m.id, ponto);
    if (!alive) return;
    enviando = false;
    if (!r.ok) {
      msg = { texto: r.status === 0 ? 'Sem conexão com o servidor agora.' : r.error.charAt(0).toUpperCase() + r.error.slice(1), ok: false };
      return draw();
    }
    soltarPrevia();
    foto = null;
    ponto = null;
    msg = { texto: 'Foto enviada! Ela aparece aqui embaixo com a decisão quando for analisada.', ok: true };
    if (dados && r.data.submission) {
      dados.submissions = [r.data.submission, ...dados.submissions];
      dados.counts.pending++;
    }
    draw();
  }

  function wire() {
    main.querySelector<HTMLInputElement>('[data-env-arquivo]')?.addEventListener('change', (e) => {
      const arquivo = (e.currentTarget as HTMLInputElement).files?.[0];
      if (arquivo) void escolher(arquivo);
    });
    main.querySelector<HTMLSelectElement>('[data-env-mapa]')?.addEventListener('change', (e) => {
      mapa = (e.currentTarget as HTMLSelectElement).value;
      // Outro mapa: o ponto marcado era do mapa anterior.
      ponto = null;
      draw();
    });
    const el = main.querySelector<HTMLElement>('[data-minimapa]');
    if (el) {
      mm = montarMinimapa(el, {
        onPalpite: (p) => {
          ponto = p;
          atualizarBotao();
        },
      });
      if (ponto) mm.setPalpite(ponto);
    }
    main.querySelector('[data-env-enviar]')?.addEventListener('click', () => void enviar());
  }

  async function load() {
    main.innerHTML = casca('<p class="muted">Carregando…</p>');
    const r = await getMeusEnvios();
    if (!alive) return;
    if (!r.ok) {
      main.innerHTML = casca(`<p class="muted">${esc(r.status === 0 ? 'Sem conexão com o servidor agora.' : r.error)}</p><button class="btn" data-env-retry>Tentar de novo</button>`);
      main.querySelector('[data-env-retry]')?.addEventListener('click', () => void load());
      return;
    }
    dados = r.data;
    draw();
  }

  if (getAccount()) void load();
  else {
    main.innerHTML = casca(`<p class="lead">As fotos do jogo vêm da comunidade: mande um screenshot de um canto de mapa e, se for aprovado, ele vira um lugar novo para todo mundo adivinhar, com o seu apelido nos créditos.</p>${regrasEnvioHtml()}<div data-env-conta></div>`);
    withAccount(main.querySelector<HTMLElement>('[data-env-conta]')!, '<p class="rk-title">Para enviar uma foto você precisa de um apelido.</p>', 'Criar apelido', () => void load());
  }

  return () => {
    alive = false;
    mm?.destroy();
    soltarPrevia();
  };
}
