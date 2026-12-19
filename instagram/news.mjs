// Linha fina (resumo curto publicado pelo próprio site) de uma notícia do Google Notícias.
// 1) descobre o endereço real da matéria a partir do link do Google Notícias;
// 2) lê o resumo da matéria (og:description / description / JSON-LD).
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36";

const get = (url, options = {}) => fetch(url, {
  ...options,
  redirect: "follow",
  signal: AbortSignal.timeout(20000),
  headers: { "User-Agent": UA, "Accept-Language": "pt-BR,pt;q=0.9", ...(options.headers || {}) }
});

// O link do Google Notícias não redireciona direto: é preciso pedir o endereço ao próprio Google.
export async function resolveGoogleNewsUrl(link) {
  const url = new URL(link);
  if (!/news\.google\.com$/.test(url.hostname)) return link;
  const id = url.pathname.split("/").filter(Boolean).pop();
  const page = await (await get(`https://news.google.com/rss/articles/${id}`)).text();
  const signature = page.match(/data-n-a-sg="([^"]+)"/)?.[1];
  const timestamp = page.match(/data-n-a-ts="([^"]+)"/)?.[1];
  if (!signature || !timestamp) throw new Error(`Google Notícias não devolveu os parâmetros do link (página: ${page.slice(0, 200).replace(/\s+/g, " ")})`);
  const inner = `["garturlreq",[["X","X",["X","X"],null,null,1,1,"US:en",null,1,null,null,null,null,null,0,1],"X","X",1,[1,1,1],1,1,null,0,0,null,0],"${id}",${timestamp},"${signature}"]`;
  const body = `f.req=${encodeURIComponent(JSON.stringify([[["Fl2eSb", inner, null, "generic"]]]))}`;
  const response = await get("https://news.google.com/_/DotsSplashUi/data/batchexecute", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8" },
    body
  });
  const text = await response.text();
  // Procura o endereço dentro da resposta, qualquer que seja o formato exato.
  const found = text.match(/garturlres\\",\\"(https?:[^\\"]+)/)?.[1];
  if (!found) throw new Error(`Endereço real da notícia não encontrado (HTTP ${response.status}; sg=${signature.length}; resposta: ${text.slice(0, 300).replace(/\s+/g, " ")})`);
  return JSON.parse(`"${found}"`);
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
