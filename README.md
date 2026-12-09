# RateMyPlate

Plataforma web privada para registar visitas, avaliar restaurantes e descobrir sítios para experimentar entre amigos. A fase 1 disponibiliza a base em Node.js com Express 5, MongoDB com Mongoose e um frontend inicial em HTML, CSS e JavaScript.

## Desenvolvimento local

É necessário ter Node.js 22.9.0 ou posterior, npm e um servidor MongoDB acessível. Na raiz do projeto, em PowerShell:

```powershell
npm.cmd ci
Copy-Item .env.example .env
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Copia o valor gerado para `JWT_SECRET` no `.env` e confirma `MONGODB_URI`. O valor de exemplo liga a um MongoDB local e usa a base `ratemyplate`. Para criar o primeiro administrador, preenche as quatro variáveis `SEED_ADMIN_*` no `.env` e usa uma palavra-passe com pelo menos 12 caracteres. O `.env` é ignorado pelo Git.

```powershell
npm.cmd run seed
npm.cmd run dev
```

O seed cria cinco categorias e, quando são fornecidas as credenciais, cria o primeiro administrador com as preferências iniciais Portuguesa e Italiana. Pode ser repetido e preserva as categorias e o administrador já existentes. Depois de criar a conta, podes retirar as variáveis `SEED_ADMIN_*` do `.env`.

Abre [a página inicial](http://127.0.0.1:3000). A rota [GET /api/v1/health](http://127.0.0.1:3000/api/v1/health) devolve `200` quando a aplicação está ligada ao MongoDB e `503` se perder essa ligação. Para arrancar sem recarregamento automático, usa `npm.cmd start`.

## Organização

| Caminho | Responsabilidade |
| --- | --- |
| `src/server.js` e `src/app.js` | Arranque do servidor e configuração do Express |
| `src/database.js` e `src/models/` | Ligação ao MongoDB, seis modelos e índices |
| `src/http/` | Router da API, middleware de acesso e tratamento de erros |
| `src/auth/` | Hash de palavras-passe com scrypt e assinatura e verificação de JWT |
| `public/` | Página inicial e ficheiros estáticos |
| `scripts/seed.js` | Categorias iniciais e primeiro administrador |
| `test/` | Testes com o executor nativo do Node.js |

## Contrato da API

A base da API é `/api/v1`. Nesta fase, a rota de estado já está disponível. A tabela documenta os módulos e as rotas da fase 2.

| Módulo | Rotas relativas a `/api/v1` |
| --- | --- |
| Autenticação | `POST /auth/register`, `POST /auth/login`, `POST /auth/logout`, `GET /auth/me` |
| Utilizadores | `GET /users`, `GET/PUT/DELETE /users/:id`, `PATCH /users/:id/password`, `GET /users/:id/{reviews,restaurants,visits}` |
| Restaurantes | `GET/POST /restaurants`, `GET/PUT/DELETE /restaurants/:id`, `GET /restaurants/:id/reviews` |
| Avaliações | `GET/POST /reviews`, `GET/PUT/DELETE /reviews/:id` |
| Categorias | `GET/POST /categories`, `GET/PUT/DELETE /categories/:id` |
| Favoritos | `GET/POST /favorites`, `DELETE /favorites/:id`, `GET /users/:id/favorites` |
| Wishlist | `GET/POST /wishlist`, `PUT/DELETE /wishlist/:id`, `GET /users/:id/wishlist` |
| Estatísticas | `GET /statistics/{overview,top-restaurants,most-visited,categories,spending,visits}`, `GET /statistics/users/:id`, `GET /statistics/restaurants/:id` |
| Mapa | `GET /map/restaurants`, `GET /map/nearby` |
| Dashboard | `GET /dashboard`, `GET /dashboard/activity` |
| Imagens | `POST /restaurants/:id/images`, `DELETE /restaurants/:id/images/:imageId`, `POST /reviews/:id/images`, `DELETE /reviews/:id/images/:imageId`, `POST/DELETE /users/:id/avatar` |
| Administração | `GET /admin/users`, `PATCH /admin/users/:id/status`, `PATCH /admin/users/:id/role` |

- `POST /auth/register`, `POST /auth/login` e `GET /categories` são públicos. Para proteger uma rota, aplica `createRequireAuth(config.jwtSecret)` antes do handler. O middleware lê `Authorization: Bearer <token>` e carrega o papel e o estado atual da conta. Usa `requireAdmin` a seguir quando a operação exigir administrador. O handler recebe a identidade em `req.auth.userId`.
- Envia JSON nos pedidos com dados e `multipart/form-data` para imagens. Os handlers devem validar os tipos recebidos e copiar explicitamente os campos permitidos. Usa a identidade autenticada como autor de avaliações, listas e restaurantes e atribui sempre o papel `user` no registo público. Devolve ObjectIds como texto, datas ISO 8601 em UTC e valores `Decimal128` de dinheiro como texto decimal. Usa projeções explícitas para respostas construídas por agregação, incluindo as que consultam `users`.
- Nos modelos, usa `Model.create()` ou carrega o documento e chama `save()` para aplicar normalização e validação de referências. Cada review representa uma visita. As listas têm unicidade própria por utilizador e restaurante. A fase 2 aplica as regras de eliminação referencial e de proteção do último administrador nos respetivos serviços.
- Responde com `200` em consultas e atualizações, `201` na criação e `204` em operações sem corpo. O formato de erro é `{ "error": { "code": "VALIDATION_ERROR", "message": "…", "fields": [] } }`, com `fields` nas validações. Usa `400` para pedidos malformados, `401` para falta de autenticação, `403` para falta de permissão, `404` para recursos inexistentes, `409` para conflitos e `422` para validação de campos.
- A listagem de restaurantes aceita `search`, `city`, `category`, `priceRange`, `minRating`, `sortBy`, `order`, `page` e `limit`. O mapa aceita `lat`, `lng`, `radiusKm` e `limit`. Em `/map/nearby`, usa `$geoNear` primeiro, exclui restaurantes sem avaliações e ordena por nota média, total de avaliações, distância e `_id`.

## Testes e convenções

```powershell
npm.cmd test
```

Os testes de integração com MongoDB são ativados por `TEST_MONGODB_URI`. Usam uma base temporária com nome gerado e eliminam-na no fim. A ligação precisa de permissões de criação e eliminação dessa base. Em PowerShell, com uma instância MongoDB local:

```powershell
$env:TEST_MONGODB_URI = 'mongodb://127.0.0.1:27017'
npm.cmd test
```

Usa módulos ES (`import` e `export`), indentação de dois espaços e `camelCase` nos campos e nas funções. Para integrar uma funcionalidade, cria a branch `feature/*` a partir de `develop` atualizado e abre o pull request para `develop`. A equipa revê e testa as alterações antes de as juntar à `main`.

## Autores

Paulo, Francisco e Diogo. Projeto académico.
