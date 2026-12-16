import { REGRAS_DUELO, nomeExibido, type PalpiteRede, type Ponto } from '../game/mapas';
import { ROYALE_CORTE, ROYALE_MAX_JOGADORES, ROYALE_MIN_JOGADORES, ROYALE_RODADA_MS, type FechoRoyale, type JogadorRoyale, type RoyaleMsg, type RoyaleView } from '../game/royale';
import { getAccount, onlineEnabled } from '../online/api';
import type { ConnStatus, RoomSocket } from '../online/live';
import { avatarHtml } from '../online/ranked';
import { conectarRoyale, criarRoyale, infoRoyale } from '../online/royale';
import { copyLinkRow, esc, wireCopyLink } from './html';
import { MAPAS, mapaDe, pistaHtml, pistaInteira, urlAsset } from './mapas';
import { minimapaHtml, montarMinimapa, rascunhoAdiado, type Marca, type Minimapa } from './minimapa';
import { tocar } from './som';
import { streamModesHtml } from './stream-modes';

/**
 * Battle royale de Mapas (#/royale, #/royale/<código> e #/royale/<código>/tela): uma sala com muita
 * gente, a mesma foto para todos e os piores palpites de cada rodada caem. As regras e o que o
 * servidor manda ficam em src/game/royale.ts; a sala roda no servidor (server/src/royale).
 *
 * - #/royale: explica e cria a sala (o modo streamer).
 * - #/royale/<código>/tela: a tela do dono, para mostrar na live (lobby com todo mundo, a foto grande,
 *   quantos já palpitaram, o mapa com os palpites e quem caiu). Ele começa, encerra e tira gente.
 * - #/royale/<código>: quem entra pelo link joga do celular ou do computador.
 */

export const hrefRoyale = (code: string, tela = false) => `#/royale/${code}${tela ? '/tela' : ''}`;
const linkDe = (code: string) => `${typeof location === 'undefined' ? '' : location.href.split('#')[0]}${hrefRoyale(code)}`;
const pct = (n: number) => `${Math.round(n * 1e4) / 1e2}%`;
const seg = (ms: number) => Math.max(0, Math.ceil(ms / 1000));
const fmtDist = (d: number | null, mapaErrado?: string) => (mapaErrado ? `mapa errado (${esc(mapaDe(mapaErrado).nome)})` : d === null ? 'sem palpite' : `${d} px`);
const toPonto = (p: PalpiteRede): Ponto | null => (p ? { x: p[0], y: p[1] } : null);

/** Texto de quem caiu: os primeiros nomes e "e mais N". */
export function caiuTexto(caiu: string[], max = 12): string {
  if (!caiu.length) return '';
  const nomes = caiu.slice(0, max).map((n) => `<b>${esc(n)}</b>`).join(', ');
  return caiu.length > max ? `${nomes} e mais ${caiu.length - max}` : nomes;
}

/** Os melhores palpites da rodada. */
export function topHtml(f: FechoRoyale): string {
  if (f.anulada) return '<p class="muted">Ninguém palpitou: a rodada não valeu e ninguém caiu.</p>';
  return `<ol class="ry-top">${f.top
    .map((t, i) => `<li>${avatarHtml(t.avatar, t.nick, 'ry-foto')}<span class="ry-top-nick">${i === 0 ? '🎯 ' : ''}${esc(t.nick)}</span><span class="ry-top-pts">${t.pontos} pts · ${fmtDist(t.dist, t.mapaErrado)}</span></li>`)
    .join('')}</ol>`;
}

export function podioHtml(v: Pick<RoyaleView, 'podio'>): string {
  const [p1, p2, p3] = [1, 2, 3].map((pos) => v.podio.find((x) => x.pos === pos));
  const degrau = (j: (JogadorRoyale & { pos: number }) | undefined, medalha: string, cls: string) =>
    j ? `<div class="ry-degrau ${cls}">${avatarHtml(j.avatar, j.nick, 'ry-podio-foto')}<b>${medalha} ${esc(j.nick)}</b></div>` : `<div class="ry-degrau ${cls} ry-vago"></div>`;
  return `<div class="ry-podio">${degrau(p2, '🥈', 'ry-p2')}${degrau(p1, '👑', 'ry-p1')}${degrau(p3, '🥉', 'ry-p3')}</div>`;
}

/** Explica as regras (a página de criar e o lobby). */
const regrasHtml = () => `<ul class="ry-regras">
  <li>Todo mundo vê <b>a mesma foto ao mesmo tempo</b> e marca no minimapa onde ela fica (como no Duelo de Mapas).</li>
  <li>${seg(ROYALE_RODADA_MS)} s por rodada. Não precisa confirmar: se o tempo acabar, vale o ponto marcado.</li>
  <li>A cada rodada caem os <b>${Math.round(ROYALE_CORTE * 100)}% piores palpites</b> (e quem não palpitou). Sobra um: o campeão.</li>
  <li>As fotos ficam mais difíceis: detalhes ampliados e, mais para o fim, o mapa escondido.</li>
</ul>`;

// ------------------------------------------------------------------ #/royale: criar a sala

export function mountRoyaleNovo(main: HTMLElement): () => void {
  const acc = getAccount();
  main.innerHTML = `<section class="card prose ry-novo">${streamModesHtml('royale')}
    <p class="eyebrow">Modo streamer</p>
    <h1>👑 Battle royale de Mapas</h1>
    <p>Uma sala com a galera da live (até ${ROYALE_MAX_JOGADORES} pessoas), a mesma foto para todos e, a cada rodada, os piores palpites caem.</p>
    ${regrasHtml()}
    <ol class="ry-passos">
      <li>Crie a sala e mostre a <b>tela da sala</b> na live (captura de janela no OBS).</li>
      <li>Mande o link no chat: quem tem conta no site entra (criar conta leva 10 segundos, só o apelido).</li>
      <li>Com todo mundo dentro, clique em <b>Começar</b>. Quer jogar também? Abra o link da sala em outra aba.</li>
    </ol>
    ${
      !onlineEnabled()
        ? '<p class="muted">O modo online está desligado nesta versão do site.</p>'
        : acc
          ? '<button type="button" class="btn primary big" data-ry-criar>Criar sala</button>'
          : '<p>Para criar a sala, <a href="#/conta">entre na sua conta ou crie uma</a> (só o apelido).</p>'
    }
    <p class="feedback" role="status" data-ry-fb></p>
  </section>`;
  const btn = main.querySelector<HTMLButtonElement>('[data-ry-criar]');
  btn?.addEventListener('click', async () => {
    btn.disabled = true;
    btn.textContent = 'Criando…';
    const r = await criarRoyale();
    if (r.ok) return void (location.hash = hrefRoyale(r.data.code, true));
    btn.disabled = false;
    btn.textContent = 'Criar sala';
    main.querySelector<HTMLElement>('[data-ry-fb]')!.innerHTML = `<span class="bad">${esc(r.error)}</span>`;
  });
  return () => undefined;
}

// ------------------------------------------------------------------ a sala (jogador ou tela)

export function mountRoyale(main: HTMLElement, code: string, tela: boolean): () => void {
  let vivo = true;
  let sock: RoomSocket<RoyaleMsg> | null = null;
  let v: RoyaleView | null = null;
  let offset = 0;
  let status: ConnStatus = 'conectando';
  let fim = '';
  // Rodada em jogo: o ponto marcado e o mapa escolhido (mapa escondido) sobrevivem aos redesenhos.
  let rodadaLocal = -1;
  let palpite: Ponto | null = null;
  let mapaEscolhido = '';
  let enviando = false;
  let mm: Minimapa | null = null;
  let somRodada = -1;
  let somFecho = -1;
  let ultimaConta = -1;
  const agora = () => Date.now() + offset;

  main.innerHTML = `<section class="card ry${tela ? ' ry-tela' : ''}" data-ry><p class="muted">Conectando à sala…</p></section>`;
  const root = main.querySelector<HTMLElement>('[data-ry]')!;

  if (!onlineEnabled()) {
    root.innerHTML = '<p class="muted">O modo online está desligado nesta versão do site.</p>';
    return () => undefined;
  }
  if (!getAccount()) {
    void infoRoyale(code).then((r) => {
      if (!vivo) return;
      root.innerHTML = r.ok
        ? `<p class="eyebrow">Battle royale de Mapas</p><h1>👑 Sala de ${esc(r.data.dono)}</h1>
           <p>${r.data.fase === 'lobby' ? `${r.data.jogadores} pessoa${r.data.jogadores === 1 ? '' : 's'} esperando a partida começar.` : 'A partida está rolando: entre para assistir e jogar a próxima.'}</p>
           ${regrasHtml()}
           <p>Para jogar, <a class="btn primary" href="#/conta">crie uma conta (só o apelido) ou entre</a> e volte para este link.</p>`
        : `<h1>Sala não encontrada</h1><p class="muted">${esc(r.error)}</p><p><a href="#/royale">Criar uma sala</a></p>`;
    });
    return () => {
      vivo = false;
    };
  }

  // ---------------------------------------------------------------- desenho

  const statusHtml = () =>
    status === 'online' ? '' : `<span class="ry-conn">${status === 'encerrada' ? esc(fim || 'Conexão encerrada.') : status === 'reconectando' ? 'Reconectando…' : 'Conectando…'}</span>`;

  function topoHtml(x: RoyaleView): string {
    const contagem =
      x.fase === 'lobby'
        ? `<b data-ry-n>${x.jogadores}</b> na sala`
        : `<b>${x.vivos}</b> ${x.vivos === 1 ? 'vivo' : 'vivos'} de ${x.jogadores}${x.fase !== 'fim' ? ` · rodada ${x.round + 1}` : ''}`;
    return `<header class="ry-topo"><span class="ry-marca">👑 Battle royale</span><span class="ry-cod">sala <b>${esc(x.code)}</b> · de ${esc(x.dono)}</span><span class="ry-cont">${contagem}</span>${statusHtml()}</header>`;
  }

  /** A foto da rodada aberta, com a barra do tempo. */
  function fotoHtml(x: RoyaleView): string {
    const a = x.atual!;
    return `${pistaHtml(a, { ...REGRAS_DUELO, nome: 'Detalhe', zoom: a.zoom }, x.sal)}
      <div class="mp-tempo"><span class="mp-tempo-barra"><span data-ry-bar></span></span></div>
      <p class="ry-relogio"><b data-ry-rel></b>${a.oculto ? ' · <span class="ry-oculto">mapa escondido: escolha o mapa (errado vale 0)</span>' : ''}</p>`;
  }

  /** A foto inteira da rodada que fechou, com o detalhe marcado. */
  const fotoFechadaHtml = (f: FechoRoyale) =>
    pistaHtml(f.certo.foto ? { mapa: f.certo.mapa, foto: f.certo.foto, det: f.certo.det, certo: [f.certo.x, f.certo.y] } : { mapa: f.certo.mapa, nome: f.certo.nome, nomePt: f.certo.nomePt });

  function lobbyHtml(x: RoyaleView): string {
    if (tela) {
      const todos = x.tela?.todos ?? [];
      return `<div class="ry-lobby-tela">
          <div class="ry-convite"><p class="ry-convite-tit">Entre na sala:</p><p class="ry-convite-link">${esc(linkDe(x.code).replace(/^https?:\/\//, ''))}</p>${copyLinkRow(linkDe(x.code), 'Link da sala')}</div>
          <div class="ry-acoes">
            <button type="button" class="btn primary big" data-ry-comecar${x.jogadores < ROYALE_MIN_JOGADORES ? ' disabled' : ''}>Começar (${x.jogadores})</button>
            <a class="btn small ghost" href="${hrefRoyale(x.code)}" target="_blank" rel="noopener">Jogar também (outra aba)</a>
          </div>
          ${x.jogadores < ROYALE_MIN_JOGADORES ? `<p class="muted">Precisa de pelo menos ${ROYALE_MIN_JOGADORES} pessoas para começar.</p>` : ''}
          <ul class="ry-gente" aria-label="Quem está na sala">${todos
            .map((j) => `<li>${avatarHtml(j.avatar, j.nick, 'ry-foto')}<span>${esc(j.nick)}</span><button type="button" class="ry-tirar" data-ry-tirar="${esc(j.nick)}" title="Tirar ${esc(j.nick)} da sala" aria-label="Tirar ${esc(j.nick)} da sala">×</button></li>`)
            .join('')}</ul>
          ${todos.length ? '' : '<p class="muted ry-vazio">Ninguém entrou ainda. Mande o link no chat!</p>'}
        </div>`;
    }
    return `<div class="ry-lobby">
        <h1>Você está na sala ✓</h1>
        <p>Esperando <b>${esc(x.dono)}</b> começar. <b data-ry-n2>${x.jogadores}</b> na sala.</p>
        <ul class="ry-gente ry-gente-mini">${x.recentes.map((j) => `<li>${avatarHtml(j.avatar, j.nick, 'ry-foto')}<span>${esc(j.nick)}</span></li>`).join('')}</ul>
        ${regrasHtml()}
        <button type="button" class="btn small ghost" data-ry-sair>Sair da sala</button>
      </div>`;
  }

  function largadaHtml(): string {
    return `<div class="ry-largada"><p>A partida vai começar</p><b class="ry-largada-n" data-ry-largada></b><p class="muted">Fique de olho na foto!</p></div>`;
  }

  function rodadaHtml(x: RoyaleView): string {
    const a = x.atual!;
    const eu = x.eu;
    if (tela || !eu?.vivo) {
      const aviso = tela
        ? `<p class="ry-palpitaram"><b data-ry-palp>${x.tela?.palpitaram ?? 0}</b> de ${x.vivos} já palpitaram</p>`
        : eu?.jogando
          ? `<p class="ry-fora">💀 Você caiu na rodada ${(eu.caiuNa ?? 0) + 1}${eu.posicao ? ` (${eu.posicao}º lugar)` : ''}. Agora é assistir!</p>`
          : '<p class="ry-fora">👀 Você chegou com a partida rolando: assista e jogue a próxima.</p>';
      return `<div class="ry-jogo ry-so-foto"><div class="mp-pista">${fotoHtml(x)}</div>${aviso}</div>`;
    }
    const idMapa = a.oculto ? mapaEscolhido : a.mapa;
    const mapa = idMapa ? mapaDe(idMapa) : null;
    const lado = eu.palpitei
      ? `<p class="mp-mapa">${mapa ? `Mapa: <b>${esc(mapa.nome)}</b>` : 'Mapa escondido'}</p>${mapa ? minimapaHtml(mapa, urlAsset(mapa.minimapa)) : ''}
         <div class="mp-acoes"><button class="btn big mp-confirmar" disabled>Palpite enviado ✓</button></div>`
      : !mapa
        ? `<p class="mp-mapa">Mapa: <b>???</b></p>
           <div class="mp-escolha-mapa" role="group" aria-label="Qual é o mapa?">
             <p class="mp-escolha-tit">Mapa escondido: qual é o mapa? <small>(mapa errado vale 0)</small></p>
             <div class="mp-mapas-grade">${MAPAS.map((m) => `<button type="button" class="btn mp-mapa-btn" data-ry-mapa="${esc(m.id)}">${esc(m.nome)}</button>`).join('')}</div>
           </div>`
        : `<p class="mp-mapa">${a.oculto ? 'Seu palpite: ' : 'Mapa: '}<b>${esc(mapa.nome)}</b>${a.oculto ? ' <button type="button" class="btn small ghost mp-trocar" data-ry-trocar>Trocar mapa</button>' : ''}</p>
           ${minimapaHtml(mapa, urlAsset(mapa.minimapa))}
           <div class="mp-acoes"><button class="btn primary big mp-confirmar" data-ry-pin disabled>Clique no minimapa</button></div>
           <p class="fine">Não precisa confirmar: se o tempo acabar, vale o ponto marcado.</p>`;
    return `<div class="mp-jogo ry-jogo"><div class="mp-pista">${fotoHtml(x)}</div><div class="mp-lado">${lado}<p class="feedback" role="status" aria-live="polite" data-ry-fb></p></div></div>`;
  }

  function meuFechoHtml(x: RoyaleView): string {
    const m = x.eu?.fecho;
    if (!m || tela) return '';
    const total = x.fecho && !x.fecho.anulada ? ` · ${m.pos}º de ${x.vivos + x.fecho.caiu.length}` : '';
    return m.caiu
      ? `<div class="ry-meu ry-meu-caiu"><b>💀 Você caiu!</b> ${m.pontos} pts · ${fmtDist(m.dist, m.mapaErrado)}${total}${x.eu?.posicao ? ` · terminou em <b>${x.eu.posicao}º</b>` : ''}</div>`
      : `<div class="ry-meu ry-meu-passou"><b>✅ Você passou!</b> ${m.pontos} pts · ${fmtDist(m.dist, m.mapaErrado)}${total}</div>`;
  }

  function revelaHtml(x: RoyaleView): string {
    const f = x.fecho!;
    const mapa = mapaDe(f.certo.mapa);
    const lugar = f.certo.foto ? '' : ` · <b>${esc(nomeExibido(f.certo))}</b>`;
    const caiu = f.caiu.length
      ? `<p class="ry-caiu">💀 ${f.caiu.length === 1 ? 'Caiu' : `Caíram ${f.caiu.length}`}: ${caiuTexto(f.caiu, tela ? 24 : 10)}</p>`
      : '';
    const proxima = x.fase !== 'revela' ? '' : x.final ? '<p class="live-pulse ry-final">👑 Resultado final em <b data-ry-next></b>…</p>' : '<p class="live-pulse">Próxima rodada em <b data-ry-next></b>…</p>';
    return `<div class="mp-jogo ry-jogo ry-revela"><div class="mp-pista">${fotoFechadaHtml(f)}</div>
        <div class="mp-lado"><p class="mp-mapa">Mapa: <b>${esc(mapa.nome)}</b>${lugar}</p>${minimapaHtml(mapa, urlAsset(mapa.minimapa))}
          ${meuFechoHtml(x)}${topHtml(f)}${caiu}${proxima}</div></div>`;
  }

  function fimHtml(x: RoyaleView): string {
    const campeao = x.podio.find((p) => p.pos === 1);
    const eu = x.eu;
    const minha =
      !tela && eu?.jogando && eu.posicao
        ? eu.posicao === 1
          ? '<p class="ry-meu ry-meu-passou"><b>👑 Você venceu o battle royale!</b></p>'
          : `<p class="ry-meu">Você terminou em <b>${eu.posicao}º</b> de ${x.jogadores}.</p>`
        : '';
    const acoes = tela
      ? `<div class="ry-acoes"><button type="button" class="btn primary big" data-ry-comecar>Nova partida</button><button type="button" class="btn ghost" data-ry-lobby>Abrir para mais gente entrar</button></div>`
      : `<p class="muted">Fique na sala: se ${esc(x.dono)} começar outra, você já está dentro.</p>`;
    return `<div class="ry-fim"><p class="eyebrow">Fim do battle royale</p><h1>${campeao ? `👑 ${esc(campeao.nick)} venceu!` : 'Acabou!'}</h1>
        ${podioHtml(x)}${minha}${acoes}
        ${x.fecho ? `<details class="ry-ultima"><summary>Última rodada</summary>${topHtml(x.fecho)}</details>` : ''}</div>`;
  }

  function draw() {
    if (!vivo) return;
    mm?.destroy();
    mm = null;
    if (!v) {
      root.innerHTML = status === 'encerrada' ? `<h1>Battle royale</h1><p class="muted">${esc(fim)}</p><p><a href="#/royale">Voltar</a></p>` : `<p class="muted">Conectando à sala…</p>`;
      return;
    }
    const x = v;
    if (x.round !== rodadaLocal || x.fase !== 'rodada') {
      if (x.round !== rodadaLocal) {
        palpite = null;
        mapaEscolhido = '';
      }
      rodadaLocal = x.round;
      enviando = false;
    }
    const corpo = x.fase === 'lobby' ? lobbyHtml(x) : x.fase === 'largada' ? largadaHtml() : x.fase === 'rodada' ? rodadaHtml(x) : x.fase === 'revela' ? revelaHtml(x) : fimHtml(x);
    const encerrar = tela && (x.fase === 'largada' || x.fase === 'rodada' || x.fase === 'revela') ? '<button type="button" class="btn small ghost ry-encerrar" data-ry-encerrar>Encerrar partida</button>' : '';
    root.innerHTML = `${tela && x.fase === 'lobby' ? streamModesHtml('royale') : ''}${topoHtml(x)}${corpo}${encerrar}<p class="feedback" role="status" data-ry-erro></p>`;
    wire(x);
    sons(x);
    tick();
  }

  function sons(x: RoyaleView) {
    if (x.fase === 'rodada' && somRodada !== x.round) {
      somRodada = x.round;
      tocar('go');
    }
    if ((x.fase === 'revela' || x.fase === 'fim') && x.fecho && somFecho !== x.fecho.round) {
      somFecho = x.fecho.round;
      const m = x.eu?.fecho;
      if (x.fase === 'fim' && (tela || x.eu?.posicao === 1)) tocar('vitoria');
      else if (m) tocar(m.caiu ? 'derrota' : 'palpite');
    }
  }

  function wire(x: RoyaleView) {
    wireCopyLink(root);
    const erro = (t: string) => {
      const el = root.querySelector<HTMLElement>('[data-ry-erro]');
      if (el) el.innerHTML = `<span class="bad">${esc(t)}</span>`;
    };
    const mandar = (m: Record<string, unknown>) => {
      if (sock?.send(m) === null) erro('Sem conexão agora: tentando de novo…');
    };
    root.querySelectorAll<HTMLButtonElement>('[data-ry-comecar]').forEach((b) =>
      b.addEventListener('click', () => {
        b.disabled = true;
        mandar({ t: 'comecar' });
      }),
    );
    root.querySelector('[data-ry-lobby]')?.addEventListener('click', () => mandar({ t: 'lobby' }));
    root.querySelector('[data-ry-encerrar]')?.addEventListener('click', () => {
      if (confirm('Encerrar a partida agora? Quem está vivo fica com as primeiras posições, pelos pontos.')) mandar({ t: 'encerrar' });
    });
    root.querySelectorAll<HTMLButtonElement>('[data-ry-tirar]').forEach((b) =>
      b.addEventListener('click', () => {
        const nick = b.dataset.ryTirar!;
        if (confirm(`Tirar ${nick} da sala? A pessoa não consegue voltar.`)) mandar({ t: 'remover', nick });
      }),
    );
    root.querySelector('[data-ry-sair]')?.addEventListener('click', () => {
      mandar({ t: 'sair' });
      sock?.close();
      location.hash = '#/royale';
    });
    const el = root.querySelector<HTMLElement>('[data-minimapa]');
    if ((x.fase === 'revela' || x.fase === 'fim') && x.fecho) {
      pistaInteira(root, x.fecho.certo.det);
      if (!el) return;
      mm = montarMinimapa(el);
      const f = x.fecho;
      const marcas: Marca[] = [];
      const meu = x.eu?.fecho && !x.eu.fecho.mapaErrado ? toPonto(x.eu.fecho.palpite) : null;
      if (meu) marcas.push({ p: meu, tipo: 'palpite', rotulo: 'Você' });
      mm.revelar({ x: f.certo.x, y: f.certo.y }, marcas);
      // Tela da live: um pontinho por palpite (vermelho = caiu).
      const pontos = x.tela?.pontos ?? [];
      if (pontos.length)
        el.querySelector('[data-marcas]')?.insertAdjacentHTML(
          'afterbegin',
          pontos.map((p) => `<i class="ry-ponto${p.caiu ? ' ry-ponto-caiu' : ''}" style="left:${pct(p.x)};top:${pct(p.y)}" aria-hidden="true"></i>`).join(''),
        );
      return;
    }
    if (x.fase !== 'rodada' || !x.atual || tela || !x.eu?.vivo) return;
    const a = x.atual;
    root.querySelectorAll<HTMLButtonElement>('[data-ry-mapa]').forEach((b) =>
      b.addEventListener('click', () => {
        mapaEscolhido = b.dataset.ryMapa!;
        palpite = null;
        draw();
      }),
    );
    root.querySelector('[data-ry-trocar]')?.addEventListener('click', () => {
      mapaEscolhido = '';
      palpite = null;
      draw();
    });
    if (!el) return;
    const btn = root.querySelector<HTMLButtonElement>('[data-ry-pin]');
    const ponto = () => (a.oculto ? [palpite!.x, palpite!.y, mapaEscolhido] : [palpite!.x, palpite!.y]);
    const enviar = () => {
      if (!palpite || enviando || x.eu?.palpitei) return;
      enviando = true;
      tocar('palpite');
      if (btn) {
        btn.disabled = true;
        btn.textContent = 'Enviando…';
      }
      if (sock?.send({ t: 'pin', round: x.round, p: ponto() }) === null) {
        enviando = false;
        if (btn) {
          btn.disabled = false;
          btn.textContent = 'Confirmar palpite';
        }
        erro('Sem conexão agora: tentando de novo…');
      }
    };
    const rascunho = rascunhoAdiado(() => {
      if (!palpite || enviando || x.eu?.palpitei || (a.oculto && !mapaEscolhido)) return;
      sock?.send({ t: 'pin', round: x.round, rascunho: true, p: ponto() });
    });
    mm = montarMinimapa(el, {
      onPalpite: x.eu.palpitei
        ? undefined
        : (p) => {
            palpite = p;
            rascunho();
            if (btn && !enviando) {
              btn.disabled = false;
              btn.textContent = 'Confirmar palpite';
            }
          },
      onConfirmar: enviar,
    });
    btn?.addEventListener('click', enviar);
    if (palpite) {
      mm.setPalpite(palpite);
      if (btn && !enviando && !x.eu.palpitei) {
        btn.disabled = false;
        btn.textContent = 'Confirmar palpite';
      }
    }
    if (x.eu.palpitei) mm.travar(true);
  }

  /** Relógios (não redesenha a tela). */
  function tick() {
    if (!v || !vivo) return;
    const now = agora();
    const larg = root.querySelector<HTMLElement>('[data-ry-largada]');
    if (larg && v.fase === 'largada') {
      const n = seg(v.roundStart - now);
      larg.textContent = String(Math.max(1, n));
      if (n !== ultimaConta && n >= 1 && n <= 3) {
        ultimaConta = n;
        tocar('conta');
      }
    }
    const bar = root.querySelector<HTMLElement>('[data-ry-bar]');
    const rel = root.querySelector<HTMLElement>('[data-ry-rel]');
    if (v.fase === 'rodada') {
      const left = Math.max(0, v.roundEnd - now);
      if (bar) bar.style.width = `${Math.min(100, (left / ROYALE_RODADA_MS) * 100)}%`;
      if (rel) rel.textContent = `${seg(left)} s`;
      // Passou da hora e o servidor não mandou a revelação (conexão parada): pede o estado.
      if (left === 0 && now - v.roundEnd > 4000) sync();
    }
    const next = root.querySelector<HTMLElement>('[data-ry-next]');
    if (next && v.revealUntil !== null) {
      next.textContent = `${seg(v.revealUntil - now)} s`;
      if (now - v.revealUntil > 4000) sync();
    }
  }
  let ultimoSync = 0;
  const sync = () => {
    if (Date.now() - ultimoSync < 3000) return;
    ultimoSync = Date.now();
    sock?.send({ t: 'sync' });
  };
  const relogio = window.setInterval(tick, 200);

  // ---------------------------------------------------------------- conexão

  void conectarRoyale(code, tela, {
    onMessage(m) {
      if (!vivo) return;
      if (m.t === 'estado') {
        offset = m.serverNow - Date.now();
        v = m.v;
        draw();
      } else if (m.t === 'entrou' && v?.fase === 'lobby') {
        v.jogadores = m.n;
        v.recentes = [m.j, ...v.recentes.filter((j) => j.nick !== m.j.nick)].slice(0, 12);
        if (v.tela && !v.tela.todos.some((j) => j.nick === m.j.nick)) v.tela.todos.push({ ...m.j, vivo: true });
        if (tela) draw();
        else {
          const n = root.querySelector<HTMLElement>('[data-ry-n2]');
          const n1 = root.querySelector<HTMLElement>('[data-ry-n]');
          if (n) n.textContent = String(m.n);
          if (n1) n1.textContent = String(m.n);
        }
      } else if (m.t === 'palpitaram') {
        if (v?.tela) v.tela.palpitaram = m.n;
        const el = root.querySelector<HTMLElement>('[data-ry-palp]');
        if (el) el.textContent = String(m.n);
      } else if (m.t === 'erro') {
        enviando = false;
        const el = root.querySelector<HTMLElement>('[data-ry-erro]') ?? root.querySelector<HTMLElement>('[data-ry-fb]');
        if (el) el.innerHTML = `<span class="bad">${esc(m.error.charAt(0).toUpperCase() + m.error.slice(1))}.</span>`;
        if (v?.fase === 'lobby' && tela) draw();
      }
    },
    onStatus(s, detail) {
      if (!vivo) return;
      const antes = status;
      status = s;
      if (s === 'encerrada') fim = detail ?? 'A sala acabou.';
      if (antes !== s && (s === 'encerrada' || antes === 'encerrada' || !v)) draw();
      else {
        const t = root.querySelector('.ry-topo');
        t?.querySelector('.ry-conn')?.remove();
        if (s !== 'online') t?.insertAdjacentHTML('beforeend', statusHtml());
      }
    },
  }).then((r) => {
    if (!vivo) {
      if (typeof r !== 'string') r.close();
      return;
    }
    if (typeof r === 'string') {
      status = 'encerrada';
      fim = r.charAt(0).toUpperCase() + r.slice(1) + '.';
      root.innerHTML = `<p class="eyebrow">Battle royale de Mapas</p><h1>Não deu para entrar</h1><p class="muted">${esc(fim)}</p><p><a href="#/royale">Criar uma sala</a></p>`;
      return;
    }
    sock = r;
  });

  return () => {
    vivo = false;
    window.clearInterval(relogio);
    mm?.destroy();
    sock?.close();
  };
}
