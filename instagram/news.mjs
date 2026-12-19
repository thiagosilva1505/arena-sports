// Linha fina (resumo curto publicado pelo próprio site) de uma notícia do Google Notícias.
// 1) usa o link direto da matéria (feeds dos próprios veículos);
// 2) lê o resumo da matéria (og:description / description / JSON-LD).
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36";

const get = (url, options = {}) => fetch(url, {
  ...options,
  redirect: "follow",
  signal: AbortSignal.timeout(20000),
  headers: { "User-Agent": UA, "Accept-Language": "pt-BR,pt;q=0.9", ...(options.headers || {}) }
});

// Links do Google Notícias não levam direto à matéria: nesses casos não há resumo.
export async function resolveGoogleNewsUrl(link) {
  const url = new URL(link);
  if (/news\.google\.com$/.test(url.hostname)) throw new Error("link do Google Notícias não aponta direto para a matéria");
  return link;
}

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", hellip: "…", ndash: "–", mdash: "—", ldquo: "“", rdquo: "”", lsquo: "‘", rsquo: "’" };
function decodeEntities(text) {
  return String(text || "")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, name) => ENTITIES[name.toLowerCase()] ?? m)
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function metaContent(html, names) {
  for (const name of names) {
    const re1 = new RegExp(`<meta[^>]+(?:property|name)=["']${name}["'][^>]*content=["']([^"']+)["']`, "i");
    const re2 = new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]*(?:property|name)=["']${name}["']`, "i");
    const value = html.match(re1)?.[1] || html.match(re2)?.[1];
    if (value) return decodeEntities(value);
  }
  return "";
}

function jsonLdDescription(html) {
  for (const [, block] of html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const data = JSON.parse(block);
      const items = [data, ...(Array.isArray(data) ? data : []), ...(data["@graph"] || [])];
      const article = items.find((i) => i && /Article/i.test(String(i["@type"])) && i.description);
      if (article) return decodeEntities(article.description);
    } catch {}
  }
  return "";
}

const normalize = (v) => String(v || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();

// Corta em até ~max caracteres, terminando numa frase completa quando possível.
function trimSummary(text, max = 320) {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("! "), cut.lastIndexOf("? "));
  return end > 80 ? cut.slice(0, end + 1) : `${cut.slice(0, cut.lastIndexOf(" ")).trim()}…`;
}

// Devolve { url, summary } ou { url, summary: "" } quando a matéria não tem resumo útil.
export async function fetchSummary(link, title) {
  const url = await resolveGoogleNewsUrl(link);
  const response = await get(url);
  if (!response.ok) throw new Error(`Matéria respondeu HTTP ${response.status}`);
  const html = (await response.text()).slice(0, 600000);
  const candidates = [
    metaContent(html, ["og:description", "twitter:description", "description"]),
    jsonLdDescription(html)
  ].filter(Boolean);
  const t = normalize(title);
  const summary = candidates.find((c) => {
    const n = normalize(c);
    // Descarta textos genéricos do site ou que só repetem o título.
    return c.length >= 40 && n !== t && !t.startsWith(n) && !/assine|cadastre|todas as noticias|ultimas noticias/.test(n);
  });
  return { url, summary: summary ? trimSummary(summary) : "" };
}
