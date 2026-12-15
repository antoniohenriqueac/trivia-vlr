import { describe, expect, it } from 'vitest';
import {
  VAZIO,
  abrirSala,
  aplicarResultado,
  cancelar,
  comSala,
  darGo,
  esperandoGo,
  mudarLargada,
  desinscrever,
  iniciar,
  inscrever,
  lerNomeTorneio,
  nomeDaFase,
  novoTorneio,
  partidaDe,
  semSala,
  tamanhoDaChave,
  torneioPublico,
  TORNEIO_ENTRADA_MS,
  TORNEIO_INSCRICOES_MS,
  type Torneio,
} from '../src/game/torneio';

const T0 = Date.parse('2026-12-15T18:00:00Z');
function com(n: number, o: { vagas?: number; finalMd3?: boolean } = {}): Torneio {
  const t = novoTorneio({ code: 'ABCDEF', nome: 'Copa', dono: { id: 'dono', nick: 'Dono' }, vagas: o.vagas ?? 8, finalMd3: o.finalMd3 ?? false, now: T0 });
  for (let i = 0; i < n; i++) expect(inscrever(t, { id: `p${i}`, nick: `J${i}` }, T0).ok).toBe(true);
  return t;
}
const ordem = (n: number) => Array.from({ length: n }, (_, i) => i);
/** Abre sala para todo confronto pronto e devolve os códigos. */
function abrir(t: Torneio): string[] {
  return semSala(t).map(({ fase, jogo }) => {
    const sala = `S${fase}${jogo}${t.rodadas[fase][jogo].jogadas}`;
    expect(abrirSala(t, fase, jogo, sala, T0)).toBe(true);
    return sala;
  });
}

describe('campeonato: inscrições', () => {
  it('inscreve até encher, sem repetir, e só antes de começar', () => {
    const t = com(4, { vagas: 4 });
    expect(inscrever(t, { id: 'p0', nick: 'J0' }, T0).ok).toBe(true);
    expect(t.jogadores).toHaveLength(4);
    expect(inscrever(t, { id: 'x', nick: 'X' }, T0)).toEqual({ ok: false, erro: 'o campeonato está cheio' });
    expect(desinscrever(t, 'p3').ok).toBe(true);
    expect(t.jogadores.map((j) => j.id)).toEqual(['p0', 'p1', 'p2']);
    expect(iniciar(t, ordem(3), T0).ok).toBe(true);
    expect(inscrever(t, { id: 'x', nick: 'X' }, T0).ok).toBe(false);
    expect(desinscrever(t, 'p0').ok).toBe(false);
  });

  it('inscrições paradas há mais de um dia fecham sozinhas', () => {
    const t = com(1);
    const depois = T0 + TORNEIO_INSCRICOES_MS + 1;
    expect(inscrever(t, { id: 'x', nick: 'X' }, depois).ok).toBe(false);
    expect(torneioPublico(t, null, depois).status).toBe('cancelado');
  });

  it('o nome é limpo e tem limite', () => {
    expect(lerNomeTorneio('  Copa   do  Chat ')).toBe('Copa do Chat');
    expect(lerNomeTorneio('ab')).toBe('');
    expect(lerNomeTorneio('x'.repeat(41))).toBe('');
    expect(lerNomeTorneio(12)).toBe('');
  });
});

describe('campeonato: chave', () => {
  it('monta a chave na menor potência de 2 e não começa com sorteio errado', () => {
    expect([2, 3, 4, 5, 8, 9, 17, 32].map(tamanhoDaChave)).toEqual([2, 4, 4, 8, 8, 16, 32, 32]);
    const t = com(8);
    expect(iniciar(t, [0, 1, 2], T0).ok).toBe(false);
    expect(iniciar(t, [0, 0, 1, 2, 3, 4, 5, 6], T0).ok).toBe(false);
    expect(iniciar(t, ordem(8), T0).ok).toBe(true);
    expect(t.rodadas.map((r) => r.length)).toEqual([4, 2, 1]);
    expect(t.rodadas[0].map((c) => [c.a, c.b])).toEqual([[0, 7], [1, 6], [2, 5], [3, 4]]);
    expect(semSala(t)).toHaveLength(4);
    expect(com(1).status).toBe('inscricoes');
    expect(iniciar(com(1), [0], T0).ok).toBe(false);
  });

  it('com vaga sobrando, os primeiros do sorteio passam direto', () => {
    const t = com(5);
    iniciar(t, [4, 3, 2, 1, 0], T0);
    // Chave de 8: três passam direto; só um jogo na primeira fase.
    expect(t.rodadas[0].map((c) => [c.a, c.b, c.fim, c.wo ?? false])).toEqual([[4, VAZIO, true, true], [3, VAZIO, true, true], [2, VAZIO, true, true], [1, 0, false, false]]);
    expect(t.rodadas[1].map((c) => [c.a, c.b])).toEqual([[4, 3], [2, null]]);
    expect(semSala(t).map((x) => [x.fase, x.jogo])).toEqual([[0, 3], [1, 0]]);
  });

  it('joga até o campeão; resultado repetido ou de sala desconhecida não conta', () => {
    const t = com(4, { vagas: 4 });
    iniciar(t, ordem(4), T0);
    const [s0, s1] = abrir(t);
    expect(comSala(t)).toHaveLength(2);
    expect(aplicarResultado(t, 'OUTRA', 0, false, false, T0)).toBe(false);
    expect(aplicarResultado(t, s0, 1, false, false, T0)).toBe(true);
    expect(aplicarResultado(t, s0, 0, false, false, T0)).toBe(false);
    expect(t.rodadas[0][0]).toMatchObject({ fim: true, vencedor: 3, sala: null, vit: [0, 1] });
    expect(semSala(t)).toHaveLength(0);
    expect(aplicarResultado(t, s1, 0, false, false, T0)).toBe(true);
    expect([t.rodadas[1][0].a, t.rodadas[1][0].b]).toEqual([3, 1]);
    const [fim] = abrir(t);
    expect(aplicarResultado(t, fim, 0, false, false, T0 + 5)).toBe(true);
    expect([t.status, t.campeao, t.encerradoEm]).toEqual(['encerrado', 3, T0 + 5]);
    expect(semSala(t)).toEqual([]);
  });

  it('empate é jogado de novo; os dois sumindo, ninguém passa e o outro lado avança sem jogar', () => {
    const t = com(4, { vagas: 4 });
    iniciar(t, ordem(4), T0);
    const [s0, s1] = abrir(t);
    expect(aplicarResultado(t, s0, null, false, false, T0)).toBe(true);
    expect(t.rodadas[0][0]).toMatchObject({ fim: false, sala: null, jogadas: 1 });
    expect(semSala(t).map((x) => x.jogo)).toEqual([0]);
    const [de_novo] = abrir(t);
    expect(aplicarResultado(t, de_novo, null, true, true, T0)).toBe(true);
    expect(t.rodadas[0][0]).toMatchObject({ fim: true, vencedor: VAZIO, wo: true });
    // O vencedor do outro jogo fica sem adversário na final: é o campeão.
    expect(aplicarResultado(t, s1, 1, false, true, T0)).toBe(true);
    expect(t.rodadas[0][1].wo).toBe(true);
    expect([t.status, t.campeao]).toEqual(['encerrado', 2]);
  });

  it('final em melhor de 3 precisa de duas vitórias', () => {
    const t = com(2, { finalMd3: true });
    iniciar(t, ordem(2), T0);
    expect(t.rodadas[0][0].md).toBe(3);
    for (const v of [0, 1]) {
      const [s] = abrir(t);
      aplicarResultado(t, s, v, false, false, T0);
      expect(t.status).toBe('andamento');
    }
    const [s] = abrir(t);
    aplicarResultado(t, s, 1, false, false, T0);
    expect([t.status, t.campeao, t.rodadas[0][0].vit]).toEqual(['encerrado', 1, [1, 2]]);
  });

  it('cancelar fecha as salas e não deixa mais nada acontecer', () => {
    const t = com(4, { vagas: 4 });
    iniciar(t, ordem(4), T0);
    const [s0] = abrir(t);
    expect(cancelar(t, T0).ok).toBe(true);
    expect(aplicarResultado(t, s0, 0, false, false, T0)).toBe(false);
    expect(semSala(t)).toEqual([]);
    expect(cancelar(t, T0).ok).toBe(false);
  });
});

describe('campeonato: largada manual', () => {
  const manual = (n: number) => {
    const t = novoTorneio({ code: 'ABCDEF', nome: 'Copa', dono: { id: 'dono', nick: 'Dono' }, vagas: 8, finalMd3: true, manual: true, now: T0 });
    for (let i = 0; i < n; i++) inscrever(t, { id: `p${i}`, nick: `J${i}` }, T0);
    iniciar(t, ordem(n), T0);
    return t;
  };

  it('a sala só abre com o GO: uma partida de cada vez ou todas', () => {
    const t = manual(4);
    expect(semSala(t)).toEqual([]);
    expect(esperandoGo(t).map((x) => x.jogo)).toEqual([0, 1]);
    expect(darGo(t, 0, 1).ok).toBe(true);
    expect(semSala(t).map((x) => x.jogo)).toEqual([1]);
    expect(esperandoGo(t).map((x) => x.jogo)).toEqual([0]);
    expect(darGo(t, 0, 1).ok).toBe(false);
    expect(darGo(t, 3, 0).ok).toBe(false);
    expect(darGo(t).ok).toBe(true);
    expect(semSala(t)).toHaveLength(2);
    expect(darGo(t)).toEqual({ ok: false, erro: 'não há partida esperando o GO' });
  });

  it('cada partida da série e cada fase pede um GO novo; dá para trocar para automática', () => {
    const t = manual(4);
    darGo(t);
    const [s0, s1] = abrir(t);
    aplicarResultado(t, s0, 0, false, false, T0);
    aplicarResultado(t, s1, 0, false, false, T0);
    // A final (melhor de 3) está definida, mas espera o GO.
    expect(semSala(t)).toEqual([]);
    expect(esperandoGo(t).map((x) => [x.fase, x.jogo])).toEqual([[1, 0]]);
    darGo(t, 1, 0);
    const [f1] = abrir(t);
    aplicarResultado(t, f1, 0, false, false, T0);
    expect(t.rodadas[1][0].go).toBeUndefined();
    expect(semSala(t)).toEqual([]);
    expect(esperandoGo(t)).toHaveLength(1);
    expect(mudarLargada(t, false).ok).toBe(true);
    expect(semSala(t)).toHaveLength(1);
    expect(esperandoGo(t)).toEqual([]);
    expect(torneioPublico(t, null, T0).manual).toBe(false);
    expect(mudarLargada(t, true).ok).toBe(true);
    expect(torneioPublico(t, null, T0).manual).toBe(true);
  });

  it('sem a opção, a largada é automática', () => {
    const t = com(4, { vagas: 4 });
    iniciar(t, ordem(4), T0);
    expect(esperandoGo(t)).toEqual([]);
    expect(darGo(t).ok).toBe(false);
    expect(semSala(t)).toHaveLength(2);
  });
});

describe('campeonato: o que o site recebe', () => {
  it('sem ids de conta, com quem olha marcado e o prazo da sala', () => {
    const t = com(4, { vagas: 4 });
    iniciar(t, ordem(4), T0);
    abrir(t);
    const p = torneioPublico(t, 'p2', T0 + 10);
    expect(JSON.stringify(p)).not.toContain('"id"');
    expect([p.voce, p.dono, p.organizador, p.serverNow]).toEqual([2, false, 'Dono', T0 + 10]);
    expect(torneioPublico(t, 'dono', T0).dono).toBe(true);
    expect(torneioPublico(t, null, T0).voce).toBeNull();
    expect(p.rodadas[0][0].prazo).toBe(T0 + TORNEIO_ENTRADA_MS);
    expect(partidaDe(p, 2)?.sala).toBe('S010');
    expect(partidaDe(p, null)).toBeNull();
  });

  it('dá nome às fases', () => {
    expect([0, 1, 2, 3, 4].map((f) => nomeDaFase(f, 5))).toEqual(['Fase 1', 'Oitavas', 'Quartas', 'Semifinal', 'Final']);
  });
});
