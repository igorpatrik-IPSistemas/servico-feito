import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { NotificationType, Prisma, ProfessionalStatus, UserStatus } from '@prisma/client';
import { AuditService, diff } from '../audit/audit.service';
import { CryptoService } from '../common/crypto/crypto.service';
import { paginate, skipTake } from '../common/dto/pagination.dto';
import { addressSelect, ownProfessionalSelect } from '../common/selects';
import { AuthUser, RequestMeta } from '../common/types/auth-user';
import { MailService } from '../mail/mail.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import {
  AdminProfessionalsQueryDto,
  AdminUpdateProfessionalDto,
  ChangeProfessionalStatusDto,
  ProfessionalAction,
} from './dto/admin.dto';

const { PENDING_APPROVAL, APPROVED, REJECTED, SUSPENDED, DEACTIVATED } = ProfessionalStatus;

interface Transition {
  from: ProfessionalStatus[];
  to: ProfessionalStatus;
  requiresReason: boolean;
  notification: NotificationType;
  title: string;
  message: (reason?: string) => string;
}

/** Máquina de estados do status administrativo do profissional (controle exclusivo do admin — regra 1). */
const TRANSITIONS: Record<ProfessionalAction, Transition> = {
  approve: {
    from: [PENDING_APPROVAL, REJECTED],
    to: APPROVED,
    requiresReason: false,
    notification: NotificationType.PROFESSIONAL_APPROVED,
    title: 'Cadastro aprovado!',
    message: () => 'Seu perfil foi aprovado e já aparece nas buscas do Serviço Feito.',
  },
  reject: {
    from: [PENDING_APPROVAL],
    to: REJECTED,
    requiresReason: true,
    notification: NotificationType.PROFESSIONAL_REJECTED,
    title: 'Cadastro não aprovado',
    message: (r) => `Seu cadastro não foi aprovado. Motivo: ${r}. Corrija as informações e reenvie para análise.`,
  },
  suspend: {
    from: [APPROVED],
    to: SUSPENDED,
    requiresReason: true,
    notification: NotificationType.PROFESSIONAL_SUSPENDED,
    title: 'Conta suspensa',
    message: (r) => `Sua conta profissional foi suspensa. Motivo: ${r}.`,
  },
  deactivate: {
    from: [PENDING_APPROVAL, APPROVED, REJECTED, SUSPENDED],
    to: DEACTIVATED,
    requiresReason: true,
    notification: NotificationType.PROFESSIONAL_DEACTIVATED,
    title: 'Conta desativada',
    message: (r) => `Sua conta profissional foi desativada. Motivo: ${r}.`,
  },
  reactivate: {
    from: [SUSPENDED, DEACTIVATED],
    to: APPROVED,
    requiresReason: false,
    notification: NotificationType.PROFESSIONAL_REACTIVATED,
    title: 'Conta reativada',
    message: () => 'Sua conta profissional foi reativada e voltou a aparecer nas buscas.',
  },
};

const STATUS_LABEL: Record<ProfessionalStatus, string> = {
  PENDING_APPROVAL: 'pendente de aprovação',
  APPROVED: 'aprovado',
  REJECTED: 'reprovado',
  SUSPENDED: 'suspenso',
  DEACTIVATED: 'desativado',
};

@Injectable()
export class AdminProfessionalsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly crypto: CryptoService,
    private readonly notifications: NotificationsService,
    private readonly mail: MailService,
  ) {}

  async list(query: AdminProfessionalsQueryDto) {
    const where: Prisma.ProfessionalWhereInput = {
      status: query.status,
      baseCityId: query.cityId,
      categories: query.categoryId ? { some: { categoryId: query.categoryId } } : undefined,
      user: { deletedAt: null },
      OR: query.q
        ? [
            { user: { name: { contains: query.q, mode: 'insensitive' } } },
            { user: { email: { contains: query.q, mode: 'insensitive' } } },
            { profession: { contains: query.q, mode: 'insensitive' } },
          ]
        : undefined,
    };

    const [items, total] = await this.prisma.$transaction([
      this.prisma.professional.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }],
        ...skipTake(query.page, query.pageSize),
        select: {
          id: true,
          slug: true,
          profession: true,
          status: true,
          statusReason: true,
          isAvailable: true,
          ratingAvg: true,
          ratingCount: true,
          completedJobs: true,
          subscriptionStatus: true,
          subscriptionActiveUntil: true,
          createdAt: true,
          baseCity: { select: { id: true, name: true, state: { select: { uf: true } } } },
          user: { select: { id: true, name: true, email: true, phone: true, status: true, avatarUrl: true } },
          categories: { select: { category: { select: { id: true, name: true } } } },
        },
      }),
      this.prisma.professional.count({ where }),
    ]);
    return paginate(items, total, query.page, query.pageSize);
  }

  /** Detalhe completo, incluindo CPF. A visualização de dados pessoais é registrada (LGPD). */
  async detail(admin: AuthUser, id: string, meta: RequestMeta) {
    const professional = await this.prisma.professional.findUnique({
      where: { id },
      select: {
        ...ownProfessionalSelect,
        createdAt: true,
        statusChangedAt: true,
        user: {
          select: {
            id: true,
            name: true,
            email: true,
            phone: true,
            whatsapp: true,
            avatarUrl: true,
            birthDate: true,
            status: true,
            blockedReason: true,
            lastLoginAt: true,
            createdAt: true,
            deletedAt: true,
            cpfEncrypted: true,
            addresses: { where: { deletedAt: null }, select: addressSelect },
          },
        },
      },
    });
    if (!professional) throw new NotFoundException('Profissional não encontrado.');

    const { cpfEncrypted, ...user } = professional.user;
    await this.audit.log({
      actorId: admin.id,
      actorRole: admin.role,
      action: 'PERSONAL_DATA_VIEWED',
      entityType: 'Professional',
      entityId: id,
      meta,
    });
    return { ...professional, user: { ...user, cpf: cpfEncrypted ? this.crypto.decrypt(cpfEncrypted) : null } };
  }

  async update(admin: AuthUser, id: string, dto: AdminUpdateProfessionalDto, meta: RequestMeta) {
    const before = await this.prisma.professional.findFirst({
      where: { id, user: { deletedAt: null } },
      select: {
        profession: true,
        headline: true,
        bio: true,
        priceNote: true,
        isAvailable: true,
        user: { select: { name: true, phone: true, whatsapp: true } },
      },
    });
    if (!before) throw new NotFoundException('Profissional não encontrado.');

    const { name, phone, whatsapp, ...profile } = dto;
    await this.prisma.$transaction(async (tx) => {
      await tx.professional.update({
        where: { id },
        data: { ...profile, user: { update: { name, phone, whatsapp } } },
      });
      const { user: beforeUser, ...beforeProfile } = before;
      const changes = diff({ ...beforeProfile, ...beforeUser }, { ...profile, name, phone, whatsapp });
      await this.audit.log(
        { actorId: admin.id, actorRole: admin.role, action: 'ADMIN_PROFESSIONAL_UPDATED', entityType: 'Professional', entityId: id, ...changes, meta },
        tx,
      );
    });
    return this.detail(admin, id, meta);
  }

  async changeStatus(admin: AuthUser, id: string, dto: ChangeProfessionalStatusDto, meta: RequestMeta) {
    const transition = TRANSITIONS[dto.action];
    if (transition.requiresReason && !dto.reason) {
      throw new BadRequestException('Informe o motivo. Ele será enviado ao profissional.');
    }

    const current = await this.prisma.professional.findFirst({
      where: { id, user: { deletedAt: null } },
      select: { status: true, user: { select: { id: true, name: true, email: true } } },
    });
    if (!current) throw new NotFoundException('Profissional não encontrado.');
    if (!transition.from.includes(current.status)) {
      throw new ConflictException(
        `Não é possível executar "${dto.action}" em um profissional ${STATUS_LABEL[current.status]}.`,
      );
    }

    const now = new Date();
    const updated = await this.prisma.$transaction(async (tx) => {
      // updateMany com o status de origem no filtro evita corrida entre dois admins.
      const result = await tx.professional.updateMany({
        where: { id, status: { in: transition.from } },
        data: {
          status: transition.to,
          statusReason: dto.reason ?? null,
          statusChangedAt: now,
          approvedAt: transition.to === APPROVED && dto.action === 'approve' ? now : undefined,
        },
      });
      if (result.count === 0) throw new ConflictException('O status foi alterado por outra pessoa. Atualize a página.');

      await this.audit.log(
        {
          actorId: admin.id,
          actorRole: admin.role,
          action: `PROFESSIONAL_${dto.action.toUpperCase()}`,
          entityType: 'Professional',
          entityId: id,
          before: { status: current.status },
          after: { status: transition.to, reason: dto.reason ?? null },
          meta,
        },
        tx,
      );
      await this.notifications.create(
        current.user.id,
        transition.notification,
        transition.title,
        transition.message(dto.reason),
        { professionalId: id, status: transition.to },
        tx,
      );
      return tx.professional.findUniqueOrThrow({ where: { id }, select: { id: true, status: true, statusReason: true, statusChangedAt: true } });
    });

    void this.mail.sendStatusNotice(current.user.email, current.user.name, transition.title, transition.message(dto.reason));
    return updated;
  }

  /**
   * Exclusão pelo admin: lógica (deletedAt), preservando contratações e avaliações
   * já registradas (regra 10). Encerra todas as sessões do profissional.
   */
  async remove(admin: AuthUser, id: string, reason: string, meta: RequestMeta) {
    const professional = await this.prisma.professional.findFirst({
      where: { id, user: { deletedAt: null } },
      select: { status: true, userId: true, user: { select: { email: true, name: true } } },
    });
    if (!professional) throw new NotFoundException('Profissional não encontrado.');

    await this.prisma.$transaction(async (tx) => {
      await tx.professional.update({
        where: { id },
        data: { status: DEACTIVATED, statusReason: reason, statusChangedAt: new Date(), isAvailable: false },
      });
      await tx.user.update({
        where: { id: professional.userId },
        data: { status: UserStatus.DELETED, deletedAt: new Date() },
      });
      await tx.refreshToken.updateMany({ where: { userId: professional.userId, revokedAt: null }, data: { revokedAt: new Date() } });
      await this.audit.log(
        {
          actorId: admin.id,
          actorRole: admin.role,
          action: 'PROFESSIONAL_DELETED',
          entityType: 'Professional',
          entityId: id,
          before: { status: professional.status, email: professional.user.email, name: professional.user.name },
          after: { status: DEACTIVATED, userStatus: UserStatus.DELETED, reason },
          meta,
        },
        tx,
      );
    });
    return { ok: true };
  }
}
