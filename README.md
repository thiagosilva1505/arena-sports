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

## Observações

- No plano gratuito do Render o servidor hiberna após alguns minutos sem visitas, então a primeira consulta pode levar cerca de 20 segundos.
- Notícias, placares e classificações ficam salvos no navegador para a página abrir mais rápido nas visitas seguintes.
- Cada IP pode fazer até 120 consultas por minuto à API, para proteger a cota gratuita das fontes de dados.
