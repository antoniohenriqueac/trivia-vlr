import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';
import { players } from '../server/data/players.ts';
import { top5Rounds } from '../server/data/top5.ts';
import { mmTemas } from '../server/data/maiormenor.ts';
import ltItens from '../server/data/linha-do-tempo.json' with { type: 'json' };
import trajetorias from '../server/data/trajetoria.json' with { type: 'json' };
import mapasGabarito from '../server/data/mapas.json' with { type: 'json' };
import habilidadesDia from '../server/data/habilidades-dia.json' with { type: 'json' };
import frasesDia from '../server/data/frases-dia.json' with { type: 'json' };

/**
 * Trava do build: o conteúdo dos jogos (perguntas, respostas, jogador secreto, Top 5 e
 * Maior ou menor) vive só no servidor (server/data). Se algum pedaço dele aparecer no que
 * vai para o GitHub Pages (dist/), o `vite build` FALHA — e com ele o CI (deploy.yml roda
 * `npm run build` em todo PR e push na main).
 *
 * As "agulhas" procuradas são marcas que só existem nos dados e nunca no código do site:
 * ids das perguntas, o campo `rarity_estimated` dos JSON, enunciados das perguntas, datas de
 * nascimento dos pro players e ids das rodadas do Top 5 / temas do Maior ou menor.
 */

export interface Needle {
  /** O que é (aparece na mensagem de erro). */
  kind: string;
  text: string;
}

interface CategoryJson {
  id: string;
  prompts: { id: string; question: string }[];
}

const CATEGORIES_DIR = fileURLToPath(new URL('../server/data/categories/', import.meta.url));

function categoryFiles(): CategoryJson[] {
  return readdirSync(CATEGORIES_DIR)
    .filter((f) => f.endsWith('.json'))
    .map((f) => JSON.parse(readFileSync(join(CATEGORIES_DIR, f), 'utf8')) as CategoryJson);
}

/** Todas as marcas do conteúdo que não podem ir para o bundle do site. */
export function collectNeedles(): Needle[] {
  const out: Needle[] = [{ kind: 'campo dos JSON da Trivia', text: 'rarity_estimated' }];
  for (const c of categoryFiles()) {
    for (const p of c.prompts) {
      // Entre aspas: "mapas-01" (id solto) não aparece no código do site.
      for (const q of ['"', "'", '`']) out.push({ kind: 'id de pergunta', text: `${q}${p.id}${q}` });
      out.push({ kind: 'enunciado de pergunta', text: p.question });
    }
  }
  for (const p of players) {
    // Datas de nascimento (o atributo "idade" só sai do servidor já calculado, palpite a palpite).
    for (const q of ['"', "'"]) out.push({ kind: `nascimento de ${p.nome}`, text: `${q}${p.nascimento}${q}` });
  }
  for (const r of top5Rounds) for (const q of ['"', "'"]) out.push({ kind: 'id de rodada do Top 5', text: `${q}${r.id}${q}` });
  for (const t of mmTemas) for (const q of ['"', "'"]) out.push({ kind: 'id de tema do Maior ou menor', text: `${q}${t.id}${q}` });
  // Linha do tempo: os ids e as datas dos itens (o site recebe só nome e tipo, e a data no fim).
  for (const i of ltItens as { id: string; data: string }[]) {
    for (const q of ['"', "'"]) out.push({ kind: 'item da Linha do tempo', text: `${q}${i.id}${q}` }, { kind: `data de ${i.id}`, text: `${q}${i.data}${q}` });
  }
  // Trajetória: o primeiro time da carreira de cada jogador (times de começo de carreira não aparecem em nenhum outro lugar do site).
  for (const j of trajetorias as { id: string; times: { time: string }[] }[]) {
    const t = j.times[0].time;
    if (t.length >= 10) for (const q of ['"', "'"]) out.push({ kind: `carreira de ${j.id}`, text: `${q}${t}${q}` });
  }
  // Mapas: o nome neutro de cada foto só existe no gabarito do servidor (o site recebe uma por rodada).
  for (const f of (mapasGabarito as { fotos: { foto: string }[] }).fotos) out.push({ kind: 'foto do gabarito de Mapas', text: f.foto });
  // As fotos novas (fora do jogo, só na ferramenta do dono) também só existem no servidor.
  for (const f of (mapasGabarito as { candidatas?: { foto: string }[] }).candidatas ?? []) out.push({ kind: 'foto nova de Mapas (fora do jogo)', text: f.foto });
  // Habilidade do dia: o texto inteiro de cada descrição (o site recebe só as palavras já reveladas, uma a uma).
  for (const h of habilidadesDia as { id: string; descricao: string }[]) out.push({ kind: `descrição da habilidade ${h.id}`, text: h.descricao });
  // Frase do dia: a fala (original e tradução) é o conteúdo do jogo, só o servidor manda a do dia.
  for (const f of frasesDia as { id: string; en: string; pt: string }[]) {
    out.push({ kind: `fala ${f.id} (inglês)`, text: f.en });
    out.push({ kind: `fala ${f.id} (tradução)`, text: f.pt });
  }
  return out;
}

/**
 * Procura as agulhas no texto. Também procura a versão com escapes \uXXXX (o minificador
 * pode escapar acentos dentro de strings).
 */
export function findLeaks(code: string, needles: Needle[]): Needle[] {
  const escaped = (s: string) => s.replace(/[^\x20-\x7e]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
  return needles.filter((n) => code.includes(n.text) || code.includes(escaped(n.text)));
}

export interface Leak {
  file: string;
  needles: Needle[];
}

/** Arquivos de texto em `dir` (recursivo) que carregam alguma agulha. */
export function scanDir(dir: string, needles: Needle[] = collectNeedles()): Leak[] {
  const leaks: Leak[] = [];
  const walk = (d: string) => {
    for (const name of readdirSync(d)) {
      const path = join(d, name);
      if (statSync(path).isDirectory()) walk(path);
      else if (/\.(m?js|html|json|css|map|txt|webmanifest|svg|xml)$/i.test(name)) {
        const found = findLeaks(readFileSync(path, 'utf8'), needles);
        if (found.length) leaks.push({ file: relative(dir, path), needles: found });
      }
    }
  };
  walk(dir);
  return leaks;
}

export function describeLeaks(leaks: Leak[]): string {
  const lines = leaks.flatMap((l) => [
    `  ${l.file}:`,
    ...l.needles.slice(0, 5).map((n) => `    - ${n.kind}: ${n.text.slice(0, 80)}`),
    ...(l.needles.length > 5 ? [`    … e mais ${l.needles.length - 5}`] : []),
  ]);
  return [
    'Dados do jogo (respostas/gabarito) apareceram no bundle do site. Eles devem ficar só no servidor (server/data).',
    'Algum módulo de src/ importou server/data ou um JSON de categorias?',
    ...lines,
  ].join('\n');
}

/**
 * Plugin do Vite: confere cada chunk/asset gerado e, no fim, a pasta de saída inteira
 * (inclui o que vem de public/). Qualquer vazamento derruba o build.
 */
export function bundleGuard(): Plugin {
  let outDir = 'dist';
  let needles: Needle[] = [];
  return {
    name: 'trivia-vlr:bundle-guard',
    apply: 'build',
    configResolved(config) {
      outDir = join(config.root, config.build.outDir);
    },
    buildStart() {
      needles = collectNeedles();
      if (needles.length < 50) this.error('bundle-guard: poucas marcas encontradas em server/data — o caminho mudou?');
    },
    generateBundle(_opts, bundle) {
      const leaks: Leak[] = [];
      for (const [file, out] of Object.entries(bundle)) {
        const code = out.type === 'chunk' ? out.code : typeof out.source === 'string' ? out.source : new TextDecoder().decode(out.source);
        const found = findLeaks(code, needles);
        if (found.length) leaks.push({ file, needles: found });
      }
      if (leaks.length) this.error(describeLeaks(leaks));
    },
    closeBundle() {
      const leaks = scanDir(outDir, needles);
      if (leaks.length) throw new Error(describeLeaks(leaks));
    },
  };
}
