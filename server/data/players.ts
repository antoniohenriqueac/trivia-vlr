/**
 * Jogadores do modo "Jogador do dia".
 *
 * DADOS ATÉ: 09/12/2026 (temporada VCT 2026). `time` é o time do Stage 2 de 2026:
 * as trocas da offseason 2026→2027 (out–dez/2026) NÃO estão refletidas.
 *
 * De onde vem cada campo — nada aqui é "de cabeça":
 * - time: time pelo qual o jogador disputou o Stage 2 de 2026 da sua liga
 *   (estatísticas de evento do VLR.gg). Só entram os 5 com mais mapas de cada time.
 * - agente / funcao: calculados dos agentes jogados em partidas oficiais do VCT 2026
 *   (Kickoff, Stage 1, Stage 2, Masters e Champions, VLR.gg). `agente` é o mais jogado;
 *   `funcao` é a classe com 60% ou mais dos mapas — abaixo disso o jogador é "flex".
 * - estreia: primeiro ano em que o jogador aparece em uma liga internacional do VCT
 *   (Américas/EMEA/Pacífico a partir de 2023, China a partir de 2024; inclui Kickoff).
 * - pais / nascimento: Liquipedia, conferidos com a bandeira do VLR.gg.
 *
 * Quem tinha fonte divergente ou faltando ficou de fora (ex.: jawgemo, zerona e
 * Jerrwin, com país diferente em cada fonte; LewN, sem data de nascimento;
 * tex, Estados Unidos na Liquipedia e Alemanha no VLR.gg;
 * SUYGETSU, sem país definido — "International" no VLR.gg, Rússia só como 2º país
 * na Liquipedia; jkuro e ra1ny, China no VLR.gg e só Hong Kong/Taiwan na Liquipedia;
 * Verse e FKEY, sem página na Liquipedia).
 * Desempates: país do VLR.gg aceito quando também é uma das nacionalidades da
 * Liquipedia (Proxh e hiro: Turquia como 2º país). Agente mais jogado empatado no
 * ano: decide o Stage 2 de 2026 (Bai, qiutiaN, crazyguy); se seguir empatado, o
 * agente empatado do mapa mais recente (Minny).
 * As 4 ligas estão completas (12 times cada, os parceiros/Ascension do Kickoff de 2026;
 * na EMEA a Eternal Fire assumiu a vaga da ULF a partir do Stage 1). Os times
 * convidados do Stage 2 (Challengers) não entram.
 * Ao atualizar: mude a data acima e rode `npm test` (tests/players.test.ts valida tudo).
 */
import type { ProPlayer } from '../../src/data/players';

/** Gabarito do Jogador do dia: só no servidor (nunca vai para o bundle do site). */
export const players: ProPlayer[] = [
  // LOUD
  { id: 'darker', nome: 'Darker', time: 'loud', pais: 'co', funcao: 'controlador', agente: 'omen', nascimento: '2005-03-25', estreia: 2026 },
  { id: 'davih', nome: 'DaviH', time: 'loud', pais: 'pt', funcao: 'iniciador', agente: 'sova', nascimento: '2003-01-28', estreia: 2026 },
  { id: 'erde', nome: 'erde', time: 'loud', pais: 'cl', funcao: 'flex', agente: 'omen', nascimento: '2008-02-12', estreia: 2026 },
  { id: 'lukxo', nome: 'lukxo', time: 'loud', pais: 'br', funcao: 'sentinela', agente: 'chamber', nascimento: '2007-03-07', estreia: 2025 },
  { id: 'tkzin', nome: 'tkzin', time: 'loud', pais: 'br', funcao: 'duelista', agente: 'neon', nascimento: '2008-02-13', estreia: 2026 },
  // FURIA
  { id: 'artzin', nome: 'artzin', time: 'furia', pais: 'br', funcao: 'controlador', agente: 'omen', nascimento: '2003-11-29', estreia: 2024 },
  { id: 'basic', nome: 'basic', time: 'furia', pais: 'br', funcao: 'flex', agente: 'phoenix', nascimento: '2006-07-19', estreia: 2026 },
  { id: 'c0m', nome: 'C0M', time: 'furia', pais: 'us', funcao: 'iniciador', agente: 'sova', nascimento: '2000-05-10', estreia: 2023 },
  { id: 'koalanoob', nome: 'koalanoob', time: 'furia', pais: 'ca', funcao: 'duelista', agente: 'jett', nascimento: '2003-01-15', estreia: 2025 },
  { id: 'shyy', nome: 'Shyy', time: 'furia', pais: 'cl', funcao: 'sentinela', agente: 'cypher', nascimento: '2004-09-22', estreia: 2023 },
  // MIBR
  { id: 'aspas', nome: 'aspas', time: 'mibr', pais: 'br', funcao: 'duelista', agente: 'jett', nascimento: '2003-06-15', estreia: 2023 },
  { id: 'mazino', nome: 'Mazino', time: 'mibr', pais: 'cl', funcao: 'controlador', agente: 'omen', nascimento: '2001-06-29', estreia: 2023 },
  { id: 'verno', nome: 'Verno', time: 'mibr', pais: 'us', funcao: 'iniciador', agente: 'sova', nascimento: '2006-04-27', estreia: 2025 },
  { id: 'zekken', nome: 'zekken', time: 'mibr', pais: 'us', funcao: 'duelista', agente: 'phoenix', nascimento: '2005-03-19', estreia: 2023 },
  // 100 Thieves
  { id: 'asuna', nome: 'Asuna', time: '100t', pais: 'us', funcao: 'flex', agente: 'phoenix', nascimento: '2003-07-26', estreia: 2023 },
  { id: 'bang', nome: 'bang', time: '100t', pais: 'us', funcao: 'controlador', agente: 'omen', nascimento: '2004-03-13', estreia: 2023 },
  { id: 'cryocells', nome: 'Cryocells', time: '100t', pais: 'us', funcao: 'sentinela', agente: 'cypher', nascimento: '2002-12-22', estreia: 2023 },
  { id: 'timotino', nome: 'Timotino', time: '100t', pais: 'ca', funcao: 'duelista', agente: 'neon', nascimento: '2007-07-18', estreia: 2026 },
  { id: 'vora', nome: 'vora', time: '100t', pais: 'ca', funcao: 'iniciador', agente: 'fade', nascimento: '2004-09-01', estreia: 2026 },
  // Cloud9
  { id: 'fireballops', nome: 'FireBallOps', time: 'c9', pais: 'us', funcao: 'sentinela', agente: 'cypher', nascimento: '2001-08-19', estreia: 2026 },
  { id: 'jackk', nome: 'Jackk', time: 'c9', pais: 'us', funcao: 'iniciador', agente: 'fade', nascimento: '2006-08-22', estreia: 2026 },
  { id: 'oxy', nome: 'OXY', time: 'c9', pais: 'us', funcao: 'duelista', agente: 'neon', nascimento: '2005-04-30', estreia: 2024 },
  { id: 'v1c', nome: 'v1c', time: 'c9', pais: 'us', funcao: 'controlador', agente: 'omen', nascimento: '2004-12-31', estreia: 2025 },
  { id: 'zellsis', nome: 'Zellsis', time: 'c9', pais: 'us', funcao: 'flex', agente: 'viper', nascimento: '1998-03-02', estreia: 2023 },
  // Evil Geniuses
  { id: 'bao', nome: 'bao', time: 'eg', pais: 'vn', funcao: 'sentinela', agente: 'cypher', nascimento: '2006-11-16', estreia: 2026 },
  { id: 'dgzin', nome: 'dgzin', time: 'eg', pais: 'br', funcao: 'duelista', agente: 'neon', nascimento: '2000-07-06', estreia: 2023 },
  { id: 'paincakes', nome: 'Paincakes', time: 'eg', pais: 'us', funcao: 'iniciador', agente: 'sova', nascimento: '2002-05-05', estreia: 2026 },
  { id: 'supamen', nome: 'supamen', time: 'eg', pais: 'us', funcao: 'controlador', agente: 'viper', nascimento: '1997-07-16', estreia: 2024 },
  // ENVY
  { id: 'demon1', nome: 'Demon1', time: 'envy', pais: 'us', funcao: 'sentinela', agente: 'chamber', nascimento: '2002-09-07', estreia: 2023 },
  { id: 'glyph', nome: 'GLYPH', time: 'envy', pais: 'ph', funcao: 'controlador', agente: 'astra', nascimento: '2003-12-11', estreia: 2026 },
  { id: 'keznit', nome: 'keznit', time: 'envy', pais: 'cl', funcao: 'duelista', agente: 'neon', nascimento: '2001-08-14', estreia: 2023 },
  { id: 'nightz', nome: 'nightz', time: 'envy', pais: 'us', funcao: 'duelista', agente: 'phoenix', nascimento: '2008-07-13', estreia: 2026 },
  { id: 'rossy', nome: 'Rossy', time: 'envy', pais: 'us', funcao: 'controlador', agente: 'viper', nascimento: '2003-04-28', estreia: 2024 },
  // G2 Esports
  { id: 'babybay', nome: 'babybay', time: 'g2', pais: 'us', funcao: 'sentinela', agente: 'chamber', nascimento: '1995-06-23', estreia: 2025 },
  { id: 'leaf', nome: 'leaf', time: 'g2', pais: 'us', funcao: 'controlador', agente: 'viper', nascimento: '2003-11-24', estreia: 2023 },
  { id: 'trent', nome: 'trent', time: 'g2', pais: 'us', funcao: 'iniciador', agente: 'fade', nascimento: '2004-12-09', estreia: 2024 },
  { id: 'valyn', nome: 'valyn', time: 'g2', pais: 'us', funcao: 'controlador', agente: 'omen', nascimento: '2003-01-04', estreia: 2024 },
  // KRÜ Esports
  { id: 'dantedeu5', nome: 'Dantedeu5', time: 'kru', pais: 'ar', funcao: 'duelista', agente: 'neon', nascimento: '2007-06-02', estreia: 2025 },
  { id: 'heat', nome: 'heat', time: 'kru', pais: 'br', funcao: 'flex', agente: 'chamber', nascimento: '2003-02-07', estreia: 2023 },
  { id: 'less', nome: 'Less', time: 'kru', pais: 'br', funcao: 'controlador', agente: 'viper', nascimento: '2005-02-24', estreia: 2023 },
  { id: 'mwzera', nome: 'mwzera', time: 'kru', pais: 'br', funcao: 'iniciador', agente: 'fade', nascimento: '2001-06-30', estreia: 2023 },
  { id: 'saadhak', nome: 'Saadhak', time: 'kru', pais: 'ar', funcao: 'controlador', agente: 'omen', nascimento: '1997-03-08', estreia: 2023 },
  // Leviatán
  { id: 'blowz', nome: 'blowz', time: 'lev', pais: 'br', funcao: 'iniciador', agente: 'sova', nascimento: '2007-11-08', estreia: 2026 },
  { id: 'kingg', nome: 'kiNgg', time: 'lev', pais: 'cl', funcao: 'controlador', agente: 'viper', nascimento: '2001-10-23', estreia: 2023 },
  { id: 'neon', nome: 'Neon', time: 'lev', pais: 'ar', funcao: 'flex', agente: 'chamber', nascimento: '2008-01-28', estreia: 2026 },
  { id: 'sato', nome: 'Sato', time: 'lev', pais: 'br', funcao: 'duelista', agente: 'phoenix', nascimento: '2007-02-07', estreia: 2025 },
  { id: 'spikezin', nome: 'spikeziN', aliases: ['spike'], time: 'lev', pais: 'br', funcao: 'duelista', agente: 'neon', nascimento: '2007-06-02', estreia: 2025 },
  // NRG
  { id: 'brawk', nome: 'brawk', time: 'nrg', pais: 'us', funcao: 'iniciador', agente: 'sova', nascimento: '2000-06-05', estreia: 2025 },
  { id: 'ethan', nome: 'Ethan', time: 'nrg', pais: 'us', funcao: 'iniciador', agente: 'kayo', nascimento: '2000-03-02', estreia: 2023 },
  { id: 'keiko', nome: 'keiko', time: 'nrg', pais: 'gb', funcao: 'flex', agente: 'omen', nascimento: '2003-09-12', estreia: 2024 },
  { id: 'mada', nome: 'mada', time: 'nrg', pais: 'ca', funcao: 'duelista', agente: 'neon', nascimento: '2003-12-16', estreia: 2025 },
  { id: 'skuba', nome: 'skuba', time: 'nrg', pais: 'us', funcao: 'controlador', agente: 'viper', nascimento: '2002-12-03', estreia: 2025 },
  // Sentinels
  { id: 'cortezia', nome: 'cortezia', time: 'sen', pais: 'br', funcao: 'flex', agente: 'viper', nascimento: '2004-12-16', estreia: 2025 },
  { id: 'johnqt', nome: 'johnqt', time: 'sen', pais: 'ma', funcao: 'controlador', agente: 'harbor', nascimento: '1998-09-21', estreia: 2024 },
  { id: 'jonahp', nome: 'JonahP', time: 'sen', pais: 'ca', funcao: 'iniciador', agente: 'sova', nascimento: '2000-03-31', estreia: 2024 },
  { id: 'reduxx', nome: 'Reduxx', time: 'sen', pais: 'us', funcao: 'flex', agente: 'omen', nascimento: '2007-04-23', estreia: 2026 },
  // FNATIC
  { id: 'alfajer', nome: 'Alfajer', time: 'fnc', pais: 'tr', funcao: 'flex', agente: 'vyse', nascimento: '2005-06-10', estreia: 2023 },
  { id: 'boaster', nome: 'Boaster', time: 'fnc', pais: 'gb', funcao: 'controlador', agente: 'omen', nascimento: '1995-05-25', estreia: 2023 },
  { id: 'cloud', nome: 'Cloud', time: 'fnc', pais: 'ru', funcao: 'iniciador', agente: 'sova', nascimento: '2003-10-10', estreia: 2023 },
  { id: 'crashies', nome: 'crashies', time: 'fnc', pais: 'us', funcao: 'iniciador', agente: 'sova', nascimento: '1997-12-20', estreia: 2023 },
  { id: 'kaajak', nome: 'kaajak', time: 'fnc', pais: 'pl', funcao: 'duelista', agente: 'neon', nascimento: '2004-08-08', estreia: 2025 },
  // FUT Esports
  { id: 'krostaly', nome: 'KROSTALY', time: 'fut', pais: 'tr', funcao: 'iniciador', agente: 'sova', nascimento: '2006-02-24', estreia: 2026 },
  { id: 's0pp', nome: 's0pp', time: 'fut', pais: 'tr', funcao: 'duelista', agente: 'neon', nascimento: '2008-03-24', estreia: 2026 },
  { id: 'sociablee', nome: 'sociablEE', time: 'fut', pais: 'tr', funcao: 'controlador', agente: 'omen', nascimento: '1996-04-29', estreia: 2025 },
  { id: 'xeus', nome: 'xeus', time: 'fut', pais: 'tr', funcao: 'duelista', agente: 'waylay', nascimento: '2004-10-25', estreia: 2025 },
  { id: 'yetujey', nome: 'yetujey', time: 'fut', pais: 'tr', funcao: 'flex', agente: 'cypher', nascimento: '2005-11-08', estreia: 2024 },
  // Karmine Corp
  { id: 'avez', nome: 'Avez', time: 'kc', pais: 'eg', funcao: 'iniciador', agente: 'fade', nascimento: '2004-10-05', estreia: 2025 },
  { id: 'dos9', nome: 'dos9', time: 'kc', pais: 'kz', funcao: 'controlador', agente: 'omen', nascimento: '2004-06-03', estreia: 2025 },
  { id: 'n4rrate', nome: 'N4RRATE', time: 'kc', pais: 'us', funcao: 'flex', agente: 'chamber', nascimento: '2002-11-25', estreia: 2024 },
  // Team Heretics
  { id: 'benjyfishy', nome: 'benjyfishy', time: 'th', pais: 'gb', funcao: 'sentinela', agente: 'cypher', nascimento: '2004-04-02', estreia: 2024 },
  { id: 'boo', nome: 'Boo', time: 'th', pais: 'lt', funcao: 'controlador', agente: 'omen', nascimento: '1997-12-02', estreia: 2023 },
  { id: 'koshmaras', nome: 'koshmaras', time: 'th', pais: 'lt', funcao: 'duelista', agente: 'neon', nascimento: '2006-04-28', estreia: 2026 },
  { id: 'riens', nome: 'RieNs', time: 'th', pais: 'tr', funcao: 'iniciador', agente: 'sova', nascimento: '2005-05-20', estreia: 2024 },
  { id: 'wo0t', nome: 'Wo0t', time: 'th', pais: 'tr', funcao: 'duelista', agente: 'raze', nascimento: '2006-03-16', estreia: 2024 },
  // Team Liquid
  { id: 'kamo', nome: 'kamo', time: 'tl', pais: 'pl', funcao: 'duelista', agente: 'raze', nascimento: '2005-04-11', estreia: 2024 },
  { id: 'kicks', nome: 'Kicks', time: 'tl', pais: 'ee', funcao: 'controlador', agente: 'omen', nascimento: '2005-09-18', estreia: 2024 },
  { id: 'nats', nome: 'nAts', time: 'tl', pais: 'ru', funcao: 'flex', agente: 'viper', nascimento: '2002-07-01', estreia: 2023 },
  { id: 'purp0', nome: 'purp0', time: 'tl', pais: 'ru', funcao: 'flex', agente: 'jett', nascimento: '2003-02-03', estreia: 2024 },
  { id: 'trexx', nome: 'trexx', time: 'tl', pais: 'ru', funcao: 'iniciador', agente: 'sova', nascimento: '2004-04-24', estreia: 2023 },
  // Team Vitality
  { id: 'chronicle', nome: 'Chronicle', time: 'vit', pais: 'ru', funcao: 'flex', agente: 'viper', nascimento: '2002-08-16', estreia: 2023 },
  { id: 'derke', nome: 'Derke', time: 'vit', pais: 'fi', funcao: 'duelista', agente: 'neon', nascimento: '2003-02-06', estreia: 2023 },
  { id: 'jamppi', nome: 'Jamppi', time: 'vit', pais: 'fi', funcao: 'flex', agente: 'fade', nascimento: '2001-07-22', estreia: 2023 },
  { id: 'profek', nome: 'PROFEK', time: 'vit', pais: 'pl', funcao: 'controlador', agente: 'omen', nascimento: '2004-07-25', estreia: 2025 },
  { id: 'sayonara', nome: 'Sayonara', time: 'vit', pais: 'md', funcao: 'flex', agente: 'sova', nascimento: '2008-03-04', estreia: 2026 },
  // BBL Esports
  { id: 'crewen', nome: 'Crewen', time: 'bbl', pais: 'tr', funcao: 'sentinela', agente: 'cypher', nascimento: '2004-11-17', estreia: 2026 },
  { id: 'lar0k', nome: 'Lar0k', time: 'bbl', pais: 'tr', funcao: 'duelista', agente: 'neon', nascimento: '2007-11-06', estreia: 2026 },
  { id: 'loita', nome: 'Loita', time: 'bbl', pais: 'tr', funcao: 'controlador', agente: 'omen', nascimento: '2007-09-24', estreia: 2026 },
  { id: 'loversrock', nome: 'lovers rock', time: 'bbl', pais: 'tr', funcao: 'duelista', agente: 'yoru', nascimento: '2006-03-02', estreia: 2026 },
  { id: 'rose', nome: 'Rosé', time: 'bbl', pais: 'tr', funcao: 'iniciador', agente: 'sova', nascimento: '2004-01-09', estreia: 2026 },
  // Eternal Fire
  { id: 'audaz', nome: 'audaz', time: 'ef', pais: 'tr', funcao: 'controlador', agente: 'omen', nascimento: '2006-06-02', estreia: 2026 },
  { id: 'echo', nome: 'echo', time: 'ef', pais: 'tr', funcao: 'flex', agente: 'viper', nascimento: '2008-02-20', estreia: 2026 },
  { id: 'favian', nome: 'Favian', time: 'ef', pais: 'tr', funcao: 'duelista', agente: 'raze', nascimento: '2006-04-27', estreia: 2026 },
  { id: 'nekky', nome: 'nekky', time: 'ef', pais: 'tr', funcao: 'iniciador', agente: 'fade', nascimento: '2004-09-04', estreia: 2026 },
  { id: 'spear', nome: 'Spear', time: 'ef', pais: 'tr', funcao: 'duelista', agente: 'neon', nascimento: '2007-03-30', estreia: 2026 },
  // GIANTX
  { id: 'ara', nome: 'ara', time: 'gx', pais: 'ro', funcao: 'duelista', agente: 'neon', nascimento: '2005-03-31', estreia: 2025 },
  { id: 'flickless', nome: 'Flickless', time: 'gx', pais: 'be', funcao: 'flex', agente: 'viper', nascimento: '2002-06-21', estreia: 2025 },
  { id: 'jesse', nome: 'Jesse', time: 'gx', pais: 'cz', funcao: 'controlador', agente: 'omen', nascimento: '2003-02-22', estreia: 2026 },
  { id: 'net', nome: 'neT', time: 'gx', pais: 'us', funcao: 'iniciador', agente: 'sova', nascimento: '2002-12-06', estreia: 2024 },
  { id: 'westside', nome: 'westside', time: 'gx', pais: 'pl', funcao: 'flex', agente: 'cypher', nascimento: '2005-10-15', estreia: 2025 },
  // Gentle Mates
  { id: 'bipo', nome: 'bipo', time: 'm8', pais: 'it', funcao: 'duelista', agente: 'neon', nascimento: '2003-08-07', estreia: 2026 },
  { id: 'minny', nome: 'Minny', time: 'm8', pais: 'cz', funcao: 'flex', agente: 'cypher', nascimento: '2005-05-14', estreia: 2025 },
  { id: 'proxh', nome: 'Proxh', time: 'm8', pais: 'tr', funcao: 'controlador', agente: 'omen', nascimento: '2003-04-25', estreia: 2025 },
  { id: 'marteen', nome: 'marteen', time: 'm8', pais: 'cz', funcao: 'duelista', agente: 'yoru', nascimento: '2004-10-21', estreia: 2024 },
  { id: 'starxo', nome: 'starxo', time: 'm8', pais: 'pl', funcao: 'iniciador', agente: 'fade', nascimento: '2001-08-28', estreia: 2023 },
  // Natus Vincere
  { id: 'chloric', nome: 'chloric', time: 'navi', pais: 'us', funcao: 'iniciador', agente: 'sova', nascimento: '2002-04-24', estreia: 2026 },
  { id: 'cyvoph', nome: 'CyvOph', time: 'navi', pais: 'fr', funcao: 'flex', agente: 'phoenix', nascimento: '2004-10-14', estreia: 2025 },
  { id: 'exit', nome: 'ExiT', time: 'navi', pais: 'sa', funcao: 'duelista', agente: 'neon', nascimento: '2006-05-22', estreia: 2026 },
  { id: 'hiro', nome: 'hiro', time: 'navi', pais: 'tr', funcao: 'flex', agente: 'viper', nascimento: '2006-03-10', estreia: 2024 },
  { id: 'ruxic', nome: 'Ruxic', time: 'navi', pais: 'tr', funcao: 'controlador', agente: 'omen', nascimento: '2004-07-19', estreia: 2025 },
  // PCIFIC Esports
  { id: 'al0rante', nome: 'al0rante', time: 'pcf', pais: 'de', funcao: 'controlador', agente: 'viper', nascimento: '2002-05-29', estreia: 2026 },
  { id: 'ninja', nome: 'NINJA', time: 'pcf', pais: 'pl', funcao: 'flex', agente: 'fade', nascimento: '2006-02-16', estreia: 2026 },
  { id: 'qpert', nome: 'qpert', time: 'pcf', pais: 'rs', funcao: 'controlador', agente: 'omen', nascimento: '2003-01-05', estreia: 2026 },
  { id: 'seven', nome: 'seven', time: 'pcf', pais: 'mx', funcao: 'duelista', agente: 'raze', nascimento: '2005-08-13', estreia: 2026 },
  { id: 'waddle', nome: 'waddle', time: 'pcf', pais: 'gb', funcao: 'iniciador', agente: 'fade', nascimento: '2001-08-04', estreia: 2026 },
  // DRX
  { id: 'beyn', nome: 'BeYN', time: 'drx', pais: 'kr', funcao: 'iniciador', agente: 'sova', nascimento: '2003-09-05', estreia: 2024 },
  { id: 'free1ng', nome: 'free1ng', time: 'drx', pais: 'kr', funcao: 'flex', agente: 'neon', nascimento: '2001-11-24', estreia: 2025 },
  { id: 'hyunmin', nome: 'HYUNMIN', time: 'drx', pais: 'kr', funcao: 'duelista', agente: 'phoenix', nascimento: '2006-02-27', estreia: 2025 },
  { id: 'mako', nome: 'MaKo', time: 'drx', pais: 'kr', funcao: 'controlador', agente: 'omen', nascimento: '2002-01-15', estreia: 2023 },
  { id: 'yong', nome: 'yong', time: 'drx', pais: 'kr', funcao: 'sentinela', agente: 'cypher', nascimento: '2008-02-15', estreia: 2026 },
  // Gen.G
  { id: 'ash', nome: 'Ash', time: 'geng', pais: 'kr', funcao: 'duelista', agente: 'neon', nascimento: '2004-10-15', estreia: 2025 },
  { id: 'efina', nome: 'Efina', time: 'geng', pais: 'kr', funcao: 'iniciador', agente: 'fade', nascimento: '2001-05-27', estreia: 2026 },
  { id: 'karon', nome: 'Karon', time: 'geng', pais: 'kr', funcao: 'controlador', agente: 'omen', nascimento: '2002-10-21', estreia: 2024 },
  { id: 'raxcal', nome: 'Raxcal', time: 'geng', pais: 'kr', funcao: 'sentinela', agente: 'sage', nascimento: '2008-06-16', estreia: 2026 },
  { id: 't3xture', nome: 't3xture', time: 'geng', pais: 'kr', funcao: 'duelista', agente: 'chamber', nascimento: '1999-07-20', estreia: 2023 },
  // Nongshim RedForce
  { id: 'dambi', nome: 'Dambi', time: 'ns', pais: 'kr', funcao: 'duelista', agente: 'neon', nascimento: '2006-06-22', estreia: 2025 },
  { id: 'francis', nome: 'Francis', time: 'ns', pais: 'kr', funcao: 'duelista', agente: 'yoru', nascimento: '2006-07-31', estreia: 2025 },
  { id: 'ivy', nome: 'Ivy', time: 'ns', pais: 'kr', funcao: 'flex', agente: 'viper', nascimento: '2006-05-20', estreia: 2025 },
  { id: 'rb', nome: 'Rb', time: 'ns', pais: 'kr', funcao: 'controlador', agente: 'omen', nascimento: '2001-12-07', estreia: 2023 },
  { id: 'xross', nome: 'Xross', time: 'ns', pais: 'kr', funcao: 'iniciador', agente: 'sova', nascimento: '2007-11-20', estreia: 2026 },
  // Paper Rex
  { id: 'd4v41', nome: 'd4v41', time: 'prx', pais: 'my', funcao: 'flex', agente: 'viper', nascimento: '1998-10-14', estreia: 2023 },
  { id: 'f0rsaken', nome: 'f0rsakeN', time: 'prx', pais: 'id', funcao: 'controlador', agente: 'omen', nascimento: '2004-03-25', estreia: 2023 },
  { id: 'invy', nome: 'invy', time: 'prx', pais: 'ph', funcao: 'iniciador', agente: 'fade', nascimento: '2004-07-08', estreia: 2023 },
  { id: 'jinggg', nome: 'Jinggg', time: 'prx', pais: 'sg', funcao: 'duelista', agente: 'raze', nascimento: '2003-07-29', estreia: 2023 },
  { id: 'something', nome: 'something', time: 'prx', pais: 'ru', funcao: 'duelista', agente: 'yoru', nascimento: '2002-02-11', estreia: 2023 },
  // T1
  { id: 'buzz', nome: 'BuZz', time: 't1', pais: 'kr', funcao: 'duelista', agente: 'neon', nascimento: '2003-01-13', estreia: 2023 },
  { id: 'izu', nome: 'iZu', time: 't1', pais: 'kr', funcao: 'flex', agente: 'sova', nascimento: '2004-09-23', estreia: 2024 },
  { id: 'meteor', nome: 'Meteor', time: 't1', pais: 'kr', funcao: 'flex', agente: 'chamber', nascimento: '1999-12-19', estreia: 2023 },
  { id: 'munchkin', nome: 'Munchkin', time: 't1', pais: 'kr', funcao: 'controlador', agente: 'viper', nascimento: '1998-03-27', estreia: 2023 },
  { id: 'stax', nome: 'stax', time: 't1', pais: 'kr', funcao: 'flex', agente: 'omen', nascimento: '2000-02-16', estreia: 2023 },
  // DetonatioN FocusMe
  { id: 'akame', nome: 'Akame', time: 'dfm', pais: 'kr', funcao: 'iniciador', agente: 'sova', nascimento: '2003-12-20', estreia: 2025 },
  { id: 'caedye', nome: 'Caedye', time: 'dfm', pais: 'jp', funcao: 'flex', agente: 'cypher', nascimento: '2007-01-10', estreia: 2026 },
  { id: 'meiy', nome: 'Meiy', time: 'dfm', pais: 'jp', funcao: 'duelista', agente: 'jett', nascimento: '2003-04-08', estreia: 2024 },
  { id: 'ssees', nome: 'SSeeS', time: 'dfm', pais: 'jp', funcao: 'controlador', agente: 'omen', nascimento: '1997-02-15', estreia: 2024 },
  { id: 'yatsuka', nome: 'yatsuka', time: 'dfm', pais: 'jp', funcao: 'flex', agente: 'yoru', nascimento: '2007-01-05', estreia: 2026 },
  // FULL SENSE
  { id: 'crws', nome: 'Crws', time: 'fs', pais: 'th', funcao: 'controlador', agente: 'astra', nascimento: '1996-11-15', estreia: 2023 },
  { id: 'jitboys', nome: 'JitBoyS', time: 'fs', pais: 'th', funcao: 'duelista', agente: 'neon', nascimento: '2005-03-06', estreia: 2023 },
  { id: 'killua', nome: 'Killua', time: 'fs', pais: 'th', funcao: 'iniciador', agente: 'fade', nascimento: '2003-07-05', estreia: 2025 },
  { id: 'primmie', nome: 'primmie', time: 'fs', pais: 'th', funcao: 'duelista', agente: 'jett', nascimento: '2004-10-08', estreia: 2024 },
  { id: 'seph1roth', nome: 'seph1roth', time: 'fs', pais: 'th', funcao: 'sentinela', agente: 'cypher', nascimento: '2003-12-27', estreia: 2026 },
  // Global Esports
  { id: 'autumn', nome: 'Autumn', time: 'ge', pais: 'au', funcao: 'flex', agente: 'yoru', nascimento: '2001-11-09', estreia: 2024 },
  { id: 'kr1stal', nome: 'Kr1stal', time: 'ge', pais: 'ru', funcao: 'iniciador', agente: 'sova', nascimento: '2003-04-03', estreia: 2025 },
  { id: 'patmen', nome: 'PatMen', time: 'ge', pais: 'ph', funcao: 'flex', agente: 'omen', nascimento: '2001-12-05', estreia: 2025 },
  { id: 'udotan', nome: 'UdoTan', time: 'ge', pais: 'kr', funcao: 'duelista', agente: 'neon', nascimento: '2004-05-10', estreia: 2025 },
  { id: 'xavi8k', nome: 'xavi8k', time: 'ge', pais: 'ph', funcao: 'controlador', agente: 'astra', nascimento: '2001-10-28', estreia: 2026 },
  // Rex Regum Qeon
  { id: 'crazyguy', nome: 'crazyguy', time: 'rrq', pais: 'vn', funcao: 'flex', agente: 'sova', nascimento: '1996-08-27', estreia: 2024 },
  { id: 'jemkin', nome: 'Jemkin', time: 'rrq', pais: 'ru', funcao: 'duelista', agente: 'chamber', nascimento: '2004-03-04', estreia: 2024 },
  { id: 'monyet', nome: 'Monyet', time: 'rrq', pais: 'id', funcao: 'flex', agente: 'neon', nascimento: '2005-06-05', estreia: 2023 },
  { id: 'xan', nome: 'Xan', time: 'rrq', pais: 'my', funcao: 'duelista', agente: 'neon', nascimento: '2007-01-02', estreia: 2026 },
  { id: 'xffero', nome: 'xffero', time: 'rrq', pais: 'id', funcao: 'flex', agente: 'viper', nascimento: '2001-08-04', estreia: 2023 },
  // Team Secret
  { id: 'kellys', nome: 'kellyS', time: 'ts', pais: 'ph', funcao: 'flex', agente: 'viper', nascimento: '2000-01-07', estreia: 2025 },
  { id: 'natz', nome: 'natz', time: 'ts', pais: 'id', funcao: 'sentinela', agente: 'cypher', nascimento: '2001-08-01', estreia: 2026 },
  { id: 'styron', nome: 'STYRON', time: 'ts', pais: 'sg', funcao: 'iniciador', agente: 'sova', nascimento: '2001-09-06', estreia: 2026 },
  { id: 'sylvan', nome: 'Sylvan', time: 'ts', pais: 'kr', funcao: 'controlador', agente: 'omen', nascimento: '2001-10-04', estreia: 2023 },
  { id: 'zeus', nome: 'Zeus', time: 'ts', pais: 'ph', funcao: 'duelista', agente: 'neon', nascimento: '2008-04-19', estreia: 2026 },
  // VARREL
  { id: 'c1nder', nome: 'C1ndeR', time: 'vl', pais: 'kr', funcao: 'controlador', agente: 'omen', nascimento: '1999-04-16', estreia: 2026 },
  { id: 'foxy9', nome: 'Foxy9', time: 'vl', pais: 'kr', funcao: 'flex', agente: 'viper', nascimento: '2004-11-20', estreia: 2023 },
  { id: 'oonzmlp', nome: 'oonzmlp', time: 'vl', pais: 'kr', funcao: 'flex', agente: 'sage', nascimento: '2006-10-08', estreia: 2026 },
  { id: 'xuna', nome: 'XuNa', time: 'vl', pais: 'kr', funcao: 'iniciador', agente: 'fade', nascimento: '2007-10-29', estreia: 2026 },
  { id: 'zexy', nome: 'Zexy', time: 'vl', pais: 'kr', funcao: 'duelista', agente: 'raze', nascimento: '2006-06-15', estreia: 2026 },
  // ZETA DIVISION
  { id: 'absol', nome: 'Absol', time: 'zeta', pais: 'jp', funcao: 'duelista', agente: 'neon', nascimento: '2006-08-27', estreia: 2026 },
  { id: 'eko', nome: 'eKo', time: 'zeta', pais: 'kr', funcao: 'flex', agente: 'waylay', nascimento: '2003-02-12', estreia: 2023 },
  { id: 'sugarz3ro', nome: 'SugarZ3ro', time: 'zeta', pais: 'jp', funcao: 'controlador', agente: 'omen', nascimento: '2003-03-18', estreia: 2023 },
  { id: 'syouta', nome: 'SyouTa', time: 'zeta', pais: 'jp', funcao: 'flex', agente: 'viper', nascimento: '2003-01-09', estreia: 2025 },
  { id: 'xdll', nome: 'Xdll', time: 'zeta', pais: 'jp', funcao: 'iniciador', agente: 'sova', nascimento: '2005-12-11', estreia: 2025 },
  // EDward Gaming
  { id: 'chichoo', nome: 'CHICHOO', time: 'edg', pais: 'cn', funcao: 'flex', agente: 'viper', nascimento: '2003-11-27', estreia: 2024 },
  { id: 'jieni7', nome: 'Jieni7', time: 'edg', pais: 'cn', funcao: 'flex', agente: 'kayo', nascimento: '2005-03-19', estreia: 2025 },
  { id: 'nobody', nome: 'nobody', time: 'edg', pais: 'cn', funcao: 'iniciador', agente: 'sova', nascimento: '2002-12-05', estreia: 2024 },
  { id: 'smoggy', nome: 'Smoggy', time: 'edg', pais: 'cn', funcao: 'controlador', agente: 'omen', nascimento: '2002-06-08', estreia: 2024 },
  { id: 'zmjjkk', nome: 'ZmjjKK', time: 'edg', pais: 'cn', funcao: 'duelista', agente: 'jett', nascimento: '2004-03-03', estreia: 2024 },
  // Xi Lai Gaming
  { id: 'happywei', nome: 'happywei', time: 'xlg', pais: 'tw', funcao: 'controlador', agente: 'viper', nascimento: '2004-04-13', estreia: 2025 },
  { id: 'lysoar', nome: 'Lysoar', time: 'xlg', pais: 'cn', funcao: 'controlador', agente: 'omen', nascimento: '2005-02-22', estreia: 2024 },
  { id: 'noman', nome: 'NoMan', time: 'xlg', pais: 'hk', funcao: 'duelista', agente: 'waylay', nascimento: '2004-09-13', estreia: 2025 },
  { id: 'rarga', nome: 'Rarga', time: 'xlg', pais: 'ru', funcao: 'duelista', agente: 'neon', nascimento: '2001-11-20', estreia: 2025 },
  { id: 'wsleo', nome: 'WsLeo', time: 'xlg', pais: 'tw', funcao: 'iniciador', agente: 'sova', nascimento: '2001-03-18', estreia: 2026 },
  // All Gamers
  { id: 'bai', nome: 'Bai', time: 'ag', pais: 'cn', funcao: 'flex', agente: 'cypher', nascimento: '2004-11-27', estreia: 2025 },
  { id: 'f4ngeer', nome: 'f4ngeer', time: 'ag', pais: 'ru', funcao: 'duelista', agente: 'waylay', nascimento: '2007-04-08', estreia: 2026 },
  { id: 'iamgrq', nome: 'iamgrq', time: 'ag', pais: 'cn', funcao: 'controlador', agente: 'omen', nascimento: '2004-09-20', estreia: 2026 },
  { id: 'k1ra', nome: 'K1ra', time: 'ag', pais: 'cn', funcao: 'flex', agente: 'raze', nascimento: '2004-05-28', estreia: 2025 },
  { id: 'shr1mp', nome: 'Shr1mp', time: 'ag', pais: 'cn', funcao: 'iniciador', agente: 'fade', nascimento: '2003-03-21', estreia: 2025 },
  // Bilibili Gaming
  { id: 'ft', nome: 'FT', time: 'blg', pais: 'cn', funcao: 'duelista', agente: 'waylay', nascimento: '2007-06-18', estreia: 2026 },
  { id: 'knight', nome: 'Knight', time: 'blg', pais: 'cn', funcao: 'iniciador', agente: 'fade', nascimento: '2003-10-14', estreia: 2024 },
  { id: 'nephh', nome: 'nephh', time: 'blg', pais: 'sg', funcao: 'controlador', agente: 'omen', nascimento: '2003-03-21', estreia: 2024 },
  { id: 'rushia', nome: 'rushia', time: 'blg', pais: 'cn', funcao: 'flex', agente: 'viper', nascimento: '2006-09-09', estreia: 2025 },
  { id: 'whzy', nome: 'whzy', time: 'blg', pais: 'cn', funcao: 'duelista', agente: 'raze', nascimento: '2003-07-28', estreia: 2024 },
  // Dragon Ranger Gaming
  { id: 'life', nome: 'Life', time: 'drg', pais: 'cn', funcao: 'duelista', agente: 'neon', nascimento: '2002-08-09', estreia: 2024 },
  { id: 'nicc', nome: 'Nicc', time: 'drg', pais: 'tw', funcao: 'iniciador', agente: 'skye', nascimento: '2002-10-31', estreia: 2024 },
  { id: 'spiritz1', nome: 'SpiritZ1', time: 'drg', pais: 'tw', funcao: 'duelista', agente: 'waylay', nascimento: '2006-09-13', estreia: 2025 },
  { id: 'vo0kashu', nome: 'vo0kashu', time: 'drg', pais: 'ru', funcao: 'sentinela', agente: 'cypher', nascimento: '2002-08-02', estreia: 2024 },
  // FunPlus Phoenix
  { id: 'aaaay', nome: 'AAAAY', time: 'fpx', pais: 'cn', funcao: 'flex', agente: 'viper', nascimento: '2002-12-12', estreia: 2024 },
  { id: 'coconut', nome: 'coconut', time: 'fpx', pais: 'hk', funcao: 'iniciador', agente: 'sova', nascimento: '2003-04-04', estreia: 2025 },
  { id: 'kovaq', nome: 'KovaQ', time: 'fpx', pais: 'ch', funcao: 'controlador', agente: 'omen', nascimento: '2003-11-28', estreia: 2025 },
  { id: 'setrod', nome: 'Setrod', time: 'fpx', pais: 'tw', funcao: 'duelista', agente: 'neon', nascimento: '2004-10-18', estreia: 2026 },
  { id: 'xlele', nome: 'Xlele', time: 'fpx', pais: 'cn', funcao: 'duelista', agente: 'waylay', nascimento: '2004-08-09', estreia: 2026 },
  // JDG Esports
  { id: 'berlin', nome: 'BerLIN', time: 'jdg', pais: 'tw', funcao: 'iniciador', agente: 'sova', nascimento: '2004-04-19', estreia: 2024 },
  { id: 'crownfisher', nome: 'crownfisher', time: 'jdg', pais: 'cn', funcao: 'controlador', agente: 'omen', nascimento: '2005-10-24', estreia: 2026 },
  { id: 'yuicaw', nome: 'Yuicaw', time: 'jdg', pais: 'tw', funcao: 'flex', agente: 'cypher', nascimento: '2004-02-20', estreia: 2024 },
  { id: 'zhe', nome: 'zhe', time: 'jdg', pais: 'cn', funcao: 'duelista', agente: 'neon', nascimento: '2004-07-21', estreia: 2026 },
  // Nova Esports
  { id: 'cb', nome: 'cb', time: 'nova', pais: 'cn', funcao: 'duelista', agente: 'yoru', nascimento: '2003-10-04', estreia: 2024 },
  { id: 'ezeir', nome: 'Ezeir', time: 'nova', pais: 'cn', funcao: 'controlador', agente: 'omen', nascimento: '2002-12-18', estreia: 2024 },
  { id: 'guang', nome: 'GuanG', time: 'nova', pais: 'cn', funcao: 'flex', agente: 'viper', nascimento: '2004-05-20', estreia: 2024 },
  { id: 'qiutian', nome: 'qiutiaN', time: 'nova', pais: 'tw', funcao: 'flex', agente: 'fade', nascimento: '1999-11-13', estreia: 2026 },
  { id: 'swagzor', nome: 'swagzor', time: 'nova', pais: 'ru', funcao: 'duelista', agente: 'neon', nascimento: '2008-02-15', estreia: 2026 },
  // Trace Esports
  { id: 'delb', nome: 'deLb', time: 'te', pais: 'id', funcao: 'flex', agente: 'viper', nascimento: '2004-09-10', estreia: 2024 },
  { id: 'fengf', nome: 'FengF', time: 'te', pais: 'cn', funcao: 'flex', agente: 'sova', nascimento: '2003-11-09', estreia: 2024 },
  { id: 'kai', nome: 'Kai', time: 'te', pais: 'cn', funcao: 'duelista', agente: 'neon', nascimento: '2003-10-01', estreia: 2024 },
  { id: 'luok1ng', nome: 'LuoK1ng', time: 'te', pais: 'cn', funcao: 'controlador', agente: 'omen', nascimento: '2002-03-28', estreia: 2024 },
  // Titan Esports Club
  { id: 'coco', nome: 'Coco', time: 'tec', pais: 'cn', funcao: 'controlador', agente: 'viper', nascimento: '2003-10-17', estreia: 2025 },
  { id: 'dynamite', nome: 'Dynamite', time: 'tec', pais: 'cn', funcao: 'duelista', agente: 'neon', nascimento: '2005-06-25', estreia: 2025 },
  { id: 'haodong', nome: 'Haodong', time: 'tec', pais: 'cn', funcao: 'flex', agente: 'cypher', nascimento: '2002-08-04', estreia: 2024 },
  { id: 'lucas', nome: 'lucas', time: 'tec', pais: 'cn', funcao: 'iniciador', agente: 'sova', nascimento: '2006-09-15', estreia: 2025 },
  // TYLOO
  { id: 'erv', nome: 'Erv', time: 'tyl', pais: 'cn', funcao: 'controlador', agente: 'omen', nascimento: '2004-02-16', estreia: 2026 },
  { id: 'scales', nome: 'Scales', time: 'tyl', pais: 'cn', funcao: 'flex', agente: 'viper', nascimento: '2004-10-20', estreia: 2024 },
  { id: 'siufatbb', nome: 'SiuFatBB', time: 'tyl', pais: 'hk', funcao: 'iniciador', agente: 'fade', nascimento: '1999-07-19', estreia: 2024 },
  { id: 'slowly', nome: 'slowly', time: 'tyl', pais: 'cn', funcao: 'flex', agente: 'yoru', nascimento: '2001-09-23', estreia: 2025 },
  { id: 'splash', nome: 'splash', time: 'tyl', pais: 'id', funcao: 'duelista', agente: 'neon', nascimento: '2007-08-14', estreia: 2026 },
  // Wolves Esports
  { id: 'aluba', nome: 'aluba', time: 'wol', pais: 'cn', funcao: 'iniciador', agente: 'sova', nascimento: '2000-10-04', estreia: 2024 },
  { id: 'deryeon', nome: 'Deryeon', time: 'wol', pais: 'sg', funcao: 'controlador', agente: 'omen', nascimento: '2000-07-07', estreia: 2024 },
  { id: 'glacier', nome: 'glacier', time: 'wol', pais: 'tw', funcao: 'duelista', agente: 'neon', nascimento: '2008-03-31', estreia: 2026 },
  { id: 'spring', nome: 'Spring', time: 'wol', pais: 'tw', funcao: 'controlador', agente: 'viper', nascimento: '2003-09-15', estreia: 2024 },
  { id: 'yosemite', nome: 'yosemite', time: 'wol', pais: 'cn', funcao: 'sentinela', agente: 'killjoy', nascimento: '2002-06-22', estreia: 2024 },
];

export const playerById = new Map(players.map((p) => [p.id, p]));
