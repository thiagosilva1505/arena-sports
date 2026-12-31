// Robô de posts do Arena Sports no Instagram.
//
// Uso: node post.mjs --type agenda|news|standings [--dry-run] [--out pasta]
//
// Gera as imagens com os dados da API do portal e publica pela API oficial do Instagram.
// Com --dry-run, só gera as imagens e a legenda (nada é publicado nem salvo no histórico).
//
// Variáveis de ambiente:
//   ARENA_API_BASE_URL  endereço da API do portal (o mesmo usado pelo site)
//   IG_ACCESS_TOKEN     token da conta do Instagram (segredo do GitHub)
//   MEDIA_DIR           pasta do branch "instagram-media", onde ficam as imagens e o histórico
//   MEDIA_BASE_URL      endereço público dessa pasta (raw.githubusercontent.com)
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { renderAgenda, renderNews, renderStandings } from "./render.mjs";
import { publishWithBuffer, deleteBufferPost } from "./buffer.mjs";
import { fetchSummary } from "./news.mjs";
import { readAllOutlets, isMensFootball, similar } from "./sources.mjs";

const args = process.argv.slice(2);
const arg = (name) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : undefined; };
const TYPE = arg("type");
const DRY_RUN = args.includes("--dry-run");
const OUT = arg("out") || "out";
// Opcionais: --league <campeonato> força a classificação de um campeonato (ex.: PremierLeague);
// --slot <HHh> troca o post já agendado nesse horário de hoje por este (ex.: 23h).
const LEAGUE = (arg("league") || process.env.FORCE_LEAGUE || "").trim();
const SLOT = (arg("slot") || process.env.REPLACE_SLOT || "").trim();

const API = String(process.env.ARENA_API_BASE_URL || "").replace(/\/+$/, "");
const MEDIA_DIR = process.env.MEDIA_DIR || "media-branch";
const MEDIA_BASE_URL = String(process.env.MEDIA_BASE_URL || "").replace(/\/+$/, "");
const IG_TOKEN = process.env.IG_ACCESS_TOKEN || "";
const BUFFER_KEY = process.env.BUFFER_API_KEY || "";
// Dois tipos de token funcionam: o da API com login do Instagram (graph.instagram.com)
// e o token de Página da API com login do Facebook (graph.facebook.com), detectado sozinho.
let IG_API = "https://graph.instagram.com/v25.0";
const FB_API = "https://graph.facebook.com/v25.0";
const TZ = "America/Sao_Paulo";

// Campeonatos principais (ids da Highlightly, os mesmos do site).
const LEAGUES = [
  { id: 61205, name: "Brasileirão Série A", tag: "Brasileirao", calendarYear: true, table: true },
  { id: 62907, name: "Copa do Brasil", tag: "CopaDoBrasil", calendarYear: true, table: false },
  { id: 11847, name: "Libertadores", tag: "Libertadores", calendarYear: true, table: true },
  { id: 10145, name: "Sul-Americana", tag: "SulAmericana", calendarYear: true, table: true },
  { id: 2486, name: "Champions League", tag: "ChampionsLeague", europe: true, table: true },
  { id: 3337, name: "Europa League", tag: "EuropaLeague", europe: true, table: true },
  { id: 33973, name: "Premier League", tag: "PremierLeague", europe: true, table: true },
  { id: 119924, name: "La Liga", tag: "LaLiga", europe: true, table: true },
  { id: 67162, name: "Bundesliga", tag: "Bundesliga", europe: true, table: true },
  { id: 115669, name: "Serie A Itália", tag: "SerieA", europe: true, table: true },
  // Só para o calendário de classificações (fora da agenda e do rodízio normal).
  { id: 722432, name: "Conference League", tag: "ConferenceLeague", europe: true, table: true, extra: true },
  { id: 52695, name: "Ligue 1", tag: "Ligue1", europe: true, table: true, extra: true },
  { id: 80778, name: "Liga Portugal", tag: "LigaPortugal", europe: true, table: true, extra: true },
  { id: 262041, name: "Saudi Pro League", tag: "SaudiProLeague", table: true, extra: true },
  { id: 34824, name: "Championship", tag: "Championship", table: false, extra: true }
];

// Campeonatos "extra" que entram na agenda de jogos só nestas datas (pedido do Thiago).
const AGENDA_EXTRAS = {
  "2027-01-01": ["SaudiProLeague", "Championship"]
};

// Calendário de classificações das 23h definido pelo Thiago (null = sem post nesse dia).
// Fora dessas datas vale o rodízio normal (sem os campeonatos "extra").
const STANDINGS_CALENDAR = {
  "2026-12-21": "ChampionsLeague", "2026-12-22": "EuropaLeague", "2026-12-23": "ConferenceLeague",
  "2026-12-24": null, "2026-12-25": null,
  "2026-12-26": "PremierLeague", "2026-12-27": "PremierLeague", "2026-12-28": null, "2026-12-29": null, "2026-12-30": "PremierLeague",
  "2026-12-31": null, "2027-01-01": null,
  "2027-01-02": "PremierLeague", "2027-01-03": "LaLiga", "2027-01-04": "SerieA", "2027-01-05": "Bundesliga", "2027-01-06": "Ligue1",
  "2027-01-07": "LigaPortugal", "2027-01-08": "SaudiProLeague", "2027-01-09": "PremierLeague", "2027-01-10": "LaLiga"
};
// Reserva pelo nome, caso o id da partida venha diferente do id da tabela.
const LEAGUE_NAMES = [
  [61205, "brazil", ["serie a"]], [62907, "brazil", ["copa do brasil"]],
  [11847, null, ["conmebol libertadores", "copa libertadores", "libertadores"]],
  [10145, null, ["conmebol sudamericana", "copa sudamericana", "sudamericana"]],
  [2486, null, ["uefa champions league", "champions league"]],
  [3337, null, ["uefa europa league", "europa league"]],
  [33973, "england", ["premier league"]], [119924, "spain", ["la liga", "laliga"]],
  [67162, "germany", ["bundesliga"]], [115669, "italy", ["serie a"]],
  [262041, "saudi arabia", ["pro league", "saudi pro league"]], [34824, "england", ["championship"]]
];

const BASE_TAGS = "#ArenaSports";
const SPORT_TAGS = {
  "Futebol": "#futebol #futebolbrasileiro", "Basquete": "#basquete #NBA",
  "Vôlei": "#volei", "Tênis": "#tenis", "Fórmula 1": "#F1 #Formula1"
};

const normalize = (v) => String(v || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
const LOG = [];
const log = (...m) => { LOG.push(m.join(" ")); console.log(`[instagram]`, ...m); };

function leagueOf(fixture, extras = []) {
  const allowed = (l) => !l.extra || extras.includes(l.tag);
  const id = Number(fixture.league?.id);
  const byId = LEAGUES.find((l) => l.id === id && allowed(l));
  if (byId) return byId;
  const name = normalize(fixture.league?.name);
  const country = normalize(fixture.league?.country).replace(/-/g, " ");
  const found = LEAGUE_NAMES.find(([, c, names]) => names.includes(name) && (!c || c === country));
  return found ? LEAGUES.find((l) => l.id === found[0] && allowed(l)) : null;
}

const dateParts = (date = new Date()) => Object.fromEntries(
  new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
    .formatToParts(date).map((p) => [p.type, p.value])
);
const fmt = (date, options) => new Intl.DateTimeFormat("pt-BR", { timeZone: TZ, ...options }).format(date);

async function api(pathname) {
  if (!API) throw new Error("ARENA_API_BASE_URL não definida.");
  // O Render hiberna: a primeira consulta pode levar ~30 s.
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await fetch(`${API}${pathname}`, { signal: AbortSignal.timeout(90000) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
      return data;
    } catch (error) {
      if (attempt >= 3) throw new Error(`Falha ao consultar ${pathname}: ${error.message}`);
      log(`tentativa ${attempt} falhou (${error.message}); tentando de novo...`);
      await new Promise((r) => setTimeout(r, 15000));
    }
  }
}

// ---------- Histórico (branch instagram-media) ----------
const statePath = () => path.join(MEDIA_DIR, "state.json");
function readState() {
  try { return JSON.parse(fs.readFileSync(statePath(), "utf8")); } catch { return {}; }
}
function writeState(state) {
  fs.mkdirSync(MEDIA_DIR, { recursive: true });
  fs.writeFileSync(statePath(), `${JSON.stringify(state, null, 2)}\n`);
}

// ---------- Montagem de cada tipo de post ----------
// date: "AAAA-MM-DD" (Brasília); sem data, hoje.
async function buildAgenda(date) {
  const data = await api(date ? `/api/fixtures?date=${date}` : "/api/fixtures");
  const today = dateParts();
  const extras = AGENDA_EXTRAS[date || `${today.year}-${today.month}-${today.day}`] || [];
  const fixtures = (data.response || [])
    .map((f) => ({ f, league: leagueOf(f, extras) }))
    .filter(({ f, league }) => league && f.teams?.home && f.teams?.away && !["PST", "CANC", "ABD"].includes(f.fixture?.status?.short))
    .sort((a, b) => Date.parse(a.f.fixture.date) - Date.parse(b.f.fixture.date));
  if (!fixtures.length) return null;

  const order = LEAGUES.map((l) => l.id);
  const byLeague = new Map();
  for (const { f, league } of fixtures) {
    if (!byLeague.has(league.id)) byLeague.set(league.id, { league: league.name, tag: league.tag, matches: [] });
    const date = new Date(f.fixture.date);
    byLeague.get(league.id).matches.push({
      time: Number.isNaN(date.getTime()) ? "--:--" : fmt(date, { hour: "2-digit", minute: "2-digit" }),
      home: f.teams.home.name, away: f.teams.away.name,
      homeLogo: f.teams.home.logo, awayLogo: f.teams.away.logo
    });
  }
  const sections = [...byLeague.entries()].sort((a, b) => order.indexOf(a[0]) - order.indexOf(b[0])).map(([, s]) => s);

  // Pagina: até 9 jogos por imagem (cada campeonato ocupa ~0,6 jogo de espaço no título).
  const paginate = (cap) => {
    const pages = [];
    let current = [], used = 0;
    for (const section of sections) {
      const rest = [...section.matches];
      while (rest.length) {
        const room = Math.floor(cap - used - 0.6);
        if (room < 1) { pages.push(current); current = []; used = 0; continue; }
        const take = rest.splice(0, room);
        current.push({ league: section.league, matches: take });
        used += take.length + 0.6;
      }
    }
    if (current.length) pages.push(current);
    return pages;
  };
  // Mesma quantidade de imagens com os jogos bem distribuídos (sem sobrar uma imagem quase vazia).
  let pages = paginate(9.2);
  for (let cap = 8.2; cap >= 2.2; cap--) {
    const tighter = paginate(cap);
    if (tighter.length > pages.length) break;
    pages = tighter;
  }
  const slides = pages.slice(0, 10);

  const now = date ? new Date(`${date}T12:00:00-03:00`) : new Date();
  const dateLabel = fmt(now, { weekday: "long", day: "2-digit", month: "long" });
  const images = [];
  for (let i = 0; i < slides.length; i++) {
    images.push(await renderAgenda(slides[i], {
      dateLabel: dateLabel.charAt(0).toUpperCase() + dateLabel.slice(1),
      page: slides.length > 1 ? `${i + 1}/${slides.length} • arraste para o lado ›` : null
    }));
  }
  const lines = sections.map((s) => `🏆 ${s.league}\n${s.matches.map((m) => `${m.time} • ${m.home} x ${m.away}`).join("\n")}`);
  const tags = [...new Set(sections.map((s) => `#${s.tag}`))].join(" ");
  const head = `📅 AGENDA DE HOJE • ${fmt(now, { day: "2-digit", month: "2-digit" })}\n\n`;
  const tail = `\n\n⏰ Horários de Brasília\n⚽ Placar ao vivo de todos os jogos no portal — link na bio!\n\n${BASE_TAGS} #futebol ${tags} #agendadojogos`;
  // O Instagram aceita 2.200 caracteres (quebra de linha conta 2); em dia cheio, corta a lista.
  const igLength = (text) => text.length + (text.match(/\n/g) || []).length;
  let body = lines.join("\n\n");
  if (igLength(head + body + tail) > 2150) {
    const kept = [];
    for (const line of body.split("\n")) {
      if (igLength(head + [...kept, line].join("\n") + "\n\n➕ E mais jogos nas imagens!" + tail) > 2150) break;
      kept.push(line);
    }
    body = `${kept.join("\n").trimEnd()}\n\n➕ E mais jogos nas imagens!`;
  }
  const caption = head + body + tail;
  return { images, caption, label: "agenda" };
}

// Notícias: futebol masculino, dos feeds de ge, UOL Esporte, Folha, ESPN Brasil, Lance! e Terra.
function trimSummary(text, max = 320) {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("! "), cut.lastIndexOf("? "));
  return end > 80 ? cut.slice(0, end + 1) : `${cut.slice(0, cut.lastIndexOf(" ")).trim()}…`;
}

async function buildNews(state) {
  const outlets = await readAllOutlets();
  const debug = { feeds: outlets.map(({ outlet, url, items, tried }) => ({ outlet, url, items: items.length, tried })), candidates: [] };
  const posted = new Set(state.postedNews || []);
  const recentTitles = state.postedTitles || [];
  const dayAgo = Date.now() - 36 * 3600 * 1000;
  const items = outlets.flatMap((o) => o.items)
    .filter((i) => Number.isNaN(i.date.getTime()) || i.date.getTime() >= dayAgo)
    .filter(isMensFootball)
    .filter((i) => !/\b(ao vivo|tempo real|minuto a minuto|live)\b/i.test(i.title))
    .filter((i) => !posted.has(i.link) && !posted.has(normalize(i.title)) && !recentTitles.some((t) => similar(t, i.title)))
    .sort((a, b) => (b.date.getTime() || 0) - (a.date.getTime() || 0));
  if (!items.length) {
    log("Nenhuma notícia nova de futebol masculino nos feeds.");
    if (DRY_RUN) { fs.mkdirSync(OUT, { recursive: true }); fs.writeFileSync(path.join(OUT, "noticia-debug.json"), JSON.stringify(debug, null, 2)); }
    return null;
  }

  // Mais recente que tenha resumo: a linha fina do feed ou, se faltar, a da própria matéria.
  let item = null, summary = "";
  // Alterna entre os veículos (o mais recente de cada um primeiro) para nenhum dominar a escolha.
  const queues = new Map();
  for (const i of items) { if (!queues.has(i.source)) queues.set(i.source, []); queues.get(i.source).push(i); }
  const mixed = [];
  while (mixed.length < 24 && [...queues.values()].some((q) => q.length)) {
    for (const q of queues.values()) if (q.length) mixed.push(q.shift());
  }
  for (const candidate of mixed) {
    let text = candidate.summary;
    const titleNorm = normalize(candidate.title);
    // Linha fina ausente, só com o título ou cortada pelo feed ("..."): busca a da matéria.
    if (!text || text.length < 40 || normalize(text).startsWith(titleNorm) || /(\.\.\.|…)$/.test(text)) {
      const fromFeed = text;
      try { text = (await fetchSummary(candidate.link, candidate.title)).summary; } catch (error) { text = ""; }
    }
    // Texto que termina cortado: fica até a última frase completa; sem frase completa, tenta a próxima notícia.
    if (text && /(\.\.\.|…)$/.test(text)) {
      const body = text.replace(/\s*(\.\.\.|…)$/, "");
      const end = Math.max(body.lastIndexOf(". "), body.lastIndexOf("! "), body.lastIndexOf("? "));
      text = end >= 40 ? body.slice(0, end + 1) : "";
    }
    debug.candidates.push({ source: candidate.source, title: candidate.title, link: candidate.link, summary: text, raw: candidate.raw });
    if (text && text.length >= 40) { item = candidate; summary = trimSummary(text); break; }
  }
  if (!item) { item = items[0]; log("Nenhuma notícia recente com resumo; publicando só com o título."); }
  const title = item.title.replace(/\s[-–|]\s(ge|UOL|Folha|ESPN|Lance!?|Terra)[^-–|]*$/i, "").trim();
  const image = await renderNews({ title, sport: "Futebol" });
  const caption = `📰 ${title}\n\n${summary ? `${summary}\n\n` : ""}Fonte: ${item.source}\n🔗 Acompanhe as notícias do dia no portal — link na bio!\n\n${BASE_TAGS} ${SPORT_TAGS.Futebol} #noticias #esportes`;
  return { images: [image], caption, label: "noticia", newsKey: [item.link, normalize(item.title)], newsTitle: item.title, debug };
}

const EUROPE_ONLY_UNTIL = "2027-01-10";
function europeOnly() {
  const d = dateParts();
  return `${d.year}-${d.month}-${d.day}` <= EUROPE_ONLY_UNTIL;
}

async function buildStandings(state, forced = LEAGUE, day) {
  if (!forced) {
    const d = dateParts();
    const date = day || `${d.year}-${d.month}-${d.day}`;
    if (date in STANDINGS_CALENDAR) {
      if (!STANDINGS_CALENDAR[date]) { log(`calendário: sem classificação em ${date}.`); return null; }
      forced = STANDINGS_CALENDAR[date];
      log(`calendário: classificação de ${date} = ${forced}`);
    }
  }
  const all = LEAGUES.filter((l) => l.table && (!l.extra || forced));
  const want = normalize(forced).replace(/[^a-z0-9]/g, "");
  const tables = forced ? all.filter((l) => [l.tag, l.name].some((n) => normalize(n).replace(/[^a-z0-9]/g, "") === want)) : all;
  if (forced && !tables.length) throw new Error(`Campeonato "${forced}" não encontrado. Use: ${all.map((l) => l.tag).join(", ")}`);
  const start = forced ? 0 : Number(state.standingsIndex || 0) % tables.length;
  const year = Number(dateParts().year);
  for (let step = 0; step < tables.length; step++) {
    const index = (start + step) % tables.length;
    const league = tables[index];
    // Regra temporária: até 10/01/2027 (inclusive), a classificação das 23h é só de competições europeias.
    if (!forced && europeOnly() && !league.europe) continue;
    let data;
    try { data = await api(`/api/highlightly/standings?leagueId=${league.id}&season=${year}`); }
    catch (error) { log(`${league.name}: ${error.message}; pulando para o próximo.`); continue; }
    let groups = (data.groups || []).filter((g) => g.standings?.length);
    if (!groups.length) { log(`${league.name}: sem tabela; pulando.`); continue; }
    const grouped = groups.length > 1;
    const blocks = groups.map((g) => ({
      group: grouped ? String(g.name || "").replace(/^Group\b/i, "Grupo") : "",
      rows: g.standings.map((t) => {
        const s = t.total || {};
        return {
          rank: t.position ?? "—", team: t.team?.name || "Clube", logo: t.team?.logo,
          points: t.points ?? 0, played: s.games ?? 0, wins: s.wins ?? 0, draws: s.draws ?? 0,
          losses: s.loses ?? 0, gd: (s.scoredGoals ?? 0) - (s.receivedGoals ?? 0)
        };
      })
    }));
    // Pagina: até 20 linhas por imagem. Tabela única é dividida em partes iguais
    // (ex.: 36 times da Champions em 18 + 18); grupos não são partidos ao meio.
    const ROWS = 20;
    const pages = [];
    if (!grouped) {
      const all = blocks[0].rows, per = Math.ceil(all.length / Math.ceil(all.length / ROWS));
      for (let i = 0; i < all.length; i += per) pages.push([{ group: "", rows: all.slice(i, i + per) }]);
    } else {
      let current = [], used = 0;
      for (const block of blocks) {
        const size = block.rows.length + 1;
        if (current.length && used + size > ROWS) { pages.push(current); current = []; used = 0; }
        current.push(block); used += size;
      }
      if (current.length) pages.push(current);
    }
    const slides = pages.slice(0, 10);
    const seasonLabel = league.calendarYear ? String(year) : `${year}/${String(year + 1).slice(-2)}`;
    const images = [];
    for (let i = 0; i < slides.length; i++) {
      images.push(await renderStandings(slides[i], {
        league: league.name, seasonLabel, rowsPerPage: grouped ? 0 : Math.min(ROWS, Math.max(...slides.map((p) => p[0].rows.length))),
        page: slides.length > 1 ? `${i + 1}/${slides.length} • arraste para o lado ›` : null
      }));
    }
    let summary = "";
    if (!grouped) {
      const rows = blocks[0].rows;
      const leader = rows[0];
      summary = `🥇 ${leader.team} lidera com ${leader.points} pontos.\n\nTop 5:\n${rows.slice(0, 5).map((r) => `${r.rank}º ${r.team} — ${r.points} pts`).join("\n")}\n\n`;
    }
    const caption = `📊 CLASSIFICAÇÃO • ${league.name} ${seasonLabel}\n\n${summary}Tabela completa e estatísticas no portal — link na bio!\n\n${BASE_TAGS} #futebol #${league.tag} #classificacao #tabela`;
    return { images, caption, label: `classificacao-${league.tag.toLowerCase()}`, ...(forced ? {} : { standingsIndex: all.indexOf(league) + 1 }) };
  }
  return null;
}

// ---------- Publicação no Instagram ----------
async function ig(method, pathname, params) {
  const url = new URL(`${IG_API}${pathname}`);
  const body = new URLSearchParams({ ...params, access_token: IG_TOKEN });
  const response = method === "GET"
    ? await fetch(`${url}?${body}`)
    : await fetch(url, { method, body });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data.error) {
    throw new Error(`Instagram ${pathname}: ${data.error?.message || `HTTP ${response.status}`}`);
  }
  return data;
}

async function waitReady(containerId) {
  for (let i = 0; i < 30; i++) {
    const { status_code: status } = await ig("GET", `/${containerId}`, { fields: "status_code" });
    if (status === "FINISHED") return;
    if (status === "ERROR" || status === "EXPIRED") throw new Error(`Contêiner ${containerId}: ${status}`);
    await new Promise((r) => setTimeout(r, 5000));
  }
  throw new Error(`Contêiner ${containerId} não ficou pronto.`);
}

// Descobre a conta do Instagram ligada ao token.
async function igAccount() {
  const viaPage = await fetch(`${FB_API}/me?fields=instagram_business_account{id,username}&access_token=${encodeURIComponent(IG_TOKEN)}`)
    .then((r) => r.json()).catch(() => ({}));
  if (viaPage.instagram_business_account?.id) {
    IG_API = FB_API;
    return { userId: viaPage.instagram_business_account.id, username: viaPage.instagram_business_account.username };
  }
  const me = await ig("GET", "/me", { fields: "user_id,username" });
  return { userId: me.user_id || me.id, username: me.username };
}

async function publish(imageUrls, caption) {
  const { userId, username } = await igAccount();
  log(`publicando em @${username}...`);
  let creationId;
  if (imageUrls.length === 1) {
    ({ id: creationId } = await ig("POST", `/${userId}/media`, { image_url: imageUrls[0], caption }));
  } else {
    const children = [];
    for (const url of imageUrls) {
      const { id } = await ig("POST", `/${userId}/media`, { image_url: url, is_carousel_item: "true" });
      await waitReady(id);
      children.push(id);
    }
    ({ id: creationId } = await ig("POST", `/${userId}/media`, { media_type: "CAROUSEL", children: children.join(","), caption }));
  }
  await waitReady(creationId);
  const { id } = await ig("POST", `/${userId}/media_publish`, { creation_id: creationId });
  const { permalink } = await ig("GET", `/${id}`, { fields: "permalink" }).catch(() => ({}));
  log(`publicado: ${permalink || id}`);
  return { id, permalink };
}

function git(...gitArgs) {
  return execFileSync("git", ["-C", MEDIA_DIR, ...gitArgs], { stdio: ["ignore", "pipe", "inherit"] }).toString().trim();
}
function pushMedia(message) {
  git("add", "-A");
  try { git("diff", "--cached", "--quiet"); return; } catch {}
  git("commit", "-m", message);
  for (let i = 0; i < 3; i++) {
    try { git("push", "origin", "HEAD:instagram-media"); return; }
    catch { git("pull", "--rebase", "origin", "instagram-media"); }
  }
  throw new Error("Não foi possível enviar as imagens para o branch instagram-media.");
}

async function waitPublicUrl(url) {
  for (let i = 0; i < 12; i++) {
    const response = await fetch(url, { method: "HEAD" }).catch(() => null);
    if (response?.ok) return;
    await new Promise((r) => setTimeout(r, 5000));
  }
  throw new Error(`A imagem não ficou acessível em ${url}`);
}

// ---------- Execução ----------
// Horários fixos (Brasília, UTC-3). O GitHub pode atrasar horas, então o robô roda de hora em hora
// e agenda no Buffer, para o horário exato, os posts das próximas horas.
const SLOTS = [
  { hour: 7, type: "agenda" }, { hour: 9, type: "news" }, { hour: 12, type: "news" }, { hour: 15, type: "news" },
  { hour: 18, type: "news" }, { hour: 21, type: "news" }, { hour: 23, type: "standings" }
];
// Com quanta antecedência cada tipo é preparado e agendado no Buffer.
// A agenda sai na véspera (os jogos do dia seguinte já são conhecidos), para nunca falhar.
const LOOKAHEAD = { agenda: 20 * 3600e3, news: 4 * 3600e3, standings: 3 * 3600e3 };
const LATE_MS = 3 * 3600 * 1000;         // horário que passou há até 3 h sem post: publica na hora
const AGENDA_LATE_UNTIL_HOUR = 21;       // agenda atrasada ainda sai (na hora) até 21h, e antes de tudo

const slotKey = (d, hour) => `${d.year}-${d.month}-${d.day} ${String(hour).padStart(2, "0")}h`;

function upcomingSlots(now = Date.now()) {
  const slots = [];
  for (const dayOffset of [-1, 0, 1]) {
    const d = dateParts(new Date(now + dayOffset * 86400000));
    const day = `${d.year}-${d.month}-${d.day}`;
    for (const slot of SLOTS) {
      const at = Date.UTC(Number(d.year), Number(d.month) - 1, Number(d.day), slot.hour + 3, 0, 0);
      const lateLimit = slot.type === "agenda" ? Date.UTC(Number(d.year), Number(d.month) - 1, Number(d.day), AGENDA_LATE_UNTIL_HOUR + 3) - at : LATE_MS;
      if (at > now - lateLimit && at <= now + LOOKAHEAD[slot.type]) {
        slots.push({ ...slot, at, day, key: slotKey(d, slot.hour), agendaKey: slotKey(d, 7) });
      }
    }
  }
  return slots.sort((a, b) => a.at - b.at);
}

async function buildPost(type, state, day) {
  let post = null;
  if (type === "agenda") {
    post = await buildAgenda(day);
    if (!post) log("Nenhum jogo dos campeonatos principais hoje; uma notícia vai no lugar.");
  }
  if (type === "standings") post = await buildStandings(state, LEAGUE, day);
  if (!post && type !== "standings") post = await buildNews(state);
  return post;
}

function saveFiles(post, stampDate) {
  const p = dateParts(stampDate);
  const stamp = `${p.year}-${p.month}-${p.day}`;
  const folder = DRY_RUN ? OUT : path.join(MEDIA_DIR, "media", stamp);
  fs.mkdirSync(folder, { recursive: true });
  const base = `${p.hour}${p.minute}-${post.label}`;
  const names = post.images.map((_, i) => `${base}${post.images.length > 1 ? `-${i + 1}` : ""}.jpg`);
  post.images.forEach((buffer, i) => fs.writeFileSync(path.join(folder, names[i]), buffer));
  fs.writeFileSync(path.join(folder, `${base}.txt`), post.caption);
  if (DRY_RUN && post.debug) fs.writeFileSync(path.join(folder, `${base}-debug.json`), JSON.stringify(post.debug, null, 2));
  log(`${post.images.length} imagem(ns) em ${folder}`);
  return { stamp, names };
}

// Publica (ou agenda no Buffer para dueAt) e registra no histórico em memória.
async function send(post, state, dueAt, files) {
  let result;
  if (BUFFER_KEY) {
    const { target, post: sent } = await publishWithBuffer(BUFFER_KEY, post.images, post.caption, state.buffer, dueAt);
    state.buffer = target;
    result = { id: sent.id };
    log(dueAt ? `agendado no Buffer para ${new Date(dueAt).toISOString()} (post ${sent.id})` : `enviado ao Buffer para publicar agora (post ${sent.id})`);
  } else {
    if (!MEDIA_BASE_URL) throw new Error("MEDIA_BASE_URL não definida.");
    pushMedia(`Imagens do post ${post.label}`);
    const urls = files.names.map((name) => `${MEDIA_BASE_URL}/media/${files.stamp}/${name}`);
    for (const url of urls) await waitPublicUrl(url);
    result = await publish(urls, post.caption);
  }
  if (post.newsKey) state.postedNews = [...post.newsKey, ...(state.postedNews || [])].slice(0, 400);
  if (post.newsTitle) state.postedTitles = [post.newsTitle, ...(state.postedTitles || [])].slice(0, 60);
  if (post.standingsIndex !== undefined) state.standingsIndex = post.standingsIndex;
  state.lastPosts = [{ at: new Date(dueAt || Date.now()).toISOString(), type: post.label, id: result.permalink || result.id }, ...(state.lastPosts || [])].slice(0, 50);
  return result;
}

// Modo agenda (execuções de hora em hora): garante um post para cada horário das próximas horas.
async function plan() {
  const state = readState();
  state.slots ||= {};
  const now = Date.now();
  const slots = upcomingSlots(now).filter((slot) => !state.slots[slot.key]);
  if (!slots.length) { log("Nenhum horário novo para preparar agora."); return; }
  const agendaFailed = new Set();
  for (const slot of slots) {
    const late = slot.at <= now;
    // A agenda é sempre o primeiro post do dia: sem ela resolvida, nada mais daquele dia sai.
    if (slot.type !== "agenda" && !state.slots[slot.agendaKey]) {
      const agendaWindowOver = now >= Date.parse(`${slot.day}T${String(AGENDA_LATE_UNTIL_HOUR).padStart(2, "0")}:00:00-03:00`);
      if (!agendaWindowOver || agendaFailed.has(slot.day)) {
        log(`horário ${slot.key} aguarda a agenda do dia (${slot.agendaKey}).`);
        continue;
      }
    }
    log(`horário ${slot.key} (${slot.type})${late ? " — passou sem post; publicando agora" : ""}`);
    let post;
    try {
      post = slot.type === "agenda" ? await buildAgenda(slot.day) : await buildPost(slot.type, state, slot.day);
    } catch (error) {
      if (slot.type === "agenda") { agendaFailed.add(slot.day); log(`agenda de ${slot.day} falhou: ${error.message}`); continue; }
      throw error;
    }
    if (!post) {
      log(slot.type === "agenda" ? "sem jogos dos campeonatos principais nesse dia." : "nada para publicar nesse horário.");
      // Agenda vazia preparada na véspera: confere de novo no próprio dia antes de desistir.
      const today = (({ year, month, day }) => `${year}-${month}-${day}`)(dateParts());
      if (slot.type === "agenda" && slot.day !== today) continue;
      if (!DRY_RUN) state.slots[slot.key] = { skipped: true, scheduledFor: new Date(slot.at).toISOString() };
      continue;
    }
    const files = saveFiles(post, new Date(slot.at));
    if (DRY_RUN) { log(`legenda:\n${post.caption}`); continue; }
    const dueAt = late || !BUFFER_KEY ? null : slot.at;
    if (!BUFFER_KEY && !late) { log("sem Buffer não há agendamento; esse horário fica para a próxima execução."); continue; }
    const result = await send(post, state, dueAt, files);
    state.slots[slot.key] = { type: post.label, id: result.id, scheduledFor: new Date(slot.at).toISOString() };
    writeState(state);
    pushMedia(`Post ${post.label} ${late ? "publicado" : "agendado"} para ${slot.key}`);
  }
  // Guarda só os últimos dias de horários.
  const cutoff = now - 4 * 86400000;
  for (const [key, value] of Object.entries(state.slots)) {
    if (value.scheduledFor && Date.parse(value.scheduledFor) < cutoff) delete state.slots[key];
  }
  if (!DRY_RUN) { writeState(state); pushMedia("Histórico: limpeza de horários antigos"); }
}

// Modo manual: um post de um tipo, publicado na hora.
async function postNow() {
  const state = readState();
  if (SLOT) return replaceSlot(state);
  const post = await buildPost(TYPE, state);
  if (!post) { log("Nada para publicar agora."); return; }
  const files = saveFiles(post, new Date());
  log(`legenda:\n${post.caption}`);
  if (DRY_RUN) { log("Modo de teste: nada foi publicado."); return; }
  await send(post, state, null, files);
  // Um post manual perto de um horário do mesmo tipo vale por esse horário.
  const kind = post.label.startsWith("classificacao") ? "standings" : post.label === "agenda" ? "agenda" : "news";
  state.slots ||= {};
  for (const slot of upcomingSlots()) {
    if (slot.type === kind && Math.abs(slot.at - Date.now()) <= LATE_MS && !state.slots[slot.key]) {
      state.slots[slot.key] = { type: post.label, manual: true, scheduledFor: new Date(slot.at).toISOString() };
    }
  }
  writeState(state);
  pushMedia(`Histórico: ${post.label} publicado`);
}

// Troca o post agendado num horário de hoje (ex.: 23h) por um novo do tipo pedido.
// A agenda sai na véspera: se o horário de hoje já passou, troca a de amanhã.
async function replaceSlot(state) {
  const hour = Number(SLOT.replace(/\D/g, ""));
  const slotTime = (d) => Date.UTC(Number(d.year), Number(d.month) - 1, Number(d.day), hour + 3, 0, 0);
  let d = dateParts();
  if (TYPE === "agenda" && slotTime(d) <= Date.now()) d = dateParts(new Date(Date.now() + 86400000));
  const key = slotKey(d, hour);
  const at = slotTime(d);
  if (at <= Date.now()) throw new Error(`O horário ${key} já passou.`);
  const old = state.slots?.[key];
  const day = `${d.year}-${d.month}-${d.day}`;
  const post = TYPE === "agenda" ? await buildAgenda(day) : await buildPost(TYPE, state, day);
  if (!post) { log("Nada para publicar."); return; }
  const files = saveFiles(post, new Date(at));
  log(`legenda:\n${post.caption}`);
  if (DRY_RUN) { log(`Modo de teste: substituiria ${key} (${old?.type || "vazio"}).`); return; }
  if (old?.id && BUFFER_KEY) {
    await deleteBufferPost(BUFFER_KEY, old.id);
    log(`post anterior de ${key} (${old.type}) removido do Buffer`);
    // A classificação trocada volta a ser a próxima do rodízio.
    const tag = old.type?.startsWith("classificacao-") ? old.type.slice(14) : "";
    const idx = LEAGUES.filter((l) => l.table).findIndex((l) => l.tag.toLowerCase() === tag);
    if (idx >= 0) state.standingsIndex = idx;
  }
  const result = await send(post, state, at, files);
  state.slots[key] = { type: post.label, id: result.id, scheduledFor: new Date(at).toISOString() };
  writeState(state);
  pushMedia(`Horário ${key} trocado para ${post.label}`);
}

// Post personalizado: imagens (*.jpg, em ordem de nome) e legenda.txt do branch instagram-custom.
async function postCustom() {
  const dir = process.env.CUSTOM_DIR || "custom-post";
  const files = fs.readdirSync(dir).filter((f) => /\.jpe?g$/i.test(f)).sort();
  if (!files.length) throw new Error(`Nenhuma imagem .jpg em ${dir}.`);
  const caption = fs.readFileSync(path.join(dir, "legenda.txt"), "utf8").trim();
  const post = { images: files.map((f) => fs.readFileSync(path.join(dir, f))), caption, label: "personalizado" };
  const state = readState();
  const saved = saveFiles(post, new Date());
  log(`${files.length} imagem(ns): ${files.join(", ")}\nlegenda:\n${caption}`);
  if (DRY_RUN) { log("Modo de teste: nada foi publicado."); return; }
  await send(post, state, null, saved);
  writeState(state);
  pushMedia("Histórico: post personalizado publicado");
}

async function main() {
  if (!["agenda", "news", "standings", "plan", "custom"].includes(TYPE)) throw new Error("Use --type plan|agenda|news|standings|custom");
  if (!DRY_RUN && !BUFFER_KEY && !IG_TOKEN) {
    console.log("::warning::Segredo BUFFER_API_KEY (ou IG_ACCESS_TOKEN) ainda não configurado; nada foi publicado.");
    return;
  }
  try {
    if (TYPE === "plan") await plan(); else if (TYPE === "custom") await postCustom(); else await postNow();
  } finally {
    if (DRY_RUN) { fs.mkdirSync(OUT, { recursive: true }); fs.writeFileSync(path.join(OUT, "log.txt"), LOG.join("\n")); }
  }
}

main().catch((error) => {
  console.error(`[instagram] ERRO: ${error.message}`);
  process.exit(1);
});
