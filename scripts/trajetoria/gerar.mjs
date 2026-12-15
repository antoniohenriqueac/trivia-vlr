// Monta a trajetória (times em ordem) de cada jogador a partir do bruto.json e grava o arquivo que
// o servidor lê: server/data/trajetoria.json. Regras (nada é preenchido de memória):
//  1. Passagem = sequência de partidas seguidas pelo mesmo time no histórico de partidas do VLR.gg.
//  2. Só vale passagem com MIN_PARTIDAS partidas ou mais (tira stand-in, showmatch e mix de um fim
//     de semana) E cujo time aparece na lista de times da página do jogador (Current/Past Teams),
//     sem a marca "stand-in". As duas listas são mantidas separadamente no VLR.gg: é a conferência.
//  3. Seleções (times só de eventos de nações, "ENC") não entram.
//  4. O time atual ("Current Teams") entra com qualquer número de partidas (≥ 1).
//  5. Jogador com passagem longa (DIVERGE_PARTIDAS+) por um time que NÃO está na lista de times fica
//     de fora (as duas listas divergem). Também fica de fora quem tem menos de MIN_TIMES passagens
//     ou a mesma sequência de times de outro jogador.
// Uso: node scripts/trajetoria/gerar.mjs <bruto.json>
import { readFileSync, writeFileSync } from 'node:fs';

const MIN_PARTIDAS = 5;
const DIVERGE_PARTIDAS = 15;
const MIN_TIMES = 3;
const bruto = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const norm = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '');
const SELECAO = /^ENC\b|Nations/i;

const out = [];
const fora = [];
for (const [id, j] of Object.entries(bruto)) {
  const lista = new Map();
  for (const t of j.times) {
    const standin = t.linhas.some((l) => /stand-?in/i.test(l));
    const k = norm(t.nome);
    lista.set(k, { atual: (lista.get(k)?.atual ?? false) || t.atual, ok: (lista.get(k)?.ok ?? false) || !standin });
  }
  // Sequências seguidas pelo mesmo time.
  const seqs = [];
  for (const [data, time, , evento] of j.partidas) {
    const u = seqs[seqs.length - 1];
    if (u && norm(u.time) === norm(time)) (u.ate = data), u.n++, u.eventos.add(evento);
    else seqs.push({ time, de: data, ate: data, n: 1, eventos: new Set([evento]) });
  }
  const ultimo = seqs[seqs.length - 1];
  let diverge = null;
  const validas = seqs.filter((s, i) => {
    if ([...s.eventos].every((e) => SELECAO.test(e))) return false;
    const naLista = lista.get(norm(s.time));
    if (!naLista?.ok) {
      if (s.n >= DIVERGE_PARTIDAS) diverge = `${s.time} (${s.n} partidas) não está na lista de times`;
      return false;
    }
    return s.n >= MIN_PARTIDAS || (naLista.atual && s === ultimo && i === seqs.length - 1);
  });
  // Junta passagens vizinhas pelo mesmo time (o que havia entre elas não valeu).
  const passagens = [];
  for (const s of validas) {
    const u = passagens[passagens.length - 1];
    if (u && norm(u.time) === norm(s.time)) (u.ate = s.ate), (u.n += s.n);
    else passagens.push({ time: s.time, de: s.de, ate: s.ate, n: s.n });
  }
  const atualNaLista = j.times.find((t) => t.atual);
  const fim = passagens[passagens.length - 1];
  const reg = { id, nome: j.nome, times: passagens.map((p) => ({ time: p.time, de: Number(p.de.slice(0, 4)), ate: Number(p.ate.slice(0, 4)) })) };
  if (fim && atualNaLista && norm(atualNaLista.nome) === norm(fim.time)) reg.times[reg.times.length - 1].atual = true;
  if (diverge) fora.push([id, diverge]);
  else if (reg.times.length < MIN_TIMES) fora.push([id, `só ${reg.times.length} passagem(ns)`]);
  else out.push(reg);
}
// Sequência de times repetida entre dois jogadores: os dois saem (a pista não decide).
const chave = (r) => r.times.map((t) => norm(t.time)).join('>');
const vistos = new Map();
for (const r of out) vistos.set(chave(r), [...(vistos.get(chave(r)) ?? []), r.id]);
const final = out.filter((r) => {
  const iguais = vistos.get(chave(r));
  if (iguais.length > 1) fora.push([r.id, `mesma sequência de ${iguais.filter((x) => x !== r.id).join(', ')}`]);
  return iguais.length === 1;
});
final.sort((a, b) => a.id.localeCompare(b.id));
writeFileSync(new URL('../../server/data/trajetoria.json', import.meta.url), JSON.stringify(final, null, 0).replace(/\},\{"id"/g, '},\n{"id"') + '\n');
writeFileSync(new URL('./fora.json', import.meta.url), JSON.stringify(fora.sort(), null, 1) + '\n');
console.log(`${final.length} jogadores com trajetória; ${fora.length} de fora`);
