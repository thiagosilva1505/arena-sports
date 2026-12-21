// Renova o token do Instagram (vale 60 dias; cada renovação recomeça a contagem).
// Se o segredo GH_ADMIN_TOKEN existir, grava o token novo no segredo IG_ACCESS_TOKEN.
import { execFileSync } from "node:child_process";

const token = process.env.IG_ACCESS_TOKEN;
if (!token) process.exit(0); // sem token direto do Instagram (publicação pelo Buffer): nada a renovar

// Token de Página (login do Facebook) não expira: nada a renovar.
const page = await fetch(`https://graph.facebook.com/v25.0/me?fields=instagram_business_account&access_token=${encodeURIComponent(token)}`)
  .then((r) => r.json()).catch(() => ({}));
if (page.instagram_business_account) { console.log("[instagram] token de Página: não expira, sem renovação."); process.exit(0); }

const url = `https://graph.instagram.com/refresh_access_token?grant_type=ig_refresh_token&access_token=${encodeURIComponent(token)}`;
const response = await fetch(url);
const data = await response.json().catch(() => ({}));
if (!response.ok || !data.access_token) {
  console.log(`::warning::Não foi possível renovar o token do Instagram: ${data.error?.message || response.status}`);
  process.exit(0);
}
console.log(`::add-mask::${data.access_token}`);
const days = Math.floor(Number(data.expires_in || 0) / 86400);
console.log(`[instagram] token renovado; vale por mais ${days} dias.`);

if (data.access_token !== token) {
  if (process.env.GH_TOKEN) {
    execFileSync("gh", ["secret", "set", "IG_ACCESS_TOKEN", "--repo", process.env.GITHUB_REPOSITORY], { input: data.access_token });
    console.log("[instagram] segredo IG_ACCESS_TOKEN atualizado com o token novo.");
  } else {
    console.log("::warning::O Instagram gerou um token novo, mas o segredo GH_ADMIN_TOKEN não existe para salvá-lo. Atualize o segredo IG_ACCESS_TOKEN antes de 60 dias.");
  }
}
