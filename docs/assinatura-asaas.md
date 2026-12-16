# Assinatura dos profissionais (Asaas)

O profissional paga uma mensalidade (ou um plano trimestral ou anual) pelo Asaas para manter o perfil ativo. A cobrança pode ser feita por Pix, boleto ou cartão. No cartão, as renovações são cobradas automaticamente.

## Como funciona

| Situação | O que acontece |
|---|---|
| Assinou e ainda não pagou | Assinatura "Aguardando pagamento" |
| Pagou (`PAYMENT_RECEIVED` ou `PAYMENT_CONFIRMED`) | "Ativa". O perfil vale até o vencimento + o ciclo + a tolerância (`SUBSCRIPTION_GRACE_DAYS`) |
| A cobrança venceu (`PAYMENT_OVERDUE`) | "Em atraso". O perfil continua no ar até acabar o período pago e a tolerância |
| Passou do prazo sem pagar | Com `SUBSCRIPTION_REQUIRED=true`, o perfil sai das buscas, o perfil público fica oculto, clientes não conseguem enviar pedidos e o profissional não consegue aceitar pedidos |
| Estorno ou contestação | "Suspensa" e o perfil sai do ar na hora |
| O profissional cancelou a renovação | "Cancelada". O perfil vale até o fim do período já pago |
| Usou o **teste grátis** | "Teste grátis". O perfil fica ativo por 30 dias, sem cobrança. Cada profissional só pode usar uma vez, e só antes da primeira assinatura paga. Se assinar um plano durante o teste, a 1ª cobrança vence no fim do teste |
| O admin clicou em "Liberar acesso" | O perfil fica ativo até a data escolhida, sem cobrança. A ação fica registrada na auditoria |

O que decide se o perfil está no ar é o campo `professionals.subscriptionActiveUntil`. O status é só informativo.

## Onde está no código

- `apps/api/src/subscriptions/`: cliente do Asaas, regras de período, rotas e webhook
- `apps/api/prisma/schema.prisma`: `SubscriptionPlan`, `Subscription`, `SubscriptionPayment` e `AsaasWebhookEvent`
- `apps/api/prisma/sql/constraints.sql`: cria os 3 planos iniciais (R$ 29,90, R$ 79,90 e R$ 299,00) se a tabela estiver vazia
- `apps/web/src/pages/SubscriptionTab.tsx`: aba "Assinatura" na área do profissional
- `apps/web/src/pages/AdminProfessionals.tsx`: coluna "Assinatura" e botão "Liberar acesso"

### Rotas (prefixo `/api/v1`)

| Método | Rota | Quem usa |
|---|---|---|
| GET | `/subscriptions/plans` | qualquer pessoa |
| GET | `/subscriptions/me` | profissional |
| POST | `/subscriptions/me` `{ planId, cpfCnpj? }` | profissional aprovado; devolve `invoiceUrl` |
| POST | `/subscriptions/me/cancel` | profissional |
| POST | `/subscriptions/me/sandbox-pay` | profissional, só no sandbox |
| POST | `/webhooks/asaas` | Asaas (header `asaas-access-token`) |
| POST | `/admin/professionals/:id/subscription/grant` `{ until, reason }` | admin |

## Passo a passo para ativar

1. **Asaas (sandbox):** crie a conta em sandbox.asaas.com e gere a chave em Integrações > Chave de API.
2. **Render > servico-feito-api > Environment:** preencha
   - `ASAAS_API_KEY`: a chave do passo 1
   - `ASAAS_WEBHOOK_TOKEN`: uma senha longa que você inventa
   - deixe `ASAAS_API_URL=https://api-sandbox.asaas.com/v3` e `SUBSCRIPTION_REQUIRED=false`
3. **Webhook no Asaas:** em Integrações > Webhooks > Adicionar, configure
   - URL: `https://SUA-API/api/v1/webhooks/asaas`
   - Token de autenticação: o mesmo valor de `ASAAS_WEBHOOK_TOKEN`
   - Versão v3 e envio sequencial
   - Eventos: todos os de **Cobranças** e de **Assinaturas**
4. **Teste:** entre como profissional aprovado, vá em Assinatura > Assinar e depois clique em "Simular pagamento (teste)". Em alguns segundos o status deve mudar para "Ativa".
5. **Produção:** troque `ASAAS_API_URL` para `https://api.asaas.com/v3` e use a chave da conta real. Cadastre o webhook também na conta de produção.
6. **Profissionais atuais:** antes de ligar a cobrança, use "Liberar acesso" no painel admin para dar um prazo a quem já está cadastrado.
7. **Ligar a cobrança:** mude `SUBSCRIPTION_REQUIRED` para `true`. A partir daí, quem não estiver em dia sai das buscas.

O plano **Teste grátis** (`priceCents = 0`, `trialDays = 30`) é criado automaticamente. Para mudar a duração, altere `trialDays`. Para desligar o teste, marque `isActive = false`.

Os valores dos planos podem ser alterados direto na tabela `subscription_plans` (no Supabase, Table Editor). `priceCents` é o preço em centavos. Para tirar um plano da tela, marque `isActive = false`.
