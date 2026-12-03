import { Global, Injectable, Logger, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AuditService } from '../audit/audit.service';
import { onlyDigits } from '../common/utils/br.util';
import { PrismaService } from '../prisma/prisma.service';

/**
 * Avisos automáticos pelo WhatsApp.
 *
 * Provedores suportados (variável WHATSAPP_PROVIDER):
 * - none      → não envia nada (só registra no log). Padrão.
 * - meta      → WhatsApp Cloud API oficial da Meta. Exige modelos (templates) aprovados.
 * - zapi      → Z-API (serviço brasileiro, envio de texto livre por um número conectado).
 * - evolution → Evolution API (código aberto, hospedada por você).
 *
 * Falhas de envio nunca interrompem a contratação: são só registradas no log e na auditoria.
 */

type Provider = 'none' | 'meta' | 'zapi' | 'evolution';

interface Message {
  /** Telefone com DDD, só dígitos (10 ou 11) */
  phone: string;
  /** Texto completo (usado por Z-API e Evolution) */
  text: string;
  /** Modelo e parâmetros (usado pela API oficial da Meta) */
  template: { name: string; params: string[] };
}

@Injectable()
export class WhatsAppService {
  private readonly logger = new Logger(WhatsAppService.name);
  private readonly provider: Provider;
  private readonly webUrl: string;
  private readonly timezone: string;

  constructor(
    private readonly config: ConfigService,
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {
    const p = (config.get<string>('WHATSAPP_PROVIDER') ?? 'none').toLowerCase();
    this.provider = (['meta', 'zapi', 'evolution'].includes(p) ? p : 'none') as Provider;
    this.webUrl = (config.get<string>('WEB_URL') ?? 'http://localhost:5173').replace(/\/$/, '');
    this.timezone = config.get<string>('APP_TIMEZONE') ?? 'America/Sao_Paulo';
    if (this.provider !== 'none') this.logger.log(`Avisos por WhatsApp ativos (provedor: ${this.provider}).`);
  }

  // ---------------------------------------------------------------------------
  // Eventos da contratação
  // ---------------------------------------------------------------------------

  /** Cliente enviou um pedido → avisa o profissional. */
  async bookingRequested(bookingId: string): Promise<void> {
    const b = await this.loadBooking(bookingId);
    if (!b) return;
    const pro = b.professional.user;
    const phone = pro.whatsapp || pro.phone;
    if (!pro.whatsappOptIn || !phone) return;

    const service = b.service?.title ?? 'Pedido de orçamento';
    const where = `${b.address.neighborhood}, ${b.address.city.name} - ${b.address.city.state.uf}`;
    const link = `${this.webUrl}/contratacoes/${b.id}`;
    const first = firstName(pro.name);
    const customer = firstName(b.customer.user.name);

    await this.send(
      {
        phone,
        text:
          `Olá, ${first}! 👋\n\n` +
          `Você recebeu uma *nova solicitação de serviço* no Serviço Feito.\n\n` +
          `*Cliente:* ${customer}\n*Serviço:* ${service}\n*Local:* ${where}\n*Pedido:* ${b.code}\n\n` +
          `Aceite ou recuse pelo link:\n${link}`,
        template: { name: this.template('NEW_REQUEST', 'novo_pedido_profissional'), params: [first, customer, service, where, b.code, link] },
      },
      { bookingId, event: 'BOOKING_REQUESTED', userId: pro.id },
    );
  }

  /** Profissional aceitou → avisa o cliente. */
  async bookingAccepted(bookingId: string): Promise<void> {
    const b = await this.loadBooking(bookingId);
    if (!b) return;
    const customer = b.customer.user;
    const phone = customer.whatsapp || customer.phone;
    if (!customer.whatsappOptIn || !phone) return;

    const when = b.scheduledFor ? this.formatDate(b.scheduledFor) : 'a combinar com o profissional';
    const link = `${this.webUrl}/contratacoes/${b.id}`;
    const first = firstName(customer.name);
    const pro = b.professional.user.name;

    await this.send(
      {
        phone,
        text:
          `Olá, ${first}! ✅\n\n` +
          `*${pro}* aceitou o seu pedido *${b.code}* no Serviço Feito.\n\n` +
          `*Serviço:* ${b.service?.title ?? 'Pedido de orçamento'}\n*Data:* ${when}\n\n` +
          `Acompanhe pelo link:\n${link}`,
        template: { name: this.template('ACCEPTED', 'pedido_aceito_cliente'), params: [first, pro, b.code, when, link] },
      },
      { bookingId, event: 'BOOKING_ACCEPTED', userId: customer.id },
    );
  }

  // ---------------------------------------------------------------------------
  // Envio
  // ---------------------------------------------------------------------------

  private async send(msg: Message, ctx: { bookingId: string; event: string; userId: string }) {
    const to = toE164(msg.phone);
    if (!to) {
      this.logger.warn(`WhatsApp: telefone inválido para ${ctx.event} (${ctx.bookingId}).`);
      return;
    }
    if (this.provider === 'none') {
      this.logger.log(`[WhatsApp desativado] ${ctx.event} → ${mask(to)}\n${msg.text}`);
      return;
    }
    try {
      if (this.provider === 'meta') await this.sendMeta(to, msg);
      else if (this.provider === 'zapi') await this.sendZapi(to, msg);
      else await this.sendEvolution(to, msg);
      await this.audit.log({ action: 'WHATSAPP_SENT', entityType: 'Booking', entityId: ctx.bookingId, after: { event: ctx.event, to: mask(to), provider: this.provider } });
    } catch (error) {
      const reason = (error as Error).message.slice(0, 300);
      this.logger.error(`WhatsApp: falha ao enviar ${ctx.event} (${ctx.bookingId}): ${reason}`);
      await this.audit
        .log({ action: 'WHATSAPP_FAILED', entityType: 'Booking', entityId: ctx.bookingId, after: { event: ctx.event, to: mask(to), provider: this.provider, reason } })
        .catch(() => undefined);
    }
  }

  /** WhatsApp Cloud API (Meta): mensagens iniciadas pela empresa precisam de modelo aprovado. */
  private async sendMeta(to: string, msg: Message) {
    const token = this.required('WHATSAPP_META_TOKEN');
    const phoneId = this.required('WHATSAPP_META_PHONE_NUMBER_ID');
    const version = this.config.get<string>('WHATSAPP_META_API_VERSION') ?? 'v21.0';
    await this.post(`https://graph.facebook.com/${version}/${phoneId}/messages`, { Authorization: `Bearer ${token}` }, {
      messaging_product: 'whatsapp',
      to,
      type: 'template',
      template: {
        name: msg.template.name,
        language: { code: this.config.get<string>('WHATSAPP_META_LANGUAGE') ?? 'pt_BR' },
        components: [{ type: 'body', parameters: msg.template.params.map((text) => ({ type: 'text', text })) }],
      },
    });
  }

  /** Z-API: envio de texto pela instância conectada ao seu número. */
  private async sendZapi(to: string, msg: Message) {
    const instance = this.required('ZAPI_INSTANCE_ID');
    const token = this.required('ZAPI_TOKEN');
    const clientToken = this.config.get<string>('ZAPI_CLIENT_TOKEN')?.trim();
    await this.post(
      `https://api.z-api.io/instances/${instance}/token/${token}/send-text`,
      clientToken ? { 'Client-Token': clientToken } : {},
      { phone: to, message: msg.text },
    );
  }

  /** Evolution API v2: envio de texto pela instância. */
  private async sendEvolution(to: string, msg: Message) {
    const base = this.required('EVOLUTION_API_URL').replace(/\/$/, '');
    const instance = this.required('EVOLUTION_INSTANCE');
    const key = this.required('EVOLUTION_API_KEY');
    await this.post(`${base}/message/sendText/${encodeURIComponent(instance)}`, { apikey: key }, { number: to, text: msg.text });
  }

  private async post(url: string, headers: Record<string, string>, body: unknown) {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}: ${(await res.text()).slice(0, 250)}`);
  }

  // ---------------------------------------------------------------------------
  // Auxiliares
  // ---------------------------------------------------------------------------

  private loadBooking(id: string) {
    return this.prisma.booking.findUnique({
      where: { id },
      select: {
        id: true,
        code: true,
        scheduledFor: true,
        service: { select: { title: true } },
        address: { select: { neighborhood: true, city: { select: { name: true, state: { select: { uf: true } } } } } },
        customer: { select: { user: { select: { id: true, name: true, phone: true, whatsapp: true, whatsappOptIn: true } } } },
        professional: { select: { user: { select: { id: true, name: true, phone: true, whatsapp: true, whatsappOptIn: true } } } },
      },
    });
  }

  private template(key: string, fallback: string) {
    return this.config.get<string>(`WHATSAPP_META_TEMPLATE_${key}`) ?? fallback;
  }

  private required(key: string): string {
    // trim: espaços colados por engano no Render quebram a URL do provedor
    const v = this.config.get<string>(key)?.trim();
    if (!v) throw new Error(`Variável ${key} não configurada.`);
    return v;
  }

  private formatDate(d: Date) {
    return d.toLocaleString('pt-BR', { timeZone: this.timezone, weekday: 'long', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  }
}

/** "(85) 99999-1234" → "5585999991234" (formato internacional, sem +) */
export function toE164(phone: string): string | null {
  let d = onlyDigits(phone);
  if (d.startsWith('55') && (d.length === 12 || d.length === 13)) return d;
  if (d.startsWith('0')) d = d.slice(1);
  return d.length === 10 || d.length === 11 ? `55${d}` : null;
}

function firstName(name: string) {
  return name.trim().split(/\s+/)[0] ?? name;
}

/** Esconde o meio do número no log: 5585*****1234 */
function mask(e164: string) {
  return e164.length > 8 ? `${e164.slice(0, 4)}*****${e164.slice(-4)}` : '***';
}

@Global()
@Module({
  providers: [WhatsAppService],
  exports: [WhatsAppService],
})
export class WhatsAppModule {}
