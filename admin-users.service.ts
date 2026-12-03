import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { AdminLevel, NotificationType, Prisma, UserRole, UserStatus } from '@prisma/client';
import * as argon2 from 'argon2';
import { AuditService, diff } from '../audit/audit.service';
import { CryptoService } from '../common/crypto/crypto.service';
import { PaginationQueryDto, paginate, skipTake } from '../common/dto/pagination.dto';
import { addressSelect } from '../common/selects';
import { AuthUser, RequestMeta } from '../common/types/auth-user';
import { MailService } from '../mail/mail.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import {
  AdminCustomersQueryDto,
  AdminUpdateCustomerDto,
  CreateAdministratorDto,
  UpdateAdministratorDto,
} from './dto/admin.dto';

@Injectable()
export class AdminUsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly crypto: CryptoService,
    private readonly notifications: NotificationsService,
    private readonly mail: MailService,
  ) {}

  // ---------------------------------------------------------------------------
  // Clientes
  // ---------------------------------------------------------------------------

  async listCustomers(query: AdminCustomersQueryDto) {
    const where: Prisma.UserWhereInput = {
      role: UserRole.CUSTOMER,
      status: query.status ?? { not: UserStatus.DELETED },
      OR: query.q
        ? [
            { name: { contains: query.q, mode: 'insensitive' } },
            { email: { contains: query.q, mode: 'insensitive' } },
            { phone: { contains: query.q } },
          ]
        : undefined,
    };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.user.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        ...skipTake(query.page, query.pageSize),
        select: {
          id: true,
          name: true,
          email: true,
          phone: true,
          status: true,
          blockedReason: true,
          createdAt: true,
          lastLoginAt: true,
          customer: { select: { id: true, _count: { select: { bookings: true } } } },
        },
      }),
      this.prisma.user.count({ where }),
    ]);
    return paginate(items, total, query.page, query.pageSize);
  }

  async customerDetail(admin: AuthUser, userId: string, meta: RequestMeta) {
    const user = await this.prisma.user.findFirst({
      where: { id: userId, role: UserRole.CUSTOMER },
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        whatsapp: true,
        avatarUrl: true,
        status: true,
        blockedReason: true,
        createdAt: true,
        lastLoginAt: true,
        deletedAt: true,
        cpfEncrypted: true,
        customer: { select: { id: true } },
        addresses: { where: { deletedAt: null }, select: addressSelect },
      },
    });
    if (!user) throw new NotFoundException('Cliente não encontrado.');
    await this.audit.log({
      actorId: admin.id,
      actorRole: admin.role,
      action: 'PERSONAL_DATA_VIEWED',
      entityType: 'User',
      entityId: userId,
      meta,
    });
    const { cpfEncrypted, ...rest } = user;
    return { ...rest, cpf: cpfEncrypted ? this.crypto.decrypt(cpfEncrypted) : null };
  }

  async updateCustomer(admin: AuthUser, userId: string, dto: AdminUpdateCustomerDto, meta: RequestMeta) {
    const before = await this.prisma.user.findFirst({
      where: { id: userId, role: UserRole.CUSTOMER, deletedAt: null },
      select: { name: true, phone: true, whatsapp: true },
    });
    if (!before) throw new NotFoundException('Cliente não encontrado.');
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id: userId }, data: dto });
      await this.audit.log(
        { actorId: admin.id, actorRole: admin.role, action: 'ADMIN_CUSTOMER_UPDATED', entityType: 'User', entityId: userId, ...diff(before, { ...dto }), meta },
        tx,
      );
    });
    return this.customerDetail(admin, userId, meta);
  }

  // ---------------------------------------------------------------------------
  // Bloqueio de usuários (qualquer perfil)
  // ---------------------------------------------------------------------------

  async block(admin: AuthUser, userId: string, reason: string, meta: RequestMeta) {
    if (userId === admin.id) throw new BadRequestException('Você não pode bloquear a própria conta.');
    const user = await this.findManageableUser(admin, userId);
    if (user.status === UserStatus.BLOCKED) throw new BadRequestException('Usuário já está bloqueado.');

    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id: userId }, data: { status: UserStatus.BLOCKED, blockedReason: reason } });
      await tx.refreshToken.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });
      await this.audit.log(
        {
          actorId: admin.id,
          actorRole: admin.role,
          action: 'USER_BLOCKED',
          entityType: 'User',
          entityId: userId,
          before: { status: user.status },
          after: { status: UserStatus.BLOCKED, reason },
          meta,
        },
        tx,
      );
      await this.notifications.create(userId, NotificationType.ACCOUNT_BLOCKED, 'Conta bloqueada', `Motivo: ${reason}`, undefined, tx);
    });
    void this.mail.sendStatusNotice(user.email, user.name, 'Conta bloqueada', `Sua conta foi bloqueada. Motivo: ${reason}.`);
    return { ok: true };
  }

  async unblock(admin: AuthUser, userId: string, meta: RequestMeta) {
    const user = await this.findManageableUser(admin, userId);
    if (user.status !== UserStatus.BLOCKED) throw new BadRequestException('Usuário não está bloqueado.');
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: userId },
        data: { status: UserStatus.ACTIVE, blockedReason: null, failedLoginCount: 0, lockedUntil: null },
      });
      await this.audit.log(
        {
          actorId: admin.id,
          actorRole: admin.role,
          action: 'USER_UNBLOCKED',
          entityType: 'User',
          entityId: userId,
          before: { status: UserStatus.BLOCKED },
          after: { status: UserStatus.ACTIVE },
          meta,
        },
        tx,
      );
    });
    return { ok: true };
  }

  // ---------------------------------------------------------------------------
  // Administradores (somente SUPER_ADMIN altera)
  // ---------------------------------------------------------------------------

  async listAdministrators(query: PaginationQueryDto) {
    const where: Prisma.AdministratorWhereInput = {
      user: {
        deletedAt: null,
        OR: query.q
          ? [{ name: { contains: query.q, mode: 'insensitive' } }, { email: { contains: query.q, mode: 'insensitive' } }]
          : undefined,
      },
    };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.administrator.findMany({
        where,
        orderBy: { createdAt: 'asc' },
        ...skipTake(query.page, query.pageSize),
        select: {
          id: true,
          level: true,
          createdAt: true,
          user: { select: { id: true, name: true, email: true, status: true, lastLoginAt: true } },
        },
      }),
      this.prisma.administrator.count({ where }),
    ]);
    return paginate(items, total, query.page, query.pageSize);
  }

  async createAdministrator(admin: AuthUser, dto: CreateAdministratorDto, meta: RequestMeta) {
    const exists = await this.prisma.user.count({ where: { email: dto.email } });
    if (exists) throw new BadRequestException('Este e-mail já está cadastrado.');
    const passwordHash = await argon2.hash(dto.password, { type: argon2.argon2id });

    return this.prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          role: UserRole.ADMIN,
          name: dto.name,
          email: dto.email,
          passwordHash,
          administrator: { create: { level: dto.level } },
        },
        select: { id: true, name: true, email: true, administrator: { select: { id: true, level: true } } },
      });
      await this.audit.log(
        {
          actorId: admin.id,
          actorRole: admin.role,
          action: 'ADMIN_CREATED',
          entityType: 'Administrator',
          entityId: user.administrator!.id,
          after: { email: user.email, level: dto.level },
          meta,
        },
        tx,
      );
      return user;
    });
  }

  async updateAdministratorLevel(admin: AuthUser, administratorId: string, dto: UpdateAdministratorDto, meta: RequestMeta) {
    const target = await this.prisma.administrator.findUnique({ where: { id: administratorId } });
    if (!target) throw new NotFoundException('Administrador não encontrado.');
    if (target.userId === admin.id) throw new BadRequestException('Você não pode alterar o próprio nível.');

    if (target.level === AdminLevel.SUPER_ADMIN && dto.level !== AdminLevel.SUPER_ADMIN) {
      const supers = await this.prisma.administrator.count({
        where: { level: AdminLevel.SUPER_ADMIN, user: { status: UserStatus.ACTIVE, deletedAt: null } },
      });
      if (supers <= 1) throw new BadRequestException('A plataforma precisa de pelo menos um super administrador.');
    }

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.administrator.update({ where: { id: administratorId }, data: { level: dto.level } });
      await this.audit.log(
        {
          actorId: admin.id,
          actorRole: admin.role,
          action: 'ADMIN_LEVEL_CHANGED',
          entityType: 'Administrator',
          entityId: administratorId,
          before: { level: target.level },
          after: { level: dto.level },
          meta,
        },
        tx,
      );
      return updated;
    });
  }

  /** Só SUPER_ADMIN pode bloquear/desbloquear outros administradores. */
  private async findManageableUser(admin: AuthUser, userId: string) {
    const user = await this.prisma.user.findFirst({
      where: { id: userId, deletedAt: null },
      select: { id: true, role: true, status: true, name: true, email: true },
    });
    if (!user) throw new NotFoundException('Usuário não encontrado.');
    if (user.role === UserRole.ADMIN && admin.adminLevel !== AdminLevel.SUPER_ADMIN) {
      throw new ForbiddenException('Somente o super administrador pode gerenciar outros administradores.');
    }
    return user;
  }
}
