import { Injectable, NotFoundException } from '@nestjs/common';
import { NotificationType, Prisma, UserRole, UserStatus } from '@prisma/client';
import { paginate, skipTake } from '../common/dto/pagination.dto';
import { PrismaService, Tx } from '../prisma/prisma.service';

/**
 * Notificações dentro do app (Etapa 1).
 * O envio push (Expo Push / FCM / APNs) será plugado aqui na Etapa 3,
 * usando a tabela push_tokens.
 */
@Injectable()
export class NotificationsService {
  constructor(private readonly prisma: PrismaService) {}

  async create(
    userId: string,
    type: NotificationType,
    title: string,
    body: string,
    data?: Record<string, unknown>,
    tx?: Tx,
  ) {
    const client = tx ?? this.prisma;
    return client.notification.create({
      data: { userId, type, title, body, data: (data ?? undefined) as Prisma.InputJsonValue | undefined },
    });
  }

  async notifyAdmins(type: NotificationType, title: string, body: string, data?: Record<string, unknown>, tx?: Tx) {
    const client = tx ?? this.prisma;
    const admins = await client.user.findMany({
      where: { role: UserRole.ADMIN, status: UserStatus.ACTIVE, deletedAt: null },
      select: { id: true },
    });
    if (!admins.length) return;
    await client.notification.createMany({
      data: admins.map((a) => ({
        userId: a.id,
        type,
        title,
        body,
        data: (data ?? undefined) as Prisma.InputJsonValue | undefined,
      })),
    });
  }

  async listForUser(userId: string, page: number, pageSize: number, unreadOnly: boolean) {
    const where: Prisma.NotificationWhereInput = { userId, readAt: unreadOnly ? null : undefined };
    const [items, total, unread] = await this.prisma.$transaction([
      this.prisma.notification.findMany({ where, orderBy: { createdAt: 'desc' }, ...skipTake(page, pageSize) }),
      this.prisma.notification.count({ where }),
      this.prisma.notification.count({ where: { userId, readAt: null } }),
    ]);
    return { ...paginate(items, total, page, pageSize), unread };
  }

  async markRead(userId: string, id: string) {
    const result = await this.prisma.notification.updateMany({
      where: { id, userId, readAt: null },
      data: { readAt: new Date() },
    });
    if (result.count === 0) {
      const exists = await this.prisma.notification.count({ where: { id, userId } });
      if (!exists) throw new NotFoundException('Notificação não encontrada.');
    }
    return { ok: true };
  }

  async markAllRead(userId: string) {
    const result = await this.prisma.notification.updateMany({
      where: { userId, readAt: null },
      data: { readAt: new Date() },
    });
    return { updated: result.count };
  }
}
