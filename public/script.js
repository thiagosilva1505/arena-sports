const API_BASE_URL = String(window.ARENA_API_BASE_URL || "").replace(/\/+$/, "");
const apiUrl = (pathname) => `${API_BASE_URL}${pathname}`;

const searchInput = document.querySelector("#search-input");
let newsCards = [...document.querySelectorAll(".news-card")];
const sportButtons = [...document.querySelectorAll(".sport-chip")];
const emptyState = document.querySelector("#empty-state");
const newsCount = document.querySelector("#news-count");
const newsGrid = document.querySelector("#news-grid");
const newsStatus = document.querySelector("#news-status");
const menuToggle = document.querySelector("#menu-toggle");
const mainNav = document.querySelector("#main-nav");
const themeToggle = document.querySelector("#theme-toggle");

let savedTheme = "dark";
try {
  savedTheme = localStorage.getItem("arena-theme") === "light" ? "light" : "dark";
} catch {}

function applyTheme(theme, save = false) {
  const isLight = theme === "light";
  document.documentElement.dataset.theme = isLight ? "light" : "dark";
  if (themeToggle) {
    themeToggle.innerHTML = isLight
      ? '<span aria-hidden="true">☾</span><span>Tema escuro</span>'
      : '<span aria-hidden="true">☀</span><span>Tema claro</span>';
    themeToggle.setAttribute("aria-label", `Ativar tema ${isLight ? "escuro" : "claro"}`);
    themeToggle.setAttribute("aria-pressed", String(isLight));
  }
  if (save) {
    try { localStorage.setItem("arena-theme", isLight ? "light" : "dark"); } catch {}
  }
}

applyTheme(savedTheme);
themeToggle?.addEventListener("click", () => {
  applyTheme(document.documentElement.dataset.theme === "light" ? "dark" : "light", true);
});

let activeSport = "Todos";

function filterNews() {
  const query = searchInput.value.trim().toLocaleLowerCase("pt-BR");
  let visible = 0;
  newsCards.forEach((card) => {
    const matchesSport = activeSport === "Todos" || card.dataset.sport === activeSport;
    const matchesSearch = !query || `${card.dataset.title} ${card.textContent}`.toLocaleLowerCase("pt-BR").includes(query);
    const show = matchesSport && matchesSearch;
    card.hidden = !show;
    if (show) visible++;
  });
  emptyState.hidden = visible > 0 || newsCards.length === 0;
  newsCount.textContent = `${visible} ${visible === 1 ? "notícia" : "notícias"}`;
}

// O Google Notícias devolve o título com a fonte no fim ("Título - CNN Brasil").
// Como a fonte já aparece no cartão, remove esse final quando ele repete a fonte.
function cleanNewsTitle(title, source) {
  const text = String(title || "").trim();
  const name = String(source || "").trim();
  if (!name) return text;
  const escaped = name.replace(/[.*+?^$(){}|[\]\\]/g, "\\$&");
  const cleaned = text.replace(new RegExp("\\s+[-–—|]\\s+" + escaped + "\\s*$", "i"), "").trim();
  return cleaned || text;
}

function renderNews(items) {
  newsGrid.replaceChildren();
  items.forEach((item) => {
    const title = cleanNewsTitle(item.title, item.source);
    const card = document.createElement("article");
    card.className = "news-card";
    card.dataset.sport = item.sport || "Todos";
    card.dataset.title = title;

    const copy = document.createElement("div");
    copy.className = "news-copy";
    const category = document.createElement("p");
    category.className = "news-category";
    category.textContent = `NOTÍCIAS • ${(item.sport || "ESPORTES").toLocaleUpperCase("pt-BR")}`;
    const heading = document.createElement("h3");
    heading.textContent = title;
    const meta = document.createElement("div");
    meta.className = "news-meta";
    const source = document.createElement("span");
    source.className = "read-time";
    source.textContent = item.source || "Fonte original";
    const date = document.createElement("time");
    date.className = "read-time";
    const published = new Date(item.publishedAt);
    if (!Number.isNaN(published.getTime())) {
      date.dateTime = published.toISOString();
      date.textContent = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }).format(published);
    }
    meta.append(source, date);
    const link = document.createElement("a");
    link.className = "news-source-link";
    link.href = item.link;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = "Ler no site da publicação ↗";
    copy.append(category, heading, meta, link);
    card.append(copy);
    newsGrid.append(card);
  });
  newsCards = [...newsGrid.querySelectorAll(".news-card")];
  filterNews();
}

async function loadNews() {
  newsStatus.textContent = "Buscando as notícias mais recentes...";
  try {
    // Mostra imediatamente as últimas notícias salvas no aparelho enquanto o servidor responde.
    const cached = JSON.parse(localStorage.getItem("arena-news-cache") || "null");
    if (Array.isArray(cached) && cached.length) renderNews(cached);
  } catch {}
  try {
    const response = await fetch(apiUrl("/api/news"));
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Não foi possível carregar as notícias.");
    renderNews(data.response || []);
    try { localStorage.setItem("arena-news-cache", JSON.stringify(data.response || [])); } catch {}
    newsStatus.textContent = "Selecione uma matéria para abrir a publicação original.";
  } catch (error) {
    newsStatus.textContent = `${error.message} Atualize a página para tentar novamente.`;
    newsCount.textContent = "Feed indisponível";
  }
}

sportButtons.forEach((button) => button.addEventListener("click", () => {
  sportButtons.forEach((item) => item.classList.remove("selected"));
  button.classList.add("selected");
  activeSport = button.dataset.sport;
  filterNews();
}));
searchInput.addEventListener("input", filterNews);
menuToggle.addEventListener("click", () => {
  const isOpen = mainNav.classList.toggle("open");
  menuToggle.setAttribute("aria-expanded", String(isOpen));
  menuToggle.setAttribute("aria-label", isOpen ? "Fechar menu" : "Abrir menu");
});
mainNav.querySelectorAll("a").forEach((link) => link.addEventListener("click", () => {
  mainNav.classList.remove("open");
  menuToggle.setAttribute("aria-expanded", "false");
}));

document.querySelector("#year").textContent = new Date().getFullYear();
document.querySelector("#today-label").textContent = new Intl.DateTimeFormat("pt-BR", {
  weekday: "long", day: "2-digit", month: "long", year: "numeric"
}).format(new Date()).toLocaleUpperCase("pt-BR");
filterNews();
loadNews();

const scoreGrid = document.querySelector("#score-grid");
const apiStatus = document.querySelector("#api-status");
const refreshButton = document.querySelector("#refresh-scores");
const statsPanel = document.querySelector("#estatisticas");
const matchModal = document.querySelector("#match-modal");
const matchModalContent = document.querySelector("#match-modal-content");
const matchModalClose = document.querySelector("#match-modal-close");

// Se o servidor de imagens do escudo estiver indisponível, mostra uma sigla
// no lugar do ícone quebrado. O listener usa captura porque "error" não borbulha.
scoreGrid.addEventListener("error", (event) => {
  const image = event.target;
  if (!(image instanceof HTMLImageElement) || !image.classList.contains("team-logo")) return;
  const fallback = document.createElement("span");
  fallback.className = "team-icon";
  fallback.textContent = image.dataset.fallback || "TIME";
  image.replaceWith(fallback);
}, true);

function formatTime(dateString) {
  if (!dateString) return "Horário indisponível";
  return new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" }).format(new Date(dateString));
}
function scoreValue(value) {
  return value === null || value === undefined ? "—" : value;
}

function normalizeCompetitionLabel(value) {
  return String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
}

function translateCompetitionName(league = {}) {
  const name = normalizeCompetitionLabel(league.name);
  const country = normalizeCompetitionLabel(league.country);
  const countrySpecific = {
    "brazil|serie a": "Brasileirão Série A",
    "brazil|serie b": "Brasileirão Série B",
    "argentina|liga profesional argentina": "Liga Profissional Argentina",
    "turkey|super lig": "Campeonato Turco - Süper Lig",
    "saudi-arabia|pro league": "Liga Saudita",
    "saudi arabia|super cup": "Supercopa Saudita",
    "saudi-arabia|super cup": "Supercopa Saudita",
    "usa|major league soccer": "MLS"
  };
  const competitionSpecific = {
    "premier league": "Campeonato Inglês - Premier League",
    "championship": "Campeonato Inglês - Championship",
    "fa cup": "Copa da Inglaterra",
    "league cup": country === "england" ? "Copa da Liga Inglesa" : league.name,
    "efl cup": "Copa da Liga Inglesa",
    "carabao cup": "Copa da Liga Inglesa",
    "la liga": "Campeonato Espanhol - La Liga",
    "copa del rey": "Copa do Rei da Espanha",
    "serie a": country === "italy" ? "Campeonato Italiano - Serie A" : league.name,
    "coppa italia": "Copa da Itália",
    "bundesliga": "Campeonato Alemão - Bundesliga",
    "dfb-pokal": "Copa da Alemanha",
    "dfb pokal": "Copa da Alemanha",
    "ligue 1": "Campeonato Francês - Ligue 1",
    "coupe de france": "Copa da França",
    "primeira liga": "Campeonato Português - Primeira Liga",
    "taca de portugal": "Taça de Portugal",
    "turkish cup": "Copa da Turquia",
    "king's cup": "Copa do Rei da Arábia Saudita",
    "kings cup": "Copa do Rei da Arábia Saudita",
    "liga mx": "Campeonato Mexicano - Liga MX",
    "copa argentina": "Copa Argentina",
    "conmebol libertadores": "Copa Libertadores",
    "copa libertadores": "Copa Libertadores",
    "conmebol sudamericana": "Copa Sul-Americana",
    "copa sudamericana": "Copa Sul-Americana",
    "uefa champions league": "Liga dos Campeões da UEFA",
    "uefa europa league": "Liga Europa da UEFA",
    "uefa conference league": "Liga Conferência da UEFA",
    "uefa europa conference league": "Liga Conferência da UEFA",
    "world cup": "Copa do Mundo",
    "fifa world cup": "Copa do Mundo",
    "fifa world cup - qualification": "Eliminatórias da Copa do Mundo",
    "euro championship": "Eurocopa",
    "uefa european championship": "Eurocopa",
    "uefa european championship - qualification": "Eliminatórias da Eurocopa",
    "euro championship - qualification": "Eliminatórias da Eurocopa",
    "uefa nations league": "Liga das Nações da UEFA",
    "copa america": "Copa América",
    "friendlies": "Amistosos internacionais",
    "africa cup of nations": "Copa Africana de Nações",
    "africa cup of nations - qualification": "Eliminatórias da Copa Africana de Nações",
    "asian cup": "Copa da Ásia",
    "asian cup - qualification": "Eliminatórias da Copa da Ásia",
    "concacaf gold cup": "Copa Ouro da CONCACAF",
    "concacaf gold cup - qualification": "Eliminatórias da Copa Ouro da CONCACAF",
    "concacaf nations league": "Liga das Nações da CONCACAF",
    "world cup - qualification africa": "Eliminatórias da Copa do Mundo - África",
    "world cup qualification - africa": "Eliminatórias da Copa do Mundo - África",
    "world cup - qualification asia": "Eliminatórias da Copa do Mundo - Ásia",
    "world cup qualification - asia": "Eliminatórias da Copa do Mundo - Ásia",
    "world cup - qualification concacaf": "Eliminatórias da Copa do Mundo - CONCACAF",
    "world cup qualification - concacaf": "Eliminatórias da Copa do Mundo - CONCACAF",
    "world cup - qualification europe": "Eliminatórias da Copa do Mundo - Europa",
    "world cup qualification - europe": "Eliminatórias da Copa do Mundo - Europa",
    "world cup - qualification oceania": "Eliminatórias da Copa do Mundo - Oceania",
    "world cup qualification - oceania": "Eliminatórias da Copa do Mundo - Oceania",
    "world cup - qualification south america": "Eliminatórias da Copa do Mundo - América do Sul",
    "world cup qualification - south america": "Eliminatórias da Copa do Mundo - América do Sul",
    "world cup - qualification intercontinental play-offs": "Repescagem intercontinental da Copa do Mundo",
    "fifa intercontinental cup": "Copa Intercontinental da FIFA",
    "intercontinental cup": "Copa Intercontinental da FIFA",
    "copa do brasil": "Copa do Brasil",
    "liga profesional argentina": "Liga Profissional Argentina",
    "super lig": "Campeonato Turco - Süper Lig",
    "pro league": country === "saudi-arabia" ? "Liga Saudita" : league.name,
    "major league soccer": "MLS"
  };
  return countrySpecific[`${country}|${name}`] || competitionSpecific[name] || league.name || "Futebol";
}

function translateCompetitionCountry(country, leagueName) {
  if (/uefa/i.test(String(leagueName || ""))) return "Europa";
  if (/\bafc\b/i.test(String(leagueName || ""))) return "Ásia";
  const countries = {
    "world": "Seleções",
    "international": "Seleções",
    "europe": "Europa",
    "south america": "América do Sul",
    "brazil": "Brasil",
    "argentina": "Argentina",
    "england": "Inglaterra",
    "spain": "Espanha",
    "italy": "Itália",
    "germany": "Alemanha",
    "france": "França",
    "portugal": "Portugal",
    "turkey": "Turquia",
    "turkiye": "Turquia",
        "saudi-arabia": "Arábia Saudita",
    "saudi arabia": "Arábia Saudita",
    "usa": "Estados Unidos",
    "united states": "Estados Unidos"
  };
  return countries[normalizeCompetitionLabel(country)] || country;
}

function statusLabel(fixture) {
  const short = fixture?.status?.short || "";
  const elapsed = fixture?.status?.elapsed;
  if (short === "HT") return "INTERVALO";
  if (short === "BT") return "INTERVALO";
  if (["1H", "2H", "ET", "P", "LIVE"].includes(short)) {
    if (short === "ET") return elapsed ? `PRORROGAÇÃO • ${elapsed}′` : "PRORROGAÇÃO";
    if (short === "P") return "DISPUTA DE PÊNALTIS";
    return elapsed ? `AO VIVO • ${elapsed}′` : "AO VIVO";
  }
  if (["FT", "AET", "PEN"].includes(short)) return "ENCERRADO";
  if (short === "SUSP") return "SUSPENSO";
  if (["PST", "CANC", "ABD", "AWD", "WO"].includes(short)) return "ADIADO/CANCELADO";
  if (short === "INT") return "PARTIDA INTERROMPIDA";
  if (short === "NS" || short === "TBD") return "AGENDADO";
  return "STATUS: " + (short || "INDEFINIDO");
}
// ======================================
// JOGOS: DIA, FILTROS E TIMES FAVORITOS
// ======================================

const LIVE_STATUSES = ["1H", "2H", "HT", "BT", "ET", "P", "LIVE"];
const FIXTURE_DAYS_BACK = 7;
const FIXTURE_DAYS_AHEAD = 14;
const FIXTURE_LIST_LIMIT = 30;
const FIXTURE_FILTERED_LIMIT = 100;
const dayPrevButton = document.querySelector("#day-prev");
const dayNextButton = document.querySelector("#day-next");
const dayLabelButton = document.querySelector("#day-label");
const filterLiveButton = document.querySelector("#filter-live");
const filterFavButton = document.querySelector("#filter-fav");
const filterLeagueSelect = document.querySelector("#filter-league");

const saoPauloToday = () => new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit"
}).format(new Date());
const shiftDate = (dateText, days) => {
  const date = new Date(`${dateText}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};
const dayDistance = (dateText) =>
  Math.round((Date.parse(`${dateText}T00:00:00Z`) - Date.parse(`${saoPauloToday()}T00:00:00Z`)) / 86400000);

let selectedDate = saoPauloToday();
let currentFixtures = [];
let liveOnly = false;
let favoritesOnly = false;
let selectedLeague = "";
let favoriteTeams = new Set();
try {
  favoriteTeams = new Set(JSON.parse(localStorage.getItem("arena-fav-teams") || "[]").map(String));
} catch {}
try { localStorage.removeItem("arena-fixtures-cache"); } catch {}

function dayLabelText(dateText) {
  const reference = new Date(`${dateText}T12:00:00Z`);
  const short = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "UTC" }).format(reference);
  const distance = dayDistance(dateText);
  if (distance === 0) return `Hoje • ${short}`;
  if (distance === -1) return `Ontem • ${short}`;
  if (distance === 1) return `Amanhã • ${short}`;
  const weekday = new Intl.DateTimeFormat("pt-BR", { weekday: "short", timeZone: "UTC" }).format(reference).replace(".", "");
  return `${weekday} • ${short}`;
}

function updateDayNav() {
  if (!dayLabelButton || !dayPrevButton || !dayNextButton) return;
  const distance = dayDistance(selectedDate);
  dayLabelButton.textContent = dayLabelText(selectedDate);
  dayLabelButton.disabled = distance === 0;
  dayLabelButton.title = distance === 0 ? "" : "Voltar para hoje";
  dayPrevButton.disabled = distance <= -FIXTURE_DAYS_BACK;
  dayNextButton.disabled = distance >= FIXTURE_DAYS_AHEAD;
}

const isLiveFixture = (item) => LIVE_STATUSES.includes(item.fixture?.status?.short);
const fixtureLeagueKey = (item) => String(item.league?.id ?? item.league?.name ?? "");
function fixtureLeagueLabel(item) {
  const league = item.league || {};
  return `${translateCompetitionName(league)}${league.country ? " • " + translateCompetitionCountry(league.country, league.name) : ""}`;
}
const isFavoriteTeam = (team) => Boolean(team?.id) && favoriteTeams.has(String(team.id));
const isFavoriteFixture = (item) => isFavoriteTeam(item.teams?.home) || isFavoriteTeam(item.teams?.away);

function toggleFavoriteTeam(teamId) {
  if (!teamId) return;
  if (favoriteTeams.has(teamId)) favoriteTeams.delete(teamId);
  else favoriteTeams.add(teamId);
  try { localStorage.setItem("arena-fav-teams", JSON.stringify([...favoriteTeams])); } catch {}
  applyFixtureFilters();
  scoreGrid.querySelector(`.fav-star[data-team-id="${CSS.escape(teamId)}"]`)?.focus();
}

function updateLeagueOptions(fixtures) {
  if (!filterLeagueSelect) return;
  const leagues = new Map();
  fixtures.forEach((item) => {
    const key = fixtureLeagueKey(item);
    if (!key) return;
    const entry = leagues.get(key) || { label: fixtureLeagueLabel(item), count: 0 };
    entry.count += 1;
    leagues.set(key, entry);
  });
  if (selectedLeague && !leagues.has(selectedLeague)) selectedLeague = "";
  filterLeagueSelect.innerHTML = "";
  filterLeagueSelect.append(new Option(`Todos os campeonatos (${fixtures.length})`, ""));
  [...leagues.entries()]
    .sort((a, b) => a[1].label.localeCompare(b[1].label, "pt-BR"))
    .forEach(([key, entry]) => filterLeagueSelect.append(new Option(`${entry.label} (${entry.count})`, key)));
  filterLeagueSelect.value = selectedLeague;
}

function updateFilterButtons() {
  if (!filterLiveButton || !filterFavButton) return;
  const liveCount = currentFixtures.filter(isLiveFixture).length;
  filterLiveButton.textContent = liveCount ? `● Ao vivo (${liveCount})` : "● Ao vivo";
  filterLiveButton.setAttribute("aria-pressed", String(liveOnly));
  filterFavButton.textContent = favoriteTeams.size ? `★ Favoritos (${favoriteTeams.size})` : "★ Favoritos";
  filterFavButton.setAttribute("aria-pressed", String(favoritesOnly));
}

function applyFixtureFilters() {
  updateFilterButtons();
  let list = currentFixtures;
  if (liveOnly) list = list.filter(isLiveFixture);
  if (favoritesOnly) list = list.filter(isFavoriteFixture);
  if (selectedLeague) list = list.filter((item) => fixtureLeagueKey(item) === selectedLeague);
  drawFixtures(list, liveOnly || favoritesOnly || Boolean(selectedLeague));
}

// Competições que não aparecem na central de placares.
const HIDDEN_COMPETITIONS = [/\bcaf champions league\b/i, /gulf.*champions league/i, /\bagcff\b/i];
const isHiddenFixture = (item) => {
  const name = String(item?.league?.name || "");
  return HIDDEN_COMPETITIONS.some((pattern) => pattern.test(name));
};

function renderFixtures(fixtures) {
  currentFixtures = Array.isArray(fixtures) ? fixtures.filter((item) => !isHiddenFixture(item)) : [];
  // A Copa Intercontinental aparece só com o nome, sem o país/região ao lado.
  currentFixtures = currentFixtures.map((item) => /intercontinental cup/i.test(String(item?.league?.name || ""))
      ? { ...item, league: { ...item.league, country: "" } }
      : item);
  updateLeagueOptions(currentFixtures);
  applyFixtureFilters();
}

function emptyFixturesMessage(filtering) {
  if (favoritesOnly && favoriteTeams.size === 0) {
    return ["Você ainda não tem times favoritos.", "Toque na ☆ ao lado do nome de um time para acompanhar os jogos dele."];
  }
  if (filtering) {
    return ["Nenhuma partida com esses filtros.", "Ajuste ou desligue os filtros para ver os outros jogos do dia."];
  }
  return ["Nenhuma partida encontrada neste dia.", "Isso pode acontecer fora dos dias de jogos ou conforme a cobertura da API."];
}

function favoriteStar(team, name) {
  if (!team?.id) return "";
  const active = isFavoriteTeam(team);
  const label = `${active ? "Remover dos favoritos" : "Favoritar"}: ${name}`;
  return `<button class="fav-star" type="button" data-team-id="${escapeHTML(String(team.id))}" aria-pressed="${active}" aria-label="${escapeHTML(label)}" title="${escapeHTML(label)}">${active ? "★" : "☆"}</button>`;
}

function drawFixtures(fixtures, filtering) {
  if (!fixtures.length) {
    const [title, text] = emptyFixturesMessage(filtering);
    scoreGrid.innerHTML = `<div class="score-card"><strong>${title}</strong><p class="demo-notice">${text}</p></div>`;
    return;
  }
  const orderedFixtures = [...fixtures].sort((a, b) =>
    (isFavoriteFixture(b) - isFavoriteFixture(a)) ||
    (isLiveFixture(b) - isLiveFixture(a)) ||
    new Date(a.fixture?.date || 0) - new Date(b.fixture?.date || 0)
  );
  const limit = filtering ? FIXTURE_FILTERED_LIMIT : FIXTURE_LIST_LIMIT;
  const cards = orderedFixtures.slice(0, limit).map(fixtureCardHTML).join("");
  const hidden = orderedFixtures.length - limit;
  scoreGrid.innerHTML = cards + (hidden > 0
    ? `<p class="demo-notice score-more">Mostrando ${limit} de ${orderedFixtures.length} jogos. Use os filtros acima para ver os outros.</p>`
    : "");
}

// Cartão de uma partida (também usado para abrir um jogo vindo de um link direto).
function fixtureCardHTML(item) {
    const f = item.fixture || {};
    const teams = item.teams || {};
    const goals = item.goals || {};
    const league = item.league || {};
    const status = statusLabel(f);
    const live = status.startsWith("AO VIVO") || status === "INTERVALO";
    const finished = status === "ENCERRADO";
    const timeText = live ? (status === "INTERVALO" ? "Intervalo" : status) : finished ? "Partida finalizada" : `${formatTime(f.date)} • ${f.date ? new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "America/Sao_Paulo" }).format(new Date(f.date)) : ""}`;
    const homeName = teams.home?.name || "Mandante";
    const awayName = teams.away?.name || "Visitante";
    const matchId = f.id;
    const homeLogo = teams.home?.logo
      ? `<img class="team-logo" src="${escapeHTML(teams.home.logo)}" alt="" data-fallback="${escapeHTML(homeName.slice(0, 3).toUpperCase())}" loading="lazy" referrerpolicy="no-referrer">`
      : `<span class="team-icon">${escapeHTML(homeName.slice(0, 3).toUpperCase())}</span>`;
    const awayLogo = teams.away?.logo
      ? `<img class="team-logo" src="${escapeHTML(teams.away.logo)}" alt="" data-fallback="${escapeHTML(awayName.slice(0, 3).toUpperCase())}" loading="lazy" referrerpolicy="no-referrer">`
      : `<span class="team-icon">${escapeHTML(awayName.slice(0, 3).toUpperCase())}</span>`;
    const matchDate = fixtureDateKey(f.date);
    const shareText = matchShareText({
      home: homeName, away: awayName, competition: translateCompetitionName(league),
      goals, live, finished, when: f.date ? `${formatTime(f.date)} • ${new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "America/Sao_Paulo" }).format(new Date(f.date))}` : ""
    });
    const shareButton = matchId
      ? `<button class="match-share-button" type="button" data-share-url="${escapeHTML(matchLink(matchId, matchDate))}" data-share-text="${escapeHTML(shareText)}" aria-label="Compartilhar ${escapeHTML(homeName)} x ${escapeHTML(awayName)}">↗ Compartilhar</button>`
      : "";
    return `<article class="score-card" data-match-id="${matchId || ""}" data-match-date="${matchDate}" data-home-team-id="${teams.home?.id || ""}" data-away-team-id="${teams.away?.id || ""}">
      <div class="score-meta"><span>${escapeHTML(translateCompetitionName(league))}${league.country ? " • " + escapeHTML(translateCompetitionCountry(league.country, league.name)) : ""}</span><span class="status ${live ? "live" : finished ? "" : "scheduled"}">${status}</span></div>
      <div class="match">
        <div class="team">${homeLogo}<span>${escapeHTML(homeName)}</span>${favoriteStar(teams.home, homeName)}</div>
        <strong class="score">${scoreValue(goals.home)} <small>:</small> ${scoreValue(goals.away)}</strong>
        <div class="team away">${favoriteStar(teams.away, awayName)}<span>${escapeHTML(awayName)}</span>${awayLogo}</div>
      </div>
      <div class="score-footer"><span>${timeText}</span><span>${escapeHTML(f.venue?.name || "Futebol")}</span></div>
      <div class="score-actions">
        <button class="match-details-button" type="button" data-match-id="${matchId || ""}" ${matchId ? "" : "disabled"}>＋ Dados da partida</button>
        ${shareButton}
      </div>
    </article>`;
}

// ======================================
// LINKS DIRETOS E COMPARTILHAMENTO
// ======================================

// Dia da partida no horário de Brasília (AAAA-MM-DD), o mesmo usado na navegação por dias.
function fixtureDateKey(dateValue) {
  const date = dateValue ? new Date(dateValue) : null;
  if (!date || Number.isNaN(date.getTime())) return selectedDate;
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}

const siteBaseUrl = () => `${location.origin}${location.pathname}`;
const matchLink = (matchId, date) => `${siteBaseUrl()}#jogo/${encodeURIComponent(matchId)}/${date}`;
const leagueLink = (leagueId) => `${siteBaseUrl()}#tabela/${encodeURIComponent(leagueId)}`;

function matchShareText({ home, away, competition, goals, live, finished, when }) {
  const hasScore = (live || finished) && goals?.home != null && goals?.away != null;
  const match = hasScore ? `${home} ${goals.home} x ${goals.away} ${away}` : `${home} x ${away}`;
  const situation = live ? "ao vivo" : finished ? "resultado final" : when;
  return [match, competition, situation].filter(Boolean).join(" • ");
}

function flashShareButton(button, text) {
  if (!button) return;
  if (!button.dataset.label) button.dataset.label = button.textContent;
  button.textContent = text;
  clearTimeout(button.flashTimer);
  button.flashTimer = setTimeout(() => { button.textContent = button.dataset.label; }, 2200);
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const field = document.createElement("textarea");
    field.value = text;
    field.setAttribute("readonly", "");
    field.style.position = "fixed";
    field.style.opacity = "0";
    document.body.appendChild(field);
    field.select();
    let copied = false;
    try { copied = document.execCommand("copy"); } catch {}
    field.remove();
    return copied;
  }
}

// No celular abre o menu de compartilhar do aparelho; no computador copia o link.
async function shareLink(button) {
  const url = button.dataset.shareUrl;
  const text = button.dataset.shareText || "Arena Sports";
  if (!url) return;
  if (navigator.share) {
    try {
      await navigator.share({ title: "Arena Sports", text, url });
      return;
    } catch (error) {
      if (error?.name === "AbortError") return;
    }
  }
  flashShareButton(button, await copyText(`${text}\n${url}`) ? "✓ Link copiado" : "Não foi possível copiar");
}

document.addEventListener("click", (event) => {
  const button = event.target.closest(".match-share-button, .league-share-button");
  if (button) shareLink(button);
});

scoreGrid.addEventListener("click", (event) => {
  const star = event.target.closest(".fav-star");
  if (star) toggleFavoriteTeam(star.dataset.teamId);
});

function onDayChanged() {
  updateDayNav();
  loadFixtures(false);
}
function changeDay(delta) {
  const next = shiftDate(selectedDate, delta);
  const distance = dayDistance(next);
  if (distance < -FIXTURE_DAYS_BACK || distance > FIXTURE_DAYS_AHEAD) return;
  selectedDate = next;
  onDayChanged();
}
dayPrevButton?.addEventListener("click", () => changeDay(-1));
dayNextButton?.addEventListener("click", () => changeDay(1));
dayLabelButton?.addEventListener("click", () => {
  selectedDate = saoPauloToday();
  onDayChanged();
});
filterLiveButton?.addEventListener("click", () => { liveOnly = !liveOnly; applyFixtureFilters(); });
filterFavButton?.addEventListener("click", () => { favoritesOnly = !favoritesOnly; applyFixtureFilters(); });
filterLeagueSelect?.addEventListener("change", () => { selectedLeague = filterLeagueSelect.value; applyFixtureFilters(); });
updateDayNav();
updateFilterButtons();



function renderMatchStatistics(statistics, homeTeamId, awayTeamId) {
  let teams = Array.isArray(statistics)
    ? statistics
    : Array.isArray(statistics?.data)
      ? statistics.data
      : [];

  if (homeTeamId && awayTeamId && teams.length > 1) {
    const home = teams.find(team => String(team.team?.id) === String(homeTeamId));
    const away = teams.find(team => String(team.team?.id) === String(awayTeamId));
    if (home && away) teams = [home, away];
  }
  if (teams.length < 2) return '<p class="match-empty">Estatísticas ainda não disponíveis.</p>';

  const allowedStats = [
    { keys: ['possession', 'ball possession', 'posse de bola'], label: 'POSSE DE BOLA', percent: true },
    { keys: ['total shots', 'total shots attempts', 'total de chutes', 'total de finalizacoes', 'shots'], label: 'FINALIZAÇÕES' },
    { keys: ['shots on target', 'shots on goal', 'chutes ao gol', 'finalizacoes no gol'], label: 'FINALIZAÇÕES NO GOL' },
    { keys: ['fouls', 'faltas'], label: 'FALTAS' },
    { keys: ['yellow cards', 'cartoes amarelos'], label: 'CARTÕES AMARELOS' },
    { keys: ['red cards', 'cartoes vermelhos'], label: 'CARTÕES VERMELHOS' },
    { keys: ['total passes', 'passes', 'passes completed', 'total de passes'], label: 'PASSES' },
    { keys: ['pass accuracy', 'passes accuracy', 'accurate passes percentage', 'precisao dos passes'], label: 'PRECISÃO DOS PASSES', percent: true }
  ];
  const normalize = value => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9% ]/g, ' ').replace(/\s+/g, ' ').trim();
  const safe = value => escapeHTML(value === null || value === undefined || value === '' ? '—' : String(value));
  const getStatValue = (team, keys) => {
    const teamStats = Array.isArray(team.statistics) ? team.statistics : [];
    const stat = teamStats.find(item => {
      const name = normalize(item.displayName || item.name || item.type || item.label);
      return keys.some(key => name === normalize(key) || name.includes(normalize(key)));
    });
    return stat?.value ?? null;
  };
  const numeric = value => {
    if (value === null || value === undefined || value === '') return NaN;
    return Number.parseFloat(String(value).replace('%', '').replace(',', '.'));
  };
  const format = (value, stat) => {
    if (value === null || value === undefined || value === '') return '—';
    if (stat.percent) {
      const n = numeric(value);
      if (Number.isFinite(n)) return `${Math.round((n <= 1 ? n * 100 : n) * 10) / 10}%`;
      return String(value).includes('%') ? String(value) : `${value}%`;
    }
    return String(value);
  };

  const rows = allowedStats.map(stat => {
    const rawHome = getStatValue(teams[0], stat.keys);
    const rawAway = getStatValue(teams[1], stat.keys);
    if (rawHome === null && rawAway === null) return '';
    const homeValue = format(rawHome, stat);
    const awayValue = format(rawAway, stat);
    const homeNumber = numeric(rawHome);
    const awayNumber = numeric(rawAway);
    const total = homeNumber + awayNumber;
    const homeWidth = Number.isFinite(total) && total > 0 ? Math.max(0, Math.min(100, homeNumber / total * 100)) : 50;
    const awayWidth = Number.isFinite(total) && total > 0 ? Math.max(0, Math.min(100, awayNumber / total * 100)) : 50;
    return `<div class="match-stat-item">
      <div class="match-stat-name">${stat.label}</div>
      <div class="match-stat-values"><strong>${safe(homeValue)}</strong><strong>${safe(awayValue)}</strong></div>
      <div class="match-stat-bars">
        <div class="match-stat-track"><div class="match-stat-fill" style="width:${homeWidth}%"></div></div>
        <div class="match-stat-track"><div class="match-stat-fill" style="width:${awayWidth}%"></div></div>
      </div>
    </div>`;
  }).join('');
  return rows ? `<div class="match-stats-comparison">${rows}</div>` : '<p class="match-empty">A API não disponibilizou estatísticas para esta partida.</p>';
}

function renderMatchGoals(events) {
  const list = Array.isArray(events) ? events : Array.isArray(events?.data) ? events.data : Array.isArray(events?.response) ? events.response : [];
  const goals = list.filter(event => ['goal', 'own goal', 'penalty'].includes(String(event.type || '').toLowerCase()));
  if (!goals.length) return '<p class="match-empty">Gols e assistências ainda não disponíveis para esta partida.</p>';
  return `<div class="match-goals-list">${goals.map(event => {
    const type = String(event.type || '').toLowerCase();
    const goalLabel = type === 'own goal' ? 'Gol contra' : type === 'penalty' ? 'Gol de pênalti' : 'Gol';
    const scorer = event.player || 'Autor não informado';
    const assist = event.assist || '';
    const team = event.team?.name || '';
    const time = event.time ? `${event.time}'` : '';
    const logo = event.team?.logo ? `<img src="${escapeHTML(event.team.logo)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : '';
    return `<article class="match-goal-item"><div class="match-goal-time">${escapeHTML(time || '⚽')}</div><div class="match-goal-info"><div class="match-goal-team">${logo}<span>${escapeHTML(team)}</span><small>${goalLabel}</small></div><strong>${escapeHTML(scorer)}</strong>${assist ? `<p>Assistência: ${escapeHTML(assist)}</p>` : '<p>Assistência não informada</p>'}</div></article>`;
  }).join('')}</div>`;
}

// Posições usadas para agrupar a escalação (a API informa em inglês).
const LINEUP_POSITIONS = [
  ["goalkeeper", "Goleiro", "Goleiros"],
  ["defender", "Defensor", "Defensores"],
  ["midfielder", "Meio-campista", "Meio-campistas"],
  ["forward", "Atacante", "Atacantes"],
  ["other", "Outros", "Outros"]
];

function lineupPositionKey(player) {
  const value = String(player?.position || "").trim().toLowerCase();
  if (/goal|keeper|^g$/.test(value)) return "goalkeeper";
  if (/defen|back|^d$/.test(value)) return "defender";
  if (/mid|^m$/.test(value)) return "midfielder";
  if (/forw|attack|strik|wing|^f$/.test(value)) return "forward";
  return "other";
}

function renderLineupGroups(players, listClass) {
  const groups = new Map(LINEUP_POSITIONS.map(([key]) => [key, []]));
  players.forEach((player) => groups.get(lineupPositionKey(player)).push(player));
  return LINEUP_POSITIONS
    .filter(([key]) => groups.get(key).length)
    .map(([key, singular, plural]) => {
      const list = groups.get(key);
      const items = list.map(player => `<li><b>${player.number ?? "–"}</b> ${escapeHTML(player.name || "Jogador")}</li>`).join("");
      return `<div class="lineup-group"><h6>${list.length === 1 ? singular : plural}</h6><ul class="lineup-list ${listClass}">${items}</ul></div>`;
    })
    .join("");
}

function renderLineupTeam(team, fallbackName) {
  if (!team) return `<section class="lineup-team"><h4>${escapeHTML(fallbackName)}</h4><p class="match-empty">Escalação ainda não divulgada.</p></section>`;
  const starters = renderLineupGroups((team.initialLineup || []).flat(), "");
  const substitutes = renderLineupGroups(team.substitutes || [], "substitutes-list");
  return `<section class="lineup-team"><h4>${escapeHTML(team.name || fallbackName)} <small>${escapeHTML(team.formation || "")}</small></h4><h5>Titulares</h5>${starters || '<p class="match-empty">Escalação titular não disponível.</p>'}<h5>Reservas</h5>${substitutes || '<p class="match-empty">Reservas não disponíveis.</p>'}</section>`;
}

async function openMatchDetails(matchId, card) {
  if (!matchModal || !matchModalContent) return;
  matchModalContent.innerHTML = '<p class="match-loading">Carregando estatísticas, gols e escalações...</p>';
  matchModal.dataset.matchId = String(matchId);
  if (!matchModal.open) matchModal.showModal();
  try {
    const response = await fetch(apiUrl(`/api/matches/${encodeURIComponent(matchId)}/details`));
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Não foi possível carregar os dados.");
    const details = data.response || {};
    const stats = renderMatchStatistics(details.statistics, card.dataset.homeTeamId, card.dataset.awayTeamId);
    const lineups = details.lineups || {};
    const events = details.events || [];
    const homeName = card.querySelector(".team span")?.textContent || "Mandante";
    const awayName = card.querySelector(".team.away span")?.textContent || "Visitante";
    const statsError = details.errors?.statistics;
    const lineupError = details.errors?.lineups;
    const eventsError = details.errors?.events;
    const competition = card.querySelector(".score-meta span")?.textContent || "";
    const statusText = card.querySelector(".score-meta .status")?.textContent || "";
    const scoreText = (card.querySelector(".score")?.textContent || "").replace(/\s+/g, "").replace(":", " : ");
    const homeLogo = card.querySelector(".team:not(.away) img.team-logo")?.outerHTML || "";
    const awayLogo = card.querySelector(".team.away img.team-logo")?.outerHTML || "";
    const cardShare = card.querySelector(".match-share-button");
    const shareButton = cardShare
      ? `<button class="match-share-button match-summary-share" type="button" data-share-url="${escapeHTML(cardShare.dataset.shareUrl || "")}" data-share-text="${escapeHTML(cardShare.dataset.shareText || "")}">↗ Compartilhar partida</button>`
      : "";
    matchModalContent.innerHTML = `
  <div class="match-summary">
    <div class="match-summary-meta"><span>${escapeHTML(competition)}</span><span class="match-summary-status">${escapeHTML(statusText)}</span></div>
    <div class="match-summary-score">
      <div class="match-summary-team">${homeLogo}<b>${escapeHTML(homeName)}</b></div>
      <div class="match-summary-result" aria-label="Placar">${escapeHTML(scoreText)}</div>
      <div class="match-summary-team">${awayLogo}<b>${escapeHTML(awayName)}</b></div>
    </div>
    ${shareButton}
  </div>

  <div class="match-tabs" role="tablist" aria-label="Seções dos dados da partida">
    <button type="button" class="match-tab" role="tab" id="match-tab-resumo" data-tab="resumo" aria-selected="true" aria-controls="match-panel-resumo">Resumo</button>
    <button type="button" class="match-tab" role="tab" id="match-tab-estatisticas" data-tab="estatisticas" aria-selected="false" aria-controls="match-panel-estatisticas" tabindex="-1">Estatísticas</button>
    <button type="button" class="match-tab" role="tab" id="match-tab-escalacoes" data-tab="escalacoes" aria-selected="false" aria-controls="match-panel-escalacoes" tabindex="-1">Escalações</button>
  </div>

  <section class="match-panel" role="tabpanel" id="match-panel-resumo" aria-labelledby="match-tab-resumo">
    <h3>Gols e assistências</h3>
    ${eventsError
      ? '<p class="match-empty">Não foi possível consultar os gols e assistências agora.</p>'
      : renderMatchGoals(events)
    }
  </section>

  <section class="match-panel" role="tabpanel" id="match-panel-estatisticas" aria-labelledby="match-tab-estatisticas" hidden>
    ${statsError
      ? '<p class="match-empty">Não foi possível consultar as estatísticas agora.</p>'
      : stats
    }
  </section>

  <section class="match-panel" role="tabpanel" id="match-panel-escalacoes" aria-labelledby="match-tab-escalacoes" hidden>
    ${lineupError
      ? '<p class="match-empty">Não foi possível consultar as escalações agora.</p>'
      : `<div class="lineups-grid">
          ${renderLineupTeam(lineups.homeTeam, homeName)}
          ${renderLineupTeam(lineups.awayTeam, awayName)}
        </div>`
    }
  </section>

  <p class="match-data-note">
    Os dados dependem da cobertura da partida e da divulgação oficial das escalações.
  </p>
`;
  } catch (error) {
    matchModalContent.innerHTML = `<p class="match-empty">${escapeHTML(error.message || "Erro ao carregar os dados da partida.")}</p>`;
  }
}

scoreGrid.addEventListener("click", event => {
  const button = event.target.closest(".match-details-button");
  if (!button || button.disabled) return;
  const card = button.closest(".score-card");
  openMatchDetails(button.dataset.matchId, card);
  const hash = `#jogo/${button.dataset.matchId}/${card.dataset.matchDate || selectedDate}`;
  if (location.hash !== hash) {
    history.pushState({ arenaMatch: true }, "", hash);
    matchHashPushed = true;
  }
});
matchModalContent?.addEventListener("click", event => {
  const tab = event.target.closest(".match-tab");
  if (!tab) return;
  matchModalContent.querySelectorAll(".match-tab").forEach(item => {
    const active = item === tab;
    item.setAttribute("aria-selected", String(active));
    item.tabIndex = active ? 0 : -1;
  });
  matchModalContent.querySelectorAll(".match-panel").forEach(panel => {
    panel.hidden = panel.id !== tab.getAttribute("aria-controls");
  });
  matchModalContent.scrollTop = 0;
});
matchModalContent?.addEventListener("keydown", event => {
  if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
  const tabs = [...matchModalContent.querySelectorAll(".match-tab")];
  const current = tabs.indexOf(document.activeElement);
  if (current < 0) return;
  const next = tabs[(current + (event.key === "ArrowRight" ? 1 : tabs.length - 1)) % tabs.length];
  next.focus();
  next.click();
});
matchModalClose?.addEventListener("click", () => matchModal.close());
// Ao fechar (botão, Esc ou clique fora), tira o jogo do endereço.
let matchHashPushed = false;
matchModal?.addEventListener("close", () => {
  if (!location.hash.startsWith("#jogo/")) return;
  if (matchHashPushed) {
    matchHashPushed = false;
    history.back();
  } else {
    history.replaceState(null, "", `${location.pathname}${location.search}#placares`);
  }
});
matchModal?.addEventListener("click", event => {
  if (event.target === matchModal) matchModal.close();
});

function saveFixturesCache(key, response) {
  try {
    const keep = new Set([key, `arena-fixtures-cache:${saoPauloToday()}`]);
    Object.keys(localStorage)
      .filter((name) => name.startsWith("arena-fixtures-cache:") && !keep.has(name))
      .forEach((name) => localStorage.removeItem(name));
    localStorage.setItem(key, JSON.stringify({ response }));
  } catch {}
}

let fixturesRequestId = 0;
async function loadFixtures(isAutomatic = false) {
  if (document.hidden && isAutomatic) return;
  const requestId = ++fixturesRequestId;
  const requestedDate = selectedDate;
  const cacheKey = `arena-fixtures-cache:${requestedDate}`;
  refreshButton.disabled = true;
  refreshButton.textContent = "Carregando...";
  apiStatus.style.display = "";
  apiStatus.textContent = "Consultando a Highlightly...";
  // O servidor gratuito hiberna; avisa o visitante se a resposta demorar.
  const wakeTimer = setTimeout(() => {
    apiStatus.style.display = "";
    apiStatus.textContent = "O servidor está acordando... na primeira visita isso pode levar até 30 segundos.";
  }, 4000);
  try {
    if (!isAutomatic) {
      let showedCache = false;
      try {
        const cached = JSON.parse(localStorage.getItem(cacheKey) || "null");
        if (Array.isArray(cached?.response)) {
          renderFixtures(cached.response);
          showedCache = true;
          apiStatus.textContent = "Exibindo placares recentes enquanto atualizamos os dados...";
        }
      } catch {}
      if (!showedCache) {
        currentFixtures = [];
        updateLeagueOptions([]);
        updateFilterButtons();
        scoreGrid.innerHTML = '<div class="score-card"><strong>Carregando partidas...</strong><p class="demo-notice">Estamos consultando os jogos do dia.</p></div>';
      }
    }
    const response = await fetch(apiUrl(`/api/fixtures?date=${encodeURIComponent(requestedDate)}`));
    const data = await response.json();
    if (requestId !== fixturesRequestId) return;
    if (!response.ok) throw new Error(data.error || "Não foi possível consultar a API.");
    if ((data.date || saoPauloToday()) !== requestedDate) {
      throw new Error("Os jogos deste dia ainda não estão disponíveis. Tente novamente em instantes.");
    }
    renderFixtures(data.response || []);
    saveFixturesCache(cacheKey, data.response || []);
    if (data.stale) {
      // O servidor devolveu o último placar salvo (cota diária esgotada ou API fora do ar).
      apiStatus.style.display = "";
      apiStatus.textContent = `Placares atualizados às ${formatSavedTime(data.savedAt)}. ${data.reason === "quota"
        ? "O limite diário de consultas foi atingido; novos dados voltam após as 21h."
        : "A fonte de dados não respondeu; tentaremos de novo em instantes."}`;
    } else {
      apiStatus.textContent = "";
      apiStatus.style.display = "none";
    }
  } catch (error) {
    if (requestId !== fixturesRequestId) return;
    apiStatus.style.display = "";
    apiStatus.textContent = `${error.message} Tente atualizar os placares em instantes.`;
    if (!currentFixtures.length) {
      scoreGrid.innerHTML = '<div class="score-card"><strong>Não foi possível carregar as partidas.</strong><p class="demo-notice">Use "Atualizar placares" para tentar novamente.</p></div>';
    }
  } finally {
    clearTimeout(wakeTimer);
    if (requestId === fixturesRequestId) {
      refreshButton.disabled = false;
      refreshButton.textContent = "↻ Atualizar placares";
    }
  }
}
refreshButton.addEventListener("click", () => loadFixtures(false));

// O plano gratuito da API possui limite diário de requisições.
// O intervalo de 20 minutos reduz o consumo e evita consultas excessivas.
const AUTO_REFRESH_INTERVAL = 20 * 60 * 1000;
let initialFixturesLoad = loadFixtures();
setInterval(() => loadFixtures(true), AUTO_REFRESH_INTERVAL);


// ======================================
// CLASSIFICAÇÃO DOS CAMPEONATOS
// ======================================

const standingsBody = document.querySelector("#standings-body");
const leagueSelect = document.querySelector("#league-select");
const standingsStatus = document.querySelector("#standings-status");
const standingsSeason = document.querySelector("#standings-season");

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[char]);
}

function renderChampionshipStatistics(groups, seasonLabel, message) {
  const rows = [...statsPanel.querySelectorAll(".stat-item")];
  const available = Array.isArray(groups);
  const teams = available ? groups.flatMap(group => group.standings || []) : [];
  const totals = teams.reduce((result, team) => {
    const stats = team.all || team.total || {};
    const goals = stats.goals || {};
    result.teamGames += Number(stats.played ?? stats.games ?? 0) || 0;
    result.goals += Number(goals.for ?? stats.scoredGoals ?? 0) || 0;
    return result;
  }, { teamGames: 0, goals: 0 });
  const matches = Math.floor(totals.teamGames / 2);
  const average = matches ? (totals.goals / matches).toLocaleString("pt-BR", { maximumFractionDigits: 2 }) : "—";
  const values = available ? [
    ["Partidas disputadas", matches, " jogos", Math.min(matches, 100)],
    ["Gols marcados", totals.goals, " gols", Math.min(totals.goals / 10, 100)],
    ["Média de gols", average, " gols / partida", matches ? Math.min((totals.goals / matches / 5) * 100, 100) : 0]
  ] : [
    ["Partidas disputadas", "—", " jogos", 0],
    ["Gols marcados", "—", " gols", 0],
    ["Média de gols", "—", " gols / partida", 0]
  ];

  rows.forEach((row, index) => {
    const [label, value, suffix, width] = values[index];
    row.querySelector(".stat-info > span").textContent = label;
    const strong = row.querySelector(".stat-info strong");
    strong.replaceChildren(document.createTextNode(String(value)));
    const small = document.createElement("small");
    small.textContent = suffix;
    strong.append(" ", small);
    row.querySelector(".stat-bar i").style.width = `${width}%`;
  });

  const title = statsPanel.querySelector(".section-heading h2");
  title.textContent = leagueSelect.selectedOptions[0]?.textContent.trim() || "Campeonato selecionado";
  statsPanel.querySelector(".demo-notice.small").textContent = message ||
    `Dados da classificação • temporada ${seasonLabel} • ${teams.length} equipes`;
}

function renderCupStatistics(fixtures, seasonLabel, message) {
  const games = Array.isArray(fixtures) ? fixtures : [];
  const finishedStates = new Set(["Finished", "Finished after penalties", "Finished after extra time", "Awarded"]);
  const finished = games.filter(item => finishedStates.has(item.state?.description));
  const goals = finished.reduce((sum, item) => {
    const scores = String(item.state?.score?.current || "").match(/(\d+)\s*[-:]\s*(\d+)/);
    return sum + (scores ? Number(scores[1]) + Number(scores[2]) : 0);
  }, 0);
  const teams = new Set(games.flatMap(item => [item.homeTeam?.name, item.awayTeam?.name]).filter(Boolean));
  const average = finished.length ? (goals / finished.length).toLocaleString("pt-BR", { maximumFractionDigits: 2 }) : "—";
  const values = Array.isArray(fixtures) ? [
    ["Partidas disputadas", finished.length, " jogos", Math.min(finished.length, 100)],
    ["Gols marcados", goals, " gols", Math.min(goals / 10, 100)],
    ["Média de gols", average, " gols / partida", finished.length ? Math.min((goals / finished.length / 5) * 100, 100) : 0]
  ] : [
    ["Partidas disputadas", "—", " jogos", 0], ["Gols marcados", "—", " gols", 0], ["Média de gols", "—", " gols / partida", 0]
  ];
  [...statsPanel.querySelectorAll(".stat-item")].forEach((row, index) => {
    const [label, value, suffix, width] = values[index];
    row.querySelector(".stat-info > span").textContent = label;
    const strong = row.querySelector(".stat-info strong");
    strong.replaceChildren(document.createTextNode(String(value)));
    const small = document.createElement("small");
    small.textContent = suffix;
    strong.append(" ", small);
    row.querySelector(".stat-bar i").style.width = `${width}%`;
  });
  statsPanel.querySelector(".section-heading h2").textContent = leagueSelect.selectedOptions[0]?.textContent.trim() || "Copa selecionada";
  statsPanel.querySelector(".demo-notice.small").textContent = message ||
    `Temporada ${seasonLabel} • ${teams.size} equipes`;
}

function translateCupRound(round) {
  return String(round || "Fases e partidas")
    // Fases dos playoffs da MLS.
    .replace(/\bwild[- ]?card( round)?\b/gi, "Wild card")
    .replace(/\b(round one|first round)\b/gi, "Primeira fase")
    .replace(/\bconference semi[- ]?finals?\b/gi, "Semifinais de conferência")
    .replace(/\bconference finals?\b/gi, "Finais de conferência")
    .replace(/\bmls cup( final)?\b/gi, "Final da MLS Cup")
    .replace(/\bsemi[- ]finals?\b/gi, "Semifinais")
    .replace(/\bquarter[- ]finals?\b/gi, "Quartas de final")
    .replace(/\bround of 16\b/gi, "Oitavas de final")
    .replace(/\bround of 32\b/gi, "16 avos de final")
    .replace(/\bround of 64\b/gi, "32 avos de final")
    .replace(/\bround of 128\b/gi, "64 avos de final")
    .replace(/\bround of 8\b/gi, "Quartas de final")
    .replace(/\bround of 4\b/gi, "Semifinais")
    .replace(/\bround of 2\b/gi, "Final")
    .replace(/\bgroup stage\b/gi, "Fase de grupos")
    .replace(/\bgroup\s*[-:]?\s*([a-z])\b/gi, "Grupo $1")
    .replace(/\bround\s*(\d+)\b/gi, "$1ª fase")
    .replace(/\bfinals\b/gi, "Finais")
    .toLocaleUpperCase("pt-BR");
}

function translateCupStatus(description) {
  const translations = {
    "Not started": "Agendado",
    "First half": "1º tempo",
    "Half time": "Intervalo",
    "Second half": "2º tempo",
    "Extra time": "Prorrogação",
    "Break time": "Intervalo da prorrogação",
    "Penalties": "Disputa de pênaltis",
    "Finished": "Encerrado",
    "Finished after penalties": "Encerrado nos pênaltis",
    "Finished after extra time": "Encerrado na prorrogação",
    "Postponed": "Adiado",
    "Suspended": "Suspenso",
    "Cancelled": "Cancelado",
    "Interrupted": "Interrompido",
    "Abandoned": "Abandonado",
    "Awarded": "Resultado administrativo",
    "In progress": "Em andamento",
    "To be announced": "A definir",
    "Unknown": "Status desconhecido"
  };
  return translations[description] || "Status desconhecido";
}

function formatCupScore(state) {
  const description = state.description || "";
  const rawScore = state.score?.current;
  if (description === "Not started" || !rawScore) return "— : —";
  const score = String(rawScore).replace(/\s*-\s*/, " : ");
  const normalScore = String(rawScore).match(/(\d+)\s*[-:]\s*(\d+)/);
  const penaltyScore = String(state.score?.penalties || "").match(/(\d+)\s*[-:]\s*(\d+)/);
  const endedInPenalties = description === "Finished after penalties";
  if (endedInPenalties && normalScore && penaltyScore && normalScore[1] === normalScore[2]) {
    return `${score} (${penaltyScore[1]} : ${penaltyScore[2]})`;
  }
  return score;
}

function renderCupFixtures(fixtures, append = false) {
  if (!fixtures.length) {
    if (!append) standingsBody.innerHTML = '<tr><td colspan="10">Nenhuma partida encontrada para esta copa na temporada selecionada.</td></tr>';
    return 0;
  }
  const rounds = new Map();
  fixtures.forEach(item => {
    const round = translateCupRound(item.round);
    if (!rounds.has(round)) rounds.set(round, []);
    rounds.get(round).push(item);
  });
  const rows = [...rounds].map(([round, games]) => `
    <tr class="standings-group-row"><td colspan="10">${escapeHTML(round)}</td></tr>
    ${games.map(item => {
      const state = item.state || {};
      const home = item.homeTeam?.name || "Mandante";
      const away = item.awayTeam?.name || "Visitante";
      const date = item.date ? new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" }).format(new Date(item.date)) : "Data indisponível";
      const score = formatCupScore(state);
      const translatedStatus = translateCupStatus(state.description);
      const status = state.clock ? `${translatedStatus} • ${state.clock}′` : translatedStatus;
      return `<tr class="cup-fixture-row"><td colspan="10"><div class="cup-fixture"><time>${escapeHTML(date)}</time><span>${escapeHTML(home)}</span><strong>${escapeHTML(score)}</strong><span>${escapeHTML(away)}</span><span class="cup-fixture-status">${escapeHTML(status)}</span></div></td></tr>`;
    }).join("")}
  `).join("");
  if (append) standingsBody.insertAdjacentHTML("beforeend", rows);
  else standingsBody.innerHTML = rows;
  return fixtures.length;
}

function isKnockoutRound(round) {
  return /\b(final|semi[- ]finals?|quarter[- ]finals?|round of (2|4|8|16|32|64)|last 16|knockout|play.?offs?)\b/i
    .test(String(round || ""));
}

// Mata-mata das copas continentais. Jogos de fase eliminatória disputados antes da fase de
// grupos/liga são classificatórios: a Highlightly chama a 3ª fase preliminar da Libertadores de
// "Final" e os play-offs classificatórios da Champions/Liga Europa de "Play-offs".
function continentalKnockoutFixtures(fixtures) {
  const groupDates = fixtures
    .filter(item => /\b(group|league) stage\b/i.test(String(item.round || "")))
    .map(item => Date.parse(item.date || ""))
    .filter(Number.isFinite);
  const groupStart = groupDates.length ? Math.min(...groupDates) : null;
  return fixtures.filter(item => {
    if (!isKnockoutRound(item.round)) return false;
    const date = Date.parse(item.date || "");
    return !(groupStart !== null && Number.isFinite(date) && date < groupStart);
  });
}

// Playoffs da MLS: além das fases comuns, wild card, primeira fase, fases de conferência e MLS Cup.
function isMlsPlayoffRound(round) {
  const text = String(round || "");
  if (/regular season/i.test(text)) return false;
  return isKnockoutRound(text) || /\b(wild[- ]?card|round one|first round|conference|mls cup|best of|play[- ]?in|liguilla)\b/i.test(text);
}


// ======================================
// REGRAS DE CLASSIFICAÇÃO
// ======================================

function getClassificationZone(leagueId, rank) {
  const pos = Number(rank);

  if (!Number.isFinite(pos) || pos < 1) return "";

  // Brasileirão Série A
  if (leagueId === "71") {
    if (pos <= 5) return "zone-direct";
    if (pos <= 7) return "zone-preliminary";
    if (pos <= 13) return "zone-secondary";
    if (pos == 16) return "zone-direct";
    if (pos >= 17) return "zone-relegation";
  }

  // Premier League
  if (leagueId === "39") {
    if (pos <= 4) return "zone-direct";
    if (pos === 5) return "zone-secondary";
    if (pos >= 18) return "zone-relegation";
  }

  // La Liga e Serie A italiana
  if (["140", "135"].includes(leagueId)) {
    if (pos <= 4) return "zone-direct";
    if (pos === 5) return "zone-secondary";
    if (pos === 6) return "zone-conference";
    if (pos >= 18) return "zone-relegation";
  }

  // Bundesliga
  if (leagueId === "78") {
    if (pos <= 4) return "zone-direct";
    if (pos === 5) return "zone-secondary";
    if (pos === 6) return "zone-conference";
    if (pos === 16) return "zone-playoff-relegation";
    if (pos >= 17) return "zone-relegation";
  }

  // Ligue 1
  if (leagueId === "61") {
    if (pos <= 3) return "zone-direct";
    if (pos === 4) return "zone-preliminary";
    if (pos === 5) return "zone-secondary";
    if (pos === 6) return "zone-conference";
    if (pos === 16) return "zone-playoff-relegation";
    if (pos >= 17) return "zone-relegation";
  }

  // Portugal e Turquia
  if (["94", "203"].includes(leagueId)) {
    if (pos <= 2) return "zone-direct";
    if (pos === 3) return "zone-preliminary";
    if (pos === 4) return "zone-secondary";
    if (pos === 5) return "zone-conference";
    if (pos === 16) return "zone-playoff-relegation";
    if (pos >= 17) return "zone-relegation";
  }

  // Arábia Saudita
  if (leagueId === "307") {
    if (pos <= 4) return "zone-direct";
    if (pos === 5) return "zone-preliminary";
    if (pos === 6) return "zone-secondary";
    if (pos >= 16) return "zone-relegation";
  }

  // Championship e Série B
  if (leagueId === "40" || leagueId === "72") {
    if (pos <= 2) return "zone-promotion";
    if (pos <= 6) return "zone-playoff";
    const relegationStart = leagueId === "40" ? 22 : 17;
    if (pos >= relegationStart) return "zone-relegation";
  }

  // MLS: sete primeiros avançam diretamente;
  // oitavo e nono disputam playoff.
  if (leagueId === "253") {
    if (pos <= 7) return "zone-promotion";
    if (pos <= 9) return "zone-playoff";
  }

  // Liga MX: seis primeiros vão direto à Liguilla;
  // do sétimo ao décimo disputam o play-in.
  if (leagueId === "262") {
    if (pos <= 6) return "zone-promotion";
    if (pos <= 10) return "zone-playoff";
  }

  // Argentina: oito primeiros de cada grupo avançam.
  if (leagueId === "128") {
    if (pos <= 8) return "zone-promotion";
  }

  // Libertadores e Sul-Americana:
  if (leagueId === "13") {
    if (pos <= 2) return "zone-promotion";
    if (pos === 3) return "zone-preliminary";
  }

  if (leagueId === "11") {
    if (pos === 1) return "zone-promotion";
    if (pos === 2) return "zone-preliminary";
  }

  // Champions, Europa League e Conference League:
  if (["2", "3", "848"].includes(leagueId)) {
    if (pos <= 8) return "zone-direct";
    if (pos <= 24) return "zone-preliminary";
  }

  return "";
}


const HIGHLIGHTLY_LEAGUE_IDS = {
  "71": 61205,   // Brasileirão Série A
  "72": 62056,   // Brasileirão Série B
  "73": 62907,   // Copa do Brasil
  "39": 33973,   // Premier League
  "40": 34824,   // Championship
  "140": 119924, // La Liga
  "135": 115669, // Serie A - Itália
  "78": 67162,   // Bundesliga
  "61": 52695,   // Ligue 1
  "94": 80778,   // Primeira Liga
  "128": 109712, // Argentina
  "203": 173537, // Turquia
  "307": 262041, // Arábia Saudita
  "253": 216087, // MLS
  "13": 11847,   // Libertadores
  "11": 10145,   // Sul-Americana
  "2": 2486,     // Champions League
  "3": 3337,     // Europa League
  "848": 722432, // Conference League
  "1": 1635,     // Copa do Mundo
  "17": 15251    // AFC Champions League (regiões Oeste e Leste)
};

// Campeonatos sem id fixo da Highlightly: o id é descoberto pelo nome e fica salvo no aparelho.
const HIGHLIGHTLY_LEAGUE_LOOKUP = {
  "262": { name: "Liga MX", country: "Mexico", names: ["liga mx", "liga bbva mx"] } // Liga MX
};

async function resolveHighlightlyLeagueId(leagueId, season) {
  const lookup = HIGHLIGHTLY_LEAGUE_LOOKUP[leagueId];
  if (!lookup) return null;
  const storageKey = `arena-hl-id:${leagueId}:${season}`;
  try {
    const saved = Number(localStorage.getItem(storageKey));
    if (saved) return saved;
  } catch {}

  const normalize = (value) => String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
  const response = await fetch(apiUrl(
    `/api/highlightly/leagues?season=${season}&name=${encodeURIComponent(lookup.name)}&country=${encodeURIComponent(lookup.country)}`
  ));
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Erro ao consultar campeonatos na Highlightly.");
  const leagues = data.data || data.response || [];
  const country = normalize(lookup.country);
  const countryOf = (item) => normalize(item.country?.name || item.country);
  const match = leagues.find((item) => lookup.names.includes(normalize(item.name)) && countryOf(item) === country)
    || leagues.find((item) => lookup.names.includes(normalize(item.name)));
  if (!match?.id) return null;
  try { localStorage.setItem(storageKey, String(match.id)); } catch {}
  return match.id;
}

// Copas só de mata-mata (sem tabela de pontos): Copa da Liga Inglesa (48) e CONCACAF (16) entram aqui.
const NATIONAL_CUP_IDS = new Set(["73", "130", "45", "48", "143", "137", "81", "66", "96", "206", "504", "16"]);
const CONTINENTAL_KNOCKOUT_IDS = new Set(["13", "11", "2", "3", "848", "17"]);
// Ligas com mata-mata depois da temporada regular (playoffs).
const LEAGUE_PLAYOFF_IDS = new Set(["253", "262"]);

// Campeonatos que devem exibir somente a temporada atual.
const LEAGUES_SEASON_2026 = new Set([
  "71",  // Brasileirão Série A
  "72",  // Brasileirão Série B
  "73",  // Copa do Brasil
  "130", // Copa Argentina
  "253", // MLS
  "128", // Liga Argentina
  "13",  // Libertadores
  "11",  // Sul-Americana
  "16"   // CONCACAF Champions League
]);

// Guarda as respostas da classificação no aparelho para exibir na hora e atualizar em seguida.
const STANDINGS_CACHE_MAX_AGE = 24 * 60 * 60 * 1000;
function readStandingsCache(url) {
  try {
    const entry = JSON.parse(localStorage.getItem(`arena-std:${url}`) || "null");
    if (entry && Date.now() - entry.t < STANDINGS_CACHE_MAX_AGE) return entry.data;
  } catch {}
  return null;
}
// Hora (de Brasília) em que o servidor obteve um dado salvo.
function formatSavedTime(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "--:--";
  return new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" }).format(date);
}

// Aviso quando a classificação veio do último dado salvo no servidor.
let standingsStaleNote = "";
async function standingsFetch(url, fromCache) {
  if (fromCache) {
    const data = readStandingsCache(url);
    if (!data) throw new Error("Sem dados salvos.");
    return { ok: true, json: async () => data };
  }
  const response = await fetch(url);
  const data = await response.json();
  if (response.ok && data.stale) standingsStaleNote = ` • dados de ${formatSavedTime(data.savedAt)}`;
  if (response.ok) {
    try { localStorage.setItem(`arena-std:${url}`, JSON.stringify({ t: Date.now(), data })); } catch {}
  }
  return { ok: response.ok, json: async () => data };
}

// Artilheiros e líderes de assistências do campeonato selecionado.
const topPlayersCache = new Map();
let topPlayersRequest = 0;

function topPlayersBox() {
  if (!statsPanel) return null;
  let box = statsPanel.querySelector("#top-players");
  if (!box) {
    box = document.createElement("div");
    box.id = "top-players";
    box.className = "top-players";
    const note = statsPanel.querySelector(".demo-notice.small");
    if (note && note.parentNode) note.parentNode.insertBefore(box, note);
    else statsPanel.appendChild(box);
  }
  return box;
}

function renderTopPlayersList(title, icon, players, field, unit) {
  const items = players.map((player, index) => `
      <li>
        <span class="top-players-rank">${index + 1}</span>
        ${player.photo ? `<img src="${escapeHTML(player.photo)}" alt="" loading="lazy" width="30" height="30">` : '<span class="top-players-photo"></span>'}
        <span class="top-players-name"><strong>${escapeHTML(player.name)}</strong><small>${escapeHTML(player.team)}</small></span>
        <span class="top-players-value">${Number(player[field]) || 0}<small>${unit}</small></span>
      </li>`).join("");
  return `<div class="top-players-group">
    <h3><span aria-hidden="true">${icon}</span> ${title}</h3>
    ${items ? `<ol>${items}</ol>` : '<p class="top-players-empty">Sem dados para esta temporada.</p>'}
  </div>`;
}

async function loadTopPlayers(leagueId, season) {
  const box = topPlayersBox();
  if (!box || !leagueId) return;
  const key = `${leagueId}:${season}`;
  const request = ++topPlayersRequest;
  if (topPlayersCache.has(key)) {
    box.innerHTML = topPlayersCache.get(key);
    return;
  }
  box.innerHTML = '<p class="top-players-empty">Carregando artilheiros e assistências...</p>';
  try {
    const response = await fetch(apiUrl(`/api/top-players?league=${encodeURIComponent(leagueId)}&season=${season}`));
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Falha ao consultar artilheiros e assistências.");
    const html = renderTopPlayersList("Artilheiros", "⚽", data.scorers || [], "goals", " gols") +
      renderTopPlayersList("Líderes de assistências", "🎯", data.assists || [], "assists", " assist.");
    topPlayersCache.set(key, html);
    if (request === topPlayersRequest) box.innerHTML = html;
  } catch {
    if (request === topPlayersRequest) {
      box.innerHTML = '<p class="top-players-empty">Artilheiros e assistências indisponíveis no momento.</p>';
    }
  }
}

// Temporada usada nas classificações, copas, mata-mata e artilheiros.
const STANDINGS_SEASON = 2026;

async function loadStandings(options) {
  if (!standingsBody || !leagueSelect) return;
  const fromCache = options?.fromCache === true;
  const quiet = options?.revalidate === true;

  const leagueId = leagueSelect.value;
  let highlightlyLeagueId = HIGHLIGHTLY_LEAGUE_IDS[leagueId];

  // Temporada fixa por enquanto (2026 e 2026–27), mesmo depois da virada do ano.
  // Para avançar, troque STANDINGS_SEASON lá em cima.
  const currentSeason = STANDINGS_SEASON;
  const seasonHighlightly = currentSeason;

  const seasonLabel = LEAGUES_SEASON_2026.has(leagueId)
    ? String(currentSeason)
    : `${currentSeason}–${String(currentSeason + 1).slice(-2)}`;

  if (!quiet) standingsBody.dataset.cached = "";
  if (!quiet) renderChampionshipStatistics(null, seasonLabel, "Consultando os dados do campeonato selecionado...");
  if (!quiet) loadTopPlayers(leagueId, currentSeason);
  const tableTitle = standingsBody.closest(".table-panel")?.querySelector(".section-heading h2");
  if (tableTitle) tableTitle.textContent = NATIONAL_CUP_IDS.has(leagueId) ? "Fases e partidas" : "Classificação";
  if (!quiet) standingsBody.innerHTML = `
    <tr><td colspan="10">Carregando classificação...</td></tr>
  `;

  standingsSeason.textContent = `Temporada ${seasonLabel}`;

  standingsStaleNote = "";
  standingsStatus.textContent = "Consultando classificação na Highlightly...";

  try {
    let groups = [];
    let totalTeams = 0;

    // Liga MX e outros campeonatos sem id fixo: descobre o id da Highlightly pelo nome.
    if (!highlightlyLeagueId && HIGHLIGHTLY_LEAGUE_LOOKUP[leagueId]) {
      highlightlyLeagueId = await resolveHighlightlyLeagueId(leagueId, seasonHighlightly);
    }

    if (NATIONAL_CUP_IDS.has(leagueId)) {
      standingsStatus.textContent = "Consultando jogos e fases da copa...";
      const response = await standingsFetch(
        apiUrl(`/api/highlightly/cup-fixtures?cup=${encodeURIComponent(leagueId)}&season=${seasonHighlightly}`),
        fromCache
      );
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Erro ao consultar as partidas da copa.");
      const fixtures = Array.isArray(data.response) ? data.response : [];
      renderCupFixtures(fixtures);
      renderCupStatistics(fixtures, seasonLabel);
      standingsBody.dataset.cached = fromCache ? "1" : "";
      standingsStatus.textContent = `${fixtures.length} partidas na temporada.${fromCache ? "" : standingsStaleNote}`;
      return;
    } else if (highlightlyLeagueId) {
      // Consulta Highlightly
      const response = await standingsFetch(
        apiUrl(`/api/highlightly/standings?leagueId=${highlightlyLeagueId}&season=${seasonHighlightly}`),
        fromCache
      );

      const data = await response.json();

      if (!response.ok) {
        throw new Error(
          data.error || "Erro ao consultar a classificação na Highlightly."
        );
      }

      groups = (data.groups || [])
        .map(group => ({
          name: group.name || "",
          standings: group.standings || []
        }))
        .filter(group => group.standings.length > 0);

      // MLS: a Highlightly manda a tabela geral junto com as conferências; mostra só as conferências.
      if (leagueId === "253") {
        const conferences = groups.filter(group => /conference/i.test(group.name));
        if (conferences.length) groups = conferences;
      }

      if (groups.length === 0) {
        throw new Error(
          `A Highlightly não retornou classificação para este campeonato na temporada ${seasonLabel}.`);
      }


    } else {
      // Todos os campeonatos do menu têm id na Highlightly; este aviso só aparece se faltar algum.
      throw new Error("Classificação indisponível para este campeonato.");
    }

    renderChampionshipStatistics(groups, seasonLabel);

    const showGroupHeaders = ["13", "11", "128", "253", "262", "17"].includes(leagueId);

    standingsBody.innerHTML = groups.map((group, index) => {
      let groupName = group.name ||
        `Grupo ${String.fromCharCode(65 + index)}`;

      // Padroniza os nomes dos quatro grupos da Liga Argentina.
      if (leagueId === "128") {
        const argentinaGroupNames = {
          "Apertura - Group A": "Apertura – Grupo A",
          "Apertura - Group B": "Apertura – Grupo B",
          "Clausura - Group A": "Clausura – Grupo A",
          "Clausura - Group B": "Clausura – Grupo B"
        };

        groupName = argentinaGroupNames[groupName] || groupName
          .replace("Group", "Grupo");
      }

      // Padroniza os nomes das conferências da MLS.
      // AFC Champions League: fase de liga dividida em regiões.
      if (leagueId === "17") {
        if (/west/i.test(groupName)) groupName = "Região Oeste";
        else if (/east/i.test(groupName)) groupName = "Região Leste";
      }

      if (leagueId === "253") {
        if (/eastern/i.test(groupName)) groupName = "Conferência Leste";
        else if (/western/i.test(groupName)) groupName = "Conferência Oeste";
      }

      const groupHeader = showGroupHeaders
        ? `
          <tr class="standings-group-row">
            <td colspan="10">${escapeHTML(groupName)}</td>
          </tr>
        `
        : "";

      const teamRows = group.standings.map(team => {
        totalTeams++;

        let teamName;
        let logo;
        let rank;
        let points;
        let played;
        let wins;
        let draws;
        let losses;
        let goalsFor;
        let goalsAgainst;
        let goalDifference;

        {
          // Estrutura da Highlightly
          const stats = team.total || {};

          teamName = team.team?.name || "Clube";
          logo = team.team?.logo || "";
          rank = team.position ?? "—";
          points = team.points ?? 0;
          played = stats.games ?? 0;
          wins = stats.wins ?? 0;
          draws = stats.draws ?? 0;
          losses = stats.loses ?? 0;
          goalsFor = stats.scoredGoals ?? 0;
          goalsAgainst = stats.receivedGoals ?? 0;
          goalDifference = goalsFor - goalsAgainst;
        }

        const initials = teamName.slice(0, 3).toUpperCase();

        return `
          <tr>
            <td>
              <span class="position ${getClassificationZone(leagueId, rank)}">
                ${escapeHTML(String(rank))}
              </span>
            </td>
            <td>
              <div class="standing-team">
                ${logo
            ? `<img class="standing-logo" src="${escapeHTML(logo)}" alt="Escudo ${escapeHTML(teamName)}" loading="lazy">`
            : `<span class="team-icon">${escapeHTML(initials)}</span>`
          }
                <span>${escapeHTML(teamName)}</span>
              </div>
            </td>
            <td><strong>${points}</strong></td>
            <td>${played}</td>
            <td>${wins}</td>
            <td>${draws}</td>
            <td>${losses}</td>
            <td>${goalsFor}</td>
            <td>${goalsAgainst}</td>
            <td>${Number(goalDifference) > 0 ? "+" : ""}${goalDifference}</td>
          </tr>
        `;
      }).join("");

      return groupHeader + teamRows;
    }).join("");

    let knockoutNote = "";
    if (CONTINENTAL_KNOCKOUT_IDS.has(leagueId) || LEAGUE_PLAYOFF_IDS.has(leagueId)) {
      try {
        standingsStatus.textContent = `Classificação recebida • buscando fases eliminatórias na Highlightly...`;
        const response = await standingsFetch(
          apiUrl(`/api/highlightly/cup-fixtures?cup=${encodeURIComponent(leagueId)}&season=${seasonHighlightly}`),
          fromCache
        );
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Falha ao consultar as fases eliminatórias.");
        const fixtures = Array.isArray(data.response) ? data.response : [];
        const isPlayoffLeague = LEAGUE_PLAYOFF_IDS.has(leagueId);
        const knockoutFixtures = isPlayoffLeague
          ? fixtures.filter(item => isMlsPlayoffRound(item.round))
          : continentalKnockoutFixtures(fixtures);
        // Na MLS as páginas chegam fora de ordem: ordena por data para as fases ficarem na sequência.
        if (isPlayoffLeague) knockoutFixtures.sort((a, b) => Date.parse(a.date || 0) - Date.parse(b.date || 0));
        const knockoutCount = renderCupFixtures(knockoutFixtures, true);
        knockoutNote = knockoutCount
          ? `${knockoutCount} partidas de mata-mata`
          : "mata-mata ainda sem partidas disponíveis";
      } catch {
        knockoutNote = "mata-mata indisponível no momento";
      }
    }

    standingsBody.dataset.cached = fromCache ? "1" : "";
    standingsStatus.textContent =
      `${totalTeams} equipes na classificação.${knockoutNote ? ` • ${knockoutNote}` : ""}${fromCache ? "" : standingsStaleNote}`;

  } catch (error) {
    if (fromCache) return;
    if (quiet && standingsBody.dataset.cached === "1") {
      standingsStatus.textContent = "Exibindo dados salvos; não foi possível atualizar agora.";
      return;
    }
    renderChampionshipStatistics(null, seasonLabel, "Estatísticas indisponíveis para este campeonato.");
    standingsBody.innerHTML = `
      <tr>
        <td colspan="10">${escapeHTML(error.message)}</td>
      </tr>
    `;

    standingsStatus.textContent =
      "Não foi possível carregar a classificação.";
  }
}

// Fallback para escudos que não carregarem na classificação.
standingsBody?.addEventListener("error", event => {
  const image = event.target;
  if (!(image instanceof HTMLImageElement) ||
    !image.classList.contains("standing-logo")) return;

  const fallback = document.createElement("span");
  fallback.className = "team-icon";
  fallback.textContent = image.alt.replace("Escudo ", "").slice(0, 3).toUpperCase();
  image.replaceWith(fallback);
}, true);

leagueSelect?.addEventListener("change", async () => {
  updateLeagueShare();
  if (!applyingRoute) history.replaceState(null, "", `#tabela/${leagueSelect.value}`);
  await loadStandings({ fromCache: true });
  loadStandings({ revalidate: true });
});

// ======================================
// ROTAS: #jogo/ID/AAAA-MM-DD e #tabela/ID
// ======================================

let applyingRoute = false;
function parseArenaHash() {
  const match = location.hash.match(/^#(jogo|tabela)\/(\d+)(?:\/(\d{4}-\d{2}-\d{2}))?$/);
  return match ? { type: match[1], id: match[2], date: match[3] || "" } : null;
}
const hasLeagueOption = (id) => Boolean(leagueSelect?.querySelector(`option[value="${id}"]`));

// Botão para compartilhar o campeonato escolhido, ao lado do menu.
const leagueShareButton = document.createElement("button");
leagueShareButton.type = "button";
leagueShareButton.className = "league-share-button";
leagueShareButton.textContent = "↗ Compartilhar";
leagueSelect?.insertAdjacentElement("afterend", leagueShareButton);
function updateLeagueShare() {
  if (!leagueSelect) return;
  const name = leagueSelect.selectedOptions[0]?.textContent.trim() || "Campeonato";
  leagueShareButton.dataset.shareUrl = leagueLink(leagueSelect.value);
  leagueShareButton.dataset.shareText = `${name} • classificação no Arena Sports`;
  leagueShareButton.setAttribute("aria-label", `Compartilhar classificação: ${name}`);
}

const initialRoute = parseArenaHash();
if (initialRoute?.type === "tabela" && hasLeagueOption(initialRoute.id)) leagueSelect.value = initialRoute.id;
updateLeagueShare();

async function openMatchFromLink(matchId, date) {
  const distance = date ? dayDistance(date) : NaN;
  const validDate = distance >= -FIXTURE_DAYS_BACK && distance <= FIXTURE_DAYS_AHEAD;
  const findFixture = () => currentFixtures.find((item) => String(item.fixture?.id) === String(matchId));
  if (validDate && date !== selectedDate) {
    selectedDate = date;
    updateDayNav();
    initialFixturesLoad = loadFixtures(false);
  }
  document.querySelector("#placares")?.scrollIntoView();
  // Os placares salvos no aparelho aparecem na hora; se o jogo não estiver neles, espera a API.
  if (!findFixture()) await initialFixturesLoad.catch(() => {});
  if (parseArenaHash()?.id !== String(matchId)) return;
  const fixture = findFixture() || { fixture: { id: Number(matchId) } };
  let card = scoreGrid.querySelector(`.score-card[data-match-id="${matchId}"]`);
  if (!card) {
    const holder = document.createElement("div");
    holder.innerHTML = fixtureCardHTML(fixture);
    card = holder.firstElementChild;
  }
  if (!matchModal.open || matchModal.dataset.matchId !== String(matchId)) openMatchDetails(String(matchId), card);
}

function applyRoute(initial = false) {
  const route = parseArenaHash();
  if (route?.type === "jogo") {
    openMatchFromLink(route.id, route.date);
    return;
  }
  if (matchModal?.open) {
    matchHashPushed = false;
    matchModal.close();
  }
  if (route?.type === "tabela" && hasLeagueOption(route.id)) {
    const changed = leagueSelect.value !== route.id;
    if (changed) {
      leagueSelect.value = route.id;
      applyingRoute = true;
      leagueSelect.dispatchEvent(new Event("change"));
      applyingRoute = false;
    }
    if (changed || initial) document.querySelector("#classificacao")?.scrollIntoView();
  }
}
window.addEventListener("hashchange", () => applyRoute());
window.addEventListener("popstate", () => { if (!location.hash.startsWith("#jogo/")) matchHashPushed = false; });
if (initialRoute) setTimeout(() => applyRoute(true), 0);

(async () => {
  await loadStandings({ fromCache: true });
  loadStandings({ revalidate: true });
})();
