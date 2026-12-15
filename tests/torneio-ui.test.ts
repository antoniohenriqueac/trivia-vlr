import { describe, expect, it } from 'vitest';
import { abrirSala, aplicarResultado, iniciar, inscrever, novoTorneio, semSala, torneioPublico, type Torneio } from '../src/game/torneio';
import { FilaComAtraso } from '../src/online/torneio';
import { chaveDaTela, chaveHtml, goHtml, meusTorneiosHtml, ondeDoGo, torneioHtml, type EstadoTela } from '../src/ui/torneio';
import { telaHtml, telasHtml } from '../src/ui/torneio-telas';

const T0 = Date.parse('2026-12-15T18:00:00Z');
const e: EstadoTela = { entrando: null, erro: '', ocupado: false, confirmarCancelar: false, temConta: true };
function com(n: number): Torneio {
  const t = novoTorneio({ code: 'ABCDEF', nome: 'Copa <b>', dono: { id: 'dono', nick: 'Dono' }, vagas: 8, finalMd3: true, now: T0 });
  for (let i = 0; i < n; i++) inscrever(t, { id: `p${i}`, nick: `J${i}` }, T0);
  return t;
}
function andando(n: number): Torneio {
  const t = com(n);
  iniciar(t, Array.from({ length: n }, (_, i) => i), T0);
  semSala(t).forEach(({ fase, jogo }, k) => abrirSala(t, fase, jogo, `SALA${k}${k}`, T0));
  return t;
}

describe('telas do campeonato', () => {
  it('inscrições: o organizador vê começar e remover; quem chega vê "quero jogar"', () => {
    const t = com(3);
    const dono = torneioHtml(torneioPublico(t, 'dono', T0), e);
    expect(dono).toContain('Copa &lt;b&gt;');
    expect(dono).toContain('data-tn="iniciar"');
    expect(dono).toContain('data-tn-remover="J0"');
    expect(dono).toContain('a chave tem 4 vagas (1 passa direto');
    const novo = torneioHtml(torneioPublico(t, 'x', T0), e);
    expect(novo).toContain('data-tn="inscrever"');
    expect(novo).not.toContain('data-tn="iniciar"');
    expect(torneioHtml(torneioPublico(t, 'p1', T0), e)).toContain('data-tn="sair"');
    expect(torneioHtml(torneioPublico(t, null, T0), { ...e, temConta: false })).toContain('Entre na sua conta');
    expect(torneioHtml(torneioPublico(com(1), 'dono', T0), e)).toMatch(/data-tn="iniciar"[^>]* disabled/);
  });

  it('em andamento: a chave, a sua partida e o link das partidas ao vivo', () => {
    const t = andando(4);
    const eu = torneioPublico(t, 'p0', T0);
    const html = torneioHtml(eu, { ...e, entrando: 3 });
    expect(html).toContain('Sua partida está pronta: contra <b>J3</b>');
    expect(html).toContain('Entrando em 3…');
    expect(html).toContain('#/torneio/ABCDEF/telas');
    expect(chaveHtml(eu).match(/tn-jogo-vivo/g)).toHaveLength(2);
    expect(chaveHtml(eu)).toContain('melhor de 3');
    // Quem é de fora vê a chave, sem a partida nem as telas.
    const fora = torneioHtml(torneioPublico(t, null, T0), e);
    expect(fora).not.toContain('data-tn="entrar"');
    expect(fora).not.toContain('/telas');
    expect(chaveDaTela(eu, e)).not.toBe(chaveDaTela(eu, { ...e, entrando: 2 }));
  });

  it('encerrado mostra o campeão; quem passa direto não aparece como W.O.', () => {
    const t = andando(3);
    expect(chaveHtml(torneioPublico(t, null, T0))).toContain('passa direto');
    aplicarResultado(t, 'SALA00', 0, false, false, T0);
    for (let k = 0; k < 2; k++) {
      const [x] = semSala(t);
      abrirSala(t, x.fase, x.jogo, `FINAL${k}`, T0);
      aplicarResultado(t, `FINAL${k}`, 0, false, false, T0);
    }
    const html = torneioHtml(torneioPublico(t, null, T0), e);
    expect(t.status).toBe('encerrado');
    expect(html).toContain('tn-campeao');
    expect(html).toContain('<b>J0</b>');
  });

  it('largada manual: o organizador vê o GO de cada partida; o jogador vê que espera', () => {
    const t = novoTorneio({ code: 'ABCDEF', nome: 'Copa', dono: { id: 'dono', nick: 'Dono' }, vagas: 8, finalMd3: false, manual: true, now: T0 });
    for (let i = 0; i < 4; i++) inscrever(t, { id: `p${i}`, nick: `J${i}` }, T0);
    expect(torneioHtml(torneioPublico(t, 'dono', T0), e)).toContain('Largada manual');
    iniciar(t, [0, 1, 2, 3], T0);
    const dono = torneioHtml(torneioPublico(t, 'dono', T0), e);
    expect(dono).toContain('data-tn-go="0,0"');
    expect(dono).toContain('data-tn-go="0,1"');
    expect(dono).toContain('GO em todas (2)');
    expect(dono).toContain('data-tn-largada="auto"');
    expect(dono.match(/esperando o GO/g)).toHaveLength(2);
    const jogador = torneioHtml(torneioPublico(t, 'p0', T0), e);
    expect(jogador).toContain('esperando o organizador dar o GO');
    expect(jogador).not.toContain('data-tn-go');
    expect(goHtml(torneioPublico(t, 'p0', T0))).toBe('');
    expect([ondeDoGo('1,0'), ondeDoGo('todas')]).toEqual([{ fase: 1, jogo: 0 }, undefined]);
    // Na automática, só o aviso e a troca.
    delete t.manual;
    const auto = goHtml(torneioPublico(t, 'dono', T0));
    expect(auto).toContain('Largada automática');
    expect(auto).toContain('data-tn-largada="manual"');
    expect(auto).not.toContain('data-tn-go');
  });

  it('lista os campeonatos do organizador', () => {
    expect(meusTorneiosHtml([])).toBe('');
    expect(meusTorneiosHtml([{ code: 'ABCDEF', nome: 'Copa', status: 'andamento', inscritos: 1, criadoEm: T0 }])).toContain('1 inscrito<');
  });

  it('miniatura de uma partida esperando jogador e a tela inteira', () => {
    const t = andando(4);
    const view: any = {
      t: 'state', serverNow: T0, code: 'SALA00', mode: 'duelo', phase: 'waiting', matchNo: 1, you: 0, spectator: true, torneio: 'ABCDEF', prazo: T0 + 60_000,
      players: [{ nickname: 'J0', ready: false, connected: true }, { nickname: 'J<3', ready: false, connected: false }],
      startsAt: null, endsAt: null, game: null, result: null, rematch: [], kind: 'live', avatars: [null, null],
    };
    const tela = { sala: 'SALA00', fase: 0, jogo: 0, view };
    const html = telaHtml(tela, 2);
    expect(html).toContain('href="#/assistir/SALA00"');
    expect(html).toContain('Esperando J&lt;3…');
    expect(html).toContain('Semifinal');
    const inteira = telasHtml({ torneio: torneioPublico(t, 'dono', T0), telas: [tela] }, 15);
    expect(inteira).toContain('Tela com 15 s de atraso');
    expect(inteira).toContain('<option value="15" selected>');
    expect(telasHtml({ torneio: torneioPublico(t, 'dono', T0), telas: [] }, 0)).toContain('Nenhuma partida em curso');
  });
});

describe('fila com atraso', () => {
  it('devolve o estado mais novo que já tem a idade pedida', () => {
    const f = new FilaComAtraso<string>();
    expect(f.em(0, 0)).toBeNull();
    f.por('a', 1000);
    f.por('b', 3000);
    f.por('c', 5000);
    expect(f.em(5000, 0)?.v).toBe('c');
    expect(f.em(5000, 2000)?.v).toBe('b');
    expect(f.em(5999, 3000)?.v).toBe('a');
    // Ainda sem nada velho o bastante: o mais antigo.
    expect(f.em(5000, 10_000)?.v).toBe('a');
    f.por('d', 200_000);
    expect(f.em(200_000, 60_000)?.v).toBe('d');
  });
});
