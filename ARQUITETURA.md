# Serviço Feito — Arquitetura e planejamento

> **Encontre. Contrate. Avalie.** Plataforma que conecta clientes a profissionais de serviços, organizada por cidades, com contratação direta, avaliações e administração centralizada.

## 1. Visão geral

```
            ┌────────────────────┐     ┌────────────────────┐     ┌───────────────────────┐
            │  Site (React+Vite) │     │  App (Expo / RN)   │     │ Painel admin (rota    │
            │  no DirectAdmin    │     │  Android e iOS     │     │ /admin do mesmo site)  │
            │                    │     │                    │     │                        │
            └─────────┬──────────┘     └─────────┬──────────┘     └───────────┬───────────┘
                      │   HTTPS + JSON (REST /api/v1) + WebSocket (chat, Etapa 3)   │
                      └───────────────────────────┬────────────────────────────────┘
                                                  ▼
                                   ┌──────────────────────────────┐
                                   │   API única (NestJS + TS)    │
                                   │  auth · perfis · busca ·     │
                                   │  contratações · avaliações · │
                                   │  chat · notificações · admin │
                                   └───┬──────────┬───────────┬───┘
                                       │          │           │
                         ┌─────────────▼─┐  ┌─────▼──────┐  ┌─▼─────────────────────────┐
                         │ PostgreSQL 16 │  │ Supabase   │  │ Serviços externos         │
                         │ no Supabase   │  │ Storage    │  │ ViaCEP · SMTP DirectAdmin │
                         └───────────────┘  │ (fotos)    │  │ · Expo Push · mapas       │
                                            └────────────┘  └───────────────────────────┘
```

**Hospedagem:** site e e-mails no DirectAdmin (que não roda Node.js), API no Render, banco e fotos no Supabase. Passo a passo em [`PUBLICACAO.md`](PUBLICACAO.md).

**Decisão central:** um único backend e um único banco atendem o site, o painel e os apps. Toda regra de negócio e toda validação ficam na API — nenhum cliente (web ou mobile) é confiável.

## 2. Stack

| Camada | Tecnologia | Por quê |
|---|---|---|
| API | Node.js 20+, NestJS 10, TypeScript | Módulos bem separados, injeção de dependência, guards para permissões |
| Banco | PostgreSQL 16 + Prisma 5 | Relacional (contratações, avaliações, auditoria exigem integridade), migrações versionadas |
| Site + painel | React 19 + Vite + TypeScript, CSS próprio, sem outras dependências | Gera arquivos estáticos que rodam no DirectAdmin (Apache) sem Node.js. Next.js perderia suas vantagens sem servidor Node |
| Apps | React Native + Expo (EAS Build) | Um código para Android e iOS, push via Expo |
| Código compartilhado | `packages/shared` | Tipos, enums, rótulos em português e validações reaproveitados por web e mobile |
| Autenticação | JWT de acesso (15 min) + refresh token opaco com rotação | Sessões revogáveis, detecção de roubo de token |
| Senhas | Argon2id | Algoritmo recomendado atualmente para senhas |
| Dados pessoais | CPF criptografado (AES-256-GCM) + HMAC para unicidade | LGPD: vazamento do banco não expõe CPFs |
| Imagens | Supabase Storage (produção) ou pasta local (desenvolvimento) | O arquivo passa pela API, que confere o tipo real pelos bytes e o tamanho |
| E-mail | SMTP: Mailpit em dev; conta de e-mail do DirectAdmin em produção | |

## 3. Estrutura de pastas (monorepo)

```
servico-feito/
├── apps/
│   ├── api/                  ← ETAPA 1 (entregue)
│   │   ├── prisma/
│   │   │   ├── schema.prisma        modelagem completa (todas as etapas)
│   │   │   ├── sql/constraints.sql  CHECKs e índices de busca
│   │   │   └── seed.ts              dados iniciais
│   │   ├── src/
│   │   │   ├── main.ts / app.module.ts
│   │   │   ├── config/              validação do .env
│   │   │   ├── prisma/              PrismaService
│   │   │   ├── common/              guards, decorators, DTOs, criptografia, utilidades BR
│   │   │   ├── auth/                cadastro, login, refresh, senha
│   │   │   ├── audit/               registro de auditoria
│   │   │   ├── mail/                e-mails transacionais
│   │   │   ├── notifications/       notificações no app (push na Etapa 3)
│   │   │   ├── locations/           estados, cidades, ViaCEP
│   │   │   ├── categories/          categorias (público + admin)
│   │   │   ├── addresses/           endereços do usuário
│   │   │   ├── professionals/       área do profissional + perfil público
│   │   │   ├── customers/           área do cliente
│   │   │   ├── admin/               painel: profissionais, clientes, bloqueios, admins, auditoria
│   │   │   ├── search/              busca com filtros (antecipada na Etapa 2)
│   │   │   ├── storage/             upload de imagens (local / Supabase)
│   │   │   ├── bookings/            (Etapa 3)
│   │   │   ├── reviews/             (Etapa 3)
│   │   │   ├── chat/                (Etapa 3)
│   │   │   └── reports/             (Etapa 4 — denúncias e relatórios)
│   │   └── test/
│   ├── web/                  ← ETAPA 2 (entregue): site + painel /admin
│   └── mobile/               ← Etapa 2 (Expo)
├── packages/shared/          ← Etapa 2
├── docs/
└── docker-compose.yml
```

## 4. Perfis e permissões

| Ação | Cliente | Profissional | Moderador | Admin | Super admin |
|---|:-:|:-:|:-:|:-:|:-:|
| Buscar e ver perfis públicos | ✔ | ✔ | ✔ | ✔ | ✔ |
| Editar os próprios dados | ✔ | ✔ (campos permitidos) | ✔ | ✔ | ✔ |
| Gerenciar serviços, áreas e horários | – | ✔ (se não suspenso/desativado) | – | – | – |
| Alterar o próprio status administrativo | – | ✘ (só reenviar cadastro reprovado) | – | – | – |
| Excluir a própria conta definitivamente | – | ✘ | – | – | – |
| Consultar profissionais, clientes, auditoria | – | – | ✔ (sem auditoria) | ✔ | ✔ |
| Aprovar, reprovar, suspender, desativar, reativar, excluir | – | – | – | ✔ | ✔ |
| Bloquear usuários | – | – | – | ✔ | ✔ (inclusive admins) |
| Gerenciar administradores | – | – | – | – | ✔ |

Como é garantido no código:

1. **Guard global de autenticação** — toda rota exige login, exceto as marcadas `@Public()`. O usuário é recarregado do banco a cada requisição: bloqueio e exclusão valem na hora.
2. **Guard global de permissões** — `@Roles()`, `@AdminLevels()` e `@ProfessionalStatuses()`.
3. **Lista branca de campos** — `ValidationPipe` com `forbidNonWhitelisted`: um profissional que envie `"status": "APPROVED"` recebe erro 400. O DTO do profissional simplesmente não tem esse campo.
4. **Máquina de estados** do status do profissional, com atualização condicional (`updateMany where status in [...]`) para evitar corrida entre dois admins.

### Ciclo de vida do profissional

```
 cadastro ──► PENDING_APPROVAL ──approve──► APPROVED ──suspend──► SUSPENDED
                  │      ▲                     ▲  │                   │
               reject    │ resubmit            │  └─deactivate──┐  reactivate
                  ▼      │ (profissional)      │                ▼     │
               REJECTED ─┘ ──approve───────────┘           DEACTIVATED ◄─ (qualquer status)
```
Somente `APPROVED` + conta ativa aparece nas buscas e no perfil público.

## 5. Modelagem do banco

Tabelas (todas em `prisma/schema.prisma`): `users`, `professionals`, `customers`, `administrators`, `addresses`, `states`, `cities`, `categories`, `professional_categories`, `professional_services`, `portfolios`, `service_areas`, `availability_slots`, `bookings`, `booking_status_history`, `reviews`, `conversations`, `messages`, `notifications`, `push_tokens`, `reports`, `refresh_tokens`, `password_reset_tokens`, `audit_logs`, `settings`.

Pontos importantes:
- **Um usuário, um papel.** `users` guarda login e dados comuns; `professionals`, `customers` e `administrators` guardam o específico de cada perfil.
- **Exclusão lógica** de usuários, serviços e endereços: contratações e avaliações antigas continuam íntegras.
- **Avaliação única por contratação** (`reviews.bookingId` único) e nota 1–5 por CHECK no banco.
- **Média de estrelas desnormalizada** em `professionals.ratingAvg/ratingCount` (atualizada na Etapa 3 a cada avaliação), para a busca ordenar sem recalcular.
- **Histórico de status** de cada contratação em `booking_status_history`.
- **Cidades por código IBGE**: o CEP consultado no ViaCEP cria a cidade se ela ainda não existir (configurável para exigir ativação pelo admin).
- **Índices trigram** (pg_trgm) para busca por nome, profissão e bairro tolerante a erros de digitação.

## 6. Segurança e LGPD (o que já está na Etapa 1)

- Senhas com Argon2id; política mínima de 8 caracteres com letras e números (admins: 12 com símbolo).
- Bloqueio temporário após 5 tentativas erradas + limite de requisições por IP (rotas de login mais rígidas).
- Resposta de login idêntica para e-mail inexistente e senha errada (não revela quem tem conta).
- Refresh token guardado só como hash; rotação a cada uso; reutilização de token antigo derruba a sessão inteira.
- Troca e redefinição de senha encerram todas as sessões.
- CPF criptografado; cliente vê o próprio CPF mascarado; admin vê completo e **a visualização é auditada**.
- Perfil público sem CPF, e-mail, telefone ou endereço — só cidade/UF e bairros atendidos.
- Prisma usa consultas parametrizadas (proteção contra SQL Injection); Helmet; CORS restrito às origens configuradas.
- Auditoria de todas as ações administrativas e das alterações feitas pelos usuários, com antes/depois, IP e navegador. Campos sensíveis nunca entram no log.
- Aceite de Termos e Política de Privacidade registrado com data.

## 7. Plano de etapas

| Etapa | Escopo | Situação |
|---|---|---|
| **1. Estrutura e banco** | Arquitetura, modelagem completa, autenticação, permissões dos 3 perfis, área do profissional e do cliente (API), aprovação/suspensão pelo admin, categorias, cidades, ViaCEP, auditoria, notificações no app, seed | **Entregue** |
| **2. Telas e cadastros** | Site: home com busca, resultados com filtros, perfil público, cadastro de cliente e de profissional (4 etapas, CEP automático), login, recuperação de senha, área do profissional (perfil, serviços, fotos, áreas, horários, endereços, senha), área do cliente, aprovação de profissionais no painel. API: upload de imagens e busca. | **Site entregue** · app Expo a seguir |
| **3. Busca e contratação** | (busca já entregue) Fluxo de contratação com os 8 status; avaliações com média automática; chat em tempo real (WebSocket) vinculado à contratação; notificações push | |
| **4. Administração** | Painel completo: dashboard com indicadores e gráficos, telas de consulta com filtros e paginação, moderação de avaliações, denúncias, relatórios por cidade/estado/categoria, configurações | |
| **5. Testes e publicação** | Testes automatizados (unitários e e2e), revisão de segurança, CI, hospedagem da API/banco/site, build e publicação nas lojas (EAS), documentação final | |

## 8. Serviços externos necessários

| Serviço | Para quê | Quando |
|---|---|---|
| ViaCEP | Endereço automático pelo CEP (gratuito, sem chave) | Etapa 1 |
| SMTP | E-mails de boas-vindas, senha, status | Etapa 1 (Mailpit em dev) |
| Supabase (banco + Storage) | Banco de produção e fotos | Publicação |
| Render | Hospedagem da API | Publicação |
| Expo Push (FCM + APNs) | Notificações no celular | Etapa 3 |
| Conta Google Play (US$ 25, única) e Apple Developer (US$ 99/ano) | Publicação dos apps | Etapa 5 |
| Mapas/geocodificação (opcional) | "Profissionais próximos" por distância | Etapa 3 (opcional) |
