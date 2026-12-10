# Arena Sports

Portal esportivo com notícias, placares ao vivo, classificações e estatísticas de partidas.

- **Site:** https://thiagosilva1505.github.io/arena-sports/ (GitHub Pages, pasta `public/`)
- **API própria:** `server.js` (Node + Express), hospedada no Render, que consulta a Highlightly e a API-Football e lê notícias por RSS.

## Estrutura

| Caminho | Função |
| --- | --- |
| `public/` | Site estático (HTML, CSS e JavaScript) |
| `public/api-config.js` | Endereço da API; é substituído no deploy pela variável `ARENA_API_BASE_URL` |
| `server.js` | Endpoints `/api/*`, cache em memória e limite de requisições por IP |
| `render.yaml` | Configuração do serviço no Render |
| `.github/workflows/pages.yml` | Publicação automática no GitHub Pages a cada push no `main` |

## Rodar localmente

1. Copie `.env.example` para `.env` e preencha `API_FOOTBALL_KEY` e `HIGHLIGHTLY_API_KEY`.
2. `npm install`
3. `npm run dev` e abra http://localhost:3000

## Variáveis de ambiente

- `API_FOOTBALL_KEY` e `HIGHLIGHTLY_API_KEY`: chaves das APIs de dados esportivos.
- `ALLOWED_ORIGINS`: origens autorizadas a chamar a API (CORS), separadas por vírgula.
- `PORT`: porta do servidor (padrão 3000).
- `HIGHLIGHTLY_DAILY_LIMIT` e `API_FOOTBALL_DAILY_LIMIT` (opcionais): cota diária de cada API (padrão 100, o plano gratuito). Ajuste se mudar de plano.
- `QUOTA_RESERVE` (opcional, padrão 10): consultas guardadas para dados que ainda não estão em cache.
- `QUOTA_BURST` (opcional, padrão 3): quantas vezes mais rápido que o ritmo uniforme a cota pode ser gasta.

## Observações

- No plano gratuito do Render o servidor hiberna após alguns minutos sem visitas, então a primeira consulta pode levar cerca de 20 segundos.
- Notícias, placares e classificações ficam salvos no navegador para a página abrir mais rápido nas visitas seguintes.
- Cada IP pode fazer até 120 consultas por minuto à API, para proteger a cota gratuita das fontes de dados.

## Cota diária das APIs

Highlightly e API-Football permitem 100 consultas por dia no plano gratuito, zeradas à meia-noite UTC (21h em Brasília). O servidor economiza assim:

- **Cache por tipo de dado:** placares de hoje 1 min com jogo ao vivo, 3 min com jogo prestes a começar e 20 min no resto do tempo; dias passados 6 h; dias futuros 30 min; classificações 1 h; detalhes da partida 2 min ao vivo, 12 h depois do fim; jogos das copas 2 min ao vivo e 30 min no resto; lista de campeonatos 24 h.
- **Ritmo pela cota restante:** o servidor lê a cota restante nos cabeçalhos das respostas e não atualiza um dado mais rápido do que a cota permite até a virada do dia.
- **Último dado salvo:** se a cota acabar ou a API falhar, o site mostra o último dado salvo com a hora em que foi obtido.
- **Acompanhamento:** `GET /api/quota` mostra quantas consultas o servidor fez e quantas restam hoje.

O cache fica na memória: quando o Render hiberna ou reinicia, ele começa vazio.
