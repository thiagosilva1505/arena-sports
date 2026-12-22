# Arena Sports

Portal esportivo com notícias, placares ao vivo, classificações e estatísticas de partidas.

- **Site:** https://thiagosilva1505.github.io/arena-sports/ (GitHub Pages, pasta `public/`)
- **API própria:** `server.js` (Node + Express), hospedada no Render, que consulta a Highlightly e lê notícias por RSS.

## Estrutura

| Caminho | Função |
| --- | --- |
| `public/` | Site estático (HTML, CSS e JavaScript) |
| `public/api-config.js` | Endereço da API; é substituído no deploy pela variável `ARENA_API_BASE_URL` |
| `server.js` | Endpoints `/api/*`, cache em memória e limite de requisições por IP |
| `render.yaml` | Configuração do serviço no Render |
| `.github/workflows/pages.yml` | Publicação automática no GitHub Pages a cada push no `main` |

## Rodar localmente

1. Copie `.env.example` para `.env` e preencha `HIGHLIGHTLY_API_KEY`.
2. `npm install`
3. `npm run dev` e abra http://localhost:3000

## Variáveis de ambiente

- `HIGHLIGHTLY_API_KEY`: chave da Highlightly, a fonte de placares, classificações e copas.
- `ALLOWED_ORIGINS`: origens autorizadas a chamar a API (CORS), separadas por vírgula.
- `PORT`: porta do servidor (padrão 3000).
- `HIGHLIGHTLY_DAILY_LIMIT` (opcional): cota diária da Highlightly (padrão 100, o plano gratuito). Ajuste se mudar de plano.
- `QUOTA_RESERVE` (opcional, padrão 10): consultas guardadas para dados que ainda não estão em cache.
- `QUOTA_BURST` (opcional, padrão 3): quantas vezes mais rápido que o ritmo uniforme a cota pode ser gasta.

## Observações

- No plano gratuito do Render o servidor hiberna após alguns minutos sem visitas, então a primeira consulta pode levar cerca de 20 segundos.
- Notícias, placares e classificações ficam salvos no navegador para a página abrir mais rápido nas visitas seguintes.
- Cada IP pode fazer até 120 consultas por minuto à API, para proteger a cota gratuita das fontes de dados.

## Cota diária da Highlightly

A Highlightly permite 100 consultas por dia no plano gratuito, zeradas à meia-noite UTC (21h em Brasília). O servidor economiza assim:

- **Cache por tipo de dado:** placares de hoje 1 min com jogo ao vivo, 3 min com jogo prestes a começar e 20 min no resto do tempo; dias passados 6 h; dias futuros 30 min; classificações 1 h; detalhes da partida 2 min ao vivo, 12 h depois do fim; jogos das copas 2 min ao vivo e 30 min no resto; lista de campeonatos 24 h.
- **Ritmo pela cota restante:** o servidor lê a cota restante nos cabeçalhos das respostas e não atualiza um dado mais rápido do que a cota permite até a virada do dia.
- **Último dado salvo:** se a cota acabar ou a API falhar, o site mostra o último dado salvo com a hora em que foi obtido.
- **Acompanhamento:** `GET /api/quota` mostra quantas consultas o servidor fez e quantas restam hoje.

O cache fica na memória: quando o Render hiberna ou reinicia, ele começa vazio.

## Posts automáticos no Instagram

A pasta `instagram/` tem o robô que gera e publica os posts diários pelo workflow `.github/workflows/instagram.yml`. Ele roda nos horários abaixo e, a cada execução, agenda no Buffer para o horário exato (Brasília) o que já pode ser preparado — a agenda do dia seguinte sai na véspera — e publica na hora o que ficou para trás (até 3 h). A agenda é sempre o primeiro post do dia:

| Horário | Post |
| --- | --- |
| 07h | Agenda de jogos do dia (carrossel se houver muitos jogos; sem jogos, publica uma notícia) |
| 09h, 12h, 15h, 18h, 21h | Uma notícia de futebol masculino por horário (feeds de ge, UOL Esporte, Folha e Terra; linha fina da matéria na legenda; nunca repete a mesma) |
| 23h | Classificação de um campeonato, em rodízio (até 10/01/2027, só competições europeias: Champions, Europa League, Premier League, La Liga, Bundesliga e Serie A) |

Campeonatos: Brasileirão Série A, Copa do Brasil, Libertadores, Sul-Americana, Champions League, Europa League, Premier League, La Liga, Bundesliga e Serie A (Itália). A Copa do Brasil entra só na agenda, por não ter tabela de pontos.

- **Dados:** a mesma API do portal (`ARENA_API_BASE_URL`), aproveitando o cache dela.
- **Publicação:** pelo **Buffer** (plano grátis), que conecta o Instagram @portalarenasports pelo login do próprio Instagram, sem Página do Facebook. O robô envia as imagens e a legenda pela API do Buffer com publicação imediata (`shareNow`).
- **Histórico:** o branch `instagram-media` guarda as imagens publicadas e o `state.json` (notícias já publicadas, vez de cada campeonato na classificação e o canal do Buffer).
- **Configuração:** segredo `BUFFER_API_KEY` (chave criada em publish.buffer.com/settings/api, com as permissões de posts e de assets/upload). Opcional: `BUFFER_CHANNEL_NAME` se houver mais de um Instagram no Buffer. O caminho direto pela API do Instagram (`IG_ACCESS_TOKEN`) continua no código como alternativa.
- **Teste:** Actions → Posts do Instagram → Run workflow. `plan` agenda os próximos horários; `agenda`, `news` e `standings` publicam um post na hora. Com "Modo de teste" marcado nada é publicado e as imagens ficam no branch `instagram-preview`.
- **Rodar localmente:** `cd instagram && npm install && ARENA_API_BASE_URL=... node post.mjs --type news --dry-run`
