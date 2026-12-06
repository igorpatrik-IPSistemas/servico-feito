# Serviço Feito

**Encontre. Contrate. Avalie.** — plataforma que conecta clientes a profissionais de serviços nas suas cidades (web, Android, iOS e painel administrativo).

Situação: **Etapa 1** (API, banco, autenticação, permissões) e **site da Etapa 2** concluídos. O app Android/iOS vem a seguir.

- Arquitetura e plano: [`docs/ARQUITETURA.md`](docs/ARQUITETURA.md)
- Publicação (DirectAdmin + Render + Supabase): [`docs/PUBLICACAO.md`](docs/PUBLICACAO.md)

```
apps/api   API NestJS + Prisma (PostgreSQL)
apps/web   Site e painel (React + Vite) — gera arquivos estáticos para o DirectAdmin
```

## O que já funciona

- Cadastro de **cliente** e de **profissional** (CPF validado e criptografado, maior de 18 anos, categorias, endereço com cidade vinda do CEP).
- Login, renovação de sessão com rotação de token, logout (um dispositivo ou todos), esqueci a senha por e-mail, troca de senha, bloqueio após tentativas erradas.
- Área do profissional: perfil, disponibilidade para novos serviços, serviços com preço ou "sob consulta", área de atendimento (cidades/bairros), horários semanais, endereços, reenvio de cadastro reprovado.
- Área do cliente: perfil, CPF opcional (informado uma vez), endereços.
- Perfil público do profissional (só aprovados; sem dados pessoais).
- Painel (API): listar/filtrar profissionais e clientes, ver detalhes, editar, **aprovar, reprovar, suspender, desativar, reativar, excluir**, bloquear/desbloquear usuários, gerenciar categorias e cidades, gerenciar administradores (3 níveis), consultar auditoria.
- Notificações no app e e-mails para mudanças de status.
- Busca de profissionais por serviço, nome, categoria, cidade, CEP e bairro, com ordenação por avaliação, nº de avaliações e preço.
- Upload de foto de perfil, capa e portfólio (até 20 fotos), com verificação do tipo real do arquivo.
- **Site:** página inicial com busca, resultados com filtros, perfil público, cadastro de cliente e de profissional (4 etapas, endereço pelo CEP), login, recuperação de senha, área do profissional, área do cliente, aprovação de profissionais (`/admin`), Termos e Privacidade (modelos).
- Auditoria de todas as ações, com antes/depois.

## Rodando localmente

Pré-requisitos: **Node.js 20+** e **Docker** (para o PostgreSQL e a caixa de e-mails de teste).

```bash
# 1. Banco de dados e Mailpit
docker compose up -d

# 2. Dependências da API
cd apps/api
npm install

# 3. Variáveis de ambiente
cp .env.example .env
npm run keys            # gera as chaves; cole os valores no .env

# 4. Banco: cria as tabelas, aplica restrições e carrega dados iniciais
npx prisma migrate dev --name init
npm run db:constraints
npm run db:seed

# 5. Sobe a API
npm run start:dev       # http://localhost:3333/api/v1/health

# 6. Site (outro terminal)
cd ../web
npm install
npm run dev             # http://localhost:5173
```

### Usuários criados pelo seed

| Perfil | E-mail | Senha |
|---|---|---|
| Super admin | `admin@servicofeito.local` | `Admin@12345` (troque no `.env` antes de rodar em produção) |
| Profissionais aprovados | `carlos.eletricista@demo.servicofeito.local`, `ana.diarista@…`, `jose.encanador@…`, `mariana.professora@…` | `Teste1234` |
| Profissional pendente | `roberto.pintor@demo.servicofeito.local` | `Teste1234` |
| Profissional suspenso | `fabio.montador@demo.servicofeito.local` | `Teste1234` |
| Clientes | `luciana.cliente@demo.servicofeito.local`, `pedro.cliente@…` | `Teste1234` |

Para não criar dados de demonstração (produção): `SEED_DEMO_DATA=false`.

### Testando

- Roteiro pronto de requisições, incluindo testes de segurança: [`docs/api-etapa1.http`](docs/api-etapa1.http) (extensão REST Client do VS Code).
- E-mails enviados em desenvolvimento: http://localhost:8025
- Banco visual: `npx prisma studio`
- Testes das funções de CPF e criptografia: `npm run test:utils`

## Rotas da API (Etapa 1)

Prefixo: `/api/v1`. Autenticação: `Authorization: Bearer <accessToken>`.

| Método | Rota | Acesso |
|---|---|---|
| GET | `/health` | público |
| GET | `/categories` · `/locations/states` · `/locations/cities?uf=&q=` · `/locations/cep/:cep` | público |
| GET | `/professionals/:slug` | público (só aprovados) |
| GET | `/search/professionals?q=&category=&cityId=&uf=&cep=&neighborhood=&available=&sort=&page=` | público |
| POST | `/auth/register/customer` · `/auth/register/professional` · `/auth/login` · `/auth/refresh` · `/auth/logout` · `/auth/forgot-password` · `/auth/reset-password` | público |
| GET/POST | `/auth/me` · `/auth/logout-all` · `/auth/change-password` | logado |
| GET/PATCH | `/notifications` · `/notifications/:id/read` · `/notifications/read-all` | logado |
| GET/PATCH | `/professionals/me` · POST `/professionals/me/resubmit` | profissional |
| POST/DELETE | `/professionals/me/avatar` · `/cover` · `/portfolio[/:id]` (multipart, campo `file`) | profissional |
| POST/PATCH/DELETE | `/professionals/me/services[/:id]` | profissional |
| PUT | `/professionals/me/service-areas` · `/professionals/me/availability` | profissional |
| GET/POST/PATCH/DELETE | `/professionals/me/addresses[/:id]` | profissional |
| GET/PATCH/POST | `/customers/me` · `/customers/me/avatar` · `/customers/me/addresses[/:id]` | cliente |
| GET/PATCH/DELETE | `/admin/professionals[/:id]` · POST `/admin/professionals/:id/status` | admin |
| GET/PATCH | `/admin/customers[/:id]` | admin |
| POST | `/admin/users/:id/block` · `/admin/users/:id/unblock` | admin |
| GET/POST/PATCH | `/admin/categories[/:id]` · `/admin/cities[/:id]` | admin |
| GET/POST/PATCH | `/admin/administrators[/:id]` | super admin |
| GET | `/admin/audit-logs` | admin |

## Assistente de IA (chat do site)

Botão de chat em todas as páginas do site. O cliente descreve o que precisa e o assistente busca profissionais aprovados no banco, mostra serviços, preços, horários e avaliações, e leva ao perfil para contratar.

- Rota: `POST /api/v1/assistant/chat` com `{ "messages": [{ "role": "user", "content": "..." }] }` (pública, limite de 10 perguntas/minuto por IP).
- Código: `apps/api/src/assistant/assistant.module.ts` (API) e `apps/web/src/components/AssistantWidget.tsx` (site).
- Ferramentas que a IA pode usar (somente leitura, só dados públicos): `listar_categorias`, `buscar_cidades`, `buscar_profissionais`, `ver_profissional`.
- Provedor padrão: **Groq, plano grátis** (sem cartão). Crie a chave em console.groq.com/keys e coloque em `AI_API_KEY`. Modelo: `AI_MODEL` (padrão `openai/gpt-oss-120b`).
- Limites do plano grátis (confira os da sua conta em console.groq.com/settings/limits): por volta de 1.000 chamadas e 200 mil tokens por dia, 8 mil tokens por minuto. Cada pergunta usa de 1 a 4 chamadas. Ao passar do limite, o chat pede para tentar de novo em um minuto — nada é cobrado.
- Para trocar de provedor, basta mudar `AI_API_URL`, `AI_API_KEY` e `AI_MODEL` (qualquer API no padrão OpenAI "chat completions").
- A conversa não é gravada no banco; o histórico fica só no navegador.

## Publicação

Passo a passo completo em [`docs/PUBLICACAO.md`](docs/PUBLICACAO.md): site e e-mail no DirectAdmin, API no Render (`render.yaml` pronto), banco e fotos no Supabase.
