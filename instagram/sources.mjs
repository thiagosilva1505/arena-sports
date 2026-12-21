// Notícias de futebol para o Instagram, lidas dos feeds RSS dos próprios veículos.
// Cada veículo tem endereços candidatos; usamos o primeiro que responder com itens.
const UA = "Mozilla/5.0 (compatible; ArenaSportsBot/1.0; +https://thiagosilva1505.github.io/arena-sports/)";

export const OUTLETS = [
  { name: "ge", urls: ["https://ge.globo.com/rss/ge/futebol/", "https://ge.globo.com/rss/ge/"] },
  { name: "UOL Esporte", urls: ["https://rss.uol.com.br/feed/esporte.xml", "https://www.uol.com.br/esporte/futebol/rss.xml"] },
  { name: "Folha", urls: ["https://feeds.folha.uol.com.br/esporte/rss091.xml", "https://www1.folha.uol.com.br/esporte/rss091.xml"] },
  { name: "ESPN Brasil", urls: ["https://www.espn.com.br/espn/rss/futebol/news", "https://www.espn.com.br/espn/rss/news", "https://www.espn.com.br/rss"] },
  { name: "Lance!", urls: ["https://www.lance.com.br/feed/", "https://www.lance.com.br/rss.xml", "https://www.lance.com.br/feed.xml"] },
  { name: "Terra", urls: ["https://www.terra.com.br/esportes/futebol/rss.xml", "https://www.terra.com.br/rss/esportes/futebol", "https://www.terra.com.br/esportes/rss.xml"] }
];

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", hellip: "…", ndash: "–", mdash: "—", ldquo: "“", rdquo: "”", lsquo: "‘", rsquo: "’", ccedil: "ç", atilde: "ã", otilde: "õ", aacute: "á", eacute: "é", iacute: "í", oacute: "ó", uacute: "ú", acirc: "â", ecirc: "ê", ocirc: "ô", agrave: "à" };
export function cleanText(text) {
  return String(text || "")
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/<[^>]+>/g, " ")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, name) => ENTITIES[name.toLowerCase()] ?? m)
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function tag(block, names) {
  for (const name of names) {
    const m = block.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${name}>`, "i"));
    if (m && cleanText(m[1])) return m[1];
  }
  return "";
}

// Linha fina do feed sem listas de "leia também", imagens e legendas (o ge põe isso antes do texto).
function leadText(raw) {
  let html = String(raw || "").replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1");
  if (!/<[a-z]/i.test(html)) html = html.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&amp;/g, "&");
  html = html.replace(/<(ul|ol|figure|figcaption|table|script|style)[\s\S]*?<\/\1>/gi, " ").replace(/<img[^>]*>/gi, " ");
  // Separa em linhas/parágrafos e fica com o primeiro que é um texto corrido (frase completa).
  const lines = html.split(/\n|<br\s*\/?>|<\/p>/i).map(cleanText).filter(Boolean);
  const lead = lines.find((l) => l.length >= 60 && /[.!?…"”]$/.test(l) && !/^\+|leia (tamb[eé]m|mais)|mais not[ií]cias|adicione o/i.test(l));
  return lead || cleanText(html);
}

function parseFeed(xml) {
  const blocks = [...xml.matchAll(/<item[\s>][\s\S]*?<\/item>/gi)].map((m) => m[0]);
  const entries = blocks.length ? blocks : [...xml.matchAll(/<entry[\s>][\s\S]*?<\/entry>/gi)].map((m) => m[0]);
  return entries.map((b) => {
    const link = cleanText(tag(b, ["link"])) || b.match(/<link[^>]+href=["']([^"']+)["']/i)?.[1] || cleanText(tag(b, ["guid"]));
    return {
      title: cleanText(tag(b, ["title"])),
      link: link.trim(),
      summary: leadText(tag(b, ["description", "summary", "content:encoded", "content"])),
      raw: tag(b, ["description", "summary", "content:encoded", "content"]).slice(0, 700),
      categories: [...b.matchAll(/<category[^>]*>([\s\S]*?)<\/category>/gi)].map((m) => cleanText(m[1])),
      date: new Date(cleanText(tag(b, ["pubDate", "published", "updated", "dc:date"])))
    };
  }).filter((i) => i.title && /^https?:\/\//.test(i.link));
}

async function readOutlet(outlet) {
  const tried = [];
  for (const url of outlet.urls) {
    try {
      const response = await fetch(url, { headers: { "User-Agent": UA, Accept: "application/rss+xml, application/xml, text/xml, */*" }, signal: AbortSignal.timeout(20000), redirect: "follow" });
      // Alguns feeds (ex.: Folha) usam ISO-8859-1: decodifica pela codificação declarada.
      const bytes = Buffer.from(await response.arrayBuffer());
      const head = bytes.subarray(0, 300).toString("latin1");
      const charset = (response.headers.get("content-type")?.match(/charset=([\w-]+)/i)?.[1] || head.match(/encoding=["']([\w-]+)["']/i)?.[1] || "utf-8").toLowerCase();
      const xml = new TextDecoder(/8859-1|latin1|1252/.test(charset) ? "windows-1252" : "utf-8").decode(bytes);
      const items = response.ok ? parseFeed(xml) : [];
      tried.push({ url, status: response.status, items: items.length });
      if (items.length) return { outlet: outlet.name, url, items: items.map((i) => ({ ...i, source: outlet.name })), tried };
    } catch (error) {
      tried.push({ url, error: error.message });
    }
  }
  return { outlet: outlet.name, url: null, items: [], tried };
}

export async function readAllOutlets() {
  return Promise.all(OUTLETS.map(readOutlet));
}

const norm = (v) => String(v || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

// Outras modalidades (o feed geral de esportes mistura tudo).
const OTHER_SPORTS = /\b(volei|volleyball|basquete|nba|nbb|wnba|formula 1|f1|motogp|stock car|tenis|atp|wta|roland garros|wimbledon|ufc|mma|boxe|judo|natacao|atletismo|ginastica|surfe|skate|nfl|super bowl|mlb|nhl|golfe|handebol|futsal|beach tennis|ciclismo|xadrez|e-sports|esports|olimpiad|paralimp)\b/;
// Sinais de futebol.
const FOOTBALL = /\b(futebol|gol|gols|brasileirao|libertadores|sul-americana|sulamericana|copa do brasil|champions|premier league|la liga|laliga|bundesliga|serie a|serie b|selecao|cbf|fifa|conmebol|uefa|tecnico|treinador|atacante|zagueiro|goleiro|meia|volante|lateral|centroavante|elenco|contratacao|reforco|mercado da bola|estadual|paulistao|carioca|gaucho|mineiro|flamengo|palmeiras|corinthians|sao paulo|santos|vasco|fluminense|botafogo|gremio|internacional|cruzeiro|atletico|bahia|fortaleza|sport|vitoria|ceara|juventude|bragantino|mirassol|real madrid|barcelona|manchester|liverpool|chelsea|arsenal|psg|bayern|juventus|milan|inter de milao|neymar|ancelotti)\b/;
// Futebol feminino (fica de fora por enquanto).
const WOMENS = /\b(feminin[oa]s?|mulher(es)?|women|woman|wsl|nwsl|jogadoras?|seleção feminina|selecao feminina|brasileirao feminino|copa do mundo feminina|libertadores feminina|marta|lorena)\b/;

export function isMensFootball(item) {
  const text = norm(`${item.title} ${item.summary} ${item.categories.join(" ")}`);
  const path = norm(item.link);
  if (WOMENS.test(text) || /feminin/.test(path)) return false;
  if (/\/futebol\//.test(path) || item.categories.some((c) => /futebol/.test(norm(c)))) return !OTHER_SPORTS.test(norm(item.title));
  return FOOTBALL.test(text) && !OTHER_SPORTS.test(norm(item.title));
}

// Semelhança entre títulos (para não repetir a mesma notícia vinda de veículos diferentes).
const words = (t) => new Set(norm(t).replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter((w) => w.length > 3));
export function similar(a, b) {
  const A = words(a), B = words(b);
  if (!A.size || !B.size) return false;
  let common = 0;
  for (const w of A) if (B.has(w)) common++;
  return common / Math.min(A.size, B.size) >= 0.6;
}
