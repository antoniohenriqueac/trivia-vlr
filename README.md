# Trivia VLR

Hub de **jogos diários de Valorant e VCT**, em **português brasileiro**: Trivia de respostas raras, Jogador do dia,
Top 5, Mapas, Maior ou menor, Linha do tempo, Conexões, Trajetória, Agente do dia, Habilidade do dia e Flash, com 1x1 ao vivo, competitivo e modo streamer.

🎮 **Jogue em:** https://triviavlr.com.br

O jogo que deu origem ao site é a **Trivia de respostas raras**. Cada partida tem **7 rounds** (perguntas) ("Cite um agente Controlador", "Cite um time brasileiro que jogou um Champions"…),
com **30 segundos** cada. Qualquer resposta válida pontua, mas **quanto mais rara, mais pontos** — até
**1.000 por round** e **7.000 por partida**. Errou? Tente de novo até acertar ou o tempo acabar.

> Projeto **fan-made**, gratuito, **não afiliado à Riot Games**. VALORANT e nomes relacionados são marcas da
> Riot Games, Inc. Os jogos de trivia não usam arte oficial; o modo **Mapas** (beta) usa screenshots e minimapas do jogo, e o competitivo, os emblemas das ligas
> (ver [Fontes e créditos](#fontes-e-créditos)).

## Recursos

- **Hub de jogos** (`#/`): a tela inicial lista todos os jogos com a situação de hoje. O menu do topo muda conforme
  o jogo aberto: mostra "Jogos" (volta ao hub) e só os links daquele jogo (`src/ui/nav.ts`). A Trivia tem a própria
  página inicial em `#/trivia`.
- **Mapas** (beta, `#/mapas`, estilo GeoGuessr): aparece a foto de um canto de um dos 13 mapas competitivos (o nome do
  mapa é mostrado) e o jogador clica no minimapa onde ela foi tirada; confirma e vê a posição certa, a linha até ela, a
  distância e os pontos. 5 rodadas de mapas diferentes. Pontos: distância euclidiana no minimapa de 1024 px; até 15 px =
  1.000, depois `1000·(1−t)²` com `t = (d−15)/335`, 0 a partir de 350 px (`src/game/mapas.ts`, mesmo código no Worker).
  - **Solo em dois jogos**, escolhidos em `#/mapas` antes de entrar: **Fotos** e **Callouts** (só o nome oficial do
    spot, em pt-BR). Depois escolhe-se a **dificuldade** (`#/mapas/fotos`, `#/mapas/callouts`; o Difícil é o padrão)
    e o jogo abre em `#/mapas/fotos/dificil`, `#/mapas/callouts/medio` etc. Difícil = zoom 3,5× num recorte sorteado
    da foto, que começa desfocado, 30 s, pontos ×1,5; Médio = zoom 2×, 60 s, ×1,25; Fácil = foto inteira, sem tempo,
    ×1 (Callouts: o tempo e o multiplicador). O recorte cabe sempre inteiro na foto e é sorteado pela semente da partida
    + foto (fixo no resize); a foto não aceita pinça nem arrasto. O servidor devolve os pontos por distância e o
    multiplicador é aplicado no cliente (o solo não vai para o ranking). Cada jogo/dificuldade tem o seu recorde.
    Minimapa com zoom (+/−, roda, pinça) e arrasto (`src/ui/minimapa.ts`). **Sem repetir foto:** o navegador guarda
    as últimas 240 fotos vistas (`store.mapas.vistas`, só o código hex do nome neutro) e manda a lista congelada no
    começo da partida em toda chamada do solo de fotos; o servidor evita essas fotos no sorteio, como já fazia com as
    diárias. O enquadramento (posição do recorte) é sorteado por partida, então mesmo uma foto repetida aparece em
    outro pedaço.
  - **Extrema** (só em Fotos, `#/mapas/fotos/extrema`): o servidor manda a rodada **sem o mapa** (`mapa: ''`); o
    jogador escolhe o mapa numa grade e depois marca o lugar, e o palpite vai como `[x, y, mapa]`. Mapa errado vale 0.
    Zoom 3,5× (como o Difícil, sem desfoque), 45 s, pontos ×2 (até 10.000). O pedido com mapa escondido (`oculto: true`) entra no sorteio, então a
    mesma semente sem ele dá outras fotos e não serve para espiar o mapa.
  - **Diário** (`#/mapas/diario`): as mesmas 5 fotos para todo mundo, escolhidas no servidor com o `pickDaily` e o sal
    secreto do calendário; uma tentativa, foto inteira e 60 s por rodada, sem multiplicador. Entra no **ranking** (modo `mapas_daily`, 0–5.000 → 0–1.000,
    aba Mapas e Geral). Sem migração: `results.mode` é TEXT. **Sequência** de dias seguidos (só no navegador; o
    arquivo não conta). No fim, **estatísticas** de `GET /api/play/mapas/diario/stats?date=&score=`: quantos jogaram,
    histograma (10 faixas de 500) e "melhor que X%"; com o dia **fechado**, também o lugar certo e até 300 palpites
    por rodada para o **mapa de calor** — no dia corrente o servidor não manda posição nenhuma. Conta só quem joga com
    apelido (é o que chega ao servidor).
  - **Arquivo** (`#/mapas/arquivo`, `#/mapas/diario/AAAA-MM-DD`): qualquer diário desde o lançamento pode ser jogado,
    fora do ranking e da sequência (guardado em `store.mapas.arquivo`), com as estatísticas e o mapa de calor do dia.
  - **1x1** (`#/1x1/novo/mapas`, ao vivo ou por link): 5 fotos iguais para os dois, 60 s por rodada controlados pelo
    servidor; a foto seguinte só aparece quando os dois avançam (`server/src/live/modes/mapas.ts`).
  - **Chat da live** (`#/mapas/chat`): o streamer mostra a foto e o chat da Twitch (lido anonimamente, como no Streamer vs
    Chat) responde `!r <callout>`; o texto é casado com os nomes oficiais (`src/game/mapas-chat.ts`), vale a última
    resposta de cada pessoa e cada callout citado ganha os pontos da distância dele até o lugar certo. 10 rodadas, placar
    só na tela, fora do ranking.
    - **Sobreposição no OBS** (opcional): a página cria uma sala de repasse (`MapasLiveRoom`, Durable Object
      `MAPASLIVE`, migração `v5-salas-mapas-live`) e dá o link `#/mapas/chat/overlay/CODIGO?k=CHAVE` (chave no
      fragmento) para a fonte de navegador, com fundo transparente. A sala só repassa o estado publicado pela página
      do streamer e expira 12 h depois da última publicação; sem o binding, as rotas respondem 503 e o modo funciona
      sem sobreposição.
    - **Streamer contra o chat**: o streamer marca no minimapa (pontuado no servidor) e o chat vale pelo callout mais
      votado; durante a rodada ninguém vê a resposta do outro (a sobreposição mostra só "N responderam").
    - **Extras:** dificuldade (Fácil/Médio/Difícil: o mesmo recorte com zoom do solo, igual na página e na
      sobreposição), só alguns mapas (`mapas` em `POST /api/play/mapas/chat`, que entra no sorteio da semente),
      sobreposição só com o placar (`&v=placar&canto=sup-dir|sup-esq|inf-dir|inf-esq`) e comandos de moderador no chat
      (`!pular`, `!pausar`/`!continuar`, `!proxima`, `!fim`; mod = tag `mod=1`, selo `broadcaster` ou o próprio canal).
  - **Desafio semanal** (`#/mapas/semanal`): as mesmas 5 fotos de segunda a domingo (Brasília), regras da Extrema
    (mapa escondido, zoom 3,5×, 30 s, ×2; vale o detalhe publicado antes de a semana começar). Uma tentativa por apelido; durante a semana só aparecem o total e a posição
    (`/api/mapas/semanal/*`, modo `mapas_semanal` em `results`, fora do Geral). Quando a semana vira saem as respostas,
    os seus palpites e o mapa de calor.
  - **Gabarito no servidor:** as posições ficam em `server/data/mapas.json` (Worker); o site só tem a lista de mapas
    (`src/data/mapas.json`) e recebe uma rodada por vez de `/api/play/mapas` (sem API o modo mostra um aviso). As fotos
    (294, webp 1280×720, ~16,6 MB) ficam em `public/mapas/f/` com **nomes neutros** (hash), para o nome do arquivo não
    entregar o lugar; minimapas em `public/mapas/minimapas`. Os dois JSON são gerados por
    `node scripts/mapas/gerar-runtime.mjs` a partir de `scripts/mapas/*.json`, e o `bundle-guard` falha o build se
    posições ou nomes de fotos vazarem para o bundle.
- **Maior ou menor** (`#/maior-ou-menor`): um jogador com o valor de uma estatística à mostra e outro escondido —
  diga se o segundo é maior ou menor. A sequência do dia tem 10 comparações (errou, acabou); o modo livre vai até
  errar e guarda o recorde. Os temas ficam em `src/data/maiormenor.ts` (estatísticas de evento do VLR.gg, com a data
  de corte no topo do arquivo).
- **Câmeras do modo Mapas:** o alvo de cada foto é o marcador do callout na wiki, até o dono do site marcar onde a
  câmera estava em `#/cameras` (só a conta OPALATV vê; link na página de Números). Cada clique fica salvo no D1
  (`map_cameras_log`) e vale a partir do dia seguinte, para a diária de hoje não mudar. Com 30+ fotos valendo, o
  Diário de mapas só sorteia fotos marcadas.
- **Admin de Mapas (`#/admin`, só a conta OPALATV; link na página de Números e na conta):** as duas ferramentas do
  dono em abas, `#/admin` (detalhes) e `#/admin/cameras` (câmeras); `#/detalhes` e `#/cameras` abrem a mesma página.
- **Detalhes das fotos (ferramenta, ainda fora do jogo):** em `#/admin` o dono marca, em cada foto, um **detalhe**: um ponto na foto (a mira) e o lugar dele no minimapa.
  A ideia é o recorte com zoom ficar em volta do detalhe e o jogo pontuar o lugar que o jogador está vendo, em vez do
  lugar da câmera. A tela mostra o recorte do zoom 3,5× em volta da mira, sugere o lugar pelo marcador do callout
  (Enter confirma sem clicar no mapa), aceita quantos detalhes quiser por foto (um novo clique na foto começa outro; todos
  aparecem numerados na foto e no mapa) e também marca a câmera. As fotos novas aparecem também em `#/cameras`. Fica no D1
  (`map_details_log`, migração `0010`), via `/api/admin/detalhes`. **Nada do jogo lê esses dados ainda.**
  A ferramenta também traz **195 fotos novas** da wiki (`scripts/mapas/candidatas-wiki.json`, arquivos em
  `public/mapas/c/`, lista `candidatas` do JSON do servidor), sem marcador no mapa. **Uma foto nova entra no jogo
  quando o dono marca a câmera dela**, a partir do dia seguinte (como toda câmera), valendo a câmera e com o nome do
  callout mais perto; "Descartar foto" tira do jogo, também a partir do dia seguinte (`candidatasNoDia`).
- **Top 5** (`#/top5`): os 5 primeiros de uma estatística em um evento do VCT aparecem embaralhados; coloque em
  ordem em até 3 tentativas (toque, setas ou arrastar). Tem modo livre, sequência e card de emojis. As rodadas ficam em
  `src/data/top5.ts` (geradas das estatísticas de evento do VLR.gg, com a data de corte no topo do arquivo).
- **Linha do tempo** (`#/linha-do-tempo`): 5 acontecimentos do VALORANT (lançamento de agente, lançamento de mapa ou
  grande final de torneio internacional do VCT) aparecem embaralhados; coloque do mais antigo ao mais recente em até 3
  tentativas, como no Top 5. Entre dois itens da mesma rodada há sempre pelo menos 30 dias. Os itens ficam em
  `server/data/linha-do-tempo.json` e **só entra data que bate em duas conferências** (ver "Fontes e créditos").
- **Conexões** (`#/conexoes`): 16 nomes que formam 4 grupos de 4; marque quatro que têm algo em comum, errando no
  máximo 4 vezes. Os grupos saem das perguntas da própria Trivia que têm critério objetivo e lista fechada
  (`server/data/conexoes.ts`), e o quadro só é aceito se **nenhum nome couber em outro grupo dele**.
- **Trajetória** (`#/trajetoria`): adivinhe o pro player do VCT pelos times em que jogou, do primeiro ao mais recente,
  em até 6 palpites; cada erro mostra o time seguinte e, no fim, o país e a função. Os dados ficam em
  `server/data/trajetoria.json` (regras em "Fontes e créditos").
- **Agente do dia** (`#/agente`, diário e modo livre): adivinhe o agente secreto em até 6 palpites, estilo Wordle. Cada
  palpite mostra função, gênero, origem (verde = mesmo país, amarelo = mesmo continente) e o ano de
  lançamento (amarelo = 1 ano de diferença, com seta). As fichas são públicas (`src/data/agentes-dia.ts`); o agente do dia
  é sorteado só no servidor (`POST /api/play/agente`). Entra no ranking global (aba própria) e nas missões do passe; ainda não entra no 1x1.
- **Habilidade do dia** (`#/habilidade`, diário e modo livre): a descrição oficial de uma habilidade (pt-BR) com quase
  todas as palavras escondidas; o jogador diz de qual agente ela é, em até 6 palpites. Cada erro revela mais palavras (30%
  no começo, 100% no último palpite); com 2 erros aparece a tecla e com 4, a função do agente. O nome da habilidade e o do
  agente ficam sempre escondidos. Acertou o agente, o **bônus** é escolher o nome da habilidade entre as 4 dele (uma
  tentativa, ⭐ no card). As descrições ficam só no servidor (`server/data/habilidades-dia.json`, geradas por
  `scripts/habilidades/gerar.mjs`) e entram na trava do build. Entra no ranking global (aba própria) e nas missões do passe; ainda não entra no 1x1.
- **Arma do dia** (`#/arma`, diário e modo livre): adivinhe a arma secreta em até 6 palpites, estilo Wordle. Cada
  palpite mostra tipo, preço, dano na cabeça, cadência, pente e disparo; nos números, amarelo = perto e a seta diz se o
  certo é maior ou menor. As fichas das 20 armas são públicas (`src/data/armas-dia.ts`); a arma do dia é sorteada só no
  servidor (`POST /api/play/arma`). Entra no ranking global (aba própria) e nas missões do passe a partir de 19/12/2026.
- **Frase do dia** (`#/frase`, diário e modo livre): uma fala de agente aparece escrita, no original em inglês e numa
  tradução livre (não é a dublagem); o jogador diz quem fala, em até 6 palpites. Com 2 erros aparece a função do agente e
  com 4, o gênero. Acertou o agente, o **bônus** é dizer a situação da fala entre 4 opções (ao ser escolhido, começo da
  partida, ultimate, abate, fim de rodada, vitória ou falando de outro agente). As 235 falas ficam só no servidor
  (`server/data/frases-dia.json`) e entram na trava do build. Entra no ranking global (aba própria) e nas missões do passe
  a partir de 20/12/2026.
- **Ranking do dia** (`#/ranking-do-dia`, diário e modo livre): uma estatística de um evento do VCT (as mesmas perguntas
  do Top 5) e 12 jogadores na mesa: o top 5 de verdade e os que ficaram do 6º ao 12º. O jogador monta o top 5 na ordem,
  em até 5 tentativas; cada posição volta verde (lugar certo), amarela (está no top 5, em outro lugar) ou cinza (fora do
  top 5), e os verdes ficam travados. No fim aparece o ranking do 1º ao 12º. Nunca cai na mesma pergunta do Top 5 do
  dia. Os 7 de fora estão em `server/data/ranking-iscas.json`. Regras em `src/game/rankingdia.ts`, tela em
  `src/ui/ranking-dia.ts`. Entra no ranking global (aba própria) e nas missões do passe a partir de 21/12/2026.
- **Flash** (`#/flash`, só diário): a foto de um canto de um mapa competitivo **pisca por 0,1 s** e o jogador diz
  **qual é o mapa**. São 5 cartas por dia, de 5 mapas diferentes; cada carta tem até 5 olhadas (0,1 s, 0,5 s, 2 s, 5 s e
  10 s) e errar o mapa ou pular gasta a olhada. Da 1ª para a 5ª carta a foto vira um pedaço cada vez mais ampliado
  (foto inteira, 1,5×, 2×, 2,75× e 3,5×). Regras em `src/game/flash.ts`, tela em `src/ui/flash.ts`.
  - **Fotos:** as do modo Mapas e também as fotos novas da wiki que ainda não têm câmera marcada (no Flash só importa
    de que mapa a foto é): 489 hoje, fora as da comunidade. O sorteio (`server/src/core/flash.ts`) usa o `pickDaily`
    com o sal secreto, em blocos de 14 dias dentro dos quais nenhuma foto se repete, e deixa de fora as fotos do
    diário de mapas (ontem e hoje) e as do desafio semanal, que esconde o mapa.
  - **Pedaço da foto:** quem escolhe é o servidor, não os detalhes marcados à mão. Ele sorteia 4 recortes pela data e
    pela carta, descarta os que caem num pedaço liso (só céu, só chão) e fica com o mais longe do centro da foto. O
    "liso" sai de `server/data/flash-detalhe.json`: uma grade de 16×9 notas por foto, gerada por
    `python3 scripts/flash/gerar-detalhe.py` (precisa do Pillow; rode de novo quando entrarem fotos). Foto sem nota
    continua valendo, só com o sorteio.
  - **Servidor:** `POST /api/play/flash` recebe as jogadas de todas as cartas e devolve o estado; a foto de uma carta só
    vem quando a anterior acaba, e o mapa só quando a carta acaba. O tempo da olhada é controlado pelo site, que marca a
    olhada como gasta antes de mostrar a foto (recarregar não devolve).
  - **Foto fora da página:** a foto da carta em jogo fica só na memória e é desenhada num `<canvas>` (apenas o pedaço
    da carta) durante a olhada; quando ela acaba, o canvas é apagado. O inspetor de elementos não mostra a foto. Quem
    olha a aba de rede ou grava a tela ainda vê: isso não tem como fechar no navegador.
  - **Estatísticas do dia** (`flash_tally` e `flash_seen`, migração `0039`): quantos acertaram em cada olhada, o mapa
    errado mais chutado de cada carta e, no fim, quantos jogadores gastaram mais olhadas do que você. Cada conta (ou
    IP, sem conta) entra uma vez por carta.
  - **Bônus da região (cartas 4 e 5):** quem acerta o mapa responde em que parte dele a foto foi tirada (A, B, C,
    Meio, base atacante ou defensora), uma tentativa. Vale uma ⭐ que desempata o "melhor que X%"; errar não tira
    nada. A região sai do começo do nome oficial do lugar (`regiaoDoNome`), então as duas últimas cartas são sempre
    de fotos com lugar conhecido (de 17/12/2026 em diante; antes disso o sorteio fica como foi). O nome do lugar só
    aparece depois da resposta, e durante a pergunta o jogador vê parado o mesmo pedaço da foto.
  - Não entra no ranking nem nas missões do passe. Com conta, o fim do dia vai para `POST /api/play/acerto` e conta
    para o foguinho, como o Maior ou menor.
- **Jogador do dia** (`#/jogador`): modo estilo Wordle — adivinhe o pro player secreto do VCT em até 8 palpites,
  com pistas de time, região, país, função e agente em 2026, idade e ano de entrada na liga de franquia do VCT. Tem modo livre, sequência e card de
  compartilhamento em emojis. Os dados ficam em `src/data/players.ts` (com a data de corte no topo do arquivo).
- **Partida diária** igual para todo mundo (definida pela data em `America/Sao_Paulo`).
- **Modo ilimitado** e **jogar por categoria** (11 categorias).
- **1x1 ao vivo** (`#/1x1`): crie uma sala de Trivia, Jogador do dia, Top 5 ou Mapas, mande o link e joguem ao mesmo tempo
  — o servidor (Durable Object por sala) valida cada jogada, mostra o progresso do oponente em tempo real, aguenta
  reconexão e conta abandono como derrota. Tem revanche e ranking próprio (aba **1x1** do ranking). Precisa da API.
- **1x1 por link** (`#/1x1`, nos quatro modos): cada um joga quando puder, com o mesmo desafio e relógio próprio no servidor; o
  resultado sai quando o segundo termina. Vale por 7 dias, o desafio nunca é uma diária próxima, conta no ranking 1x1 e tem
  revanche num clique. "Meus desafios" mostra de quem é a vez. Precisa da API.
- **Modo streamer** (beta, `#/stream`): o streamer joga a Trivia ao vivo e o chat vota nas respostas pelo link público
  `#/palpite/<CÓDIGO>` (sem conta). O streamer vê os palpites mais votados e trava a resposta do time; o overlay do OBS
  (`#/overlay/<CÓDIGO>`) mostra a pergunta, o tempo e a barra de votos. O chat só descobre se o palpite valia quando a
  pergunta fecha. Não conta para nenhum ranking. Precisa da API.
- **Desafio de Trivia com as mesmas perguntas** (`#/desafio`, sem conta): quem recebe joga as mesmas perguntas e vê o placar
  comparado round a round (o desafio vai no link; o servidor confere as respostas).
- Todo convite tem também um campo **Copiar link** separado da mensagem pronta.
- **Arquivo** das diárias anteriores, com proteção contra spoiler (respostas só depois de jogar ou confirmando).
- **Tolerância a typo**, sugestão **“Você quis dizer…?”** e **aliases/abreviações** da comunidade (KJ, Op, Sherif…).
- **Dica** (custa 20% dos pontos do round).
- **Faixas de raridade** e **zonas de pontuação** visíveis.
- **Estatísticas e sequências** (🔥 streak) salvas no `localStorage`, sem login.
- **Ranking global** (`#/ranking`, opcional): apelido anônimo, ranking por jogo (Trivia, Jogador do dia, Top 5) e
  geral, com **raridade real** na Trivia (o % de cada resposta é aprendido com as respostas de todos os modos). API em Cloudflare Worker + D1 (`server/`).
- **Trocar apelido** (botão na página do Ranking): mesmo jogador, pontos e histórico ficam; uma troca a cada 24h.
- **Números do site** (`#/numeros` e linha discreta no rodapé do hub — só para a conta OPALATV; a API responde 401/403 para os demais): partidas jogadas, jogadores, duelos 1x1 e partidas por dia.
  Só conta o que chegou ao servidor (diárias de quem tem apelido + 1x1 ao vivo). Sem API, a faixa some.
- **Card de compartilhamento sem spoiler** (pontuação, acertos, quadradinhos de raridade, data/modo).
- **Respostas protegidas no servidor**: perguntas, respostas, jogador secreto, Top 5 e Maior ou menor ficam só no
  Worker (`server/data`). O site (estático, no GitHub Pages) pede uma rodada por vez e o servidor confere cada
  palpite; a resposta só aparece depois que o round termina. Por isso **os jogos precisam de internet** — sem
  conexão (ou com a API fora do ar) o site mostra um aviso em vez do jogo.
- Sem IA em runtime: custo zero para hospedar (Pages + plano gratuito do Cloudflare).

## Rodando localmente

Requer Node.js 20.19+ (recomendado 22).

```bash
npm install
npm run dev        # servidor de desenvolvimento (http://localhost:5173/)
npm test           # testes unitários (regras do jogo + validação dos dados + trava do bundle)
npm run validate   # só a validação dos arquivos de perguntas
npm run build      # gera o site estático em dist/ (FALHA se algum dado de resposta vazar para o bundle)
npm run preview    # serve o dist/ localmente
```

## Estrutura

```
src/
  data/                   # SÓ metadados/tipos (sem respostas): times, agentes, países, métricas
    types.ts              # schema dos dados (comentado)
    top5.ts / maiormenor.ts / players.ts  # tipos e rótulos de cada modo
  game/
    match.ts              # normalização, typo (Damerau-Levenshtein), aliases, "Você quis dizer"
    scoring.ts            # faixas de raridade e pontuação
    daily.ts              # seleção determinística da diária, fuso America/Sao_Paulo, arquivo
    top5.ts               # regras do modo "Top 5" (ordenar, pistas, travas, rodada do dia)
    maiormenor.ts         # regras do modo "Maior ou menor" (sequência, acertos, tema do dia)
    jogador.ts            # regras do modo "Jogador do dia" (comparação de atributos, jogador do dia, busca)
    linha.ts              # regras da "Linha do tempo" (5 itens com 30 dias ou mais entre si)
    conexoes.ts           # regras do "Conexões" (monta o quadro sem nome ambíguo, corrige as jogadas)
    trajetoria.ts         # regras da "Trajetória" (times visíveis a cada palpite, jogador do dia)
    agente.ts             # regras do "Agente do dia" (comparação de atributos, agente do dia)
    habilidade.ts         # regras da "Habilidade do dia" (palavras reveladas por erro, nomes sempre escondidos)
    flash.ts              # regras do "Flash" (olhadas, jogadas, recorte da foto por carta)
    storage.ts            # localStorage: partidas, estatísticas, sequências
    share.ts              # texto de compartilhamento sem spoiler
    challenge.ts          # desafio 1x1: codifica/decodifica o link e compara os placares
  ui/                     # telas (TypeScript puro, sem framework)
  main.ts                 # roteador por hash (#/diaria, #/arquivo, …)
  online/                 # cliente da API: jogos (play.ts), ranking (fila, apelido, payloads) e salas 1x1 ao vivo
scripts/linha-do-tempo/   # coleta e conferência das datas da "Linha do tempo" (coletar, eventos, gerar)
scripts/trajetoria/       # coleta do histórico de partidas no VLR.gg e geração da "Trajetória" (fora.json: quem ficou de fora e por quê)
scripts/flash/            # mapa de detalhe das fotos para o recorte do "Flash" (gerar-detalhe.py)
scripts/bundle-guard.ts   # trava do build: derruba o `vite build` se um gabarito aparecer em dist/
tests/                    # Vitest
server/                   # API: Cloudflare Worker (Hono) + D1 — ver seção "API do ranking"
  data/
    categories/*.json     # UMA categoria da Trivia por arquivo — é aqui que se edita conteúdo
    top5.ts               # rodadas do modo "Top 5" (estatísticas por evento)
    maiormenor.ts         # temas do modo "Maior ou menor" (jogadores e valores por evento)
    players.ts            # pro players do modo "Jogador do dia" (times, países, agentes, nascimento)
    linha-do-tempo.json   # itens da "Linha do tempo" (gerado por scripts/linha-do-tempo)
    conexoes.ts           # quais perguntas da Trivia viram grupo do "Conexões", por família
    trajetoria.json       # carreira de cada pro player (gerado por scripts/trajetoria)
    flash-detalhe.json    # nota de detalhe de cada foto, em grade 16×9 (gerado por scripts/flash)
  src/routes/play.ts      # API dos jogos: diária de hoje rodada a rodada, correção palpite a palpite
  src/core/calendar.ts    # sal secreto do calendário (no D1) e sementes assinadas do modo livre
  src/live/               # motor das salas 1x1 ao vivo (Durable Object) e as regras de cada modo
  src/stream/             # modo streamer: motor (engine.ts), lógica da sala (host.ts) e Durable Object (room.ts)
```

## Como editar e adicionar perguntas

Todo o conteúdo fica em `server/data/categories/<categoria>.json` (só no servidor — o site nunca recebe o arquivo
inteiro). Não é preciso mexer na UI. Categoria nova: crie o JSON e importe-o em `server/src/catalog.ts` (um teste
avisa se faltar).

```json
{
  "id": "agentes",
  "name": "Agentes",
  "description": "Os agentes do protocolo VALORANT.",
  "emoji": "🧑‍🚀",
  "prompts": [
    {
      "id": "agentes-01",
      "question": "Cite um agente Sentinela",
      "hint": "São os agentes que seguram bomb e flanco.",
      "rarity_estimated": true,
      "note": "Lista atualizada até nov/2026.",
      "answers": [
        { "id": "killjoy", "name": "Killjoy", "aliases": ["KJ"], "rarity": 35 },
        { "id": "cypher", "name": "Cypher", "aliases": ["Saifer"], "rarity": 25 },
        { "id": "deadlock", "name": "Deadlock", "aliases": ["DL"], "rarity": 6 }
      ]
    }
  ]
}
```

Campos:

| Campo | O que é |
| --- | --- |
| `id` (prompt) | Único no projeto, prefixado pela categoria (`agentes-18`). **Nunca reaproveite** um id. |
| `question` | Enunciado em PT-BR. |
| `hint` | Dica que ajuda sem entregar a resposta. |
| `answers[].name` | Nome exibido (grafia oficial do cliente PT-BR, quando existir). |
| `answers[].aliases` | Outras formas aceitas: nome em inglês, apelidos BR, abreviações, erros comuns. |
| `answers[].rarity` | **% estimada** de jogadores que dariam essa resposta (0–100). Menor = mais pontos. A soma do prompt fica perto de 100. |
| `rarity_estimated` | Sempre `true`: as raridades são **estimativas editoriais**, calibradas pelo que é óbvio ou obscuro para um jogador brasileiro. **Não** vêm de um dataset real de jogadores. |
| `note` | Opcional: fontes, data de corte, ressalvas. |

Dicas:

- A comparação ignora maiúsculas, acentos, espaços e pontuação (`KAY/O` = `kayo`), e tolera 1–2 erros de digitação
  em palavras maiores. Abreviações com até 3 letras (KJ, Op) precisam ser exatas.
- Coloque o máximo possível de respostas válidas: uma resposta certa que não está na lista é rejeitada.
- Para criar uma **categoria nova**, basta adicionar um novo `.json` na pasta (o `id` do arquivo vira o prefixo dos prompts).
- Rode `npm run validate` depois de editar: ele confere ids, raridades, colisões de aliases e se cada alias casa.

### Zonas de pontuação

| Faixa | Raridade estimada | Pontos |
| --- | --- | --- |
| 🟨 Lendária | até 2% | 900–1.000 |
| 🟪 Rara | 2–8% | 700–899 |
| 🟦 Incomum | 8–20% | 400–699 |
| 🟩 Comum | mais de 20% | 100–399 |

Dentro de cada faixa os pontos caem linearmente. Usar a dica multiplica os pontos do prompt por 0,8.

## Como a diária é escolhida

1. A data é calculada no fuso **`America/Sao_Paulo`** (vira à meia-noite de Brasília), então todo mundo
   joga a mesma partida no mesmo dia, em qualquer lugar.
2. Para cada categoria e prompt calculamos um hash (`cyrb53`) de `data + id` e ficamos com os menores
   ("rendezvous hashing"): 7 prompts de 7 categorias diferentes, em ordem também definida pelo hash.
3. A diária #1 é `2026-12-01` (`LAUNCH_DATE` em `src/game/daily.ts`).

Como a escolha depende só da data e dos ids, adicionar perguntas novas muda apenas os dias em que a pergunta nova
"ganha" o sorteio — o resto do arquivo continua igual. Por isso **não renomeie ids existentes**.

## Deploy

### GitHub Pages (principal)

O site é publicado em **https://triviavlr.com.br** pelo workflow
`.github/workflows/deploy.yml`:

- Em **pull requests**: instala, roda os testes e faz o build (não publica nada).
- Em **push na `main`**: faz o mesmo e publica o `dist/` no GitHub Pages.

**Primeira vez:** habilite o Pages no repositório em **Settings → Pages → Build and deployment → Source:
GitHub Actions**. Depois disso, todo merge na `main` publica automaticamente.

O `base` do Vite é `/` (em `vite.config.ts`; o workflow também define `BASE_PATH=/` no build), pois o site fica na
raiz do domínio próprio. A navegação usa rotas com hash (`#/diaria`), então não há 404 ao recarregar a página.

**Domínio próprio:** o arquivo `public/CNAME` (copiado para o `dist/`) contém `triviavlr.com.br`. Em
**Settings → Pages → Custom domain** informe `triviavlr.com.br` e marque **Enforce HTTPS**. No DNS do domínio, crie
registros `A` no apex apontando para `185.199.108.153`, `185.199.109.153`, `185.199.110.153` e `185.199.111.153`
(e, opcionalmente, `AAAA` para `2606:50c0:8000::153` … `2606:50c0:8003::153`), mais um `CNAME` de `www` para
`antoniohenriqueac.github.io`.

> Se um dia mudar o domínio, atualize `public/CNAME` e o `SITE_URL` em `src/game/share.ts`. As chaves internas
> (`krillion-br:v1` no localStorage e o sal do hash da diária) devem continuar iguais, para não apagar estatísticas
> nem mudar as diárias já publicadas. Para voltar a servir em um subcaminho (ex.: `/trivia-vlr/`), faça o build com
> `BASE_PATH=/trivia-vlr/`.

### API do ranking (Cloudflare Worker + D1)

A pasta `server/` tem a API (plano gratuito da Cloudflare). Ela **importa as perguntas e regras do próprio site**
(`src/data`, `src/game`) — nada é duplicado; um teste falha se uma categoria nova não for importada em
`server/src/catalog.ts`.

```bash
cd server
npm install
npm run migrate:local          # cria o banco D1 local
npm run dev                    # API em http://localhost:8787
npm test                       # testes da API (SQLite real, mesmas migrations)
# em outro terminal, na raiz:
VITE_API_URL=http://localhost:8787 npm run dev
```

**Primeira vez em produção:**

1. `npx wrangler d1 create trivia-vlr` (dentro de `server/`) e cole o `database_id` em `server/wrangler.toml`
   no lugar de `COLE_AQUI_O_DATABASE_ID_DO_D1`.
2. Em **Settings → Secrets and variables → Actions → Secrets**, crie `CLOUDFLARE_API_TOKEN` (token com
   **Workers Scripts: Edit** e **D1: Edit**) e `CLOUDFLARE_ACCOUNT_ID`.
3. Faça merge na `main`: o workflow `.github/workflows/worker.yml` aplica as migrations e publica o Worker em
   `https://trivia-vlr-api.<sua-conta>.workers.dev`.
4. Em **Settings → Secrets and variables → Actions → Variables**, crie `VITE_API_URL` com essa URL e rode de novo o
   deploy do site. Sem essa variável o site sai sem ranking (como antes).

As salas do **1x1 ao vivo** usam um Durable Object (`LiveRoom`, binding `ROOMS`, classe SQLite do plano gratuito);
as do **modo streamer**, outro (`StreamRoom`, binding `STREAMS`, migration `v2-salas-streamer`).
O binding e a migration do Durable Object estão no `server/wrangler.toml` e são aplicados pelo próprio
`wrangler deploy` do workflow — não há passo manual nem permissão extra no token.

**Rotação de mapas do competitivo:** a partir da semana de 21/12/2026, as partidas da fila (1x1 e duplas) sorteiam fotos
de só 7 dos 13 mapas por semana; a cada virada saem 2 e entram 2. Os mapas ficam numa roda de ordem fixa e a semana pega
uma janela dela (`src/game/rotacao.ts`), então o painel do competitivo já mostra o que entra e o que sai na próxima virada
(`rotation` em `GET /api/ranked/me`). Como a semana tem menos fotos, o sorteio com rotação põe primeiro as que os dois não
viram há pouco e só depois as vistas. Se os mapas da semana tiverem menos de 40 fotos com detalhe publicado, a rotação
não vale e o sorteio volta a usar todos (`rotacaoDoCompetitivo` em `server/src/live/modes/duelo.ts`). A rotação vale até a
rodada 9: do mapa escondido em diante o sorteio usa todos os mapas, para a lista da semana não ajudar a adivinhar. Salas
entre amigos, solo, diária e desafio semanal continuam com todos os mapas.

**Passe (`#/passe`, botão no hub):** missões diárias e semanais dão pontos (25 e 75); a cada 100 pontos o passe sobe um
nível e libera, para sempre, o prêmio daquele nível: peças, poses e personagens do avatar pixel. Não tem prazo nem custa
nada. A trilha (um prêmio por nível) e as missões ficam em `src/game/passe.ts`; a peça que não está na trilha é básica
(livre). As missões são iguais para todo mundo no dia/semana (sorteadas pela data, uma de cada grupo) e o progresso sai do
que o servidor já guarda (`results`, `acertos_diarios` e `live_results`); toda missão é de vencer (acertar um jogo diário, vencer partida ao vivo ou do competitivo): nada é contado no aparelho. A missão de acerto do dia vale para **2 jogos que mudam todo dia** (`jogosDoDia`: um rodízio entre Jogador do dia, Top 5, Linha do tempo, Conexões e Trajetória, sem repetir o par de ontem). Linha do tempo, Conexões e Trajetória não entram no ranking: no fim da diária, com conta, o site manda as jogadas para `POST /api/play/acerto`, o servidor refaz a partida e anota em `acertos_diarios`.
`GET /api/passe` (`server/src/core/passe.ts`) confere e grava as missões completadas (`passe_missoes`, migração `0037`; as
de ontem e da semana passada ainda entram) e os prêmios (`player_skins`, ids `px:…`). `POST /api/me/avatar` só aceita peça
do passe que a conta tem; o editor mostra as outras com cadeado e o nível. Quem já vestia uma peça do passe antes de ele
existir (no avatar salvo ou no boneco sorteado pelo apelido) fica com ela (origem `legado`, guardada uma vez por conta).

**Maestria por mapa (aba Mapas do competitivo e perfil):** cada detalhe que o competitivo sorteia é um "lugar" (uma foto
pode ter vários); acertar em cheio (1.000 pontos) nele numa partida da fila (1x1) **crava** o lugar, e cravado não se
perde. A tela mostra, por mapa, quantos lugares foram cravados (uma conta que só sobe, sem o total: o tamanho do acervo não
aparece), o nível (Turista, Explorador com 3, Conhecedor com 10, Especialista com 25, Mestre com 50), a média de pontos e
as rodadas. Fica em `map_mastery` (migração `0034`), uma linha por jogador + mapa com o JSON das melhores pontuações por
lugar (chave `foto:fx:fy`), gravada no mesmo lote da partida (`server/src/ranked/maestria.ts`); `GET /api/ranked/mastery`
e `mastery` no perfil público. As respostas não levam id de foto nem quantos lugares existem. As duplas ainda não contam.

**Fotos da comunidade (`#/mapas/enviar` e aba Envios do admin):** quem tem conta manda um screenshot de um lugar do mapa
e marca no minimapa onde a câmera estava. O navegador corta o meio em 16:9, reduz para 1280×720 e manda em WebP (até
700 KB; o original precisa ter 1280×720 ou mais); o Worker confere o formato e o tamanho pelo cabeçalho do arquivo e
guarda no R2 em `mapas/<id>.webp` (mesmo bucket dos avatares), com a linha em `map_submissions` (migração `0035`).
Limites: 5 envios por dia e 10 em análise por jogador (`src/game/envios.ts`). Só a conta dona aprova ou recusa
(`GET/POST /api/admin/envios`): aprovar marca a câmera no ponto do jogador (ou no corrigido) e a foto vira uma candidata
`com-<id>`, que entra no jogo no dia seguinte como as demais e mostra "Foto enviada por <apelido>" na revelação; recusar
apaga o arquivo e guarda o motivo, que o jogador lê em "Minhas fotos". Para o competitivo e os modos de zoom a foto
ainda precisa de um detalhe publicado na aba Detalhes. A lista de aprovadas é lida pelo retrato `comunidade`
(`server/src/core/comunidade.ts`), sem varrer a tabela a cada pedido.

**Campeonato (`#/torneio`):** mata-mata de Duelo de Mapas que qualquer conta cria (até 2 abertos por organizador, 4 a 32
vagas, final opcional em melhor de 3). O organizador manda o link, a galera se inscreve e, ao começar, o servidor sorteia a
chave (sobrando vaga, os primeiros passam direto). Cada confronto abre uma sala do duelo que larga sozinha quando os dois
entram, como a do competitivo (rota interna `/init-ranked` com `torneio`), com 3 minutos para entrar: quem falta perde por
W.O. Na largada manual (o padrão ao criar; dá para trocar a qualquer hora) a sala de cada partida só abre quando o
organizador dá o GO, uma de cada vez ou em todas (`POST /api/torneios/:code/go` e `/largada`). Não vale liga, não usa a rotação e fica fora do ranking do 1x1 (modo `torneio_duelo` em `live_results`). O estado
inteiro fica numa linha de `torneios` (migração `0036`), lida e gravada pela chave primária com uma `versao` para dois
pedidos não se atropelarem (`server/src/core/torneio.ts`); a lógica da chave é pura, em `src/game/torneio.ts`. Quem abre as
salas é o próprio pedido da chave (`GET /api/torneios/:code`), e a sala avisa o campeonato quando acaba. A chave é pública;
as partidas ao vivo (`#/torneio/<código>/telas`, `GET /api/torneios/:code/telas`) são do organizador e dos inscritos: todas
as partidas em miniatura numa tela (foto da rodada, vida, quem já palpitou), com atraso opcional de 10 a 30 s feito no
navegador, para transmitir sem o chat soprar a resposta. Clicar numa miniatura abre a partida inteira (`#/assistir`).

**Battle royale de Mapas (`#/royale`):** modo streamer com uma sala cheia (até 300 contas), a mesma foto para todos ao mesmo
tempo e, a cada rodada de 30 s, os 25% piores palpites caem (quem não palpitou cai sempre; ninguém palpitou, a rodada não
vale). Sobra um, o campeão. Reaproveita o Duelo: o sorteio das fotos (`dueloItens`, com detalhes e o mapa escondido no fim),
a pontuação (`revelar`) e o minimapa. O dono cria a sala e mostra a tela dele na live (`#/royale/<código>/tela`: lobby com
todo mundo, a foto grande, quantos já palpitaram, o mapa com o palpite de cada um e quem caiu, o pódio); quem tem conta entra
pelo link (`#/royale/<código>`). A sala é um Durable Object (`ROYALE`, classe `RoyaleRoom`), com as rodadas no relógio do
servidor (alarme) e nada no D1; a lógica fica em `server/src/royale/host.ts` e a conta de quem cai, pura, em `src/game/royale.ts`.

**Valorun Rally (`/rally/`):** jogo estático em `public/rally/index.html` (o endereço da API chega em `rally/config.js`,
gerado pelo build). Dois jeitos de 1x1, os dois com conta: **por link** (`#d=<código>`: corre contra o fantasma gravado;
D1, `rally_desafios` e `rally_resultados`, rotas em `server/src/routes/rally.ts`) e **ao vivo** (`#s=<código>`: sala para
dois, um Durable Object `RALLYSALAS`, classe `RallyRoom`). A sala ao vivo marca a largada no relógio do servidor quando os
dois estão prontos, repassa a posição de cada carro ao outro (10 por segundo, nada guardado) e junta os tempos; quem sai
no meio abandona. Lógica em `server/src/rally/host.ts`. Cada rodada ao vivo que termina vai para o D1 (`rally_ao_vivo`),
só para o painel do dono (`#/admin/rally`, com os desafios por link e as corridas ao vivo; `GET /api/admin/rally`).

**Duelo caótico (com loja; sala de Duelo entre amigos, `opts: { tipo: 'compra' }`, e toda partida da fila do competitivo):**
qualquer conta cria a sala (`CAOS_SO_ADMIN = false`; com `true`, só o dono do site cria e `POST /api/live/rooms` responde 403
para as outras contas, mas quem recebe o código ou o convite entra e joga). A tela de criar sala oferece só três opções: igual ao competitivo (com loja), competitivo sem poderes e só nomes dos lugares. Na sala com loja, as fotos são as do competitivo (zoom 3,5× e mapa escondido da rodada 10 em diante). Cada um começa com 100
créditos e ganha, a cada rodada, 30 + pontos ÷ 10 (+40 para quem perdeu a rodada; teto de 600). Entre as rodadas (a
revelação dura 17 s: 5 s de resultado e 12 s de **fase de compra**, com a loja num modal com contador), cada um compra no máximo uma **vantagem** para si (Escudo: perdendo, metade do dano; Crítico: vencendo,
dano ×1,5; Radar: um círculo de 170 px no minimapa com o lugar certo dentro, mandado só para quem comprou; Limpeza, a mais
cara: anula a sacanagem recebida) e uma **sacanagem** para a foto do outro (preto e branco, espelhada, de ponta-cabeça,
borrão, smoke, flash, piscada, paranoia). Com `{ t: 'pronto', round: próxima }` dos dois, a rodada abre 1,5 s depois, sem esperar o resto da fase de compra (mexer na compra desfaz o pronto). A jogada é `{ t: 'compra', round: próxima, compra: { buff, debuff } }` e troca a
compra inteira; ela fica escondida, é cobrada quando a rodada abre e vale só para ela. Crítico e Escudo entram no
multiplicador da rodada, no servidor; as sacanagens são só CSS no navegador de quem as recebeu (`.du-caos-*`). Preços em
`PRECO_BUFF` / `PRECO_DEBUFF`; cartas e contas em `src/game/duelo.ts`; a tela, em `src/ui/duelo.ts`.

**Loja no competitivo (`CAOS_NO_COMPETITIVO = true`):** toda partida da fila, em qualquer liga (colocação incluída), é com
loja (`caosNoCompetitivo`; o motor avisa a regra com `caos: true`), sem mudar o sorteio de fotos, a rotação nem o mapa
escondido; nas rodadas de mapa escondido o Radar não é vendido (`loja.semRadar`). A tela do competitivo avisa a regra
(`avisoCaosHtml`). O sorteio de cartas (`sorteiosDoCaos`) não é mais usado em partida nenhuma. As partidas de campeonato e do Duo também são com loja. No Duo (`server/src/live/modes/duplas.ts`) a carteira é de cada jogador: o Crítico vale se a dupla dele vence a rodada e o Escudo se ela perde (iguais na mesma dupla não somam), o Radar e a Limpeza são só dele, e a sacanagem vai para o adversário da frente (`rivalDe`: 0↔2, 1↔3). O "Pronto" precisa de todos os que ainda estão na partida.

**Modo live na fila (`oculto`):** quem marca "Estou em live" na tela do competitivo manda `{ oculto: true }` em `POST /api/ranked/queue`; até a partida começar, o adversário recebe esse jogador como "Adversário", sem foto nem liga (na resposta da fila e na visão da sala, `RoomState.ocultos`). No mesmo modo, o site espera um atraso sorteado de 5 a 20 s depois do clique antes de entrar na fila (`atrasoDaFilaMs`, só no navegador). Só a fila do x1; o Duo e o campeonato não têm.

**Empate na rodada:** com os mesmos pontos (e mais de zero) ninguém perde vida, mesmo com distâncias diferentes; só com os dois zerados vale quem ficou mais perto (`vencedorDuelo`). A rodada dura 30 s (`RODADA_DUELO_MS`).

**Ranked (`#/ranked`, Duelo de Mapas com ligas):** a fila usa mais um Durable Object (`MatchQueue`, binding
`QUEUE`) e a virada da semana roda no cron de segunda 03h00 UTC (00h00 de Brasília). Qualquer conta joga o ranked
(o Discord é só uma das formas de entrar na conta). Para ligar o login com Discord:

1. No [Discord Developer Portal](https://discord.com/developers/applications), crie um aplicativo e, em **OAuth2**,
   cadastre o redirect `https://<url-da-api>/api/auth/discord/callback`.
2. Cole o **Client ID** em `DISCORD_CLIENT_ID` no `server/wrangler.toml` (e confira o `SITE_URL`).
3. Dentro de `server/`, rode `npx wrangler secret put DISCORD_CLIENT_SECRET` e cole o **Client Secret**
   (nunca no repositório).

**Formas de entrar na conta (`#/conta`):** além da chave de acesso salva no navegador, a conta pode ter **senha**
(o usuário é o apelido; e-mail opcional, que também serve para entrar), **Google** e **Discord**. Nenhuma delas é
exigida pelo ranked. Para ligar o Google (sem isso, o botão simplesmente não aparece):

1. No [Google Cloud Console](https://console.cloud.google.com/apis/credentials), configure a **tela de consentimento
   OAuth** (escopos `openid` e `email`) e crie um **ID do cliente OAuth** do tipo "Aplicativo da Web", com o URI de
   redirecionamento `https://<url-da-api>/api/auth/google/callback`.
2. Cole o **ID do cliente** em `GOOGLE_CLIENT_ID` no `server/wrangler.toml`.
3. Dentro de `server/`, rode `npx wrangler secret put GOOGLE_CLIENT_SECRET` e cole a **chave secreta do cliente**.

As senhas são guardadas com PBKDF2-SHA256 (`PASSWORD_ITERATIONS`, padrão e teto de 100 mil, que é o máximo do
WebCrypto dos Workers). Cada hash guarda as próprias iterações, então dá para mudar o valor sem invalidar as senhas
antigas. Ainda não há envio de e-mail (nem "esqueci a senha"): quem esquece entra pelo Google/Discord ou pela chave.

### Cloudflare Pages (opcional)

Crie um projeto apontando para o repositório com:

- Build command: `npm run build`
- Output directory: `dist`
- Variável de ambiente: `BASE_PATH=/` (já é o padrão; o site fica na raiz do domínio `*.pages.dev`)

## Fontes e créditos

Parte das perguntas e respostas da Trivia (elencos, participantes, nacionalidades de jogadores, técnicos, casters, pools de mapas e datas de
lançamento) foi levantada na [Liquipedia VALORANT](https://liquipedia.net/valorant), cujo conteúdo é licenciado sob
[CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/). Os fatos foram conferidos também no
[VLR.gg](https://www.vlr.gg) e, para atributos de armas, coleções de skins e dados do jogo, na [valorant-api.com](https://valorant-api.com).
O campo `note` de cada pergunta indica a fonte usada. Obrigado a quem mantém esses projetos.

**Modo Mapas:** as fotos dos locais e as posições dos marcadores vêm do [VALORANT Wiki](https://wiki.playvalorant.com)
(conteúdo do wiki sob [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/); as screenshots são da Riot Games).
Os minimapas (displayIcon) e os nomes oficiais dos callouts vêm da [valorant-api.com](https://valorant-api.com). Tudo é
cópia servida pelo próprio site (`public/mapas`), sem hotlink.

**Linha do tempo:** a data de lançamento de cada agente e mapa é conferida em até três lugares: o campo de estreia
da página no [VALORANT Wiki](https://wiki.playvalorant.com), a data das notas do patch de estreia no wiki do Fandom e,
para agentes, a `releaseDate` da [valorant-api.com](https://valorant-api.com). O item só entra quando **pelo menos duas
datas são iguais**; o que diverge fica de fora (por isso não há agentes e mapas do beta fechado). A grande final de cada
torneio internacional vem do [VLR.gg](https://www.vlr.gg): o último dia do evento precisa bater com o dia da partida
"Grand Final" (até 1 dia de diferença, por fuso), e por isso o jogo mostra só mês e ano das finais.

**Agente do dia:** função e gênero vêm da descrição oficial de cada agente no cliente (valorant-api.com, pt-BR/en-US);
origem, das mesmas fontes das perguntas de lore da Trivia (descrição oficial, Liquipedia e wiki de VALORANT no
Fandom); ano de lançamento, da Liquipedia e do `releaseDate` do cliente (beta fechada = 2020). Conferido em dez/2026, até
a Hush. Não usa arte da Riot.

**Arma do dia:** números do cliente de VALORANT (valorant-api.com, `/v1/weapons`, pt-BR), conferidos em dez/2026: preço
da loja, dano na cabeça de perto (por projétil nas escopetas e na Shorty), cadência sem mira, pente e modo de disparo. A
faca fica de fora. Não usa arte da Riot.

**Frase do dia:** falas das páginas `<Agente>/Quotes` da wiki de VALORANT no Fandom (texto em inglês e a situação, pela
seção da página), conferidas em dez/2026. Quem fala foi conferido pelo nome do arquivo de áudio (as tabelas de conversa
da wiki misturam falas dos dois agentes). Ficam de fora as falas que dizem o nome do próprio agente ou de uma habilidade
dele, as repetidas entre agentes e as em outra língua. A tradução é nossa, com cuidado para não entregar o gênero de quem
fala quando o inglês não entrega. A Hush ainda não tem falas na wiki.

**Ranking do dia:** as estatísticas de evento do VLR.gg (evento inteiro, mesmas regras do Top 5: as médias só contam quem
jogou 200 rounds ou mais), baixadas de novo em dez/2026. O top 5 baixado bateu com o do Top 5 nas 114 rodadas; os 7 de
fora de cada rodada são os do 6º ao 12º lugar. Os nicks e as siglas são os do VLR.gg, menos spikeziN (hoje "spike" lá) e
a sigla de cNed e SUYGETSU no LOCK//IN 2023 (NAVI; o VLR.gg mostra o time atual).

**Habilidade do dia:** nome e descrição de cada habilidade (Q, E, C e X; sem as passivas) vêm do cliente do jogo pela
valorant-api.com (pt-BR), sem as marcações de cor; dados até 17/12/2026 (até a Hush). Para atualizar:
`node scripts/habilidades/gerar.mjs`.

**Trajetória:** vem de duas listas independentes do [VLR.gg](https://www.vlr.gg) para cada jogador: o histórico de
partidas e a lista de times do perfil. Uma passagem só conta com **5 partidas seguidas ou mais** pelo time **e** o time
na lista do perfil (sem ser "stand-in"); seleções nacionais não contam; os anos são os da primeira e da última partida.
O jogador fica de fora se as duas listas discordam em uma passagem longa, se tem menos de 3 times ou se a carreira é
igual à de outro (`scripts/trajetoria/fora.json` lista cada um com o motivo).

**Competitivo:** os emblemas das ligas são os do Valorant (arte da Riot Games), copiados da valorant-api.com
(`competitivetiers`, divisão 1 de cada liga) para `public/ranked/ligas`.

**Tema pixel (o site todo, menos os overlays do OBS):** o mascote, os ícones dos jogos e os emblemas próprios das ligas (`public/pixel/`) foram
gerados no [PixelLab](https://www.pixellab.ai), cujos termos dão ao usuário os direitos das imagens, com uso comercial. As
camadas do avatar em pixel art (corpo, roupas e acessórios, alinhadas pixel a pixel; ordem em `outfit.json`) ficam em
`assets/pixellab/avatar/`; a vista de frente de cada uma está em `public/pixel/avatar/` e forma o **avatar pixel** da conta
(código `av:x:…`, `src/game/avatar-pixel.ts`; editor em `src/ui/avatar-pixel.ts`). Em `giro/` ficam os 8 ângulos e em
`pose-<id>/` os quadros de cada pose (por exemplo, o double bíceps), também do PixelLab. Os corpos inteiros (como o
Marombeiro musculoso) vêm de `assets/pixellab/especiais/` e saem como `especial-<id>` em cada tom de pele. O Soca Fofo é o
avatar de um streamer, feito com a autorização dele: é uma skin exclusiva, que só o dono do site libera (painel de usuários). A fonte é a [Pixelify Sans](https://fonts.google.com/specimen/Pixelify+Sans)
(SIL Open Font License).

 No jogo Callouts, o nome é o oficial da API
(`superRegion + region`, exibido em pt-BR a partir de `scripts/mapas/nomes-pt-BR.json`, por mapa + nome em inglês) e a posição é a do marcador da wiki com o mesmo nome; quando não há, a da API (descartando
pontos que caem fora da área visível do minimapa).

> Trivia VLR was created under Riot Games' "Legal Jibber Jabber" policy using assets owned by Riot Games. Riot Games
> does not endorse or sponsor this project.
>
> O Trivia VLR foi criado sob a política "Legal Jibber Jabber" da Riot Games, usando recursos de propriedade da Riot
> Games. A Riot Games não endossa nem patrocina este projeto.

## Aviso legal

Trivia VLR é um projeto de fã, gratuito e sem fins lucrativos. **Não é afiliado, endossado ou patrocinado pela
Riot Games.** VALORANT, Riot Games e os nomes de agentes, habilidades, mapas, armas e skins são marcas registradas
da Riot Games, Inc. Nomes de times, jogadores e profissionais pertencem aos respectivos titulares. O formato foi
inspirado em jogos de trivia de "respostas raras"; perguntas e listas de respostas são originais.
