import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  Injectable,
  Module,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import { BookingStatus, NotificationType, Prisma, ProfessionalStatus, UserRole, UserStatus } from '@prisma/client';
import { Type } from 'class-transformer';
import { IsBoolean, IsEnum, IsInt, IsISO8601, IsNotEmpty, IsOptional, IsString, IsUUID, Max, MaxLength, Min, MinLength } from 'class-validator';
import { randomBytes } from 'node:crypto';
import { AuditService } from '../audit/audit.service';
import { CurrentUser, ReqMeta, Roles } from '../common/decorators';
import { PaginationQueryDto, paginate, skipTake } from '../common/dto/pagination.dto';
import { citySelect } from '../common/selects';
import { AuthUser, RequestMeta } from '../common/types/auth-user';
import { Trim } from '../common/validators/br.validators';
import { MailService } from '../mail/mail.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService, Tx } from '../prisma/prisma.service';
import { canWork } from '../subscriptions/subscription.util';

// -----------------------------------------------------------------------------
// DTOs
// -----------------------------------------------------------------------------

export class CreateBookingDto {
  @IsUUID()
  professionalId: string;

  /** Serviço do perfil; vazio = pedido de orçamento livre */
  @IsOptional()
  @IsUUID()
  serviceId?: string;

  @Trim()
  @IsString()
  @MinLength(10, { message: 'Descreva o que você precisa (mínimo de 10 caracteres).' })
  @MaxLength(3000)
  description: string;

  /** Endereço do próprio cliente onde o serviço será feito */
  @IsUUID()
  addressId: string;

  @IsOptional()
  @IsISO8601({}, { message: 'Data inválida.' })
  preferredDate?: string;

  /** true = o cliente pede que o profissional sugira a data */
  @IsOptional()
  @IsBoolean()
  wantsAvailabilityCheck?: boolean;
}

export class AcceptBookingDto {
  @IsOptional()
  @IsISO8601({}, { message: 'Data inválida.' })
  scheduledFor?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100_000_000)
  agreedPriceCents?: number;

  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class ScheduleBookingDto {
  @IsISO8601({}, { message: 'Data inválida.' })
  scheduledFor: string;

  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class ReasonBookingDto {
  @Trim()
  @IsString()
  @IsNotEmpty({ message: 'Informe o motivo.' })
  @MaxLength(500)
  reason: string;
}

export class NoteDto {
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class CreateReviewDto {
  @Type(() => Number)
  @IsInt({ message: 'Escolha de 1 a 5 estrelas.' })
  @Min(1, { message: 'Escolha de 1 a 5 estrelas.' })
  @Max(5, { message: 'Escolha de 1 a 5 estrelas.' })
  rating: number;

  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(1000, { message: 'O comentário pode ter até 1000 caracteres.' })
  comment?: string;
}

export class BookingsQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsEnum(BookingStatus)
  status?: BookingStatus;

  /** "open" = em aberto; "closed" = concluídas, recusadas e canceladas */
  @IsOptional()
  @IsString()
  group?: 'open' | 'closed';
}

// -----------------------------------------------------------------------------
// Regras de status
// -----------------------------------------------------------------------------

const S = BookingStatus;
const OPEN: BookingStatus[] = [S.AWAITING_RESPONSE, S.ACCEPTED, S.SCHEDULED, S.IN_PROGRESS, S.AWAITING_CUSTOMER_CONFIRMATION];
const CLOSED: BookingStatus[] = [S.COMPLETED, S.REJECTED, S.CANCELLED];

type Actor = 'CUSTOMER' | 'PROFESSIONAL';
type Action = 'accept' | 'reject' | 'schedule' | 'start' | 'complete' | 'confirm' | 'cancel';

interface Rule {
  by: Actor[];
  from: BookingStatus[];
  to: (dto: { scheduledFor?: string }) => BookingStatus;
  notify: NotificationType;
  title: string;
}

/** Fluxo da contratação (seção 6 do escopo). */
const RULES: Record<Action, Rule> = {
  accept: { by: ['PROFESSIONAL'], from: [S.AWAITING_RESPONSE], to: (d) => (d.scheduledFor ? S.SCHEDULED : S.ACCEPTED), notify: NotificationType.BOOKING_ACCEPTED, title: 'Pedido aceito' },
  reject: { by: ['PROFESSIONAL'], from: [S.AWAITING_RESPONSE], to: () => S.REJECTED, notify: NotificationType.BOOKING_REJECTED, title: 'Pedido recusado' },
  schedule: { by: ['PROFESSIONAL'], from: [S.ACCEPTED, S.SCHEDULED], to: () => S.SCHEDULED, notify: NotificationType.BOOKING_RESCHEDULED, title: 'Data do serviço definida' },
  start: { by: ['PROFESSIONAL'], from: [S.ACCEPTED, S.SCHEDULED], to: () => S.IN_PROGRESS, notify: NotificationType.BOOKING_STARTED, title: 'Serviço iniciado' },
  complete: { by: ['PROFESSIONAL'], from: [S.IN_PROGRESS], to: () => S.AWAITING_CUSTOMER_CONFIRMATION, notify: NotificationType.BOOKING_COMPLETED, title: 'Serviço concluído — confirme' },
  confirm: { by: ['CUSTOMER'], from: [S.AWAITING_CUSTOMER_CONFIRMATION], to: () => S.COMPLETED, notify: NotificationType.BOOKING_COMPLETED, title: 'Cliente confirmou a conclusão' },
  cancel: { by: ['CUSTOMER', 'PROFESSIONAL'], from: [S.AWAITING_RESPONSE, S.ACCEPTED, S.SCHEDULED], to: () => S.CANCELLED, notify: NotificationType.BOOKING_CANCELLED, title: 'Contratação cancelada' },
};

const STATUS_PT: Record<BookingStatus, string> = {
  AWAITING_RESPONSE: 'aguardando resposta',
  ACCEPTED: 'aceito',
  REJECTED: 'recusado',
  SCHEDULED: 'agendado',
  IN_PROGRESS: 'em andamento',
  AWAITING_CUSTOMER_CONFIRMATION: 'aguardando confirmação do cliente',
  COMPLETED: 'concluído',
  CANCELLED: 'cancelado',
};

/** Recalcula média e quantidade de avaliações visíveis do profissional. */
export async function recomputeRating(tx: Tx, professionalId: string) {
  const agg = await tx.review.aggregate({
    where: { professionalId, status: 'VISIBLE' },
    _avg: { rating: true },
    _count: { _all: true },
  });
  await tx.professional.update({
    where: { id: professionalId },
    data: { ratingAvg: Math.round((agg._avg.rating ?? 0) * 100) / 100, ratingCount: agg._count._all },
  });
}

/** Endereço completo e contato só aparecem para o profissional depois que ele aceita. */
const REVEAL_TO_PROFESSIONAL: BookingStatus[] = [S.ACCEPTED, S.SCHEDULED, S.IN_PROGRESS, S.AWAITING_CUSTOMER_CONFIRMATION, S.COMPLETED];

const bookingInclude = {
  service: { select: { id: true, title: true, priceType: true, priceCents: true } },
  address: {
    select: { id: true, label: true, cep: true, street: true, number: true, complement: true, neighborhood: true, reference: true, city: { select: citySelect } },
  },
  customer: { select: { id: true, user: { select: { id: true, name: true, avatarUrl: true, phone: true, whatsapp: true } } } },
  professional: {
    select: { id: true, slug: true, profession: true, user: { select: { id: true, name: true, avatarUrl: true, phone: true, whatsapp: true } } },
  },
  review: { select: { id: true, rating: true, comment: true, createdAt: true } },
} satisfies Prisma.BookingInclude;

type BookingFull = Prisma.BookingGetPayload<{ include: typeof bookingInclude }>;

// -----------------------------------------------------------------------------
// Serviço
// -----------------------------------------------------------------------------

@Injectable()
export class BookingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly mail: MailService,
  ) {}

  async create(user: AuthUser, dto: CreateBookingDto, meta: RequestMeta) {
    const customerId = user.customerId!;
    const professional = await this.prisma.professional.findUnique({
      where: { id: dto.professionalId },
      select: { id: true, status: true, isAvailable: true, subscriptionActiveUntil: true, user: { select: { id: true, status: true, deletedAt: true, email: true, name: true } } },
    });
    // Regra 3: só profissionais aprovados, ativos e disponíveis
    if (!professional || professional.status !== ProfessionalStatus.APPROVED || professional.user.status !== UserStatus.ACTIVE || professional.user.deletedAt) {
      throw new NotFoundException('Profissional não encontrado ou indisponível.');
    }
    if (!professional.isAvailable || !canWork(professional.subscriptionActiveUntil)) {
      throw new ConflictException('Este profissional não está aceitando novos serviços no momento.');
    }
    if (professional.user.id === user.id) throw new BadRequestException('Você não pode contratar a si mesmo.');

    const address = await this.prisma.address.findFirst({ where: { id: dto.addressId, userId: user.id, deletedAt: null } });
    if (!address) throw new BadRequestException('Endereço inválido. Escolha um dos seus endereços.');

    let agreedPriceCents: number | null = null;
    if (dto.serviceId) {
      const service = await this.prisma.professionalService.findFirst({
        where: { id: dto.serviceId, professionalId: professional.id, isActive: true, deletedAt: null },
      });
      if (!service) throw new BadRequestException('Serviço não encontrado neste perfil.');
      if (service.priceType === 'FIXED') agreedPriceCents = service.priceCents;
    }

    const preferredDate = dto.preferredDate ? new Date(dto.preferredDate) : null;
    if (preferredDate && preferredDate.getTime() < Date.now() - 60_000) throw new BadRequestException('Escolha uma data futura.');

    // Evita pedidos duplicados em aberto para o mesmo profissional
    const duplicate = await this.prisma.booking.count({
      where: { customerId, professionalId: professional.id, status: S.AWAITING_RESPONSE },
    });
    if (duplicate >= 3) throw new ConflictException('Você já tem pedidos aguardando resposta deste profissional.');

    const booking = await this.prisma.$transaction(async (tx) => {
      const created = await tx.booking.create({
        data: {
          code: await this.newCode(tx),
          customerId,
          professionalId: professional.id,
          serviceId: dto.serviceId ?? null,
          addressId: address.id,
          description: dto.description,
          preferredDate,
          wantsAvailabilityCheck: dto.wantsAvailabilityCheck ?? !preferredDate,
          agreedPriceCents,
          history: { create: { toStatus: S.AWAITING_RESPONSE, changedById: user.id, note: 'Pedido enviado pelo cliente' } },
        },
      });
      await this.notifications.create(
        professional.user.id,
        NotificationType.BOOKING_REQUESTED,
        'Nova solicitação de serviço',
        `${user.name} enviou um pedido (${created.code}).`,
        { bookingId: created.id },
        tx,
      );
      await this.audit.log(
        { actorId: user.id, actorRole: user.role, action: 'BOOKING_CREATED', entityType: 'Booking', entityId: created.id, meta },
        tx,
      );
      return created;
    });

    void this.mail.sendStatusNotice(
      professional.user.email,
      professional.user.name,
      'Nova solicitação de serviço',
      `${user.name} enviou um pedido de serviço (${booking.code}). Acesse sua área para aceitar ou recusar.`,
    );
    return this.get(user, booking.id);
  }

  async list(user: AuthUser, query: BookingsQueryDto) {
    const where: Prisma.BookingWhereInput = {
      ...this.ownerFilter(user),
      status: query.status ?? (query.group === 'open' ? { in: OPEN } : query.group === 'closed' ? { in: CLOSED } : undefined),
    };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.booking.findMany({ where, orderBy: { updatedAt: 'desc' }, ...skipTake(query.page, query.pageSize), include: bookingInclude }),
      this.prisma.booking.count({ where }),
    ]);
    return paginate(items.map((b) => this.present(user, b)), total, query.page, query.pageSize);
  }

  async get(user: AuthUser, id: string) {
    const booking = await this.prisma.booking.findFirst({
      where: { id, ...(user.role === UserRole.ADMIN ? {} : this.ownerFilter(user)) },
      include: {
        ...bookingInclude,
        history: { orderBy: { createdAt: 'asc' }, select: { id: true, fromStatus: true, toStatus: true, note: true, createdAt: true, changedBy: { select: { name: true, role: true } } } },
      },
    });
    if (!booking) throw new NotFoundException('Contratação não encontrada.');
    return { ...this.present(user, booking), history: booking.history };
  }

  async transition(user: AuthUser, id: string, action: Action, dto: { scheduledFor?: string; agreedPriceCents?: number; note?: string; reason?: string }, meta: RequestMeta) {
    const rule = RULES[action];
    const actor: Actor | null = user.role === UserRole.CUSTOMER ? 'CUSTOMER' : user.role === UserRole.PROFESSIONAL ? 'PROFESSIONAL' : null;
    if (!actor || !rule.by.includes(actor)) throw new ForbiddenException('Você não pode executar esta ação.');

    const booking = await this.prisma.booking.findFirst({
      where: { id, ...this.ownerFilter(user) },
      include: {
        customer: { select: { user: { select: { id: true, name: true, email: true } } } },
        professional: { select: { id: true, subscriptionActiveUntil: true, user: { select: { id: true, name: true, email: true } } } },
      },
    });
    if (!booking) throw new NotFoundException('Contratação não encontrada.');
    // Com a assinatura obrigatória, o profissional precisa estar em dia para aceitar novos pedidos
    if (action === 'accept' && !canWork(booking.professional.subscriptionActiveUntil)) {
      throw new ForbiddenException('Sua assinatura não está em dia. Regularize na aba "Assinatura" para aceitar pedidos.');
    }
    if (!rule.from.includes(booking.status)) {
      throw new ConflictException(`Não é possível fazer isso com uma contratação ${STATUS_PT[booking.status]}.`);
    }

    let scheduledFor: Date | undefined;
    if (dto.scheduledFor) {
      scheduledFor = new Date(dto.scheduledFor);
      if (scheduledFor.getTime() < Date.now() - 60_000) throw new BadRequestException('Escolha uma data futura.');
    }

    const to = rule.to(dto);
    const now = new Date();
    const note = dto.reason ?? dto.note ?? null;

    await this.prisma.$transaction(async (tx) => {
      // Atualização condicional: se outra pessoa mudou o status ao mesmo tempo, nada é alterado.
      const result = await tx.booking.updateMany({
        where: { id, status: { in: rule.from } },
        data: {
          status: to,
          scheduledFor: scheduledFor ?? undefined,
          agreedPriceCents: dto.agreedPriceCents ?? undefined,
          acceptedAt: action === 'accept' ? now : undefined,
          startedAt: action === 'start' ? now : undefined,
          completedAt: action === 'complete' ? now : undefined,
          confirmedAt: action === 'confirm' ? now : undefined,
          cancelledAt: action === 'cancel' ? now : undefined,
          cancelReason: action === 'cancel' || action === 'reject' ? dto.reason : undefined,
          cancelledByRole: action === 'cancel' ? user.role : undefined,
        },
      });
      if (result.count === 0) throw new ConflictException('A contratação foi alterada por outra pessoa. Atualize a página.');

      await tx.bookingStatusHistory.create({
        data: { bookingId: id, fromStatus: booking.status, toStatus: to, changedById: user.id, note },
      });
      if (action === 'confirm') {
        await tx.professional.update({ where: { id: booking.professionalId }, data: { completedJobs: { increment: 1 } } });
      }

      const other = actor === 'CUSTOMER' ? booking.professional.user : booking.customer.user;
      await this.notifications.create(
        other.id,
        rule.notify,
        rule.title,
        `${booking.code}: ${user.name} — ${STATUS_PT[to]}${note ? `. ${note}` : ''}`,
        { bookingId: id, status: to },
        tx,
      );
      await this.audit.log(
        { actorId: user.id, actorRole: user.role, action: `BOOKING_${action.toUpperCase()}`, entityType: 'Booking', entityId: id, before: { status: booking.status }, after: { status: to, note }, meta },
        tx,
      );
    });

    return this.get(user, id);
  }

  /**
   * Avaliação (seção 7): só o cliente que contratou, só serviço concluído,
   * uma avaliação por contratação. O profissional não edita nem exclui.
   */
  async review(user: AuthUser, id: string, dto: CreateReviewDto, meta: RequestMeta) {
    const booking = await this.prisma.booking.findFirst({
      where: { id, customerId: user.customerId! },
      select: { id: true, code: true, status: true, professionalId: true, review: { select: { id: true } }, professional: { select: { user: { select: { id: true, name: true, email: true } } } } },
    });
    if (!booking) throw new NotFoundException('Contratação não encontrada.');
    if (booking.status !== S.COMPLETED) throw new ConflictException('Só é possível avaliar depois de confirmar que o serviço foi concluído.');
    if (booking.review) throw new ConflictException('Esta contratação já foi avaliada.');

    await this.prisma.$transaction(async (tx) => {
      const review = await tx.review.create({
        data: { bookingId: id, customerId: user.customerId!, professionalId: booking.professionalId, rating: dto.rating, comment: dto.comment || null },
      });
      await recomputeRating(tx, booking.professionalId);
      await this.notifications.create(
        booking.professional.user.id,
        NotificationType.NEW_REVIEW,
        'Nova avaliação recebida',
        `${user.name} deu ${dto.rating} ${dto.rating === 1 ? 'estrela' : 'estrelas'} (${booking.code}).`,
        { bookingId: id, reviewId: review.id },
        tx,
      );
      await this.audit.log(
        { actorId: user.id, actorRole: user.role, action: 'REVIEW_CREATED', entityType: 'Review', entityId: review.id, after: { rating: dto.rating, bookingId: id }, meta },
        tx,
      );
    });

    void this.mail.sendStatusNotice(
      booking.professional.user.email,
      booking.professional.user.name,
      'Nova avaliação recebida',
      `${user.name} avaliou o serviço ${booking.code} com ${dto.rating} de 5 estrelas.`,
    );
    return this.get(user, id);
  }

  // ---- Auxiliares ----

  private ownerFilter(user: AuthUser): Prisma.BookingWhereInput {
    if (user.role === UserRole.CUSTOMER) return { customerId: user.customerId! };
    if (user.role === UserRole.PROFESSIONAL) return { professionalId: user.professionalId! };
    return {};
  }

  /** Protege dados pessoais: o profissional só vê endereço completo e contato do cliente após aceitar. */
  private present(user: AuthUser, b: BookingFull) {
    const reveal = user.role !== UserRole.PROFESSIONAL || REVEAL_TO_PROFESSIONAL.includes(b.status);
    const contactVisible = REVEAL_TO_PROFESSIONAL.includes(b.status) && b.status !== S.COMPLETED;
    return {
      ...b,
      address: reveal
        ? b.address
        : { id: b.address.id, label: null, cep: null, street: null, number: null, complement: null, reference: null, neighborhood: b.address.neighborhood, city: b.address.city },
      customer: {
        id: b.customer.id,
        user: {
          id: b.customer.user.id,
          name: b.customer.user.name,
          avatarUrl: b.customer.user.avatarUrl,
          phone: user.role === UserRole.ADMIN || contactVisible ? b.customer.user.phone : null,
          whatsapp: user.role === UserRole.ADMIN || contactVisible ? b.customer.user.whatsapp : null,
        },
      },
      professional: {
        ...b.professional,
        user: {
          ...b.professional.user,
          phone: user.role === UserRole.ADMIN || contactVisible ? b.professional.user.phone : null,
          whatsapp: user.role === UserRole.ADMIN || contactVisible ? b.professional.user.whatsapp : null,
        },
      },
    };
  }

  private async newCode(tx: Tx): Promise<string> {
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    for (let attempt = 0; attempt < 5; attempt++) {
      const bytes = randomBytes(6);
      const code = 'SF-' + Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('');
      if (!(await tx.booking.count({ where: { code } }))) return code;
    }
    throw new ConflictException('Tente novamente.');
  }
}

// -----------------------------------------------------------------------------
// Rotas
// -----------------------------------------------------------------------------

@Controller('bookings')
export class BookingsController {
  constructor(private readonly bookings: BookingsService) {}

  /** Cliente envia o pedido de contratação */
  @Roles(UserRole.CUSTOMER)
  @Post()
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateBookingDto, @ReqMeta() meta: RequestMeta) {
    return this.bookings.create(user, dto, meta);
  }

  /** Cliente: minhas contratações · Profissional: solicitações recebidas · Admin: todas */
  @Roles(UserRole.CUSTOMER, UserRole.PROFESSIONAL, UserRole.ADMIN)
  @Get()
  list(@CurrentUser() user: AuthUser, @Query() query: BookingsQueryDto) {
    return this.bookings.list(user, query);
  }

  @Roles(UserRole.CUSTOMER, UserRole.PROFESSIONAL, UserRole.ADMIN)
  @Get(':id')
  get(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.bookings.get(user, id);
  }

  @Roles(UserRole.PROFESSIONAL)
  @Post(':id/accept')
  accept(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: AcceptBookingDto, @ReqMeta() m: RequestMeta) {
    return this.bookings.transition(u, id, 'accept', dto, m);
  }

  @Roles(UserRole.PROFESSIONAL)
  @Post(':id/reject')
  reject(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ReasonBookingDto, @ReqMeta() m: RequestMeta) {
    return this.bookings.transition(u, id, 'reject', dto, m);
  }

  @Roles(UserRole.PROFESSIONAL)
  @Post(':id/schedule')
  schedule(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ScheduleBookingDto, @ReqMeta() m: RequestMeta) {
    return this.bookings.transition(u, id, 'schedule', dto, m);
  }

  @Roles(UserRole.PROFESSIONAL)
  @Post(':id/start')
  start(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: NoteDto, @ReqMeta() m: RequestMeta) {
    return this.bookings.transition(u, id, 'start', dto, m);
  }

  @Roles(UserRole.PROFESSIONAL)
  @Post(':id/complete')
  complete(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: NoteDto, @ReqMeta() m: RequestMeta) {
    return this.bookings.transition(u, id, 'complete', dto, m);
  }

  @Roles(UserRole.CUSTOMER)
  @Post(':id/confirm')
  confirm(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: NoteDto, @ReqMeta() m: RequestMeta) {
    return this.bookings.transition(u, id, 'confirm', dto, m);
  }

  /** Cliente avalia o profissional depois de confirmar a conclusão */
  @Roles(UserRole.CUSTOMER)
  @Post(':id/review')
  review(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: CreateReviewDto, @ReqMeta() m: RequestMeta) {
    return this.bookings.review(u, id, dto, m);
  }

  @Roles(UserRole.CUSTOMER, UserRole.PROFESSIONAL)
  @Post(':id/cancel')
  cancel(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ReasonBookingDto, @ReqMeta() m: RequestMeta) {
    return this.bookings.transition(u, id, 'cancel', dto, m);
  }
}

@Module({
  controllers: [BookingsController],
  providers: [BookingsService],
})
export class BookingsModule {}
