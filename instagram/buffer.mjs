// Publicação pelo Buffer (https://developers.buffer.com), usado porque a conta do Facebook
// do dono não pode ligar o Instagram a uma Página. O Buffer conecta o Instagram pelo
// login do próprio Instagram.
const API = "https://api.buffer.com";
const UPLOADS = "https://uploads.buffer.com/uploads";

async function gql(key, query, variables) {
  const response = await fetch(API, {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ query, variables })
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data.errors?.length) {
    throw new Error(`Buffer: ${data.errors?.map((e) => e.message).join("; ") || `HTTP ${response.status}`}`);
  }
  return data.data;
}

// Descobre a organização e o canal do Instagram (guardados no histórico para poupar consultas).
export async function bufferChannel(key, cached = {}) {
  if (cached.organizationId && cached.channelId) return cached;
  const { account } = await gql(key, "query { account { organizations { id name } } }");
  for (const org of account.organizations || []) {
    const { channels } = await gql(key,
      "query($org: OrganizationId!) { channels(input: { organizationId: $org }) { id name service type } }",
      { org: org.id });
    const wanted = process.env.BUFFER_CHANNEL_NAME?.toLowerCase();
    const channel = (channels || []).find((c) => c.service === "instagram" && (!wanted || c.name?.toLowerCase() === wanted));
    if (channel) {
      if (channel.type === "profile") throw new Error("O canal do Instagram no Buffer está como perfil pessoal; conecte como conta profissional para publicar sozinho.");
      return { organizationId: org.id, channelId: channel.id, channelName: channel.name };
    }
  }
  throw new Error("Nenhum canal do Instagram encontrado no Buffer. Conecte o Instagram em Channels no Buffer.");
}

async function uploadImage(key, organizationId, buffer, filename) {
  const b64 = (s) => Buffer.from(s).toString("base64");
  const response = await fetch(UPLOADS, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${key}`,
      "Tus-Resumable": "1.0.0",
      "Content-Type": "application/offset+octet-stream",
      "Upload-Length": String(buffer.length),
      "Upload-Metadata": `filename ${b64(filename)},organizationId ${b64(organizationId)}`
    },
    body: buffer
  });
  const text = await response.text();
  if (response.status !== 201 && response.status !== 200) {
    const hint = response.status === 403 ? " (a chave da API precisa das permissões assets:write e assets:read)" : "";
    throw new Error(`Upload no Buffer falhou: HTTP ${response.status}${hint} ${text.slice(0, 200)}`);
  }
  const asset = JSON.parse(text);
  if (asset.status !== "ready") throw new Error(`Imagem ${asset.id} não ficou pronta no Buffer (${asset.status}).`);
  return asset.id;
}

// dueAt (ms): agenda para o horário exato; sem dueAt, publica na hora.
export async function publishWithBuffer(key, images, caption, cached, dueAt) {
  const target = await bufferChannel(key, cached);
  const assetIds = [];
  for (const [i, image] of images.entries()) {
    assetIds.push(await uploadImage(key, target.organizationId, image, `arena-sports-${Date.now()}-${i + 1}.jpg`));
  }
  const { createPost } = await gql(key, `
    mutation($input: CreatePostInput!) {
      createPost(input: $input) {
        ... on PostActionSuccess { post { id status dueAt } }
        ... on MutationError { message }
      }
    }`, {
    input: {
      text: caption,
      channelId: target.channelId,
      schedulingType: "automatic",
      mode: dueAt ? "customScheduled" : "shareNow",
      ...(dueAt ? { dueAt: new Date(dueAt).toISOString() } : {}),
      assets: assetIds.map((id) => ({ image: { id } })),
      metadata: { instagram: { type: "post", shouldShareToFeed: true } }
    }
  });
  if (!createPost?.post) throw new Error(`Buffer recusou o post: ${createPost?.message || "sem detalhes"}`);
  return { target, post: createPost.post };
}

// Remove um post (agendado) do Buffer.
export async function deleteBufferPost(key, id) {
  const { deletePost } = await gql(key, `
    mutation($input: DeletePostInput!) {
      deletePost(input: $input) { __typename ... on MutationError { message } }
    }`, { input: { id } });
  if (deletePost?.message) throw new Error(`Buffer não removeu o post ${id}: ${deletePost.message}`);
  return true;
}
