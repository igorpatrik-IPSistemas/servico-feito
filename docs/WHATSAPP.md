# Avisos automáticos pelo WhatsApp

O Serviço Feito envia duas mensagens automáticas:

| Quando | Para quem | Mensagem |
|---|---|---|
| O cliente envia um pedido | **Profissional** | Nova solicitação: cliente, serviço, bairro/cidade, código e link para aceitar ou recusar |
| O profissional aceita o pedido | **Cliente** | Pedido aceito: nome do profissional, serviço, data (ou "a combinar") e link para acompanhar |

Regras:
- Só envia para quem **aceitou receber avisos** (opção no cadastro e no perfil, ligada por padrão).
- Usa o número de WhatsApp do cadastro; se não houver, usa o telefone.
- Se o envio falhar, a contratação continua normalmente. A falha fica registrada no log do Render e na auditoria (`WHATSAPP_FAILED`).
- Sem provedor configurado (`WHATSAPP_PROVIDER=none`), nada é enviado.

## Escolha do provedor

| | **Z-API** | **API oficial da Meta** | **Evolution API** |
|---|---|---|---|
| Como funciona | Conecta um número seu (WhatsApp normal ou Business) lendo um QR Code | Número verificado na plataforma da Meta | Igual à Z-API, mas você hospeda o sistema |
| Configuração | Rápida (minutos) | Demorada: conta Business verificada e modelos aprovados | Média/alta: precisa de um servidor |
| Custo | Mensalidade fixa | Cobrança por conversa | Só o servidor |
| Risco de bloqueio do número | Existe (não é oficial) | Nenhum | Existe (não é oficial) |
| Texto da mensagem | Livre (o do sistema) | Só modelos aprovados | Livre |

Recomendação: **Z-API para começar** (no ar no mesmo dia) e **API oficial** quando o volume crescer.
Use um número só para o sistema — nunca o seu número pessoal.

## Configurar no Render

Serviço `servico-feito-api` → **Environment** → **Add Environment Variable**. Depois, **Save Changes** (o Render publica de novo sozinho).

### Z-API
1. Crie a conta em z-api.io, crie uma **instância** e conecte o número lendo o QR Code.
2. Na instância, copie **ID da instância** e **Token**. Em *Segurança*, ative e copie o **Client-Token**.
3. Variáveis:
   ```
   WHATSAPP_PROVIDER=zapi
   ZAPI_INSTANCE_ID=...
   ZAPI_TOKEN=...
   ZAPI_CLIENT_TOKEN=...
   APP_TIMEZONE=America/Fortaleza
   ```

### API oficial da Meta (WhatsApp Cloud API)
1. Em developers.facebook.com, crie um app do tipo **Business** e adicione o produto **WhatsApp**.
2. Cadastre e verifique o número; copie o **Phone number ID** e gere um **token permanente** (usuário do sistema).
3. Em **Modelos de mensagem**, crie os dois modelos abaixo (categoria **Utilidade**, idioma **Português (BR)**) e aguarde a aprovação.
4. Variáveis:
   ```
   WHATSAPP_PROVIDER=meta
   WHATSAPP_META_TOKEN=...
   WHATSAPP_META_PHONE_NUMBER_ID=...
   APP_TIMEZONE=America/Fortaleza
   ```

**Modelo `novo_pedido_profissional`**
```
Olá, {{1}}! Você recebeu uma nova solicitação de serviço no Serviço Feito.
Cliente: {{2}}
Serviço: {{3}}
Local: {{4}}
Pedido: {{5}}
Aceite ou recuse pelo link: {{6}}
```

**Modelo `pedido_aceito_cliente`**
```
Olá, {{1}}! {{2}} aceitou o seu pedido {{3}} no Serviço Feito.
Data: {{4}}
Acompanhe pelo link: {{5}}
```
(Se usar outros nomes de modelo, informe em `WHATSAPP_META_TEMPLATE_NEW_REQUEST` e `WHATSAPP_META_TEMPLATE_ACCEPTED`.)

### Evolution API
```
WHATSAPP_PROVIDER=evolution
EVOLUTION_API_URL=https://seu-servidor-evolution
EVOLUTION_INSTANCE=nome-da-instancia
EVOLUTION_API_KEY=...
```

## Conferir se está funcionando
1. Faça um pedido de teste com um cliente cujo cadastro tenha seu celular.
2. No Render → **Logs**, procure `WhatsApp`: aparece `Avisos por WhatsApp ativos` ao iniciar, e `falha ao enviar` com o motivo em caso de erro.
