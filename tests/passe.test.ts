import { describe, expect, it } from 'vitest';
import { pixelDoNick } from '../src/game/avatar';
import { CONJUNTOS_PIXEL, ESPECIAIS_PIXEL, PECAS_PIXEL, PIXEL_PADRAO, POSES_PIXEL, lerPixel, pixelAleatorio, vestirConjunto, type BonecoPixel, type ItemPixel } from '../src/game/avatar-pixel';
import {
  MISSOES_DIA,
  MISSOES_SEMANA,
  NIVEL_DO_PREMIO,
  PONTOS_MISSAO_DIA,
  PONTOS_MISSAO_SEMANA,
  PONTOS_POR_NIVEL,
  TRILHA,
  idPremio,
  missoesDaSemana,
  missoesDoDia,
  nivelDoPasse,
  nomePremio,
  premiosDoBoneco,
  premiosFaltando,
  progressoMissao,
  soComOQueTenho,
  type FeitoPasse,
  JOGOS_DE_ACERTO,
  jogosDoDia,
  NOVOS_NO_RODIZIO,
  ARMA_NO_RODIZIO,
  NIVEL_FINAL,
  PREMIOS,
  PREMIO_FINAL,
  premiosAteNivel,
  proximoPremio,
  FRASE_NO_RODIZIO,
  RANKING_NO_RODIZIO,
} from '../src/game/passe';
import { addDays } from '../src/game/daily';
import type { Passe } from '../src/online/passe';
import { faltaHtml, passeHtml } from '../src/ui/passe';

describe('trilha do passe', () => {
  it('cada prêmio existe no catálogo e aparece uma vez só', () => {
    expect(new Set(TRILHA.map(idPremio)).size).toBe(TRILHA.length);
    for (const p of TRILHA) {
      if (p.tipo === 'peca') expect((PECAS_PIXEL[p.peca] as readonly ItemPixel[]).some((x) => x.arq === p.arq), p.arq).toBe(true);
      else if (p.tipo === 'pose') expect(POSES_PIXEL.some((x) => x.id === p.id && !x.soEspecial), p.id).toBe(true);
      else expect(ESPECIAIS_PIXEL.some((x) => x.id === p.id && !x.exclusivo), p.id).toBe(true);
      expect(nomePremio(p)).not.toBe('');
    }
  });

  it('sobra o básico livre em toda aba: dá para montar um boneco sem passe', () => {
    for (const k of ['cabelo', 'cabeca', 'roupa', 'calca', 'tenis', 'costas'] as const) {
      const livres = (PECAS_PIXEL[k] as readonly ItemPixel[]).filter((x) => !NIVEL_DO_PREMIO.has(`px:${k}:${x.arq}`));
      expect(livres.length, k).toBeGreaterThanOrEqual(2);
    }
    expect(premiosDoBoneco(PIXEL_PADRAO)).toEqual([]);
    // Pele e fundo nunca são do passe.
    expect([...NIVEL_DO_PREMIO.keys()].some((id) => id.startsWith('px:pele') || id.startsWith('px:fundo'))).toBe(false);
  });

  it('as poses e o personagem ficam nos níveis redondos; o nível sai dos pontos', () => {
    expect(TRILHA.map((p, i) => (p.tipo === 'peca' ? 0 : i + 1)).filter(Boolean)).toEqual([10, 20, 30, 50, 60]);
    expect(nivelDoPasse(0)).toBe(0);
    expect(nivelDoPasse(PONTOS_POR_NIVEL - 1)).toBe(0);
    expect(nivelDoPasse(PONTOS_POR_NIVEL * 3 + 40)).toBe(3);
    expect(nivelDoPasse(1e9)).toBe(NIVEL_FINAL);
    // O prêmio final fica no nível 100, depois do fim da trilha; os níveis do meio ainda não têm prêmio.
    expect(NIVEL_DO_PREMIO.get(idPremio(PREMIO_FINAL))).toBe(100);
    expect(premiosAteNivel(99)).toHaveLength(TRILHA.length);
    expect(premiosAteNivel(100).at(-1)).toEqual(PREMIO_FINAL);
    expect(proximoPremio(TRILHA.length)?.nivel).toBe(100);
  });
});

describe('o que um boneco usa do passe', () => {
  const com = (o: Partial<BonecoPixel>): BonecoPixel => ({ ...PIXEL_PADRAO, ...o });
  const idx = (k: 'cabeca' | 'roupa' | 'costas', arq: string) => (PECAS_PIXEL[k] as readonly ItemPixel[]).findIndex((x) => x.arq === arq);

  it('peças vestidas, pose e corpo inteiro; o que é básico não entra', () => {
    const b = com({ roupa: idx('roupa', 'roupa-blazer'), cabeca: idx('cabeca', 'cabeca-bone'), pose: POSES_PIXEL.findIndex((p) => p.id === 'danca') });
    expect(premiosDoBoneco(b).sort()).toEqual(['px:pose:danca', 'px:roupa:roupa-blazer']);
    expect(premiosFaltando(b, ['px:pose:danca'])).toEqual(['px:roupa:roupa-blazer']);
    expect(premiosFaltando(b, new Set(['px:pose:danca', 'px:roupa:roupa-blazer']))).toEqual([]);
  });

  it('com o corpo inteiro só conta o que ele veste; a pose só dele não é do passe', () => {
    const b = com({ especial: 1, roupa: idx('roupa', 'roupa-blazer'), costas: idx('costas', 'costas-barra'), veste: 4 });
    expect(premiosDoBoneco(b).sort()).toEqual(['px:costas:costas-barra', 'px:especial:marombeiro']);
    const soca = lerPixel('av:x:6.0.0.0.0.0.0.0~0.5.2')!;
    // O Soca Fofo é o prêmio final do passe; a dança só dele vem junto e não é prêmio.
    expect(premiosDoBoneco(soca)).toEqual(['px:especial:soca-fofo']);
  });

  it('"só com o que tenho" troca o que falta por peça livre e mantém o que a conta tem', () => {
    const hacker = vestirConjunto(PIXEL_PADRAO, CONJUNTOS_PIXEL.find((c) => c.id === 'hacker')!);
    expect(premiosFaltando(hacker, []).length).toBeGreaterThan(0);
    const limpo = soComOQueTenho({ ...hacker, pose: 1 }, ['px:roupa:roupa-circuito']);
    expect(premiosFaltando(limpo, ['px:roupa:roupa-circuito'])).toEqual([]);
    expect(limpo.roupa).toBe(hacker.roupa);
    expect(limpo.pose).toBeUndefined();
    for (let i = 0; i < 200; i++) {
      let s = i + 1;
      const rand = () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
      expect(premiosFaltando(soComOQueTenho(pixelAleatorio(rand), [], rand), [])).toEqual([]);
    }
    const marombeiro = vestirConjunto(PIXEL_PADRAO, CONJUNTOS_PIXEL.find((c) => c.id === 'marombeiro')!);
    expect(soComOQueTenho(marombeiro, []).especial).toBeUndefined();
  });

  it('o boneco sorteado pelo apelido pode vestir peça do passe (o servidor guarda como dele)', () => {
    const usados = ['Ana', 'Beto', 'Caio', 'Duda', 'Edu', 'Fabi', 'Gui', 'Hugo'].flatMap((n) => premiosDoBoneco(pixelDoNick(n)));
    expect(usados.every((id) => NIVEL_DO_PREMIO.has(id))).toBe(true);
  });
});

describe('missão de acerto do dia', () => {
  const dias = Array.from({ length: 60 }, (_, i) => addDays('2026-12-01', i));

  it('2 jogos diferentes, que mudam todo dia (também na virada do rodízio)', () => {
    const jogos = Object.keys(JOGOS_DE_ACERTO);
    expect(jogos).toEqual(['jogador', 'top5', 'linha', 'conexoes', 'trajetoria', 'agente', 'habilidade', 'arma', 'frase', 'rankingdia']);
    for (let i = 0; i < dias.length; i++) {
      const [a, b] = jogosDoDia(dias[i]);
      expect(a).not.toBe(b);
      if (i) expect(jogosDoDia(dias[i - 1]), dias[i]).not.toEqual([a, b]);
    }
  });

  it('até 17/12/2026 o rodízio é o antigo (5 jogos, todo par em 10 dias); em 18/12, os 7 jogos', () => {
    expect(NOVOS_NO_RODIZIO).toBe('2026-12-18');
    // As missões de dias que já passaram não mudam.
    expect(jogosDoDia('2026-12-16')).toEqual(['top5', 'conexoes']);
    expect(jogosDoDia('2026-12-17')).toEqual(['top5', 'linha']);
    const antes = Array.from({ length: 10 }, (_, i) => addDays('2026-12-01', i));
    expect(new Set(antes.map((d) => jogosDoDia(d).join('+'))).size).toBe(10);
    for (const d of antes) for (const j of jogosDoDia(d)) expect(['agente', 'habilidade']).not.toContain(j);
    expect(jogosDoDia('2026-12-18')).toEqual(['conexoes', 'trajetoria']);
    for (const j of jogosDoDia('2026-12-18')) expect(j).not.toBe('arma');
  });

  it('em 19/12/2026 entra a Arma do dia (8 jogos) e, a partir de 20/12, a Frase do dia: os 9 jogos, todo par em 36 dias', () => {
    expect(ARMA_NO_RODIZIO).toBe('2026-12-19');
    expect(FRASE_NO_RODIZIO).toBe('2026-12-20');
    for (const j of jogosDoDia(ARMA_NO_RODIZIO)) expect(j).not.toBe('frase');
    // A virada de fase não repete o par do dia anterior.
    expect(jogosDoDia(ARMA_NO_RODIZIO)).not.toEqual(jogosDoDia(NOVOS_NO_RODIZIO));
    expect(jogosDoDia(FRASE_NO_RODIZIO)).not.toEqual(jogosDoDia(ARMA_NO_RODIZIO));
    for (const j of jogosDoDia(FRASE_NO_RODIZIO)) expect(j).not.toBe('rankingdia');
  });

  it('a partir de 21/12/2026 entra o Ranking do dia: os 10 jogos, todo par em 45 dias, e a virada não repete o par', () => {
    expect(RANKING_NO_RODIZIO).toBe('2026-12-21');
    expect(jogosDoDia(RANKING_NO_RODIZIO)).not.toEqual(jogosDoDia(FRASE_NO_RODIZIO));
    const depois = Array.from({ length: 45 }, (_, i) => addDays(RANKING_NO_RODIZIO, i + 3));
    expect(new Set(depois.map((d) => jogosDoDia(d).join('+'))).size).toBe(45);
    for (const j of ['arma', 'frase', 'rankingdia']) expect(depois.some((d) => jogosDoDia(d).includes(j as never)), j).toBe(true);
  });

  it('o texto diz os 2 jogos do dia, com "ou" para 1 acerto e "e" para 2', () => {
    for (const d of dias) {
      const ms = missoesDoDia(d).find((m) => m.tipo === 'acertos')!;
      const [a, b] = jogosDoDia(d);
      expect(ms.jogos).toEqual([a, b]);
      expect(ms.texto).toBe(`Acerte ${JOGOS_DE_ACERTO[a]} ${ms.n === 2 ? 'e' : 'ou'} ${JOGOS_DE_ACERTO[b]} de hoje`);
    }
  });

  it('conta só acerto nos jogos da missão', () => {
    const ms = { id: 'x', tipo: 'acertos' as const, n: 2, texto: '', jogos: ['linha', 'conexoes'] as const };
    const f: FeitoPasse[] = [
      { dia: '2026-12-15', tipo: 'diaria', venceu: true, jogo: 'jogador' },
      { dia: '2026-12-15', tipo: 'diaria', venceu: true, jogo: 'linha' },
      { dia: '2026-12-15', tipo: 'diaria', venceu: false, jogo: 'conexoes' },
      { dia: '2026-12-15', tipo: 'diaria', venceu: true },
    ];
    expect(progressoMissao(ms, f, '2026-12-15', '2026-12-15')).toBe(1);
    expect(progressoMissao({ ...ms, jogos: undefined }, f, '2026-12-15', '2026-12-15')).toBe(2);
  });
});

describe('missões', () => {
  it('três por dia e três por semana, iguais para todo mundo e uma de cada grupo', () => {
    const d = missoesDoDia('2026-12-15');
    expect(d).toEqual(missoesDoDia('2026-12-15'));
    // A de acerto ganha os jogos e o texto do dia; o resto é a missão do sorteio como está.
    expect(d.map((m, i) => MISSOES_DIA[i].some((x) => x.id === m.id && x.n === m.n && x.tipo === m.tipo))).toEqual([true, true, true]);
    expect(d.filter((m) => m.tipo !== 'acertos').every((m) => MISSOES_DIA.flat().includes(m))).toBe(true);
    const s = missoesDaSemana('2026-12-14');
    expect(s.map((m, i) => MISSOES_SEMANA[i].includes(m))).toEqual([true, true, true]);
    // Ao longo de dois meses, toda missão do sorteio aparece.
    const vistas = new Set<string>();
    for (let i = 1; i <= 60; i++) for (const m of missoesDoDia(`2026-${i <= 30 ? '11' : '12'}-${String(((i - 1) % 30) + 1).padStart(2, '0')}`)) vistas.add(m.id);
    expect(vistas.size).toBe(MISSOES_DIA.flat().length);
    const ids = [...MISSOES_DIA.flat(), ...MISSOES_SEMANA.flat()].map((m) => m.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.every((id) => /^[ds]-[a-z0-9-]+$/.test(id))).toBe(true);
  });

  it('quem faz tudo sobe mais de um nível por dia, e a trilha dura semanas', () => {
    const porSemana = 7 * 3 * PONTOS_MISSAO_DIA + 3 * PONTOS_MISSAO_SEMANA;
    expect(porSemana / PONTOS_POR_NIVEL).toBeGreaterThan(7);
    expect((TRILHA.length * PONTOS_POR_NIVEL) / porSemana).toBeGreaterThan(6);
  });

  it('toda missão é de vencer', () => {
    for (const ms of [...MISSOES_DIA.flat(), ...MISSOES_SEMANA.flat()]) expect(ms.texto, ms.id).toMatch(/^(Vença|Acerte) /);
  });

  it('o progresso conta só vitórias, só no período da missão, e para no alvo', () => {
    const f: FeitoPasse[] = [
      { dia: '2026-12-14', tipo: 'diaria', venceu: true },
      { dia: '2026-12-15', tipo: 'diaria', venceu: true },
      { dia: '2026-12-15', tipo: 'diaria' },
      { dia: '2026-12-15', tipo: 'partida', venceu: true, rank: true },
      { dia: '2026-12-15', tipo: 'partida', rank: true },
      { dia: '2026-12-16', tipo: 'partida', venceu: true },
      { dia: '2026-12-17', tipo: 'partida' },
    ];
    const ms = (tipo: 'acertos' | 'vitorias' | 'vrank' | 'dias', n: number) => ({ id: 'x', tipo, n, texto: '' });
    expect(progressoMissao(ms('acertos', 3), f, '2026-12-15', '2026-12-15')).toBe(1);
    expect(progressoMissao(ms('acertos', 1), f, '2026-12-14', '2026-12-20')).toBe(1);
    expect(progressoMissao(ms('vitorias', 5), f, '2026-12-15', '2026-12-15')).toBe(1);
    expect(progressoMissao(ms('vitorias', 5), f, '2026-12-14', '2026-12-20')).toBe(2);
    expect(progressoMissao(ms('vrank', 5), f, '2026-12-14', '2026-12-20')).toBe(1);
    // Dia em que só perdeu não conta.
    expect(progressoMissao(ms('dias', 5), f, '2026-12-14', '2026-12-20')).toBe(3);
    expect(progressoMissao(ms('dias', 5), f, '2026-12-21', '2026-12-27')).toBe(0);
  });
});

describe('tela do passe', () => {
  const missao = (text: string, progress: number, n: number, points: number) => ({ id: text, text, n, progress, done: progress >= n, points });
  const p: Passe = {
    points: 245,
    level: 2,
    perLevel: 100,
    owned: [idPremio(TRILHA[0]), idPremio(TRILHA[1]), idPremio(TRILHA[5])],
    unlocked: [idPremio(TRILHA[1])],
    earned: [{ text: 'Jogue 1 jogo <diário>', points: 25 }],
    daily: { date: '2026-12-15', endsIn: 5 * 3_600_000 + 12 * 60_000, missions: [missao('Jogue 1 jogo diário', 1, 1, 25), missao('Jogue 2 partidas ao vivo', 1, 2, 25), missao('Vença 1 partida ao vivo', 0, 1, 25)] },
    weekly: { from: '2026-12-14', to: '2026-12-20', endsIn: 5 * 86_400_000, missions: [missao('Jogue em 4 dias diferentes', 2, 4, 75)] },
  };

  it('mostra nível, o que falta, as missões e o que acabou de sair', () => {
    const h = passeHtml(p, PIXEL_PADRAO);
    expect(h).toContain('Nível <b>2</b>');
    expect(h).toContain(`Faltam <b>55</b> pontos para o nível 3: <b>${nomePremio(TRILHA[2])}</b>`);
    expect(h).toContain('troca em 5h 12min');
    expect(h).toContain('troca em 5 dias');
    expect(h).toContain('1 de 2');
    expect(h).toContain('+75');
    expect(h).toContain('Jogue 1 jogo &lt;diário&gt; <b>+25</b>');
    expect(h).toContain(`Você liberou: <b>${nomePremio(TRILHA[1])}</b>`);
    expect(h.match(/class="ps-premio/g)!.length - h.match(/class="ps-premio-/g)!.length).toBe(PREMIOS.length);
    expect(h).toContain('Nível 100');
    expect(h).toContain('Personagem: Soca Fofo');
    expect(h.match(/✓ Liberado/g)).toHaveLength(2);
    expect(h.match(/✓ Já é seu/g)).toHaveLength(1);
    expect(h.match(/>Próximo</g)).toHaveLength(1);
  });

  it('no fim da trilha avisa que liberou tudo', () => {
    const h = passeHtml({ ...p, points: 99_999, level: NIVEL_FINAL, unlocked: [], earned: [] }, PIXEL_PADRAO);
    expect(h).toContain('Você liberou tudo');
    // No fim da trilha, mas antes do nível 100: o próximo prêmio é o final.
    expect(passeHtml({ ...p, points: TRILHA.length * PONTOS_POR_NIVEL + 10, level: TRILHA.length, unlocked: [], earned: [] }, PIXEL_PADRAO)).toContain('Próximo prêmio: <b>Personagem: Soca Fofo</b>, no nível 100');
    expect(h).toContain('width:100%');
    expect(h).not.toContain('ps-novo');
  });

  it('o tempo que falta', () => {
    expect(faltaHtml(30_000)).toBe('menos de 1 min');
    expect(faltaHtml(59 * 60_000)).toBe('59 min');
    expect(faltaHtml(26 * 3_600_000)).toBe('1 dia e 2h');
  });
});

describe('aviso da temporada nos jogos do VCT', () => {
  it('diz até quando valem os dados e que os times esperam a janela de transferências', async () => {
    const { avisoTemporadaHtml } = await import('../src/ui/html');
    const h = avisoTemporadaHtml();
    expect(h).toContain('temporada VCT 2026, até o Champions');
    expect(h).toContain('janela de transferências');
  });
});
