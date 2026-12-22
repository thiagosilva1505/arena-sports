require("dotenv").config();
const express = require("express");
const path = require("path");

const app = express();
const PORT = process.env.PORT || 3000;
const allowedOrigins = new Set(
  (process.env.ALLOWED_ORIGINS || "http://localhost:3000,http://127.0.0.1:3000")
    .split(",").map(origin => origin.trim()).filter(Boolean)
);
const HIGHLIGHTLY_API_KEY = process.env.HIGHLIGHTLY_API_KEY;
const HIGHLIGHTLY_BASE = "https://soccer.highlightly.net";
const NEWS_CACHE_TTL = 10 * 60 * 1000;
let newsCache = { expiresAt: 0, items: [] };

app.set("trust proxy", 1);

// Limite simples de requisições por IP para proteger a cota gratuita das APIs.
const RATE_LIMIT_WINDOW = 60 * 1000;
const RATE_LIMIT_MAX = 120;
const rateBuckets = new Map();
setInterval(() => {
  const now = Date.now();
  for (const [ip, bucket] of rateBuckets) if (bucket.resetAt <= now) rateBuckets.delete(ip);
}, RATE_LIMIT_WINDOW).unref();

function rateLimit(req, res, next) {
  if (req.method === "OPTIONS" || req.path === "/health") return next();
  const now = Date.now();
  let bucket = rateBuckets.get(req.ip);
  if (!bucket || bucket.resetAt <= now) {
    bucket = { count: 0, resetAt: now + RATE_LIMIT_WINDOW };
    rateBuckets.set(req.ip, bucket);
  }
  bucket.count += 1;
  if (bucket.count > RATE_LIMIT_MAX) {
    res.set("Retry-After", String(Math.ceil((bucket.resetAt - now) / 1000)));
    return res.status(429).json({ error: "Muitas consultas em pouco tempo. Aguarde um minuto e tente novamente." });
  }
  next();
}
app.use("/api", rateLimit);

// Mostra ao visitante só mensagens seguras; o detalhe técnico fica no log do servidor.
function publicError(error, fallback) {
  console.error(fallback, "-", error?.message);
  if (error?.status === 429) return "O limite diário de consultas das fontes de dados foi atingido. Tente novamente mais tarde.";
  return fallback;
}

// ======================================
// COTA DIÁRIA DAS APIS E CACHE CENTRAL
// ======================================
// A Highlightly tem 100 consultas por dia no plano gratuito, zeradas à meia-noite UTC.
// O servidor conta as consultas, lê a cota restante nos cabeçalhos das respostas e
// espaça as atualizações para a cota durar até a virada do dia.
const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const QUOTA_RESERVE = Number(process.env.QUOTA_RESERVE || 10);
// Quanto mais rápido que o ritmo uniforme a cota pode ser gasta (o site não tem visitas o dia todo).
const QUOTA_BURST = Number(process.env.QUOTA_BURST || 3);
const quotas = {
  highlightly: { name: "Highlightly", dailyLimit: Number(process.env.HIGHLIGHTLY_DAILY_LIMIT || 100) }
};

function utcDay() {
  return new Date().toISOString().slice(0, 10);
}

function msUntilQuotaReset() {
  const now = new Date();
  return Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1) - now.getTime();
}

function quotaState(provider) {
  const quota = quotas[provider];
  const today = utcDay();
  if (quota.day !== today) Object.assign(quota, { day: today, used: 0, remaining: null, updatedAt: null });
  return quota;
}

function quotaRemaining(provider) {
  const quota = quotaState(provider);
  return quota.remaining ?? Math.max(quota.dailyLimit - quota.used, 0);
}

function readHeaderNumber(headers, names) {
  for (const name of names) {
    const value = headers?.get?.(name);
    if (value !== null && value !== undefined && value !== "" && Number.isFinite(Number(value))) return Number(value);
  }
  return null;
}

function registerApiCall(provider, response) {
  const quota = quotaState(provider);
  quota.used += 1;
  quota.updatedAt = new Date().toISOString();
  const remaining = readHeaderNumber(response?.headers, ["x-ratelimit-requests-remaining", "x-requests-remaining"]);
  const limit = readHeaderNumber(response?.headers, ["x-ratelimit-requests-limit", "x-requests-limit"]);
  if (limit && limit > 0) quota.dailyLimit = limit;
  if (remaining !== null) quota.remaining = remaining;
  if (response?.status === 429) quota.remaining = 0;
}

// Intervalo mínimo entre atualizações para a cota restante durar até a meia-noite UTC.
// Ex.: 90 consultas livres e 24 h pela frente -> uma atualização a cada ~5 min no máximo.
function quotaPacing(provider) {
  const usable = quotaRemaining(provider) - QUOTA_RESERVE;
  if (usable <= 0) return Infinity;
  return msUntilQuotaReset() / usable / QUOTA_BURST;
}

function quotaError(provider) {
  const error = new Error(`Cota diária da ${quotas[provider].name} esgotada.`);
  error.status = 429;
  return error;
}

const dataCache = new Map();
const dataRefreshes = new Map();
const DATA_CACHE_MAX_ENTRIES = 400;

function saveCacheEntry(key, data) {
  dataCache.delete(key);
  dataCache.set(key, { data, savedAt: Date.now() });
  while (dataCache.size > DATA_CACHE_MAX_ENTRIES) dataCache.delete(dataCache.keys().next().value);
}

function refreshCacheEntry(key, provider, loader) {
  if (dataRefreshes.has(key)) return dataRefreshes.get(key);
  if (quotaRemaining(provider) <= 0) return Promise.reject(quotaError(provider));
  const promise = loader()
    .then((data) => { saveCacheEntry(key, data); return data; })
    .catch((error) => {
      // Marca a falha no dado salvo, para as próximas respostas avisarem que ele está desatualizado.
      const entry = dataCache.get(key);
      if (entry) Object.assign(entry, { failedAt: Date.now(), failReason: error.status === 429 ? "quota" : "error" });
      throw error;
    })
    .finally(() => dataRefreshes.delete(key));
  dataRefreshes.set(key, promise);
  return promise;
}

// Busca com cache: devolve o dado salvo enquanto ele valer; ao vencer, entrega o salvo e atualiza
// em segundo plano (background) ou espera a nova consulta. Se a API falhar ou a cota acabar,
// devolve o último dado salvo com a hora em que foi obtido (stale).
// ttl pode ser um número ou uma função que recebe o dado salvo.
async function cachedFetch(key, provider, ttl, loader, { background = false } = {}) {
  const entry = dataCache.get(key);
  const meta = (item, extra) => ({ data: item.data, savedAt: new Date(item.savedAt).toISOString(), ...extra });
  if (entry) {
    const baseTtl = typeof ttl === "function" ? ttl(entry.data) : ttl;
    const age = Date.now() - entry.savedAt;
    const pacing = quotaPacing(provider);
    if (age < Math.max(baseTtl, pacing === Infinity ? 0 : pacing)) {
      return meta(entry, { cached: true, stale: false });
    }
    if (quotaRemaining(provider) <= QUOTA_RESERVE) {
      return meta(entry, { cached: true, stale: true, reason: "quota" });
    }
    // Falhou há menos de 1 minuto: não tenta de novo agora e avisa que o dado é antigo.
    if (entry.failedAt && Date.now() - entry.failedAt < MINUTE) {
      return meta(entry, { cached: true, stale: true, reason: entry.failReason });
    }
    if (background) {
      refreshCacheEntry(key, provider, loader).catch((error) => console.error(`Falha ao atualizar ${key}:`, error.message));
      return meta(entry, { cached: true, stale: false, refreshing: true });
    }
  }
  try {
    const data = await refreshCacheEntry(key, provider, loader);
    return { data, savedAt: new Date().toISOString(), cached: false, stale: false };
  } catch (error) {
    if (entry) {
      console.error(`Usando dado salvo de ${key}:`, error.message);
      return meta(entry, { cached: true, stale: true, reason: error.status === 429 ? "quota" : "error" });
    }
    throw error;
  }
}

function cacheInfo(result) {
  const info = { cached: result.cached, stale: result.stale, savedAt: result.savedAt };
  if (result.refreshing) info.refreshing = true;
  if (result.reason) info.reason = result.reason;
  return info;
}

const LIVE_STATUSES = new Set(["1H", "2H", "HT", "BT", "ET", "P", "LIVE", "INT"]);
const FINISHED_STATUSES = new Set(["FT", "AET", "PEN", "CANC", "ABD", "AWD", "PST"]);

app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (origin && allowedOrigins.has(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  }
  if (req.method === "OPTIONS") return res.sendStatus(origin && allowedOrigins.has(origin) ? 204 : 403);
  next();
});

app.use(express.static(path.join(__dirname, "public")));

async function apiHighlightly(pathname, params = {}) {
  if (!HIGHLIGHTLY_API_KEY) {
    const error = new Error("Chave da Highlightly não configurada.");
    error.status = 503;
    throw error;
  }

  const url = new URL(`${HIGHLIGHTLY_BASE}${pathname}`);

  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== "") {
      url.searchParams.set(key, value);
    }
  });

  const response = await fetch(url, {
    method: "GET",
    headers: {
      "x-rapidapi-key": HIGHLIGHTLY_API_KEY
    },
    signal: AbortSignal.timeout(10000)
  });
  registerApiCall("highlightly", response);

  const data = await response.json();

  if (!response.ok) {
    const error = new Error(
      data.message || `Erro na Highlightly: HTTP ${response.status}`
    );
    error.status = response.status;
    throw error;
  }

  return data;
}

// Placares incluem os torneios disponíveis em Classificações e competições
// oficiais de seleções principais. Amistosos e torneios de base ficam de fora.
const ALLOWED_HIGHLIGHTLY_COMPETITIONS = [
  { countries: ["brazil"], names: ["serie a", "serie b", "copa do brasil"] },
  { countries: ["argentina"], names: ["liga profesional", "copa argentina"] },
  { countries: ["england"], names: ["premier league", "championship", "fa cup", "league cup", "efl cup", "carabao cup"] },
  { countries: ["spain"], names: ["la liga", "copa del rey"] },
  { countries: ["italy"], names: ["serie a", "coppa italia"] },
  { countries: ["germany"], names: ["bundesliga", "dfb-pokal", "dfb pokal"] },
  { countries: ["france"], names: ["ligue 1", "coupe de france"] },
  { countries: ["portugal"], names: ["primeira liga", "taca de portugal"] },
  { countries: ["turkey", "turkiye"], names: ["super lig", "turkish cup", "turkiye kupasi"] },
  { countries: ["saudi arabia"], names: ["pro league", "king's cup", "kings cup", "super cup"] },
  { countries: ["united states", "usa", "united states of america"], names: ["major league soccer"] },
  { countries: ["mexico"], names: ["liga mx"] },
  { countries: ["world", "europe", "south america", "africa", "asia", "north america", "oceania"], names: [
    "conmebol libertadores", "copa libertadores", "libertadores",
    "conmebol sudamericana", "copa sudamericana", "sudamericana",
    "uefa champions league", "champions league", "uefa europa league", "europa league",
    "uefa conference league", "uefa europa conference league", "conference league",
    "copa do mundo", "world cup", "fifa world cup", "euro championship",
    "uefa european championship", "euro championship - qualification",
    "uefa european championship - qualification", "euro qualification", "uefa nations league",
    "africa cup of nations", "african cup of nations", "afcon", "asian cup", "afc asian cup",
    "ofc nations cup", "arab cup",
    "copa america", "concacaf gold cup", "gold cup", "concacaf nations league",
    "world cup - qualification", "world cup qualification",
    "africa cup of nations - qualification", "asian cup - qualification",
    "concacaf gold cup - qualification", "gold cup qualification", "intercontinental play-offs",
    "fifa intercontinental cup", "intercontinental cup"
  ] }
];

// Campeonatos que aparecem só na tabela, não nos placares (o nome contém "champions league",
// que a lista acima aceita para a Liga dos Campeões da UEFA).
const SCOREBOARD_EXCLUDED_COMPETITIONS = ["afc champions league", "concacaf champions league", "concacaf champions cup"];

function normalizeProviderLabel(value) {
  return String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
}

function isAllowedHighlightlyFixture(match) {
  const leagueName = normalizeProviderLabel(match.league?.name);
  const countryName = normalizeProviderLabel(match.country?.name || match.league?.country?.name);
  const youthCompetitionPattern = /\b(?:u[\s._-]*\d{2,3}|under[\s._-]*\d{2,3}|sub[\s._-]*\d{2,3}|women|woman|female|feminino|feminina|youth|junior|juvenil|reserves?|primavera|academy|olympics?|premier league 2|pl2|professional development league|development league|liga revelacao|elite league)\b/i;
  const fixtureLabels = [
    leagueName,
    normalizeProviderLabel(match.round),
    normalizeProviderLabel(match.homeTeam?.name || match.homeTeam?.fullName),
    normalizeProviderLabel(match.awayTeam?.name || match.awayTeam?.fullName)
  ];
  if (fixtureLabels.some(label => youthCompetitionPattern.test(label))) return false;
  if (SCOREBOARD_EXCLUDED_COMPETITIONS.some(name => leagueName.includes(name))) return false;
  return ALLOWED_HIGHLIGHTLY_COMPETITIONS.some(group => {
    const countryMatches = group.countries.includes(countryName)
      || (group.countries.includes("world") && countryName === "international");
    return countryMatches && group.names.some(name => leagueName === name || leagueName.includes(name));
  });
}

function normalizeHighlightlyFixture(match) {
  const state = match.state || {};
  const descriptions = {
    "to be announced": "TBD", "not started": "NS", "first half": "1H",
    "second half": "2H", "half time": "HT", "break time": "BT",
    "extra time": "ET", "penalties": "P", "in progress": "LIVE",
    "finished": "FT", "finished after penalties": "PEN",
    "finished after extra time": "AET", "postponed": "PST",
    "suspended": "SUSP", "cancelled": "CANC", "abandoned": "ABD",
    "awarded": "AWD", "interrupted": "INT"
  };
  const currentScore = String(state.score?.current || "").match(/(\d+)\s*[-–:]\s*(\d+)/);
  return {
    fixture: {
      id: match.id,
      date: match.date,
      status: {
        short: descriptions[normalizeProviderLabel(state.description)] || "TBD",
        long: state.description || "Unknown",
        elapsed: state.clock ?? null
      }
    },
    league: {
      id: match.league?.id,
      name: match.league?.name,
      country: match.country?.name || match.league?.country?.name
    },
    teams: {
      home: match.homeTeam ? { id: match.homeTeam.id, name: match.homeTeam.name, logo: match.homeTeam.logo } : null,
      away: match.awayTeam ? { id: match.awayTeam.id, name: match.awayTeam.name, logo: match.awayTeam.logo } : null
    },
    goals: { home: currentScore ? Number(currentScore[1]) : null, away: currentScore ? Number(currentScore[2]) : null }
  };
}

const HIGHLIGHTLY_KNOCKOUT_COMPETITIONS = {
  73: { name: "Copa do Brasil", aliases: ["Copa do Brasil"], country: "Brazil", knownId: 62907 },
  130: { name: "Copa Argentina", aliases: ["Copa Argentina"], country: "Argentina" },
  45: { name: "FA Cup", aliases: ["FA Cup"], country: "England" },
  143: { name: "Copa del Rey", aliases: ["Copa del Rey"], country: "Spain" },
  137: { name: "Coppa Italia", aliases: ["Coppa Italia"], country: "Italy" },
  81: { name: "DFB-Pokal", aliases: ["DFB-Pokal", "DFB Pokal"], country: "Germany" },
  66: { name: "Coupe de France", aliases: ["Coupe de France"], country: "France" },
  96: { name: "Taça de Portugal", aliases: ["Taça de Portugal", "Taca de Portugal"], country: "Portugal" },
  206: { name: "Turkish Cup", aliases: ["Turkish Cup", "Türkiye Kupası", "Turkiye Kupasi"], country: "Turkey" },
  504: { name: "King's Cup", aliases: ["King's Cup", "Kings Cup"], country: "Saudi Arabia" },
  48: { name: "League Cup", aliases: ["League Cup", "EFL Cup", "Carabao Cup"], country: "England", knownId: 41632 },
  16: { name: "CONCACAF Champions League", aliases: ["CONCACAF Champions League", "CONCACAF Champions Cup"], country: "World", knownId: 14400 },
  17: { name: "AFC Champions League", aliases: ["AFC Champions League", "AFC Champions League Elite"], country: "World", knownId: 15251 },
  // MLS: os playoffs vêm na mesma liga da temporada regular (~500 jogos). Busca a 1ª página e as
  // 2 últimas, onde ficam os jogos do mata-mata, em vez de percorrer a temporada inteira.
  253: { name: "MLS", aliases: ["Major League Soccer"], country: "USA", knownId: 216087, tailPages: 2 },
  // Liga MX: o play-in e a Liguilla vêm na mesma liga da temporada regular; o id é buscado pelo nome.
  262: { name: "Liga MX", aliases: ["Liga MX", "Liga BBVA MX"], country: "Mexico", tailPages: 2 },
  13: { name: "Libertadores", aliases: ["CONMEBOL Libertadores", "Copa Libertadores"], country: "World", knownId: 11847 },
  11: { name: "Sudamericana", aliases: ["CONMEBOL Sudamericana", "Copa Sudamericana"], country: "World", knownId: 10145 },
  2: { name: "Champions League", aliases: ["UEFA Champions League"], country: "World", knownId: 2486 },
  3: { name: "Europa League", aliases: ["UEFA Europa League"], country: "World", knownId: 3337 },
  848: { name: "Conference League", aliases: ["UEFA Conference League", "UEFA Europa Conference League"], country: "World", knownId: 722432 }
};

function decodeXml(value = "") {
  const decodeEntities = text => text
    .replace(/&#(\d+);/g, (_match, code) => String.fromCodePoint(Number(code)))
    .replace(/&#x([\da-f]+);/gi, (_match, code) => String.fromCodePoint(parseInt(code, 16)))
    .replace(/&nbsp;/gi, " ").replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'");

  const decoded = value.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1");
  // RSS descriptions can contain HTML encoded once or twice. Decode before
  // stripping tags so encoded anchors and their attributes never reach UI.
  return decodeEntities(decodeEntities(decoded))
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ").trim();
}

function rssTag(block, tag) {
  const match = block.match(new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)<\\/${tag}>`, "i"));
  return match ? decodeXml(match[1]) : "";
}

function rssImage(block) {
  const candidates = [
    { tag: "media:thumbnail", imageByDefault: true },
    { tag: "media:content", imageByDefault: false },
    { tag: "enclosure", imageByDefault: false }
  ];
  for (const candidate of candidates) {
    const match = block.match(new RegExp(`<${candidate.tag}\\b([^>]*)\\/?\\s*>`, "i"));
    if (!match) continue;
    const attributes = Object.fromEntries([...match[1].matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)]
      .map(([, name, doubleQuoted, singleQuoted]) => [name.toLowerCase(), doubleQuoted ?? singleQuoted]));
    const isImage = candidate.imageByDefault || attributes.medium === "image" || /^image\//i.test(attributes.type || "");
    if (!isImage || !attributes.url) continue;
    try {
      const imageUrl = new URL(decodeXml(attributes.url));
      if (imageUrl.protocol === "https:") return imageUrl.href;
    } catch {}
  }
  return "";
}

function htmlAttribute(tag, name) {
  const match = tag.match(new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i"));
  return match ? decodeXml(match[1] ?? match[2] ?? match[3]) : "";
}

function openGraphImage(html, pageUrl) {
  for (const [, tag] of html.matchAll(/<meta\b[^>]*>/gi)) {
    const property = htmlAttribute(tag, "property").toLowerCase();
    const name = htmlAttribute(tag, "name").toLowerCase();
    if (property !== "og:image" && property !== "og:image:url" && name !== "twitter:image") continue;
    const value = htmlAttribute(tag, "content");
    if (!value) continue;
    try {
      const imageUrl = new URL(value, pageUrl);
      if (imageUrl.protocol === "https:") return imageUrl.href;
    } catch {}
  }
  return "";
}

async function fetchNewsFeed(sport, terms) {
  const url = new URL("https://news.google.com/rss/search");
  url.searchParams.set("q", terms);
  url.searchParams.set("hl", "pt-BR");
  url.searchParams.set("gl", "BR");
  url.searchParams.set("ceid", "BR:pt-419");
  const response = await fetch(url, {
    headers: { "user-agent": "ArenaSports/1.0 (RSS reader)" },
    signal: AbortSignal.timeout(8000)
  });
  if (!response.ok) throw new Error(`Feed de ${sport}: HTTP ${response.status}`);
  const xml = await response.text();
  return [...xml.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi)].map(([, block]) => {
    const title = rssTag(block, "title");
    const link = rssTag(block, "link");
    const source = rssTag(block, "source");
    const publishedAt = rssTag(block, "pubDate");
    const image = rssImage(block);
    return { title, link, source, publishedAt, image, sport };
  }).filter(item => item.title && /^https:\/\//i.test(item.link));
}

app.get("/api/news", async (_req, res) => {
  if (newsCache.expiresAt > Date.now()) {
    res.set("Cache-Control", "public, max-age=60");
    return res.json({ response: newsCache.items, cached: true });
  }
  const feeds = [
    ["Futebol", "futebol Brasil OR Brasileirão"],
    ["Basquete", "basquete Brasil NBA"],
    ["Vôlei", "vôlei Brasil"],
    ["Tênis", "tênis Brasil"],
    ["Fórmula 1", "Fórmula 1 Brasil"]
  ];
  try {
    const results = await Promise.allSettled(feeds.map(([sport, terms]) => fetchNewsFeed(sport, terms)));
    const items = results.flatMap(result => result.status === "fulfilled" ? result.value : []);
    const unique = [...new Map(items.map(item => [`${item.title}|${item.link}`, item])).values()]
      .sort((a, b) => new Date(b.publishedAt) - new Date(a.publishedAt))
      .slice(0, 30);
    if (!unique.length) throw new Error("Os feeds não retornaram matérias. Tente novamente mais tarde.");
    newsCache = { items: unique, expiresAt: Date.now() + NEWS_CACHE_TTL };
    res.set("Cache-Control", "public, max-age=60");
    res.json({ response: unique, cached: false });
  } catch (error) {
    res.status(502).json({ error: publicError(error, "Não foi possível consultar as notícias.") });
  }
});

async function fetchTodayFixtures(today) {
  const limit = 100;
  const firstPage = await apiHighlightly("/matches", {
    date: today,
    timezone: "America/Sao_Paulo",
    limit,
    offset: 0
  });

  const matches = [...(firstPage.data || firstPage.response || [])];
  const totalCount = Number(firstPage.pagination?.totalCount || matches.length);
  const offsets = [];
  for (let offset = limit; offset < totalCount && offset < 500; offset += limit) offsets.push(offset);

  // As páginas adicionais são consultadas em paralelo, em vez de uma por vez.
  if (offsets.length) {
    const pages = await Promise.all(offsets.map(offset => apiHighlightly("/matches", {
      date: today,
      timezone: "America/Sao_Paulo",
      limit,
      offset
    })));
    pages.forEach(page => matches.push(...(page.data || page.response || [])));
  }

  return matches.filter(isAllowedHighlightlyFixture).map(normalizeHighlightlyFixture);
}

const FIXTURE_DAYS_BACK = 7;
const FIXTURE_DAYS_AHEAD = 14;

function saoPauloDate(date = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit"
  }).format(date);
}

function dayOffset(dateText, baseText) {
  return Math.round((Date.parse(`${dateText}T00:00:00Z`) - Date.parse(`${baseText}T00:00:00Z`)) / 86400000);
}

// Tempo de cache dos placares conforme o que está acontecendo:
// jogo ao vivo 1 min; jogo começando em até 15 min 3 min; resto do dia sem jogo ao vivo 20 min;
// dias passados 6 h; dias futuros 30 min. A cota restante pode espaçar ainda mais (quotaPacing).
function fixturesTtl(fixtures, offset) {
  const now = Date.now();
  if (fixtures.some((item) => LIVE_STATUSES.has(item.fixture?.status?.short))) return MINUTE;
  if (offset < 0) return 6 * HOUR;
  if (offset > 0) return 30 * MINUTE;
  const startingSoon = fixtures.some((item) => {
    if (FINISHED_STATUSES.has(item.fixture?.status?.short)) return false;
    const start = Date.parse(item.fixture?.date || "");
    return Number.isFinite(start) && start - now < 15 * MINUTE && now - start < 30 * MINUTE;
  });
  if (startingSoon) return 3 * MINUTE;
  return fixtures.length ? 20 * MINUTE : 10 * MINUTE;
}

app.get("/api/fixtures", async (req, res) => {
  const today = saoPauloDate();
  const date = req.query.date === undefined ? today : String(req.query.date);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(`${date}T00:00:00Z`))) {
    return res.status(400).json({ error: "Data inválida. Use o formato AAAA-MM-DD." });
  }
  const offset = dayOffset(date, today);
  if (offset < -FIXTURE_DAYS_BACK || offset > FIXTURE_DAYS_AHEAD) {
    return res.status(400).json({ error: "Data fora do período disponível para consulta." });
  }

  try {
    const result = await cachedFetch(
      `fixtures:${date}`,
      "highlightly",
      (fixtures) => fixturesTtl(fixtures, offset),
      () => fetchTodayFixtures(date),
      { background: true }
    );
    res.json({ date, response: result.data, results: result.data.length, ...cacheInfo(result) });
  } catch (error) {
    res.status(error.status || 500).json({ error: publicError(error, "Erro interno ao consultar partidas na Highlightly.") });
  }
});

// Situação de uma partida a partir dos placares já salvos (para decidir o cache dos detalhes).
function savedFixtureStatus(matchId) {
  for (const [key, entry] of dataCache) {
    if (!key.startsWith("fixtures:")) continue;
    const found = entry.data.find((item) => String(item.fixture?.id) === matchId);
    if (found) return found.fixture?.status?.short || null;
  }
  return null;
}

app.get("/api/matches/:matchId/details", async (req, res) => {
  const matchId = String(req.params.matchId || "");
  if (!/^\d+$/.test(matchId)) return res.status(400).json({ error: "ID de partida inválido." });

  // Cada abertura de detalhes gasta 3 consultas; partida encerrada quase não muda.
  const detailsTtl = () => {
    const status = savedFixtureStatus(matchId);
    if (LIVE_STATUSES.has(status)) return 2 * MINUTE;
    if (FINISHED_STATUSES.has(status)) return 12 * HOUR;
    return 15 * MINUTE;
  };

  try {
    const result = await cachedFetch(`details:${matchId}`, "highlightly", detailsTtl, async () => {
      const [statisticsResult, lineupsResult, eventsResult] = await Promise.allSettled([
        apiHighlightly(`/statistics/${matchId}`),
        apiHighlightly(`/lineups/${matchId}`),
        apiHighlightly(`/events/${matchId}`)
      ]);
      const results = [statisticsResult, lineupsResult, eventsResult];
      const quotaHit = results.find((item) => item.status === "rejected" && item.reason?.status === 429);
      if (quotaHit) throw quotaHit.reason;
      return {
        statistics: statisticsResult.status === "fulfilled" ? statisticsResult.value : null,
        lineups: lineupsResult.status === "fulfilled" ? lineupsResult.value : null,
        events: eventsResult.status === "fulfilled" ? eventsResult.value : null,
        errors: {
          statistics: statisticsResult.status === "rejected" ? statisticsResult.reason.message : null,
          lineups: lineupsResult.status === "rejected" ? lineupsResult.reason.message : null,
          events: eventsResult.status === "rejected" ? eventsResult.reason.message : null
        }
      };
    });
    res.json({ response: result.data, ...cacheInfo(result) });
  } catch (error) {
    res.status(error.status || 500).json({ error: publicError(error, "Não foi possível carregar os dados da partida.") });
  }
});

app.get("/api/highlightly/cup-fixtures", async (req, res) => {
  const cupKey = String(req.query.cup || "");
  const cup = HIGHLIGHTLY_KNOCKOUT_COMPETITIONS[cupKey];
  const season = String(req.query.season || new Date().getFullYear());
  if (!cup || !/^\d{4}$/.test(season)) {
    return res.status(400).json({ error: "Informe uma copa e temporada validas." });
  }

  // Jogos da copa: 2 min com jogo ao vivo, 30 min no resto do tempo.
  const cupTtl = (saved) => (saved.matches || []).some((match) => LIVE_STATUSES.has(
    normalizeHighlightlyFixture(match).fixture.status.short)) ? 2 * MINUTE : 30 * MINUTE;

  try {
    const result = await cachedFetch(`cup:${cupKey}:${season}`, "highlightly", cupTtl, () => loadCupFixtures(cup, season));
    if (result.data.notFound) {
      return res.status(404).json({ error: `A Highlightly nao encontrou ${cup.name} na temporada ${season}.` });
    }
    res.json({ response: result.data.matches, leagueId: result.data.leagueId, ...cacheInfo(result) });
  } catch (error) {
    res.status(error.status || 500).json({ error: publicError(error, "Erro ao consultar jogos da copa na Highlightly.") });
  }
});

// O id de cada copa na Highlightly não muda na temporada: fica guardado enquanto o servidor estiver ligado.
const cupLeagueIds = new Map();

async function loadCupFixtures(cup, season) {
  {
    let leagueId = cup.knownId || cupLeagueIds.get(`${cup.name}:${season}`);
    if (!leagueId) {
      let catalog = await apiHighlightly("/leagues", {
        season,
        leagueName: cup.name,
        countryName: cup.country,
        limit: 100,
        offset: 0
      });
      let leagues = catalog.data || catalog.response || [];
      if (!leagues.length) {
        catalog = await apiHighlightly("/leagues", { season, leagueName: cup.name, limit: 100, offset: 0 });
        leagues = catalog.data || catalog.response || [];
      }
      const normalize = value => String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
      const country = normalize(cup.country);
      const aliases = cup.aliases.map(normalize);
      let match = leagues.find(item => aliases.includes(normalize(item.name)) && normalize(item.country?.name) === country)
        || leagues.find(item => aliases.includes(normalize(item.name)));
      if (!match) {
        catalog = await apiHighlightly("/leagues", { season, countryName: cup.country, limit: 100, offset: 0 });
        leagues = catalog.data || catalog.response || [];
        match = leagues.find(item => aliases.includes(normalize(item.name)));
      }
      if (!match) return { notFound: true, matches: [] };
      leagueId = match.id;
      cupLeagueIds.set(`${cup.name}:${season}`, leagueId);
    }

    const matches = [];
    let offset = 0;
    let totalCount = 0;
    let hasMore = true;
    const limit = 100;
    if (cup.tailPages) {
      const first = await apiHighlightly("/matches", { leagueId, season, timezone: "America/Sao_Paulo", limit, offset: 0 });
      matches.push(...(first.data || first.response || []));
      totalCount = Number(first.pagination?.totalCount || matches.length);
      const offsets = [];
      for (let page = cup.tailPages; page >= 1; page -= 1) {
        const tailOffset = Math.max(Math.ceil(totalCount / limit) - page, 1) * limit;
        if (tailOffset < totalCount && !offsets.includes(tailOffset)) offsets.push(tailOffset);
      }
      const pages = await Promise.all(offsets.map((tailOffset) => apiHighlightly("/matches", {
        leagueId, season, timezone: "America/Sao_Paulo", limit, offset: tailOffset
      })));
      pages.forEach((page) => matches.push(...(page.data || page.response || [])));
      return { matches, leagueId };
    }
    do {
      const page = await apiHighlightly("/matches", {
        leagueId,
        season,
        timezone: "America/Sao_Paulo",
        limit,
        offset
      });
      const batch = page.data || page.response || [];
      matches.push(...batch);
      totalCount = Number(page.pagination?.totalCount || batch.length);
      offset += batch.length;
      hasMore = batch.length > 0;
    } while (hasMore && offset < totalCount && offset < 300);

    return { matches, leagueId };
  }
}

app.get("/api/highlightly/leagues", async (req, res) => {
  try {
    const season = String(req.query.season || "2026");
    const leagueName = String(req.query.name || "");
    const countryName = String(req.query.country || "");
    const offset = Number(req.query.offset || 0);
    const limit = Number(req.query.limit || 100);

    // Lista de campeonatos quase não muda: 24 horas de cache.
    const result = await cachedFetch(`leagues:${season}:${leagueName}:${countryName}:${offset}:${limit}`, "highlightly", 24 * HOUR,
      () => apiHighlightly("/leagues", { season, leagueName, offset, limit, ...(countryName ? { countryName } : {}) }));

    res.json({ ...result.data, ...cacheInfo(result) });

  } catch (error) {
    res.status(error.status || 500).json({
      error: publicError(error, "Erro ao consultar campeonatos na Highlightly.")
    });
  }
});

app.get("/api/highlightly/standings", async (req, res) => {
  try {
    const leagueId = String(req.query.leagueId || "");
    const season = String(req.query.season || "");

    if (!/^\d+$/.test(leagueId) || !/^\d{4}$/.test(season)) {
      return res.status(400).json({
        error: "Informe leagueId e season válidos."
      });
    }

    // A tabela só muda depois dos jogos: 1 hora de cache.
    const result = await cachedFetch(`hl-standings:${leagueId}:${season}`, "highlightly", HOUR,
      () => apiHighlightly("/standings", { leagueId, season }));

    res.json({ ...result.data, ...cacheInfo(result) });

  } catch (error) {
    res.status(error.status || 500).json({
      error: publicError(error, "Erro ao consultar classificação na Highlightly.")
    });
  }
});

// Artilheiros e líderes de assistências (dados públicos da ESPN, sem chave), com cache.
const ESPN_LEAGUE_SLUGS = {
  71: "bra.1", 72: "bra.2", 73: "bra.copa_do_brazil", 128: "arg.1",
  13: "conmebol.libertadores", 11: "conmebol.sudamericana",
  2: "uefa.champions", 3: "uefa.europa", 848: "uefa.europa.conf",
  39: "eng.1", 40: "eng.2", 45: "eng.fa", 140: "esp.1", 143: "esp.copa_del_rey",
  135: "ita.1", 137: "ita.coppa_italia", 78: "ger.1", 81: "ger.dfb_pokal",
  61: "fra.1", 94: "por.1", 203: "tur.1", 307: "ksa.1", 504: "ksa.kings.cup",
  48: "eng.league_cup", 16: "concacaf.champions", 17: "afc.champions",
  253: "usa.1", 262: "mex.1"
};
const topPlayersCache = new Map();
const TOP_PLAYERS_TTL = 3 * 60 * 60 * 1000;

function summarizeTopPlayer(leader) {
  const athlete = leader?.athlete || {};
  const team = athlete.team || {};
  const logo = Array.isArray(team.logos) ? team.logos[0]?.href : "";
  const numbers = Object.fromEntries(
    String(leader?.displayValue || "").split(",").map((part) => {
      const [label, value] = part.split(":");
      return [String(label || "").trim().toLowerCase(), Number(value) || 0];
    })
  );
  return {
    id: athlete.id ?? null,
    name: athlete.displayName || athlete.shortName || "",
    photo: logo || "",
    team: team.displayName || team.name || "",
    games: numbers.matches || 0,
    goals: numbers.goals || 0,
    assists: numbers.assists || 0
  };
}

app.get("/api/top-players", async (req, res) => {
  try {
    const league = String(req.query.league || "71");
    if (!/^\d+$/.test(league)) return res.status(400).json({ error: "Informe um campeonato válido." });
    const slug = ESPN_LEAGUE_SLUGS[league];
    if (!slug) return res.json({ scorers: [], assists: [] });
    const cached = topPlayersCache.get(slug);
    if (cached && Date.now() - cached.time < TOP_PLAYERS_TTL) return res.json(cached.data);
    const response = await fetch(`https://site.api.espn.com/apis/site/v2/sports/soccer/${slug}/statistics`);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const json = await response.json();
    const leaders = (name) => ((json.stats || []).find((item) => item.name === name)?.leaders || []).slice(0, 5).map(summarizeTopPlayer);
    const data = { scorers: leaders("goalsLeaders"), assists: leaders("assistsLeaders") };
    topPlayersCache.set(slug, { time: Date.now(), data });
    res.json(data);
  } catch (error) {
    res.status(error.status || 502).json({ error: publicError(error, "Erro ao consultar artilheiros e assistências.") });
  }
});

app.get("/api/health", (_req, res) => {
  res.json({ status: "ok", apiKeyConfigured: Boolean(HIGHLIGHTLY_API_KEY) });
});

// Uso da cota do dia (desde que o servidor iniciou; zera à meia-noite UTC).
app.get("/api/quota", (_req, res) => {
  const report = {};
  for (const provider of Object.keys(quotas)) {
    const quota = quotaState(provider);
    report[provider] = {
      name: quota.name,
      dailyLimit: quota.dailyLimit,
      usedSinceStart: quota.used,
      remaining: quotaRemaining(provider),
      remainingFromProvider: quota.remaining !== null,
      lastCallAt: quota.updatedAt
    };
  }
  res.json({ resetsAt: new Date(Date.now() + msUntilQuotaReset()).toISOString(), reserve: QUOTA_RESERVE, providers: report });
});

app.listen(PORT, () => {
  console.log(`Arena Sports rodando em http://localhost:${PORT}`);
});
