#!/usr/bin/env node
/**
 * Simulador do chat para o x1 streamer vs chat (teste manual SEM Twitch nem OBS).
 *
 * Faz o papel do overlay: pega o ingresso com a chave do overlay, conecta na sala,
 * manda o heartbeat e, no fim de cada pergunta, manda UM lote de votos inventados.
 * Não abra o overlay de verdade ao mesmo tempo (só um "leitor do chat" por vez).
 *
 *   node scripts/vs-sim-feeder.mjs <API> <CÓDIGO> <CHAVE> [respostas separadas por vírgula]
 *   node scripts/vs-sim-feeder.mjs http://localhost:8787 ABC234 chaveDoOverlay "jett,sova,viper,chute"
 *
 * A chave está no link do overlay (depois de `k=`), no painel do x1. Node 22+ (WebSocket nativo).
 */

const [api, rawCode, key, list = 'jett,sova,omen,chute errado'] = process.argv.slice(2);
if (!api || !rawCode || !key) {
  console.error('uso: node scripts/vs-sim-feeder.mjs <API> <CÓDIGO> <CHAVE> [respostas]');
  process.exit(1);
}
const code = rawCode.toUpperCase();
const answers = list.split(',').map((s) => s.trim()).filter(Boolean);

const res = await fetch(`${api}/api/vs/rooms/${code}/feeder`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key }) });
const t = await res.json();
if (!res.ok) {
  console.error('ingresso recusado:', res.status, t.error);
  process.exit(1);
}
const ws = new WebSocket(`${api.replace(/^http/, 'ws')}/api/vs/rooms/${code}/ws?ticket=${encodeURIComponent(t.ticket)}`);
let offset = 0;
let sentFor = -1;
let timer;
const now = () => Date.now() + offset;

ws.addEventListener('open', () => {
  console.log(`conectado na sala ${code} como overlay simulado`);
  setInterval(() => ws.readyState === 1 && ws.send('ping'), 20_000);
});
ws.addEventListener('close', (e) => {
  console.log('conexão fechada', e.code, e.reason);
  process.exit(0);
});
ws.addEventListener('message', (e) => {
  if (e.data === 'pong') return;
  const m = JSON.parse(e.data);
  if (m.t === 'ack') return console.log(`  lote da rodada ${m.round}: ${m.ok ? 'aceito' : m.retry ? 'cedo, tentando de novo' : 'ignorado'}`);
  if (m.t !== 'state') return;
  offset = m.serverNow - Date.now();
  const r = m.round;
  const s = m.score;
  console.log(`[${m.phase}] ${m.streamer} ${s.streamer} x ${s.chat} Chat${r ? ` · rodada ${r.n + 1}/${m.rounds} (id ${r.id})` : ''}${m.winner ? ` · vencedor: ${m.winner}` : ''}`);
  if (r?.closed && r.result) {
    const x = r.result;
    console.log(`  streamer: ${x.streamer.text ?? '-'} → ${x.streamer.points} · chat: ${x.chat.name ?? '-'} (${x.chat.text ?? '-'}) → ${x.chat.points} · round: ${x.winner ?? 'empate'}`);
  }
  if (m.phase === 'paused' && m.paused === 'feeder') ws.send(JSON.stringify({ t: 'hb' }));
  if (m.phase !== 'open' || !r || r.closed || sentFor === r.id) return;
  clearTimeout(timer);
  const send = () => {
    if (now() < r.end + 1_500) return (timer = setTimeout(send, r.end + 1_500 - now()));
    sentFor = r.id;
    // Um voto por "pessoa", espalhados pela janela da pergunta (relógio da sala).
    const votes = answers.map((text, i) => [`sim${i + 1}`, `viewer_${i + 1}`, text, r.start + 2_000 + i * 1_500]);
    ws.send(JSON.stringify({ t: 'batch', round: r.id, votes }));
  };
  send();
});
