# Publicação do Serviço Feito

Estrutura escolhida (a hospedagem DirectAdmin não roda Node.js):

| Parte | Onde fica | Endereço |
|---|---|---|
| Site + painel admin (arquivos estáticos) | **Sua hospedagem DirectAdmin** | `https://seudominio.com.br` |
| E-mails do sistema (SMTP) | **Sua hospedagem DirectAdmin** | `nao-responda@seudominio.com.br` |
| API (Node.js) | **Render** | `https://api.seudominio.com.br` |
| Banco de dados PostgreSQL | **Supabase** | (privado) |
| Fotos (perfil, capa, portfólio) | **Supabase Storage** | (URL pública do Supabase) |
| Apps Android e iOS | Google Play e App Store | conectam na API |

> Troque `seudominio.com.br` pelo seu domínio em todos os passos.

Ordem recomendada: **1 → 2 → 3 → 4 → 5 → 6**. Na primeira vez leva de 1 a 2 horas.

---

## 1. Preparar o código no GitHub

O Render publica a partir de um repositório Git.

1. Crie uma conta em github.com e um repositório **privado** chamado `servico-feito`.
2. No seu computador, gere os arquivos de versão das dependências (o Render precisa deles):
   ```bash
   cd apps/api && npm install && cd ../web && npm install && cd ../..
   ```
3. Dentro da pasta do projeto:
   ```bash
   git init
   git add .
   git commit -m "Serviço Feito — etapas 1 e 2"
   git branch -M main
   git remote add origin https://github.com/SEU_USUARIO/servico-feito.git
   git push -u origin main
   ```
4. **Migração inicial do banco** (uma vez só, no seu computador, com o Docker rodando — veja o README):
   ```bash
   cd apps/api
   npx prisma migrate dev --name init
   git add prisma/migrations && git commit -m "Migração inicial" && git push
   ```
   Isso cria a pasta `prisma/migrations`, que o Render usa para montar o banco de produção.

## 2. Banco de dados e fotos — Supabase

1. Em supabase.com → **New project**.
   - Nome: `servico-feito` · Senha do banco: gere uma forte e **guarde**.
   - **Região: East US (North Virginia)** — a mesma do Render. Banco e API em regiões diferentes deixam o sistema lento.
2. **Project Settings → Database → Connection string**:
   - *Transaction pooler* (porta **6543**) → será o `DATABASE_URL`. Acrescente no final: `?pgbouncer=true&connection_limit=5`
   - *Session pooler* (porta **5432**) → será o `DIRECT_URL`.
   - Troque `[YOUR-PASSWORD]` pela senha do banco nos dois.
3. **Storage → New bucket**: nome `servico-feito`, marque **Public bucket**. Em *Additional configuration*, limite de 5 MB e tipos `image/jpeg, image/png, image/webp`.
4. **Project Settings → API**: copie a **Project URL** (`SUPABASE_URL`) e a chave **service_role** (`SUPABASE_SERVICE_ROLE_KEY`).
   ⚠️ A service_role dá acesso total ao projeto: só vai no Render, nunca no site ou no app.

## 3. E-mail — DirectAdmin

1. DirectAdmin → **E-mail Manager → E-mail Accounts → Create Account**: `nao-responda@seudominio.com.br`, senha forte.
2. Confira em **E-mail Manager → DKIM** (ou peça ao suporte da hospedagem) que **SPF e DKIM** estão ativos — sem isso os e-mails caem no spam.
3. Dados para o Render:
   ```
   SMTP_HOST=mail.seudominio.com.br
   SMTP_PORT=465
   SMTP_SECURE=true
   SMTP_USER=nao-responda@seudominio.com.br
   SMTP_PASS=(senha da conta)
   MAIL_FROM="Serviço Feito <nao-responda@seudominio.com.br>"
   ```
   Algumas hospedagens usam o nome do servidor em vez de `mail.seudominio.com.br` — veja em DirectAdmin → E-mail Accounts → "Mail settings".

## 4. API — Render

1. Gere as chaves no seu computador e guarde em local seguro (gerenciador de senhas):
   ```bash
   cd apps/api && npm run keys
   ```
   ⚠️ **Nunca perca a `DATA_ENCRYPTION_KEY`**: sem ela os CPFs gravados não podem mais ser lidos.
2. render.com → **New → Blueprint** → conecte o GitHub e escolha o repositório. O Render lê o arquivo `render.yaml` e pede os valores:

   | Variável | Valor |
   |---|---|
   | `DATABASE_URL` / `DIRECT_URL` | do passo 2 |
   | `DATA_ENCRYPTION_KEY` / `DATA_HASH_KEY` | do `npm run keys` |
   | `CORS_ORIGINS` | `https://seudominio.com.br,https://www.seudominio.com.br` |
   | `WEB_URL` | `https://seudominio.com.br` |
   | `PUBLIC_API_URL` | `https://api.seudominio.com.br` |
   | `SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY` | do passo 2 |
   | `SMTP_*`, `MAIL_FROM` | do passo 3 |
   | `SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD` | seu e-mail e uma senha forte de administrador |

   (`JWT_ACCESS_SECRET` é gerado pelo próprio Render.)
3. Aguarde o primeiro deploy (5–10 min). Teste: `https://servico-feito-api.onrender.com/api/v1/health` deve responder `{"status":"ok"…}`.
4. **Dados iniciais** (uma vez): no Render, abra o serviço → **Shell** e rode:
   ```bash
   npm run db:seed
   ```
   Cria estados, cidades, categorias e o seu usuário super administrador (sem dados de demonstração, pois `SEED_DEMO_DATA=false`).
5. **Domínio da API**: Render → Settings → **Custom Domains → Add** `api.seudominio.com.br`. O Render mostra um destino (algo como `servico-feito-api.onrender.com`).
6. No **DirectAdmin → DNS Management** do seu domínio, crie:
   ```
   Tipo: CNAME   Nome: api   Valor: servico-feito-api.onrender.com.
   ```
   Em alguns minutos o Render emite o certificado HTTPS automaticamente.

> Plano: o `render.yaml` usa o plano pago mais barato (*Starter*). O gratuito desliga a API após 15 minutos parado — o primeiro acesso depois disso demora cerca de 1 minuto — e não é indicado para clientes reais. Confira os preços atuais no site do Render.

## 5. Site — DirectAdmin

1. No seu computador:
   ```bash
   cd apps/web
   npm install
   echo "VITE_API_URL=https://api.seudominio.com.br/api/v1" > .env.production
   npm run build
   ```
   Isso gera a pasta `apps/web/dist`.
2. DirectAdmin → **File Manager** → `domains/seudominio.com.br/public_html`:
   - Apague o `index.html` padrão da hospedagem.
   - Envie **todo o conteúdo** de `dist` (não a pasta em si): `index.html`, `.htaccess`, `favicon.svg`, `robots.txt` e a pasta `assets`.
   - O `.htaccess` começa com ponto e pode ficar oculto: confirme que ele subiu. Ele faz as páginas (`/buscar`, `/profissional/…`) funcionarem ao recarregar e força HTTPS.
   - Se preferir FTP (FileZilla), os dados estão em DirectAdmin → FTP Management.
3. DirectAdmin → **SSL Certificates**: ative o Let's Encrypt para `seudominio.com.br` e `www.seudominio.com.br`.
4. Acesse `https://seudominio.com.br`, entre com o administrador e abra `/admin`.

**Para atualizar o site depois:** `npm run build` de novo e substitua os arquivos em `public_html` (a pasta `assets` antiga pode ser apagada).

## 6. Conferência final

- [ ] `https://api.seudominio.com.br/api/v1/health` responde ok
- [ ] O site abre com cadeado (HTTPS) e lista as categorias
- [ ] Cadastro de profissional com CEP preenchendo o endereço
- [ ] E-mail de boas-vindas chegou (veja também o spam)
- [ ] "Esqueci minha senha" envia o link e ele abre a página de nova senha
- [ ] Foto de perfil sobe e aparece
- [ ] Admin aprova o profissional e ele passa a aparecer na busca
- [ ] Recarregar a página em `/buscar` não dá erro 404 (confirma o `.htaccess`)

## Problemas comuns

| Sintoma | Causa provável |
|---|---|
| Site abre, mas nada carrega e o console mostra "CORS" | `CORS_ORIGINS` no Render sem o endereço exato do site (com `https://`, com e sem `www`) |
| Erro 404 ao recarregar `/buscar` | `.htaccess` não foi enviado para `public_html` |
| API não sobe: "Variáveis de ambiente obrigatórias ausentes" | Falta alguma variável no Render (veja a mensagem) |
| E-mails não chegam | Senha/servidor SMTP errados ou SPF/DKIM desativados. Veja os logs no Render |
| Fotos não sobem: "Não foi possível salvar a imagem" | Bucket não criado, não público, ou chave service_role errada |
| Lentidão em tudo | API e banco em regiões diferentes |
