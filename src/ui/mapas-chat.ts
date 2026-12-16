import { DIFICULDADES, nomeExibido } from '../game/mapas';
import {
  DIFICULDADES_CHAT,
  PREFIXO_PADRAO,
  RespostasChat,
  TEMPOS_CHAT,
  isDificuldadeChat,
  lerComando,
  lerComandoMod,
  ordenarPlacar,
  placarVsVazio,
  pontosDoChat,
  somarRodada,
  somarVs,
  vencedorPartida,
  vencedorRodada,
  type ComandoMod,
  type DificuldadeChat,
  type EstadoLive,
  type LadoVs,
  type LinhaPlacar,
  type PlacarVs,
} from '../game/mapas-chat';
import { formatPoints } from '../game/scoring';
import { onlineEnabled } from '../online/api';
import { calloutsPt, mapasCallouts, mapasChatRevelar, mapasChatRodada, newSeed, type ChatRevelacao, type ChatRodada } from '../online/play';
import { CANTOS, NOME_CANTO, PublicadorMapas, criarSalaMapas, mapasOverlayUrl, type Canto } from '../online/mapaslive';
import type { ChatSource, ChatStatus } from '../online/twitch-irc';
import { abrirChat, conferirKick } from '../online/chat-fonte';
import { PASSO_CANAL, campoCanalHtml, guiaHtml, ligarCampoCanal } from './plataforma';
import { streamModesHtml } from './stream-modes';
import { esc, loadingHtml } from './html';
import { MAPAS, animarPista, creditosMapas, mapaDe, pistaHtml, pistaInteira, relogioRodada, urlAsset, type Relogio } from './mapas';
import { minimapaHtml, montarMinimapa, type Marca, type Minimapa } from './minimapa';
import type { Ponto } from '../game/mapas';

/**
 * Mapas no chat da live (`#/mapas/chat`). O streamer mostra a foto na tela; o chat da Twitch
 * responde `!r <callout>` (nome oficial: "a main", "mid top"…). Cada pessoa vale com a última
 * resposta da rodada. No fim do tempo o servidor revela o lugar e quanto vale cada callout
 * citado (pela distância até o lugar certo); o placar soma tudo. Sem ranking e sem login:
 * o chat é lido de forma anônima, como no Streamer vs Chat.
 *
 * Opcional: sobreposição no OBS (sala de repasse no servidor) e "streamer contra o chat" —
 * o streamer marca no minimapa, o chat vale pelo lugar mais votado, e nenhum dos dois vê a
 * resposta do outro até a revelação.
 *
 * Extras: dificuldade (recorte com zoom, como no solo), só alguns mapas, e comandos de
 * moderador no chat (!pular, !pausar, !continuar, !proxima, !fim).
 */

const PREF_KEY = 'trivia-vlr:mapas-chat';
interface Pref {
  canal: string;
  prefixo: string;
  segundos: number;
  /** Streamer contra o chat (exige a sobreposição). */
  vs: boolean;
  /** Publicar na sobreposição do OBS. */
  obs: boolean;
  /** Recorte da foto (Fácil = foto inteira). */
  dif: DificuldadeChat;
  /** Só estes mapas; vazio = todos. */
  mapas: string[];
  /** Moderadores (e o dono do canal) controlam a partida pelo chat. */
  mods: boolean;
}
function lerPref(): Pref {
  try {
    const p = JSON.parse(localStorage.getItem(PREF_KEY) ?? '{}') as Partial<Pref>;
    return {
      canal: typeof p.canal === 'string' ? p.canal : '',
      prefixo: typeof p.prefixo === 'string' && p.prefixo.trim() ? p.prefixo : PREFIXO_PADRAO,
      segundos: TEMPOS_CHAT.includes(p.segundos as number) ? (p.segundos as number) : 30,
      vs: p.vs === true,
      obs: p.obs === true || p.vs === true,
      dif: isDificuldadeChat(p.dif) ? p.dif : 'facil',
      mapas: Array.isArray(p.mapas) ? MAPAS.map((m) => m.id).filter((id) => p.mapas!.includes(id)) : [],
      mods: p.mods !== false,
    };
  } catch {
    return { canal: '', prefixo: PREFIXO_PADRAO, segundos: 30, vs: false, obs: false, dif: 'facil', mapas: [], mods: true };
  }
}
function gravarPref(p: Pref) {
  try {
    localStorage.setItem(PREF_KEY, JSON.stringify(p));
  } catch {
    /* sem storage */
  }
}

const STATUS: Record<ChatStatus, string> = {
  conectando: 'conectando ao chat…',
  online: 'chat conectado',
  reconectando: 'reconectando ao chat…',
  parado: 'chat desconectado',
};

export function mountMapasChat(root: HTMLElement): () => void {
  let vivo = true;
  let chat: ChatSource | null = null;
  let relogio: Relogio | null = null;
  const pararRelogio = () => relogio?.();
  let mm: Minimapa | null = null;
  let sala: { code: string; hostKey: string; viewKey: string } | null = null;
  let pub: PublicadorMapas | null = null;
  let infoSala = 'conectando à sala…';
  const fim = () => {
    pararRelogio();
    mm?.destroy();
    mm = null;
  };

  if (!onlineEnabled()) {
    root.innerHTML = `<section class="card prose"><p class="eyebrow">Mapas · Chat</p><h1>🗺️ Mapas no chat</h1>
      <p class="lead">Este modo precisa do servidor do Trivia VLR, que não está ativo nesta versão do site.</p>
      <a class="btn" href="#/mapas">Voltar</a></section>`;
    return () => {};
  }

  // ------------------------------------------------------------------ configuração
  function telaConfig(erro = '') {
    fim();
    fase = 'fora';
    const p = lerPref();
    root.innerHTML = `<section class="card mapas prose">
      <p class="eyebrow">Mapas · Beta · Para streamers</p>
      ${streamModesHtml('mapas')}
      <h1>🗺️ Mapas no chat</h1>
      <p class="lead">Mostre a foto na live e o chat responde com o <b>nome do lugar</b>: <code>${esc(p.prefixo)} a main</code>,
        <code>${esc(p.prefixo)} mid top</code> ou em português, <code>${esc(p.prefixo)} a principal</code>… Quanto mais perto do lugar certo, mais pontos. A última resposta de cada pessoa
        na rodada é a que vale.</p>
      <form class="mp-chat-form" data-form>
        ${campoCanalHtml('mc-canal', p.canal)}
        <label>Comando <input id="mc-prefixo" maxlength="10" autocomplete="off" value="${esc(p.prefixo)}" /></label>
        <label>Tempo por rodada <select id="mc-tempo">${TEMPOS_CHAT.map(
          (s) => `<option value="${s}"${s === p.segundos ? ' selected' : ''}>${s} s</option>`,
        ).join('')}</select></label>
        <label>Dificuldade <select id="mc-dif">${DIFICULDADES_CHAT.map(
          (d) => `<option value="${d}"${d === p.dif ? ' selected' : ''}>${esc(DIFICULDADES[d].nome)} — ${DIFICULDADES[d].zoom > 1 ? `zoom ${String(DIFICULDADES[d].zoom).replace('.', ',')}×${DIFICULDADES[d].blur ? ', começa desfocada' : ''}` : 'foto inteira'}</option>`,
        ).join('')}</select></label>
        <fieldset class="mp-chat-mapas">
          <legend>Mapas <button type="button" class="btn small ghost" data-todos>Marcar todos</button></legend>
          ${MAPAS.map(
            (m) => `<label><input type="checkbox" name="mc-mapa" value="${esc(m.id)}"${!p.mapas.length || p.mapas.includes(m.id) ? ' checked' : ''} /> ${esc(m.nome)}</label>`,
          ).join('')}
        </fieldset>
        <label class="mp-chat-check"><input type="checkbox" id="mc-vs"${p.vs ? ' checked' : ''} /> <span><b>Streamer contra o chat</b> — você marca no
          minimapa, o chat vale pelo lugar mais votado. Ninguém vê a resposta do outro até o fim da rodada.</span></label>
        <label class="mp-chat-check"><input type="checkbox" id="mc-obs"${p.obs || p.vs ? ' checked' : ''}${p.vs ? ' disabled' : ''} /> <span><b>Usar sobreposição no OBS</b> —
          um link para a fonte de navegador, com fundo transparente. Com o streamer contra o chat ela é obrigatória: a live mostra a
          sobreposição, não esta página.</span></label>
        <label class="mp-chat-check"><input type="checkbox" id="mc-mods"${p.mods ? ' checked' : ''} /> <span><b>Moderadores controlam pelo chat</b> —
          <code>!pular</code> (encerra a rodada), <code>!pausar</code> / <code>!continuar</code>, <code>!proxima</code> e <code>!fim</code>. Vale para
          moderadores e para o dono do canal.</span></label>
        <button class="btn primary" type="submit">Começar</button>
      </form>
      ${erro ? `<p class="mp-erro" role="alert">${esc(erro)}</p>` : ''}
      <details class="stream-panel"><summary>Passo a passo: como colocar na sua live</summary>${guiaHtml([
        PASSO_CANAL,
        { tit: 'Escolha o comando, o tempo e os mapas', txt: 'O comando é o que o chat escreve antes do nome do lugar (ex.: <code>!r a main</code>). Clique em <b>Começar</b>.' },
        { tit: 'Mostre a foto na live', txt: 'Jeito simples: capture <b>esta aba</b> no OBS (Fontes → + → Captura de janela). Jeito mais bonito: marque <b>“Usar sobreposição no OBS”</b> e cole o link que aparece em <b>Fontes → + → Navegador</b> (1920 × 1080, fundo transparente).' },
        { tit: 'O chat responde', txt: 'Quanto mais perto do lugar certo, mais pontos. Vale a última resposta de cada pessoa na rodada. Moderadores podem usar <code>!pular</code>, <code>!pausar</code>, <code>!continuar</code>, <code>!proxima</code> e <code>!fim</code>.' },
      ])}</details>
      <p class="fine muted">O chat da Twitch ou da Kick é lido sem login (só leitura). Partida de 10 rodadas, não entra no ranking. Dica: capture
        esta aba no OBS e deixe a lista de lugares aberta para o chat se guiar.</p>
    </section>${creditosMapas()}`;
    const campo = ligarCampoCanal(root, 'mc-canal');
    const vsBox = root.querySelector<HTMLInputElement>('#mc-vs')!;
    const obsBox = root.querySelector<HTMLInputElement>('#mc-obs')!;
    root.querySelector('[data-todos]')!.addEventListener('click', () => {
      root.querySelectorAll<HTMLInputElement>('input[name="mc-mapa"]').forEach((x) => (x.checked = true));
    });
    vsBox.addEventListener('change', () => {
      if (vsBox.checked) obsBox.checked = true;
      obsBox.disabled = vsBox.checked;
    });
    root.querySelector<HTMLFormElement>('[data-form]')!.addEventListener('submit', (e) => {
      e.preventDefault();
      const c = campo.canal();
      if (!c.ok) return telaConfig(c.erro);
      const canal = c.canal;
      const prefixo = root.querySelector<HTMLInputElement>('#mc-prefixo')!.value.trim().toLowerCase() || PREFIXO_PADRAO;
      if (/\s/.test(prefixo)) return telaConfig('O comando não pode ter espaço.');
      const segundos = Number(root.querySelector<HTMLSelectElement>('#mc-tempo')!.value) || 30;
      const marcados = [...root.querySelectorAll<HTMLInputElement>('input[name="mc-mapa"]:checked')].map((x) => x.value);
      if (!marcados.length) return telaConfig('Escolha pelo menos um mapa.');
      const difSel = root.querySelector<HTMLSelectElement>('#mc-dif')!.value;
      const pref: Pref = {
        canal,
        prefixo,
        segundos,
        vs: vsBox.checked,
        obs: vsBox.checked || obsBox.checked,
        dif: isDificuldadeChat(difSel) ? difSel : 'facil',
        mapas: marcados.length === MAPAS.length ? [] : marcados,
        mods: root.querySelector<HTMLInputElement>('#mc-mods')!.checked,
      };
      gravarPref(pref);
      if (!canal.startsWith('kick:')) return void comecar(pref);
      // Kick: confere antes se o canal existe e se dá para ler o chat dele.
      const botao = root.querySelector<HTMLButtonElement>('[data-form] button[type="submit"]')!;
      botao.disabled = true;
      botao.textContent = 'Conferindo o canal…';
      void conferirKick(canal).then((erro) => {
        if (!vivo) return;
        if (erro) telaConfig(erro);
        else void comecar(pref);
      });
    });
  }

  // ------------------------------------------------------------------ partida
  let seed = '';
  let pref: Pref = lerPref();
  let callouts: Record<string, string[]> = {};
  let placar = new Map<string, LinhaPlacar>();
  let respostas = new RespostasChat();
  let rodada: ChatRodada | null = null;
  let aberta = false;
  let statusChat: ChatStatus = 'conectando';
  let placarVs: PlacarVs = placarVsVazio();
  let palpiteStreamer: Ponto | null = null;
  let ultimoEstado: EstadoLive | null = null;
  /** Onde a partida está (para os comandos de moderador). */
  let fase: 'fora' | 'espera' | 'rodada' | 'revelacao' = 'fora';
  let rodadaIdx = 0;
  let pausado = false;
  let cantoPlacar: Canto = 'inf-dir';
  let avisoTimer: number | undefined;

  const lideres = () => ordenarPlacar(placar).slice(0, 5).map((l) => ({ nome: l.nome, pontos: l.pontos }));
  /** Publica na sobreposição (se houver). `urgente` = sem esperar o limite de 1 por segundo. */
  function publicar(e: Partial<EstadoLive>, urgente = true) {
    if (!pub) return;
    const base: EstadoLive = ultimoEstado ?? {
      v: 1,
      fase: 'espera',
      vs: pref.vs,
      rodada: 0,
      total: 10,
      atual: null,
      fimEm: null,
      respostas: 0,
      streamerMarcou: false,
      revelacao: null,
      placarVs: null,
      lideres: [],
    };
    ultimoEstado = { ...base, vs: pref.vs, placarVs: pref.vs ? placarVs : null, lideres: lideres(), ...e };
    pub.publicar(ultimoEstado, urgente);
  }

  function salaHtml(): string {
    if (!sala) return '';
    const url = mapasOverlayUrl(sala.code, sala.viewKey);
    const urlPlacar = mapasOverlayUrl(sala.code, sala.viewKey, { v: 'placar', canto: cantoPlacar });
    return `<details class="card mp-obs" data-obs${ultimoEstado?.fase === 'espera' ? ' open' : ''}>
      <summary>📺 Sobreposição do OBS <span class="muted" data-sala-info>· ${esc(infoSala)}</span></summary>
      <p class="fine">No OBS: <b>Fonte de navegador</b> → cole o link (1280 × 720 ou maior). O fundo é transparente. Não mostre o link na live: ele
        dá acesso à sobreposição.</p>
      <p class="mp-obs-tit"><b>Completa</b> <span class="muted">— foto, relógio e a revelação com o minimapa</span></p>
      <div class="mp-obs-link"><input readonly value="${esc(url)}" aria-label="Link da sobreposição completa" data-obs-url />
        <button class="btn" type="button" data-copiar>Copiar</button></div>
      <p class="mp-obs-tit"><b>Só o placar</b> <span class="muted">— cartão pequeno num canto (rodada, relógio e placar), para usar junto com a captura desta tela</span></p>
      <div class="mp-obs-link"><input readonly value="${esc(urlPlacar)}" aria-label="Link da sobreposição só com o placar" data-obs-url />
        <button class="btn" type="button" data-copiar>Copiar</button>
        <select aria-label="Canto do placar" data-canto>${CANTOS.map((c) => `<option value="${c}"${c === cantoPlacar ? ' selected' : ''}>${NOME_CANTO[c]}</option>`).join('')}</select></div>
    </details>`;
  }

  function ligarSala() {
    const el = root.querySelector<HTMLElement>('[data-obs]');
    if (!el) return;
    el.querySelectorAll<HTMLElement>('.mp-obs-link').forEach((linha) => {
      const input = linha.querySelector<HTMLInputElement>('[data-obs-url]')!;
      linha.querySelector('[data-copiar]')!.addEventListener('click', async (ev) => {
        const b = ev.currentTarget as HTMLButtonElement;
        try {
          await navigator.clipboard.writeText(input.value);
          b.textContent = 'Copiado!';
        } catch {
          input.select();
          b.textContent = 'Use Ctrl+C';
        }
      });
      linha.querySelector<HTMLSelectElement>('[data-canto]')?.addEventListener('change', (ev) => {
        cantoPlacar = (ev.currentTarget as HTMLSelectElement).value as Canto;
        if (sala) input.value = mapasOverlayUrl(sala.code, sala.viewKey, { v: 'placar', canto: cantoPlacar });
      });
    });
  }

  async function comecar(p: Pref) {
    pref = p;
    root.innerHTML = loadingHtml('Sorteando as fotos…');
    const [s, c] = await Promise.all([newSeed('mchat'), mapasCallouts()]);
    if (!vivo) return;
    if (!s.ok || !c.ok) return telaConfig('Não deu para falar com o servidor. Tente de novo.');
    if (!p.obs && pub) {
      pub.close();
      pub = null;
      sala = null;
    }
    if (p.obs && !sala) {
      const r = await criarSalaMapas();
      if (!vivo) return;
      if (!r.ok) return telaConfig(`Não deu para criar a sala da sobreposição (${r.error || 'servidor fora do ar'}). Desmarque a sobreposição ou tente de novo.`);
      sala = r.data;
      pub = new PublicadorMapas(sala.code, sala.hostKey, ({ status, overlays, detail }) => {
        infoSala =
          status === 'online'
            ? overlays
              ? `${overlays} ${overlays === 1 ? 'sobreposição conectada' : 'sobreposições conectadas'}`
              : 'nenhuma sobreposição aberta ainda'
            : status === 'encerrada'
              ? detail || 'sala encerrada'
              : 'conectando à sala…';
        const el = root.querySelector('[data-sala-info]');
        if (el) el.textContent = `· ${infoSala}`;
      });
    }
    seed = s.data;
    callouts = c.data;
    placar = new Map();
    placarVs = placarVsVazio();
    ultimoEstado = null;
    chat?.close();
    // Com os moderadores no controle, os comandos deles (!pular…) também precisam chegar: pede tudo que começa com "!".
    chat = abrirChat(p.canal, {
      onStatus: (st) => {
        statusChat = st;
        const el = root.querySelector('[data-chat-status]');
        if (el) el.textContent = STATUS[st];
      },
      onEvent: (ev) => {
        if (ev.kind === 'message' && ev.mod && pref.mods) {
          const cmd = lerComandoMod(ev.text);
          if (cmd) return comandoMod(cmd, ev.name || ev.login);
        }
        if (!aberta || !rodada) return;
        if (ev.kind === 'message') {
          const t = lerComando(ev.text, pref.prefixo);
          if (t === null) return;
          if (respostas.responder(ev.userId, ev.name || ev.login, t, callouts[rodada.atual.mapa] ?? [], calloutsPt(rodada.atual.mapa))) desenharVotos();
        } else if (ev.kind === 'clearchat' && ev.userId) {
          respostas.remover(ev.userId);
          desenharVotos();
        }
      },
    }, p.mods ? (p.prefixo.startsWith('!') ? '!*' : '') : p.prefixo);
    if (sala) return telaEspera();
    void abrirRodada(0);
  }

  /** Com sobreposição: tempo para colar o link no OBS antes da primeira rodada. */
  function telaEspera() {
    fase = 'espera';
    publicar({ fase: 'espera', rodada: 0, atual: null, revelacao: null });
    root.innerHTML = `<section class="card mapas prose">
      <p class="eyebrow">Mapas no chat${pref.vs ? ' · Streamer contra o chat' : ''}</p>
      <h1>Prepare a sobreposição</h1>
      <p class="lead">Coloque o link abaixo numa fonte de navegador do OBS e confira se ela aparece. ${
        pref.vs ? 'Capture <b>só a sobreposição</b>: esta página mostra o seu marcador e não deve ir para a live.' : 'Depois é só começar.'
      }</p>
      <div class="mp-acoes"><button class="btn primary" type="button" data-ir>Começar a rodada 1</button></div>
    </section>${salaHtml()}`;
    ligarSala();
    root.querySelector('[data-ir]')!.addEventListener('click', () => void abrirRodada(0));
  }

  async function abrirRodada(i: number) {
    fim();
    root.innerHTML = loadingHtml(`Rodada ${i + 1}…`);
    const r = await mapasChatRodada(seed, i, pref.mapas, pref.dif);
    if (!vivo) return;
    if (!r.ok) return telaConfig(r.error || 'Não deu para carregar a rodada.');
    rodada = r.data;
    respostas = new RespostasChat();
    aberta = true;
    fase = 'rodada';
    rodadaIdx = i;
    pausado = false;
    palpiteStreamer = null;
    const mapa = mapaDe(r.data.atual.mapa);
    root.innerHTML = `<section class="card mapas mp-chat">
      <div class="mp-status">
        <span>Rodada <b>${i + 1}</b> de <b>${r.data.total}</b> · <b>${esc(mapa.nome)}</b></span>
        <span class="muted" data-chat-status>${STATUS[statusChat]}</span>
      </div>
      <p class="mp-chat-aviso" data-aviso role="status" hidden></p>
      <p class="mp-chat-cmd">Responda no chat: <code>${esc(pref.prefixo)} &lt;lugar&gt;</code>${
        pref.vs ? ' · <b>Streamer:</b> marque no minimapa (as respostas do chat ficam escondidas até a revelação)' : ''
      }</p>
      <div class="mp-jogo">
        <div class="mp-pista">${pistaHtml(r.data.atual, DIFICULDADES[pref.dif], seed)}<div class="mp-tempo" data-tempo></div></div>
        <div class="mp-lado">
          ${minimapaHtml(mapa, urlAsset(mapa.minimapa))}
          <div class="mp-acoes" data-acoes>
            <div class="mp-chat-votos" data-votos aria-live="polite"></div>
            <div class="mp-chat-botoes"><button class="btn" type="button" data-pausar>Pausar</button>
              <button class="btn" type="button" data-encerrar>Encerrar rodada agora</button></div>
          </div>
        </div>
      </div>
    </section>${placarHtml()}${salaHtml()}`;
    ligarSala();
    mm = montarMinimapa(
      root.querySelector<HTMLElement>('[data-minimapa]')!,
      pref.vs
        ? {
            onPalpite: (p) => {
              if (!aberta) return;
              palpiteStreamer = p;
              mm?.setPalpite(p);
              const st = root.querySelector('[data-streamer]');
              if (st) st.textContent = 'Seu palpite está marcado (pode trocar até o fim).';
              publicar({ streamerMarcou: true });
            },
          }
        : {},
    );
    if (!pref.vs) mm.travar(true);
    animarPista(root);
    relogio = relogioRodada(root.querySelector('[data-tempo]'), pref.segundos, () => void revelar(i));
    publicar({
      fase: 'rodada',
      rodada: i,
      total: r.data.total,
      atual: { mapa: r.data.atual.mapa, foto: r.data.atual.foto, dif: pref.dif, sal: seed, ...(r.data.atual.foco ? { foco: r.data.atual.foco } : {}) },
      fimEm: relogio.fimEm(),
      pausado: false,
      respostas: 0,
      streamerMarcou: false,
      revelacao: null,
    });
    desenharVotos();
    root.querySelector('[data-encerrar]')!.addEventListener('click', () => {
      pararRelogio();
      void revelar(i);
    });
    root.querySelector('[data-pausar]')!.addEventListener('click', () => (pausado ? continuar() : pausar()));
  }

  function aviso(texto: string) {
    const el = root.querySelector<HTMLElement>('[data-aviso]');
    if (!el) return;
    el.textContent = texto;
    el.hidden = false;
    window.clearTimeout(avisoTimer);
    avisoTimer = window.setTimeout(() => (el.hidden = true), 6000);
  }

  function pausar(quem?: string) {
    if (fase !== 'rodada' || !aberta || pausado || !relogio) return;
    relogio.pausar();
    pausado = true;
    const b = root.querySelector('[data-pausar]');
    if (b) b.textContent = 'Continuar';
    if (quem) aviso(`⏸ Pausado por @${quem}`);
    publicar({ pausado: true, fimEm: null });
  }

  function continuar(quem?: string) {
    if (fase !== 'rodada' || !aberta || !pausado || !relogio) return;
    relogio.continuar();
    pausado = false;
    const b = root.querySelector('[data-pausar]');
    if (b) b.textContent = 'Pausar';
    if (quem) aviso(`▶️ Retomado por @${quem}`);
    publicar({ pausado: false, fimEm: relogio.fimEm() });
  }

  /** Comandos de moderador no chat (só chegam aqui com a opção ligada e de quem é mod/dono do canal). */
  function comandoMod(cmd: ComandoMod, quem: string) {
    if (cmd === 'pausar') return pausar(quem);
    if (cmd === 'continuar') return continuar(quem);
    if (cmd === 'pular') {
      if (fase !== 'rodada' || !aberta) return;
      aviso(`⏭ Rodada encerrada por @${quem}`);
      pararRelogio();
      return void revelar(rodadaIdx);
    }
    if (cmd === 'proxima') {
      if (fase === 'espera') return void abrirRodada(0);
      if (fase === 'revelacao') root.querySelector<HTMLButtonElement>('[data-prox]')?.click();
      return;
    }
    if (cmd === 'fim' && fase !== 'fora') {
      aberta = false;
      telaFinal();
    }
  }

  function desenharVotos() {
    const el = root.querySelector<HTMLElement>('[data-votos]');
    if (!el) return;
    const n = respostas.total;
    if (ultimoEstado?.fase === 'rodada') publicar({ respostas: n }, false);
    if (pref.vs) {
      el.innerHTML = `<p><b>${n}</b> ${n === 1 ? 'pessoa respondeu' : 'pessoas responderam'}</p>
        <p class="fine muted" data-streamer>${palpiteStreamer ? 'Seu palpite está marcado (pode trocar até o fim).' : 'Clique no minimapa para marcar o seu palpite.'}</p>`;
      return;
    }
    const top = respostas.contagem().slice(0, 5);
    el.innerHTML = `<p><b>${n}</b> ${n === 1 ? 'resposta' : 'respostas'}</p>${
      top.length ? `<ol class="mp-chat-lista">${top.map((t) => `<li>${esc(rodada ? (calloutsPt(rodada.atual.mapa)[t.callout] ?? t.callout) : t.callout)} <b>${t.votos}</b></li>`).join('')}</ol>` : ''
    }`;
  }

  async function revelar(i: number) {
    if (!aberta || !rodada) return;
    aberta = false;
    const pessoas = respostas.pessoas();
    const nomes = respostas.contagem().map((c) => c.callout).slice(0, 60);
    const btn = root.querySelector<HTMLButtonElement>('[data-encerrar]');
    if (btn) btn.disabled = true;
    const bp = root.querySelector<HTMLButtonElement>('[data-pausar]');
    if (bp) bp.disabled = true;
    mm?.travar(true);
    const r = await mapasChatRevelar(seed, i, nomes, pref.vs && palpiteStreamer ? [palpiteStreamer.x, palpiteStreamer.y] : null, pref.mapas, pref.dif);
    if (!vivo) return;
    if (!r.ok) {
      aberta = true;
      if (pref.vs) mm?.travar(false);
      if (btn) btn.disabled = false;
      if (bp) bp.disabled = false;
      const v = root.querySelector('[data-votos]');
      v?.insertAdjacentHTML('beforeend', `<p class="mp-erro">${esc(r.error || 'Falhou ao revelar.')} Tente de novo.</p>`);
      return;
    }
    const pts = new Map(r.data.nomes.map((n) => [n.nome, n.pontos]));
    somarRodada(placar, pessoas, pts);
    let duelo: Duelo | null = null;
    if (pref.vs) {
      const chatR = pontosDoChat(respostas.contagem(), pts);
      const streamer = palpiteStreamer ? (r.data.streamer?.pontos ?? 0) : null;
      const chatPts = chatR.callout ? chatR.pontos : null;
      placarVs = somarVs(placarVs, streamer, chatPts);
      duelo = { streamer, chat: chatR, vencedor: vencedorRodada(streamer, chatPts) };
    }
    mostrarRevelacao(r.data, pessoas.length, i, duelo);
  }

  interface Duelo {
    streamer: number | null;
    chat: { callout: string | null; votos: number; pontos: number };
    vencedor: LadoVs;
  }

  const LADO: Record<LadoVs, string> = { streamer: 'Ponto do streamer!', chat: 'Ponto do chat!', empate: 'Empate na rodada' };

  function dueloHtml(d: Duelo, nomePt: (en: string) => string): string {
    return `<div class="mp-vs-rodada mp-vs-${d.vencedor}">
        <p class="mp-vs-titulo">${LADO[d.vencedor]}</p>
        <p><span>🎙️ Streamer</span> <b>${d.streamer === null ? 'não marcou' : `+${formatPoints(d.streamer)}`}</b></p>
        <p><span>💬 Chat${d.chat.callout ? ` · ${esc(nomePt(d.chat.callout))} (${d.chat.votos})` : ''}</span> <b>${d.chat.callout ? `+${formatPoints(d.chat.pontos)}` : 'ninguém respondeu'}</b></p>
      </div>`;
  }

  function mostrarRevelacao(r: ChatRevelacao, nPessoas: number, i: number, duelo: Duelo | null) {
    const rev = r.revelada;
    pararRelogio();
    fase = 'revelacao';
    pausado = false;
    const tempo = root.querySelector<HTMLElement>('[data-tempo]');
    if (tempo) tempo.innerHTML = '';
    pistaInteira(root, rev.det);
    const votos = new Map(respostas.contagem().map((c) => [c.callout, c.votos]));
    const pt = calloutsPt(rev.mapa);
    const nomePt = (en: string) => pt[en] ?? en;
    const marcas: Marca[] = r.nomes
      .filter((n) => n.x !== null && n.y !== null && n.nome !== rev.nome)
      .slice(0, 8)
      .map((n) => ({ p: { x: n.x!, y: n.y! }, tipo: 'outro', rotulo: `${nomePt(n.nome)} (${votos.get(n.nome) ?? 0})` }));
    if (duelo && palpiteStreamer) marcas.unshift({ p: palpiteStreamer, tipo: 'palpite', rotulo: 'Streamer' });
    mm?.revelar({ x: rev.x, y: rev.y }, marcas);
    const acertos = votos.get(rev.nome) ?? 0;
    const melhores = [...r.nomes].sort((a, b) => b.pontos - a.pontos).slice(0, 5);
    const ultima = i + 1 >= r.total;
    const acoes = root.querySelector<HTMLElement>('[data-acoes]')!;
    acoes.innerHTML = `<div class="mp-revela" role="status">
        <p class="mp-revela-nome">${esc(nomeExibido(rev))} <span class="muted">· ${esc(mapaDe(rev.mapa).nome)}</span></p>
        <p class="mp-revela-num"><span><b>${acertos}</b> de ${nPessoas} cravaram</span></p>
      </div>
      ${duelo ? dueloHtml(duelo, nomePt) : ''}
      ${
        melhores.length
          ? `<ol class="mp-chat-lista">${melhores
              .map((m) => `<li>${esc(nomePt(m.nome))} <span class="muted">(${votos.get(m.nome) ?? 0})</span> <b>+${formatPoints(m.pontos)}</b></li>`)
              .join('')}</ol>`
          : '<p class="muted">Ninguém respondeu nesta rodada.</p>'
      }
      <button class="btn primary" type="button" data-prox>${ultima ? 'Ver placar final' : 'Próxima rodada'}</button>`;
    acoes.querySelector('[data-prox]')!.addEventListener('click', () => (ultima ? telaFinal() : void abrirRodada(i + 1)));
    root.querySelector('[data-placar-vs]')?.remove();
    const pl = root.querySelector('[data-placar]');
    if (pl) pl.outerHTML = placarHtml();
    publicar({
      fase: 'revelacao',
      fimEm: null,
      pausado: false,
      respostas: nPessoas,
      revelacao: {
        mapa: rev.mapa,
        rotulo: nomeExibido(rev),
        x: rev.x,
        y: rev.y,
        top: melhores.map((m) => ({ rotulo: nomePt(m.nome), votos: votos.get(m.nome) ?? 0, pontos: m.pontos, x: m.x, y: m.y })),
        streamer: duelo && palpiteStreamer ? { x: palpiteStreamer.x, y: palpiteStreamer.y, pontos: duelo.streamer ?? 0 } : null,
        chat: duelo?.chat.callout ? { rotulo: nomePt(duelo.chat.callout), votos: duelo.chat.votos, pontos: duelo.chat.pontos } : null,
        vencedor: duelo?.vencedor ?? null,
        cravaram: acertos,
      },
    });
  }

  function placarVsHtml(final = false): string {
    if (!pref.vs) return '';
    const v = vencedorPartida(placarVs);
    const titulo = final ? (v === 'streamer' ? '🎙️ O streamer venceu!' : v === 'chat' ? '💬 O chat venceu!' : 'Empate!') : 'Streamer × Chat';
    return `<section class="card mp-vs-placar" data-placar-vs>
      <h2>${titulo}</h2>
      <p class="mp-vs-num"><span>🎙️ <b>${placarVs.streamer.rodadas}</b></span> <span class="muted">×</span> <span><b>${placarVs.chat.rodadas}</b> 💬</span></p>
      <p class="fine muted">Rodadas ganhas${placarVs.empates ? ` · ${placarVs.empates} ${placarVs.empates === 1 ? 'empate' : 'empates'}` : ''} · pontos: streamer ${formatPoints(placarVs.streamer.pontos)}, chat ${formatPoints(placarVs.chat.pontos)}</p>
    </section>`;
  }

  function placarHtml(final = false): string {
    const linhas = ordenarPlacar(placar).slice(0, final ? 20 : 10);
    return `${placarVsHtml(final)}<section class="card mp-chat-placar" data-placar>
      <h2>${final ? 'Placar final' : 'Placar do chat'}</h2>
      ${
        linhas.length
          ? `<ol class="res-list">${linhas
              .map(
                (l, k) =>
                  `<li><span>${k + 1}. <b>${esc(l.nome)}</b>${l.cravadas ? ` <span class="muted">· ${l.cravadas} 🎯</span>` : ''}</span> <b>${formatPoints(l.pontos)}</b></li>`,
              )
              .join('')}</ol>`
          : '<p class="muted">Ainda sem pontos.</p>'
      }
    </section>`;
  }

  function telaFinal() {
    fim();
    fase = 'fora';
    chat?.close();
    chat = null;
    root.innerHTML = `<section class="card result mapas">
      <p class="eyebrow">Mapas no chat</p>
      <h1>Fim de partida!</h1>
      <div class="mp-acoes"><button class="btn primary" type="button" data-de-novo>Jogar de novo</button>
        <a class="btn" href="#/mapas">Voltar aos Mapas</a></div>
    </section>${placarHtml(true)}${salaHtml()}${creditosMapas()}`;
    ligarSala();
    publicar({ fase: 'fim', fimEm: null, pausado: false, atual: null, revelacao: null });
    root.querySelector('[data-de-novo]')!.addEventListener('click', () => void comecar(pref));
  }

  telaConfig();
  return () => {
    vivo = false;
    fim();
    window.clearTimeout(avisoTimer);
    chat?.close();
    pub?.close();
  };
}
