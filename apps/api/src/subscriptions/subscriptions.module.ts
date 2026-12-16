import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  Headers,
  HttpCode,
  Injectable,
  Logger,
  Module,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SkipThrottle } from '@nestjs/throttler';
import {
  NotificationType,
  Prisma,
  ProfessionalStatus,
  SubscriptionStatus,
  UserRole,
} from '@prisma/client';
import { Type } from 'class-transformer';
import { IsInt, IsISO8601, IsNotEmpty, IsOptional, IsString, Matches, MaxLength, Min } from 'class-validator';
import { timingSafeEqual } from 'node:crypto';
import { AuditService } from '../audit/audit.service';
import { CurrentUser, ProfessionalStatuses, Public, ReqMeta, Roles } from '../common/decorators';
import { CryptoService } from '../common/crypto/crypto.service';
import { AuthUser, RequestMeta } from '../common/types/auth-user';
import { DigitsOnly, Trim } from '../common/validators/br.validators';
import { MailService } from '../mail/mail.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService, Tx } from '../prisma/prisma.service';
import { AsaasClient, AsaasError, AsaasPayment } from './asaas.client';
import {
  computeActiveUntil,
  CYCLE_LABEL,
  graceDays,
  firstDueDate,
  isActive,
  nextCycleDueDate,
  subscriptionRequired,
  toCents,
  toDbDate,
  trialActiveUntil,
} from './subscription.util';

// -----------------------------------------------------------------------------
// DTOs
// -----------------------------------------------------------------------------

export class SubscribeDto {
  @Type(() => Number) @IsInt() @Min(1) planId!: number;

  /** Só é usado se o profissional não tiver CPF salvo no cadastro (CPF ou CNPJ, só números). */
  @IsOptional()
  @DigitsOnly()
  @Matches(/^(\d{11}|\d{14})$/, { message: 'Informe um CPF (11 dígitos) ou CNPJ (14 dígitos).' })
  cpfCnpj?: string;
}

export class GrantSubscriptionDto {
  /** Data (AAAA-MM-DD ou ISO) até quando o perfil fica liberado sem pagar */
  @IsISO8601() until!: string;
  @Trim() @IsString() @IsNotEmpty() @MaxLength(300) reason!: string;
}

// -----------------------------------------------------------------------------
// Serviço
// -----------------------------------------------------------------------------

const OPEN_PAYMENT = ['PENDING', 'OVERDUE'];
const PAID_EVENTS = ['PAYMENT_RECEIVED', 'PAYMENT_CONFIRMED'];
const REVERSAL_EVENTS = ['PAYMENT_REFUNDED', 'PAYMENT_CHARGEBACK_REQUESTED', 'PAYMENT_CHARGEBACK_DISPUTE'];
const LIVE = { not: SubscriptionStatus.CANCELLED };
const graceMs = () => graceDays() * 86_400_000;

interface AsaasWebhookBody {
  id?: string;
  event?: string;
  dateCreated?: string;
  payment?: AsaasPayment;
  subscription?: { id: string; status?: string };
}

@Injectable()
export class SubscriptionsService {
  private readonly logger = new Logger('Assinaturas');

  constructor(
    private readonly prisma: PrismaService,
    private readonly asaas: AsaasClient,
    private readonly crypto: CryptoService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly mail: MailService,
  ) {}

  plans() {
    return this.prisma.subscriptionPlan.findMany({
      where: { isActive: true },
      orderBy: [{ sortOrder: 'asc' }, { priceCents: 'asc' }],
      select: { id: true, name: true, description: true, priceCents: true, cycle: true, trialDays: true },
    });
  }

  /** Situação da assinatura do profissional logado. */
  async mine(user: AuthUser) {
    const pro = await this.prisma.professional.findUnique({
      where: { id: user.professionalId! },
      select: {
        subscriptionStatus: true,
        subscriptionActiveUntil: true,
        trialUsedAt: true,
        _count: { select: { subscriptions: true } },
        subscriptions: {
          where: { status: LIVE },
          orderBy: { createdAt: 'desc' },
          take: 1,
          select: {
            id: true,
            status: true,
            priceCents: true,
            cycle: true,
            nextDueDate: true,
            createdAt: true,
            plan: { select: { id: true, name: true } },
          },
        },
        subscriptionPayments: {
          orderBy: { dueDate: 'desc' },
          take: 12,
          select: {
            asaasPaymentId: true,
            valueCents: true,
            status: true,
            billingType: true,
            dueDate: true,
            paidAt: true,
            invoiceUrl: true,
          },
        },
      },
    });
    if (!pro) throw new NotFoundException('Perfil profissional não encontrado.');

    const active = isActive(pro.subscriptionActiveUntil);
    const open = pro.subscriptionPayments.find((p) => OPEN_PAYMENT.includes(p.status));
    let status: SubscriptionStatus = pro.subscriptionStatus;
    if (!active && (status === SubscriptionStatus.ACTIVE)) status = SubscriptionStatus.OVERDUE;
    if (!active && status === SubscriptionStatus.TRIAL) status = SubscriptionStatus.NONE; // teste encerrado
    return {
      required: subscriptionRequired(),
      configured: this.asaas.configured,
      sandbox: this.asaas.configured && this.asaas.isSandbox,
      active,
      status,
      activeUntil: pro.subscriptionActiveUntil,
      // Teste grátis: só para quem nunca usou e nunca assinou um plano pago
      trialAvailable: !pro.trialUsedAt && pro._count.subscriptions === 0,
      trialUsedAt: pro.trialUsedAt,
      subscription: pro.subscriptions[0] ?? null,
      openInvoiceUrl: open?.invoiceUrl ?? null,
      payments: pro.subscriptionPayments,
    };
  }

  /** Assina (ou troca de plano) e devolve o link da fatura do Asaas (Pix, boleto ou cartão). */
  async subscribe(user: AuthUser, dto: SubscribeDto, meta: RequestMeta) {
    const plan = await this.prisma.subscriptionPlan.findFirst({ where: { id: dto.planId, isActive: true } });
    if (!plan) throw new BadRequestException('Plano não encontrado.');
    if (plan.priceCents === 0) return this.startTrial(user, plan, meta);

    const pro = await this.prisma.professional.findUnique({
      where: { id: user.professionalId! },
      select: {
        id: true,
        asaasCustomerId: true,
        subscriptionActiveUntil: true,
        user: { select: { name: true, email: true, phone: true, whatsapp: true, cpfEncrypted: true } },
      },
    });
    if (!pro) throw new NotFoundException('Perfil profissional não encontrado.');

    try {
      // 1) Cliente no Asaas (criado uma vez)
      let customerId = pro.asaasCustomerId;
      if (!customerId) {
        let document = dto.cpfCnpj ?? '';
        if (!document && pro.user.cpfEncrypted) {
          try {
            document = this.crypto.decrypt(pro.user.cpfEncrypted);
          } catch {
            document = '';
          }
        }
        document = document.replace(/\D/g, '');
        if (document.length !== 11 && document.length !== 14) {
          throw new BadRequestException({ message: 'Informe seu CPF ou CNPJ para gerar a cobrança.', code: 'DOCUMENT_REQUIRED' });
        }
        const phone = (pro.user.whatsapp || pro.user.phone || '').replace(/\D/g, '');
        const customer = await this.asaas.createCustomer({
          name: pro.user.name,
          email: pro.user.email,
          cpfCnpj: document,
          mobilePhone: phone.length >= 10 ? phone : undefined,
          externalReference: pro.id,
        });
        customerId = customer.id;
        await this.prisma.professional.update({ where: { id: pro.id }, data: { asaasCustomerId: customerId } });
      }

      // 2) Já tem assinatura viva?
      const current = await this.prisma.subscription.findFirst({
        where: { professionalId: pro.id, status: LIVE },
        orderBy: { createdAt: 'desc' },
      });
      if (current && current.planId === plan.id) {
        const invoiceUrl = await this.syncPayments(current.id, pro.id, current.asaasSubscriptionId);
        return { ok: true, alreadySubscribed: true, invoiceUrl };
      }
      if (current) {
        // Troca de plano: cancela a anterior. O período já pago continua valendo.
        await this.asaas.cancelSubscription(current.asaasSubscriptionId).catch((e: Error) =>
          this.logger.warn(`Falha ao cancelar ${current.asaasSubscriptionId} no Asaas: ${e.message}`),
        );
        await this.prisma.subscription.update({
          where: { id: current.id },
          data: { status: SubscriptionStatus.CANCELLED, cancelledAt: new Date() },
        });
      }

      // 3) Nova assinatura: 1ª cobrança hoje, ou no fim do período já pago
      const created = await this.asaas.createSubscription({
        customer: customerId,
        billingType: 'UNDEFINED',
        value: plan.priceCents / 100,
        nextDueDate: firstDueDate(pro.subscriptionActiveUntil),
        cycle: plan.cycle,
        description: `Serviço Feito — plano ${plan.name} (${CYCLE_LABEL[plan.cycle]})`,
        externalReference: pro.id,
      });

      const subscription = await this.prisma.$transaction(async (tx) => {
        const sub = await tx.subscription.create({
          data: {
            professionalId: pro.id,
            planId: plan.id,
            asaasSubscriptionId: created.id,
            status: SubscriptionStatus.PENDING,
            priceCents: plan.priceCents,
            cycle: plan.cycle,
            nextDueDate: toDbDate(created.nextDueDate),
          },
        });
        if (!isActive(pro.subscriptionActiveUntil)) {
          await tx.professional.update({ where: { id: pro.id }, data: { subscriptionStatus: SubscriptionStatus.PENDING } });
        }
        await this.audit.log(
          {
            actorId: user.id,
            actorRole: user.role,
            action: current ? 'SUBSCRIPTION_PLAN_CHANGED' : 'SUBSCRIPTION_CREATED',
            entityType: 'Subscription',
            entityId: sub.id,
            after: { plan: plan.name, priceCents: plan.priceCents, cycle: plan.cycle, asaasSubscriptionId: created.id },
            meta,
          },
          tx,
        );
        return sub;
      });

      const invoiceUrl = await this.syncPayments(subscription.id, pro.id, created.id);
      return { ok: true, alreadySubscribed: false, invoiceUrl };
    } catch (e) {
      throw this.translate(e);
    }
  }

  /** Teste grátis: libera o perfil por N dias, sem cobrança. Uma vez por profissional. */
  private async startTrial(user: AuthUser, plan: { id: number; name: string; trialDays: number | null }, meta: RequestMeta) {
    const days = plan.trialDays ?? 0;
    if (days < 1) throw new BadRequestException('Plano de teste mal configurado.');

    const pro = await this.prisma.professional.findUnique({
      where: { id: user.professionalId! },
      select: {
        id: true,
        trialUsedAt: true,
        subscriptionActiveUntil: true,
        _count: { select: { subscriptions: true } },
        user: { select: { id: true, name: true, email: true } },
      },
    });
    if (!pro) throw new NotFoundException('Perfil profissional não encontrado.');
    if (pro.trialUsedAt || pro._count.subscriptions > 0) {
      throw new BadRequestException('O teste grátis só pode ser usado uma vez, antes da primeira assinatura.');
    }

    const until = trialActiveUntil(days, pro.subscriptionActiveUntil);
    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      // Condicional: evita usar o teste duas vezes com dois cliques ao mesmo tempo
      const res = await tx.professional.updateMany({
        where: { id: pro.id, trialUsedAt: null },
        data: { trialUsedAt: now, subscriptionActiveUntil: until, subscriptionStatus: SubscriptionStatus.TRIAL },
      });
      if (res.count === 0) throw new BadRequestException('O teste grátis já foi usado.');
      const shown = new Date(until.getTime() - graceMs()).toLocaleDateString('pt-BR', { timeZone: 'America/Fortaleza' });
      await this.notifications.create(
        pro.user.id,
        NotificationType.SUBSCRIPTION_ACTIVATED,
        'Teste grátis ativado',
        `Seu perfil está liberado por ${days} dias, até ${shown}. Antes disso, escolha um plano para continuar.`,
        undefined,
        tx,
      );
      await this.audit.log(
        { actorId: user.id, actorRole: user.role, action: 'SUBSCRIPTION_TRIAL_STARTED', entityType: 'Professional', entityId: pro.id, after: { plan: plan.name, days, activeUntil: until }, meta },
        tx,
      );
    });
    return { ok: true, trial: true, invoiceUrl: null, activeUntil: until };
  }

  /** Cancela a renovação. O perfil continua ativo até o fim do período pago. */
  async cancel(user: AuthUser, meta: RequestMeta) {
    const current = await this.prisma.subscription.findFirst({
      where: { professionalId: user.professionalId!, status: LIVE },
      orderBy: { createdAt: 'desc' },
    });
    if (!current) throw new NotFoundException('Você não tem assinatura ativa.');

    try {
      await this.asaas.cancelSubscription(current.asaasSubscriptionId);
    } catch (e) {
      // Já removida no Asaas: segue com o cancelamento local
      if (!(e instanceof AsaasError && e.status === 404)) throw this.translate(e);
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.subscription.update({
        where: { id: current.id },
        data: { status: SubscriptionStatus.CANCELLED, cancelledAt: new Date() },
      });
      await tx.professional.update({
        where: { id: current.professionalId },
        data: { subscriptionStatus: SubscriptionStatus.CANCELLED },
      });
      await this.audit.log(
        { actorId: user.id, actorRole: user.role, action: 'SUBSCRIPTION_CANCELLED', entityType: 'Subscription', entityId: current.id, meta },
        tx,
      );
    });
    return { ok: true, message: 'Renovação cancelada. Seu perfil continua ativo até o fim do período já pago.' };
  }

  /** Só no sandbox: marca a fatura em aberto como paga, para testar sem dinheiro de verdade. */
  async sandboxPay(user: AuthUser) {
    if (!this.asaas.isSandbox) throw new ForbiddenException('Disponível apenas no ambiente de testes.');
    const current = await this.prisma.subscription.findFirst({
      where: { professionalId: user.professionalId!, status: LIVE },
      orderBy: { createdAt: 'desc' },
    });
    if (!current) throw new NotFoundException('Assine um plano primeiro.');
    await this.syncPayments(current.id, current.professionalId, current.asaasSubscriptionId);
    const open = await this.prisma.subscriptionPayment.findFirst({
      where: { subscriptionId: current.id, status: { in: OPEN_PAYMENT } },
      orderBy: { dueDate: 'asc' },
    });
    if (!open) throw new NotFoundException('Nenhuma cobrança em aberto.');
    try {
      await this.asaas.receiveInCash(open.asaasPaymentId, open.valueCents / 100);
    } catch (e) {
      throw this.translate(e);
    }
    return { ok: true, message: 'Pagamento simulado. Em alguns segundos o Asaas avisa a API e o perfil é ativado.' };
  }

  // ---------------------------------------------------------------------------
  // Webhook
  // ---------------------------------------------------------------------------

  async handleWebhook(body: AsaasWebhookBody) {
    const event = body.event ?? '';
    const eventId = (
      body.id || `${event}:${body.payment?.id ?? body.subscription?.id ?? ''}:${body.payment?.status ?? ''}:${body.dateCreated ?? ''}`
    ).slice(0, 120);

    const after: (() => Promise<void>)[] = [];
    try {
      await this.prisma.$transaction(
        async (tx) => {
          // Idempotência: se o evento já foi gravado, a transação falha com P2002
          await tx.asaasWebhookEvent.create({
            data: { id: eventId, event: event.slice(0, 60), payload: body as unknown as Prisma.InputJsonValue },
          });
          if (event.startsWith('PAYMENT_') && body.payment) await this.onPayment(tx, event, body.payment, after);
          else if (event.startsWith('SUBSCRIPTION_') && body.subscription) await this.onSubscription(tx, event, body.subscription.id, after);
        },
        { timeout: 20_000 },
      );
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') return { ok: true, duplicate: true };
      this.logger.error(`Webhook ${event} (${eventId}) falhou: ${(e as Error).message}`);
      throw e; // 500: o Asaas reenvia depois
    }

    // E-mails só depois de gravar tudo
    for (const job of after) void job().catch((e: Error) => this.logger.warn(`Aviso pós-webhook falhou: ${e.message}`));
    return { ok: true };
  }

  private async onPayment(tx: Tx, event: string, payment: AsaasPayment, after: (() => Promise<void>)[]) {
    if (!payment.subscription) return; // cobrança avulsa: não é deste fluxo
    const sub = await tx.subscription.findUnique({
      where: { asaasSubscriptionId: payment.subscription },
      include: { professional: { select: { id: true, subscriptionActiveUntil: true, user: { select: { id: true, name: true, email: true } } } } },
    });
    if (!sub) return; // assinatura de outro sistema na mesma conta Asaas

    const paidAt = payment.paymentDate || payment.clientPaymentDate || payment.confirmedDate;
    const saved = await tx.subscriptionPayment.upsert({
      where: { asaasPaymentId: payment.id },
      create: {
        subscriptionId: sub.id,
        professionalId: sub.professionalId,
        asaasPaymentId: payment.id,
        valueCents: toCents(payment.value),
        status: payment.status,
        billingType: payment.billingType,
        dueDate: toDbDate(payment.dueDate),
        paidAt: paidAt ? new Date(`${paidAt.slice(0, 10)}T12:00:00-03:00`) : null,
        invoiceUrl: payment.invoiceUrl ?? null,
      },
      update: {
        valueCents: toCents(payment.value),
        status: payment.status,
        billingType: payment.billingType,
        dueDate: toDbDate(payment.dueDate),
        paidAt: paidAt ? new Date(`${paidAt.slice(0, 10)}T12:00:00-03:00`) : undefined,
        invoiceUrl: payment.invoiceUrl ?? undefined,
      },
    });

    const pro = sub.professional;
    const isCurrent = sub.status !== SubscriptionStatus.CANCELLED;

    if (event === 'PAYMENT_CREATED' && isCurrent) {
      await tx.subscription.update({ where: { id: sub.id }, data: { nextDueDate: toDbDate(payment.dueDate) } });
      return;
    }

    if (PAID_EVENTS.includes(event)) {
      // Cartão dispara CONFIRMED e depois RECEIVED: estende o período uma vez só
      const credit = await tx.subscriptionPayment.updateMany({
        where: { id: saved.id, creditedAt: null },
        data: { creditedAt: new Date() },
      });
      if (credit.count === 0) return;

      const activeUntil = computeActiveUntil({
        dueDate: payment.dueDate,
        cycle: sub.cycle,
        currentActiveUntil: pro.subscriptionActiveUntil,
      });
      await tx.professional.update({
        where: { id: pro.id },
        data: {
          subscriptionActiveUntil: activeUntil,
          // Se a renovação foi cancelada, continua "cancelada" (mas ativa até a data)
          subscriptionStatus: isCurrent ? SubscriptionStatus.ACTIVE : undefined,
        },
      });
      if (isCurrent) {
        await tx.subscription.update({
          where: { id: sub.id },
          data: { status: SubscriptionStatus.ACTIVE, nextDueDate: toDbDate(nextCycleDueDate(payment.dueDate, sub.cycle)) },
        });
      }

      const until = activeUntil.toLocaleDateString('pt-BR', { timeZone: 'America/Fortaleza' });
      const msg = `Recebemos o pagamento da sua assinatura. Seu perfil está ativo até ${until}.`;
      await this.notifications.create(pro.user.id, NotificationType.SUBSCRIPTION_ACTIVATED, 'Pagamento confirmado', msg, { paymentId: payment.id }, tx);
      after.push(() => this.mail.sendStatusNotice(pro.user.email, pro.user.name, 'Pagamento confirmado', msg));
      return;
    }

    if (event === 'PAYMENT_OVERDUE' && isCurrent) {
      await tx.professional.update({ where: { id: pro.id }, data: { subscriptionStatus: SubscriptionStatus.OVERDUE } });
      await tx.subscription.update({ where: { id: sub.id }, data: { status: SubscriptionStatus.OVERDUE } });
      const msg = subscriptionRequired()
        ? 'A cobrança da sua assinatura venceu. Pague para continuar aparecendo nas buscas e recebendo pedidos.'
        : 'A cobrança da sua assinatura venceu. Acesse sua área para pagar.';
      await this.notifications.create(pro.user.id, NotificationType.SUBSCRIPTION_OVERDUE, 'Assinatura em atraso', msg, { paymentId: payment.id, invoiceUrl: payment.invoiceUrl }, tx);
      after.push(() => this.mail.sendStatusNotice(pro.user.email, pro.user.name, 'Assinatura em atraso', `${msg} Link da fatura: ${payment.invoiceUrl ?? 'na sua área do profissional'}`));
      return;
    }

    if (REVERSAL_EVENTS.includes(event)) {
      // Dinheiro devolvido ou contestado: o período não vale mais
      await tx.professional.update({
        where: { id: pro.id },
        data: { subscriptionStatus: SubscriptionStatus.SUSPENDED, subscriptionActiveUntil: new Date() },
      });
      const msg = 'O pagamento da sua assinatura foi estornado ou contestado, e seu perfil foi suspenso. Regularize na sua área do profissional.';
      await this.notifications.create(pro.user.id, NotificationType.SUBSCRIPTION_SUSPENDED, 'Assinatura suspensa', msg, { paymentId: payment.id }, tx);
      after.push(() => this.mail.sendStatusNotice(pro.user.email, pro.user.name, 'Assinatura suspensa', msg));
    }
  }

  private async onSubscription(tx: Tx, event: string, asaasSubscriptionId: string, after: (() => Promise<void>)[]) {
    if (event !== 'SUBSCRIPTION_DELETED' && event !== 'SUBSCRIPTION_INACTIVATED') return;
    const sub = await tx.subscription.findUnique({
      where: { asaasSubscriptionId },
      include: { professional: { select: { id: true, subscriptionStatus: true, user: { select: { id: true, name: true, email: true } } } } },
    });
    if (!sub || sub.status === SubscriptionStatus.CANCELLED) return; // já cancelada por aqui

    await tx.subscription.update({ where: { id: sub.id }, data: { status: SubscriptionStatus.CANCELLED, cancelledAt: new Date() } });
    const other = await tx.subscription.count({ where: { professionalId: sub.professionalId, status: LIVE } });
    if (other === 0 && sub.professional.subscriptionStatus !== SubscriptionStatus.SUSPENDED) {
      await tx.professional.update({ where: { id: sub.professionalId }, data: { subscriptionStatus: SubscriptionStatus.CANCELLED } });
      const msg = 'Sua assinatura foi cancelada. O perfil continua ativo até o fim do período já pago; depois, assine de novo na sua área.';
      await this.notifications.create(sub.professional.user.id, NotificationType.SUBSCRIPTION_CANCELLED, 'Assinatura cancelada', msg, undefined, tx);
      after.push(() => this.mail.sendStatusNotice(sub.professional.user.email, sub.professional.user.name, 'Assinatura cancelada', msg));
    }
  }

  // ---------------------------------------------------------------------------
  // Administração
  // ---------------------------------------------------------------------------

  /** Libera o perfil sem cobrança até uma data (cortesia, período de teste, acerto manual). */
  async grant(admin: AuthUser, professionalId: string, dto: GrantSubscriptionDto, meta: RequestMeta) {
    const pro = await this.prisma.professional.findUnique({
      where: { id: professionalId },
      select: { id: true, subscriptionStatus: true, subscriptionActiveUntil: true, user: { select: { id: true, name: true, email: true } } },
    });
    if (!pro) throw new NotFoundException('Profissional não encontrado.');

    const until = /^\d{4}-\d{2}-\d{2}$/.test(dto.until) ? new Date(`${dto.until}T23:59:59-03:00`) : new Date(dto.until);
    if (Number.isNaN(until.getTime())) throw new BadRequestException('Data inválida.');

    const active = isActive(until);
    await this.prisma.$transaction(async (tx) => {
      await tx.professional.update({
        where: { id: pro.id },
        data: {
          subscriptionActiveUntil: until,
          subscriptionStatus: active ? SubscriptionStatus.ACTIVE : pro.subscriptionStatus,
        },
      });
      if (active) {
        await this.notifications.create(
          pro.user.id,
          NotificationType.SUBSCRIPTION_ACTIVATED,
          'Perfil liberado',
          `A equipe do Serviço Feito liberou seu perfil até ${until.toLocaleDateString('pt-BR', { timeZone: 'America/Fortaleza' })}.`,
          undefined,
          tx,
        );
      }
      await this.audit.log(
        {
          actorId: admin.id,
          actorRole: admin.role,
          action: 'SUBSCRIPTION_GRANTED',
          entityType: 'Professional',
          entityId: pro.id,
          before: { subscriptionActiveUntil: pro.subscriptionActiveUntil },
          after: { subscriptionActiveUntil: until, reason: dto.reason },
          meta,
        },
        tx,
      );
    });
    return { ok: true, activeUntil: until };
  }

  // ---------------------------------------------------------------------------
  // Auxiliares
  // ---------------------------------------------------------------------------

  /** Busca as cobranças da assinatura no Asaas, grava localmente e devolve o link da que está em aberto. */
  private async syncPayments(subscriptionId: string, professionalId: string, asaasSubscriptionId: string): Promise<string | null> {
    const payments = await this.asaas.subscriptionPayments(asaasSubscriptionId).catch(() => [] as AsaasPayment[]);
    for (const p of payments) {
      await this.prisma.subscriptionPayment.upsert({
        where: { asaasPaymentId: p.id },
        create: {
          subscriptionId,
          professionalId,
          asaasPaymentId: p.id,
          valueCents: toCents(p.value),
          status: p.status,
          billingType: p.billingType,
          dueDate: toDbDate(p.dueDate),
          invoiceUrl: p.invoiceUrl ?? null,
        },
        update: { status: p.status, billingType: p.billingType, invoiceUrl: p.invoiceUrl ?? undefined },
      });
    }
    const open = payments
      .filter((p) => OPEN_PAYMENT.includes(p.status))
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate))[0];
    return open?.invoiceUrl ?? null;
  }

  private translate(e: unknown): Error {
    if (e instanceof AsaasError) {
      return e.status >= 400 && e.status < 500
        ? new BadRequestException(`Pagamento: ${e.message}`)
        : new ServiceUnavailableException(e.message);
    }
    return e as Error;
  }
}

// -----------------------------------------------------------------------------
// Rotas
// -----------------------------------------------------------------------------

@Controller('subscriptions')
export class SubscriptionsController {
  constructor(private readonly service: SubscriptionsService) {}

  @Public()
  @Get('plans')
  plans() {
    return this.service.plans();
  }

  @Roles(UserRole.PROFESSIONAL)
  @Get('me')
  mine(@CurrentUser() user: AuthUser) {
    return this.service.mine(user);
  }

  /** Só profissionais aprovados assinam (evita cobrar quem ainda pode ser reprovado). */
  @Roles(UserRole.PROFESSIONAL)
  @ProfessionalStatuses(ProfessionalStatus.APPROVED)
  @Post('me')
  subscribe(@CurrentUser() user: AuthUser, @Body() dto: SubscribeDto, @ReqMeta() meta: RequestMeta) {
    return this.service.subscribe(user, dto, meta);
  }

  @Roles(UserRole.PROFESSIONAL)
  @Post('me/cancel')
  cancel(@CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.service.cancel(user, meta);
  }

  @Roles(UserRole.PROFESSIONAL)
  @Post('me/sandbox-pay')
  sandboxPay(@CurrentUser() user: AuthUser) {
    return this.service.sandboxPay(user);
  }
}

/** URL para cadastrar no Asaas: https://SUA-API/api/v1/webhooks/asaas */
@Public()
@SkipThrottle()
@Controller('webhooks/asaas')
export class AsaasWebhookController {
  private readonly token: string;

  constructor(
    private readonly service: SubscriptionsService,
    config: ConfigService,
  ) {
    this.token = (config.get<string>('ASAAS_WEBHOOK_TOKEN') || '').trim();
  }

  @Post()
  @HttpCode(200)
  async receive(@Headers('asaas-access-token') token: string | undefined, @Body() body: Record<string, unknown>) {
    if (!this.token) throw new ServiceUnavailableException('Webhook do Asaas não configurado (ASAAS_WEBHOOK_TOKEN).');
    const a = Buffer.from(String(token ?? ''));
    const b = Buffer.from(this.token);
    if (a.length !== b.length || !timingSafeEqual(a, b)) throw new UnauthorizedException('Token do webhook inválido.');
    return this.service.handleWebhook(body as AsaasWebhookBody);
  }
}

@Roles(UserRole.ADMIN)
@Controller('admin/professionals')
export class AdminSubscriptionsController {
  constructor(private readonly service: SubscriptionsService) {}

  @Post(':id/subscription/grant')
  grant(
    @CurrentUser() admin: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: GrantSubscriptionDto,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.service.grant(admin, id, dto, meta);
  }
}

@Module({
  controllers: [SubscriptionsController, AsaasWebhookController, AdminSubscriptionsController],
  providers: [SubscriptionsService, AsaasClient],
  exports: [SubscriptionsService],
})
export class SubscriptionsModule {}
