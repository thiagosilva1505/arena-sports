// Desenha as imagens dos posts (1080 x 1350, formato 4:5 do feed do Instagram).
import { createCanvas, GlobalFonts, loadImage } from "@napi-rs/canvas";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));

for (const weight of [400, 600, 700, 800, 900]) {
  for (const subset of ["latin", "latin-ext"]) {
    GlobalFonts.registerFromPath(
      require.resolve(`@fontsource/inter/files/inter-${subset}-${weight}-normal.woff2`),
      "Inter"
    );
  }
}

export const W = 1080;
export const H = 1350;
const C = {
  bg: "#0a0d0c", surface: "#111715", surface2: "#171e1b", line: "#26302b",
  text: "#f1f5f2", muted: "#929e97", green: "#b5f36b", greenDark: "#24351a"
};
const PAD = 72;

let logoPromise;
const logo = () => (logoPromise ||= loadImage(path.join(here, "logo-mark.png")));

// Escudos dos times: baixados uma vez por execução; se falhar, mostra as iniciais.
const crestCache = new Map();
async function crest(url) {
  if (!url) return null;
  if (!crestCache.has(url)) {
    crestCache.set(url, (async () => {
      try {
        const response = await fetch(url, { signal: AbortSignal.timeout(8000) });
        if (!response.ok) return null;
        return await loadImage(Buffer.from(await response.arrayBuffer()));
      } catch { return null; }
    })());
  }
  return crestCache.get(url);
}

function font(ctx, weight, size) { ctx.font = `${weight} ${size}px Inter`; }

function roundRect(ctx, x, y, w, h, r, fill, stroke) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 2; ctx.stroke(); }
}

// Corta o texto com "…" para caber na largura.
function fit(ctx, text, maxWidth) {
  let value = String(text || "");
  if (ctx.measureText(value).width <= maxWidth) return value;
  while (value.length > 1 && ctx.measureText(`${value}…`).width > maxWidth) value = value.slice(0, -1);
  return `${value.trimEnd()}…`;
}

// Quebra o texto em linhas que cabem na largura.
function wrap(ctx, text, maxWidth) {
  const lines = [];
  let line = "";
  for (const word of String(text || "").split(/\s+/).filter(Boolean)) {
    const test = line ? `${line} ${word}` : word;
    if (line && ctx.measureText(test).width > maxWidth) { lines.push(line); line = word; }
    else line = test;
  }
  if (line) lines.push(line);
  return lines;
}

async function base(tag, subtitle, page) {
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = C.bg;
  ctx.fillRect(0, 0, W, H);
  const glow = ctx.createRadialGradient(W * 0.85, 0, 0, W * 0.85, 0, 900);
  glow.addColorStop(0, "rgba(181,243,107,0.13)");
  glow.addColorStop(1, "rgba(181,243,107,0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);

  // Cabeçalho: logo + ARENA SPORTS + etiqueta do tipo de post.
  const mark = await logo();
  const markH = 62;
  ctx.drawImage(mark, PAD, 64, markH * mark.width / mark.height, markH);
  font(ctx, 800, 34);
  ctx.textBaseline = "middle";
  const brandX = PAD + markH * mark.width / mark.height + 16;
  ctx.fillStyle = C.text;
  ctx.fillText("ARENA", brandX, 96);
  ctx.fillStyle = C.green;
  ctx.fillText("SPORTS", brandX + ctx.measureText("ARENA").width, 96);

  font(ctx, 800, 22);
  const tagW = ctx.measureText(tag).width + 40;
  roundRect(ctx, W - PAD - tagW, 74, tagW, 44, 10, C.green);
  ctx.fillStyle = "#11180d";
  ctx.fillText(tag, W - PAD - tagW + 20, 97);

  if (subtitle) {
    font(ctx, 600, 26);
    ctx.fillStyle = C.muted;
    ctx.fillText(subtitle, PAD, 168);
  }

  // Rodapé.
  ctx.fillStyle = C.line;
  ctx.fillRect(PAD, H - 108, W - PAD * 2, 2);
  font(ctx, 700, 24);
  ctx.fillStyle = C.green;
  ctx.beginPath(); ctx.arc(PAD + 7, H - 62, 7, 0, Math.PI * 2); ctx.fill();
  ctx.fillText("O JOGO NÃO PARA", PAD + 26, H - 61);
  ctx.fillStyle = C.muted;
  ctx.textAlign = "right";
  ctx.fillText(page || "Tudo no portal • link na bio", W - PAD, H - 61);
  ctx.textAlign = "left";
  return { canvas, ctx };
}

async function drawCrest(ctx, url, name, x, y, size) {
  const image = await crest(url);
  roundRect(ctx, x, y, size, size, size * 0.24, image ? "#ffffff" : "#26352c");
  if (image) {
    const pad = size * 0.12;
    const scale = Math.min((size - pad * 2) / image.width, (size - pad * 2) / image.height);
    const w = image.width * scale, h = image.height * scale;
    ctx.drawImage(image, x + (size - w) / 2, y + (size - h) / 2, w, h);
  } else {
    font(ctx, 900, size * 0.3);
    ctx.fillStyle = "#ffffff";
    ctx.textAlign = "center";
    ctx.fillText(String(name || "?").slice(0, 3).toUpperCase(), x + size / 2, y + size / 2 + 1);
    ctx.textAlign = "left";
  }
}

function title(ctx, text, y) {
  font(ctx, 800, 64);
  ctx.fillStyle = C.text;
  ctx.fillText(text, PAD, y);
}

const toJpeg = (canvas) => canvas.encode("jpeg", 92);

// ---------- Agenda do dia ----------
// sections: [{ league, matches: [{ time, home, away, homeLogo, awayLogo }] }] já paginadas.
export async function renderAgenda(sections, { dateLabel, page }) {
  const { canvas, ctx } = await base("AGENDA", dateLabel, page);
  title(ctx, "Jogos de hoje", 248);
  let y = 310;
  for (const section of sections) {
    font(ctx, 800, 22);
    ctx.fillStyle = C.green;
    ctx.fillText(section.league.toUpperCase(), PAD, y + 18);
    y += 46;
    for (const match of section.matches) {
      const h = 84;
      roundRect(ctx, PAD, y, W - PAD * 2, h, 16, C.surface, C.line);
      const mid = W / 2;
      roundRect(ctx, mid - 62, y + 20, 124, 44, 10, C.greenDark);
      font(ctx, 800, 26);
      ctx.fillStyle = C.green;
      ctx.textAlign = "center";
      ctx.fillText(match.time, mid, y + 43);
      font(ctx, 700, 27);
      ctx.fillStyle = C.text;
      ctx.textAlign = "right";
      ctx.fillText(fit(ctx, match.home, mid - 90 - PAD - 80), mid - 86, y + h / 2 + 1);
      ctx.textAlign = "left";
      ctx.fillText(fit(ctx, match.away, mid - 90 - PAD - 80), mid + 86, y + h / 2 + 1);
      await drawCrest(ctx, match.homeLogo, match.home, PAD + 18, y + 16, 52);
      await drawCrest(ctx, match.awayLogo, match.away, W - PAD - 70, y + 16, 52);
      y += h + 12;
    }
    y += 14;
  }
  font(ctx, 500, 22);
  ctx.fillStyle = C.muted;
  ctx.fillText("Horários de Brasília", PAD, H - 140);
  return toJpeg(canvas);
}

// ---------- Notícia ----------
export async function renderNews({ title: headline, sport, source, timeLabel }) {
  const { canvas, ctx } = await base("NOTÍCIA", null, null);
  font(ctx, 800, 24);
  const chip = (sport || "Esportes").toUpperCase();
  const chipW = ctx.measureText(chip).width + 36;
  roundRect(ctx, PAD, 230, chipW, 46, 10, C.greenDark);
  ctx.fillStyle = C.green;
  ctx.fillText(chip, PAD + 18, 254);

  // Título: maior fonte que cabe em até 7 linhas.
  let size = 84, lines;
  for (; size >= 48; size -= 4) {
    font(ctx, 800, size);
    lines = wrap(ctx, headline, W - PAD * 2 - 36);
    if (lines.length <= 7 && lines.length * size * 1.16 <= 760) break;
  }
  font(ctx, 800, size);
  lines = lines.slice(0, 8);
  const lineH = size * 1.16;
  const blockH = lines.length * lineH;
  let y = 330 + (780 - blockH) / 2;
  ctx.fillStyle = C.green;
  ctx.fillRect(PAD, y - 6, 10, blockH - lineH * 0.16);
  ctx.fillStyle = C.text;
  ctx.textBaseline = "top";
  for (const line of lines) { ctx.fillText(line, PAD + 36, y); y += lineH; }
  ctx.textBaseline = "middle";

  font(ctx, 600, 26);
  ctx.fillStyle = C.muted;
  const meta = [source && `Fonte: ${source}`, timeLabel].filter(Boolean).join("  •  ");
  ctx.fillText(fit(ctx, meta, W - PAD * 2), PAD, H - 160);
  return toJpeg(canvas);
}

// ---------- Classificação ----------
// blocks: [{ group: "Grupo A" | "", rows: [{ rank, team, logo, points, played, wins, draws, losses, gd }] }]
export async function renderStandings(blocks, { league, seasonLabel, page, rowsPerPage }) {
  const { canvas, ctx } = await base("CLASSIFICAÇÃO", `${league} • temporada ${seasonLabel}`, page);
  title(ctx, league, 248);
  const totalRows = blocks.reduce((n, b) => n + b.rows.length + (b.group ? 1 : 0), 0);
  const rowH = Math.min(52, Math.floor(900 / Math.max(totalRows + 1, rowsPerPage || 0)));
  const cols = [
    ["P", W - PAD - 330], ["J", W - PAD - 262], ["V", W - PAD - 196],
    ["E", W - PAD - 134], ["D", W - PAD - 72], ["SG", W - PAD - 6]
  ];
  let y = 310;
  font(ctx, 800, 20);
  ctx.fillStyle = C.muted;
  ctx.fillText("#", PAD + 14, y + rowH / 2);
  ctx.fillText("CLUBE", PAD + 66, y + rowH / 2);
  ctx.textAlign = "right";
  for (const [label, x] of cols) ctx.fillText(label, x, y + rowH / 2);
  ctx.textAlign = "left";
  y += rowH;
  const fontSize = Math.min(26, Math.round(rowH * 0.52));
  for (const block of blocks) {
    if (block.group) {
      font(ctx, 800, Math.min(22, fontSize));
      ctx.fillStyle = C.green;
      ctx.fillText(block.group.toUpperCase(), PAD + 14, y + rowH / 2 + 4);
      y += rowH;
    }
    for (const row of block.rows) {
      ctx.fillStyle = C.line;
      ctx.fillRect(PAD, y, W - PAD * 2, 1);
      const cy = y + rowH / 2;
      const badge = Math.round(rowH * 0.62);
      roundRect(ctx, PAD + 4, cy - badge / 2, badge, badge, 7, row.rank <= 4 && !block.group ? C.greenDark : "#222b26");
      font(ctx, 800, Math.round(badge * 0.5));
      ctx.fillStyle = row.rank <= 4 && !block.group ? C.green : "#aab4ae";
      ctx.textAlign = "center";
      ctx.fillText(String(row.rank), PAD + 4 + badge / 2, cy + 1);
      ctx.textAlign = "left";
      const crestSize = Math.round(rowH * 0.68);
      await drawCrest(ctx, row.logo, row.team, PAD + 64, cy - crestSize / 2, crestSize);
      font(ctx, 700, fontSize);
      ctx.fillStyle = C.text;
      ctx.fillText(fit(ctx, row.team, cols[0][1] - 60 - (PAD + 76 + crestSize)), PAD + 76 + crestSize, cy + 1);
      ctx.textAlign = "right";
      const values = [row.points, row.played, row.wins, row.draws, row.losses, row.gd > 0 ? `+${row.gd}` : row.gd];
      values.forEach((value, i) => {
        font(ctx, i === 0 ? 800 : 600, fontSize);
        ctx.fillStyle = i === 0 ? C.green : "#aab4ae";
        ctx.fillText(String(value), cols[i][1], cy + 1);
      });
      ctx.textAlign = "left";
      y += rowH;
    }
  }
  return toJpeg(canvas);
}
