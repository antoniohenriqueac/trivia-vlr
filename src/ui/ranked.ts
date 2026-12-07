import { APRESSA_MS, MAX_RODADAS, VIDA_INICIAL } from '../game/duelo';
import { formatPoints } from '../game/scoring';
import { getAccount, onlineEnabled } from '../online/api';
import {
  LIGAS,
  classeLiga,
  fmtAteVirada,
  getRankedMe,
  avisarVoltaDiscord,
  codigoDeLogin,
  discordLogin,
  discordPending,
  emblemaHtml,
  mensagemDiscord,
  type LoginPendente,
  nomeLiga,
  ouvirVoltaDiscord,
  queueBeat,
  queueLeave,
  startDiscord,
  type RankedMe,
} from '../online/ranked';
import { esc } from './html';
import { withAccount } from './live';
import { confirmar } from './confirmar';

/**
 * Telas do ranked:
 *   #/ranked                    situação (liga, colocação, grupo da semana) e a fila
 *   #/ranked/discord/<motivo>   volta do login com Discord (mostra o resultado e vai para #/ranked)
 *
 * A partida em si é uma sala 1x1 (#/1x1/<código>) criada pela fila.
 */

const chips = (atual: number | null = null) =>
  `<ul class="ranked-ligas" aria-label="Ligas">${LIGAS.map((l, i) => `<li class="${classeLiga(i)}${i === atual ? ' liga-atual' : ''}">${emblemaHtml(i)}${l}</li>`).join('')}</ul>`;

const ligasLink = () => `<p class="rk-ligas-link"><a class="btn" href="#/ranked/ligas">🏆 Ranking de cada liga →</a></p>`;

const regrasHtml = () => `<details class="rk-regras"><summary>Como funciona o ranked</summary>
  <ul>
    <li><b>A partida</b> é um Duelo de Mapas: cada um começa com ${formatPoints(VIDA_INICIAL)} de vida. Os dois veem o mesmo lugar e marcam no minimapa;
      quem chega mais perto tira vida do outro (a diferença de pontos × o multiplicador).</li>
    <li><b>Pressa:</b> quem palpita primeiro deixa só ${APRESSA_MS / 1000} s para o outro.</li>
    <li><b>Multiplicador:</b> cresce a cada rodada seguida que você vence e nas rodadas finais. A partida acaba quando a vida de alguém zera (ou em ${MAX_RODADAS} rodadas).</li>
    <li><b>Colocação:</b> as 10 primeiras partidas definem a sua liga inicial (de Ferro a Platina).</li>
    <li><b>Semana:</b> cada liga é dividida em grupos de até 20. Vitória vale 25 pontos (+5 por liga que o adversário estiver acima), derrota tira 10.
      Só as 3 primeiras partidas da semana contra o mesmo adversário valem pontos.</li>
    <li><b>Virada (domingo para segunda, 00h00 de Brasília):</b> os 3 primeiros de cada grupo sobem de liga (com pelo menos 5 partidas na semana) e os 3 últimos caem.
      Grupos pequenos têm menos vagas. Quem não joga nenhuma ranked na semana cai uma liga.</li>
    <li>Sair da partida (mais de 45 s fora) ou desistir conta como derrota.</li>
  </ul></details>`;

export function mountRanked(main: HTMLElement, motivoDiscord?: string): () => void {
  let alive = true;
  let poll: number | undefined;
  let relogio: number | undefined;
  let buscando = false;
  let me: RankedMe | null = null;
  /** O Discord já era de outra conta: código para entrar nela (e, se quiser, juntar o histórico). */
  let entrar = codigoDeLogin(motivoDiscord);
  let pendente: LoginPendente | null = null;
  let aviso = motivoDiscord && !entrar ? mensagemDiscord(motivoDiscord) : null;
  let pararDeOuvir: () => void = () => {};
  // A volta do Discord não fica no endereço (recarregar não repete o aviso).
  if (motivoDiscord) history.replaceState(null, '', '#/ranked');

  const sairDaFila = () => {
    window.clearTimeout(poll);
    if (buscando) void queueLeave();
    buscando = false;
  };

  const casca = (corpo: string) => `<section class="card ranked">
      <p class="eyebrow">Ranked · Duelo de Mapas</p>
      ${aviso ? `<p class="rk-aviso ${aviso.ok ? 'rk-aviso-ok' : 'rk-aviso-erro'}" role="status">${esc(aviso.text)}</p>` : ''}
      ${corpo}
    </section>`;

  const emBreve = () =>
    casca(`<h1>🏅 Ranked em breve</h1>
      <p class="lead">O ranked está quase pronto: Duelo de Mapas valendo liga, com virada toda semana.</p>
      ${chips()}${regrasHtml()}
      <div class="hero-actions"><a class="btn primary" href="#/1x1/novo/duelo">Treinar o Duelo no 1x1</a><a class="btn" href="#/">Jogos</a></div>`);

  if (!onlineEnabled()) {
    main.innerHTML = emBreve();
    return () => {};
  }

  function situacaoHtml(m: RankedMe): string {
    if (m.league === null) {
      const pips = Array.from({ length: m.placement.total }, (_, i) => `<i class="rk-pip${i < m.placement.played ? ' rk-pip-ok' : ''}"></i>`).join('');
      return `<div class="rk-liga rk-liga-com rk-colocacao">
          ${emblemaHtml(null, 'rk-emblema')}
          <div>
          <p class="rk-liga-rot">Partidas de colocação</p>
          <p class="rk-liga-nome">${m.placement.played} <small>de ${m.placement.total}</small></p>
          <p class="rk-pips" aria-hidden="true">${pips}</p>
          <p class="muted">Jogue ${m.placement.total - m.placement.played} ${m.placement.total - m.placement.played === 1 ? 'partida' : 'partidas'} para descobrir a sua liga.</p>
        </div>
        </div>`;
    }
    return `<div class="rk-liga rk-liga-com ${classeLiga(m.league)}">
        ${emblemaHtml(m.league, 'rk-emblema')}
        <div><p class="rk-liga-rot">Sua liga</p>
        <p class="rk-liga-nome">${esc(nomeLiga(m.league))}</p>
        <p class="muted">${m.entry ? `<b>${formatPoints(m.entry.points)}</b> pts nesta semana · ${m.entry.games} ${m.entry.games === 1 ? 'partida' : 'partidas'}` : 'Jogue a primeira ranked da semana para entrar num grupo.'}</p></div>
      </div>`;
  }

  function ultimaHtml(m: RankedMe): string {
    const l = m.last;
    if (!l) return '';
    const txt =
      l.result === 'subiu'
        ? `🎉 Semana passada você <b>subiu</b> de ${esc(nomeLiga(l.league))} para <b>${esc(nomeLiga(l.newLeague))}</b>!`
        : l.result === 'caiu'
          ? `Semana passada você caiu de ${esc(nomeLiga(l.league))} para <b>${esc(nomeLiga(l.newLeague))}</b>. Bora recuperar.`
          : `Semana passada você ficou no ${esc(nomeLiga(l.league))}.`;
    return `<p class="rk-ultima rk-ultima-${l.result}">${txt}</p>`;
  }

  function grupoHtml(m: RankedMe): string {
    if (!m.group) return '';
    const linhas = m.group.rows
      .map(
        (r) => `<tr class="${r.me ? 'rk-eu ' : ''}${r.zone ? `rk-zona-${r.zone}` : ''}">
          <td class="rk-pos">${r.rank}º${r.zone === 'sobe' ? ' <span title="Zona de subida">▲</span>' : r.zone === 'cai' ? ' <span title="Zona de queda">▼</span>' : ''}</td>
          <td class="rk-nick">${esc(r.nickname)}${r.me ? ' <span class="you">você</span>' : ''}</td>
          <td class="rk-num">${r.wins}/${r.games}</td>
          <td class="rk-num"><b>${formatPoints(r.points)}</b></td></tr>`,
      )
      .join('');
    return `<h2>Seu grupo · ${esc(nomeLiga(m.group.league))}</h2>
      <p class="muted">A semana vira em <b data-rk-virada>${fmtAteVirada(m.week.endsAt - Date.now())}</b>. ▲ sobe de liga (precisa de ${m.week.minGamesToPromote} partidas na semana) · ▼ cai.</p>
      <div class="rk-tabela-wrap"><table class="rk-tabela"><thead><tr><th>#</th><th>Jogador</th><th class="rk-num" title="Vitórias / partidas">V/P</th><th class="rk-num">Pontos</th></tr></thead>
        <tbody>${linhas}</tbody></table></div>`;
  }

  function filaHtml(): string {
    return buscando
      ? `<div class="rk-fila rk-fila-on" role="status" aria-live="polite">
          <p class="rk-fila-tit"><span class="rk-spin" aria-hidden="true"></span> Procurando adversário… <b data-rk-espera>0s</b></p>
          <p class="muted" data-rk-fila-info>Deixe esta tela aberta: a partida abre sozinha.</p>
          <button class="btn" data-act="rk-cancelar">Cancelar</button>
        </div>`
      : `<div class="rk-fila"><button class="btn primary big" data-act="rk-buscar">⚔️ Buscar partida</button>
          <p class="feedback" role="status" data-rk-fb></p></div>`;
  }

  function draw() {
    if (!alive) return;
    const acc = getAccount();
    if (!acc) {
      main.innerHTML = casca(`<h1>🏅 Ranked</h1><p class="lead">Duelo de Mapas valendo liga, de Ferro a Radiante.</p>${chips()}<div data-rk-conta></div>${ligasLink()}${regrasHtml()}`);
      withAccount(main.querySelector<HTMLElement>('[data-rk-conta]')!, '', 'Criar conta', () => void load());
      return;
    }
    if (entrar && pendente) return drawEntrar(entrar, pendente);
    if (!me) {
      main.innerHTML = casca('<h1>🏅 Ranked</h1><p class="muted">Carregando a sua situação…</p>');
      return;
    }
    if (!me.open) {
      main.innerHTML = emBreve();
      return;
    }
    if (!me.discord.linked) {
      main.innerHTML = casca(`<h1>🏅 Ranked</h1>
        <p class="lead">Duelo de Mapas valendo liga, de Ferro a Radiante. Para jogar valendo, vincule o seu Discord à conta <b>${esc(acc.nickname)}</b>.</p>
        ${chips()}
        <div class="rk-fila"><button class="btn primary big" data-act="rk-discord">Entrar com Discord</button>
          <p class="feedback" role="status" data-rk-fb></p></div>
        <p class="fine">O Discord serve só para garantir uma conta por pessoa no ranked: guardamos o id e o nome do seu Discord, nada mais
          (sem e-mail, sem acesso a servidores ou mensagens). O seu apelido e os outros jogos continuam como estão.</p>
        ${ligasLink()}
        ${regrasHtml()}`);
      main.querySelector<HTMLButtonElement>('[data-act="rk-discord"]')!.addEventListener('click', async (e) => {
        const b = e.currentTarget as HTMLButtonElement;
        b.disabled = true;
        // A aba abre já no clique (senão o bloqueador de pop-up barra); o endereço do Discord vem depois.
        const aba = window.open('about:blank', '_blank');
        if (aba) aba.opener = null;
        const r = await startDiscord();
        if (!r.ok) {
          aba?.close();
          b.disabled = false;
          main.querySelector<HTMLElement>('[data-rk-fb]')!.innerHTML = `<span class="bad">${esc(r.status === 0 ? 'Sem conexão com o servidor agora.' : r.error)}</span>`;
          return;
        }
        // Pop-up bloqueado: o Discord abre nesta aba mesmo (a volta trata o resultado aqui).
        if (!aba || aba.closed) return void (location.href = r.data.url);
        aba.location.href = r.data.url;
        esperarDiscord(r.data.url);
      });
      return;
    }
    main.innerHTML = casca(`<h1>🏅 Ranked</h1>
      ${ultimaHtml(me)}
      ${situacaoHtml(me)}
      ${chips(me.league)}
      <div data-rk-fila>${filaHtml()}</div>
      <p class="fine">Você joga como <b>${esc(acc.nickname)}</b>${me.discord.name ? ` (Discord: ${esc(me.discord.name)})` : ''} · ${me.record.wins} V · ${me.record.losses} D${me.record.draws ? ` · ${me.record.draws} E` : ''} no ranked.</p>
      ${grupoHtml(me)}
      ${ligasLink()}
      ${regrasHtml()}`);
    wireFila();
  }

  /** O Discord abriu em outra aba: esta fica esperando a volta (que chega pelo canal). */
  function esperarDiscord(url: string) {
    pararDeOuvir();
    pararDeOuvir = ouvirVoltaDiscord((motivo) => {
      if (!alive) return;
      pararDeOuvir();
      pararDeOuvir = () => {};
      entrar = codigoDeLogin(motivo);
      pendente = null;
      aviso = entrar ? null : mensagemDiscord(motivo);
      window.focus();
      void load();
    });
    const fila = main.querySelector<HTMLElement>('.rk-fila');
    if (fila)
      fila.innerHTML = `<p class="rk-fila-tit"><span class="rk-spin" aria-hidden="true"></span> Continue no Discord, na aba que abriu.</p>
        <p class="muted">Quando terminar lá, esta tela atualiza sozinha.</p>
        <a class="btn" href="${esc(url)}" target="_blank" rel="noopener">Abrir o Discord de novo</a>`;
  }

  /** Esse Discord já tem conta: entrar nela neste aparelho, levando ou não o histórico do apelido atual. */
  function drawEntrar(code: string, p: LoginPendente) {
    const tem = p.history > 0;
    main.innerHTML = casca(`<h1>🏅 Esse Discord já tem conta</h1>
      <p class="lead">O seu Discord está vinculado à conta <b>${esc(p.nickname)}</b>. Neste aparelho você está como <b>${esc(p.current)}</b>${
        tem ? `, com ${p.history} resultado${p.history === 1 ? '' : 's'} no ranking` : ''
      }.</p>
      <div class="rk-fila">
        ${tem ? `<button class="btn primary big" data-entrar="juntar">Entrar e juntar o histórico</button>` : ''}
        <button class="btn ${tem ? '' : 'primary big'}" data-entrar="so">${tem ? 'Só entrar' : `Entrar como ${esc(p.nickname)}`}</button>
        <button class="btn" data-entrar="nao">Agora não</button>
        <p class="feedback" role="status" data-rk-fb></p></div>
      ${
        tem
          ? `<p class="fine"><b>Juntar</b>: as diárias e os 1x1 de <b>${esc(p.current)}</b> passam para <b>${esc(p.nickname)}</b> e o apelido ${esc(p.current)} deixa de existir
              (não dá para desfazer). Onde as duas contas jogaram a mesma diária, vale a de ${esc(p.nickname)}.
              <b>Só entrar</b>: ${esc(p.current)} fica como está, mas sai deste aparelho — para voltar a ela, só com a chave de acesso (em <a href="#/conta">Conta</a>).
              Se este aparelho ou a conta ${esc(p.current)} não são seus, não junte.</p>`
          : ''
      }`);
    const fb = main.querySelector<HTMLElement>('[data-rk-fb]')!;
    main.querySelectorAll<HTMLButtonElement>('[data-entrar]').forEach((b) =>
      b.addEventListener('click', async () => {
        const modo = b.dataset.entrar;
        if (modo === 'nao') {
          entrar = pendente = null;
          return void load();
        }
        if (modo === 'juntar' && !(await confirmar(`Juntar o histórico de “${p.current}” em “${p.nickname}”? Não dá para desfazer.`, { ok: 'Juntar', perigo: true }))) return;
        if (!alive) return;
        main.querySelectorAll<HTMLButtonElement>('[data-entrar]').forEach((x) => (x.disabled = true));
        const r = await discordLogin(code, modo === 'juntar');
        if (!alive) return;
        if (!r.ok) {
          main.querySelectorAll<HTMLButtonElement>('[data-entrar]').forEach((x) => (x.disabled = false));
          fb.innerHTML = `<span class="bad">${esc(r.status === 0 ? 'Sem conexão com o servidor agora.' : r.error)}</span>`;
          return;
        }
        entrar = pendente = null;
        me = null;
        aviso = { ok: true, text: r.data.merged ? `Pronto: você entrou como ${r.data.nickname} e o histórico foi juntado.` : `Pronto: você entrou como ${r.data.nickname}.` };
        void load();
      }),
    );
  }

  function wireFila() {
    main.querySelector('[data-act="rk-buscar"]')?.addEventListener('click', () => {
      buscando = true;
      aviso = null;
      const desde = Date.now();
      main.querySelector<HTMLElement>('[data-rk-fila]')!.innerHTML = filaHtml();
      wireFila();
      const bater = async () => {
        if (!alive || !buscando) return;
        const r = await queueBeat();
        if (!alive || !buscando) return;
        if (!r.ok) {
          // 401/403 não se resolvem tentando de novo; o resto (rede, 429, 503) espera e tenta.
          if (r.status === 401 || r.status === 403) {
            buscando = false;
            main.querySelector<HTMLElement>('[data-rk-fila]')!.innerHTML = filaHtml();
            wireFila();
            main.querySelector<HTMLElement>('[data-rk-fb]')!.innerHTML = `<span class="bad">${esc(r.error)}</span>`;
            return;
          }
          poll = window.setTimeout(bater, 4000);
          return;
        }
        if (r.data.status === 'matched') {
          buscando = false; // a sala já existe: não sair da fila ao deixar esta tela
          location.hash = `#/1x1/${r.data.code}`;
          return;
        }
        const info = main.querySelector<HTMLElement>('[data-rk-fila-info]');
        if (info) info.textContent = r.data.inQueue > 1 ? 'Tem gente na fila: procurando um adversário do seu nível…' : 'Você é o único na fila agora. Deixe esta tela aberta: a partida abre sozinha.';
        poll = window.setTimeout(bater, r.data.pollMs);
      };
      window.clearInterval(relogio);
      relogio = window.setInterval(() => {
        const el = main.querySelector<HTMLElement>('[data-rk-espera]');
        if (el) el.textContent = `${Math.floor((Date.now() - desde) / 1000)}s`;
      }, 1000);
      void bater();
    });
    main.querySelector('[data-act="rk-cancelar"]')?.addEventListener('click', () => {
      sairDaFila();
      main.querySelector<HTMLElement>('[data-rk-fila]')!.innerHTML = filaHtml();
      wireFila();
    });
  }

  /** Esta é a aba que o Discord abriu: se a aba do Trivia ainda espera, ela trata o resultado e esta fecha. */
  async function voltaDoDiscord(motivo: string) {
    main.innerHTML = casca('<h1>🏅 Ranked</h1><p class="muted">Voltando para o Trivia VLR…</p>');
    const outra = await avisarVoltaDiscord(motivo);
    if (!alive) return;
    if (!outra) return void load();
    window.close();
    // Se o navegador não deixou fechar:
    main.innerHTML = casca(`<h1>✅ Pronto!</h1>
      <p class="lead">Pode fechar esta aba: a outra aba do Trivia VLR já foi atualizada.</p>
      <button class="btn" data-act="rk-continuar">Continuar nesta aba</button>`);
    main.querySelector('[data-act="rk-continuar"]')!.addEventListener('click', () => void load());
  }

  async function load() {
    draw();
    if (!getAccount()) return;
    if (entrar && !pendente) {
      const p = await discordPending(entrar);
      if (!alive) return;
      if (p.ok) pendente = p.data;
      else {
        entrar = null;
        aviso = p.status === 0 ? mensagemDiscord('erro') : mensagemDiscord('expirou');
      }
    }
    const r = await getRankedMe();
    if (!alive) return;
    if (!r.ok) {
      main.innerHTML = casca(`<h1>🏅 Ranked</h1><p class="muted">${esc(r.status === 0 ? 'Sem conexão com o servidor agora.' : r.error)}</p>
        <button class="btn primary" data-act="rk-retry">Tentar de novo</button>`);
      main.querySelector('[data-act="rk-retry"]')!.addEventListener('click', () => void load());
      return;
    }
    me = r.data;
    draw();
  }

  if (motivoDiscord) void voltaDoDiscord(motivoDiscord);
  else void load();
  return () => {
    alive = false;
    pararDeOuvir();
    window.clearInterval(relogio);
    sairDaFila();
  };
}
