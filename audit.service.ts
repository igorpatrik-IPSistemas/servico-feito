import { Global, Injectable, Module } from '@nestjs/common';
import { Prisma, UserRole } from '@prisma/client';
import { paginate, skipTake } from '../common/dto/pagination.dto';
import { RequestMeta } from '../common/types/auth-user';
import { PrismaService, Tx } from '../prisma/prisma.service';

export interface AuditEntry {
  actorId?: string | null;
  actorRole?: UserRole | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  before?: Record<string, unknown> | null;
  after?: Record<string, unknown> | null;
  meta?: RequestMeta;
}

export interface AuditQuery {
  page: number;
  pageSize: number;
  actorId?: string;
  action?: string;
  entityType?: string;
  entityId?: string;
  from?: string;
  to?: string;
}

/** Campos que nunca entram no log, mesmo em snapshots de antes/depois. */
const REDACTED_KEYS = new Set(['passwordHash', 'cpfEncrypted', 'cpfHash', 'tokenHash', 'password']);

function sanitize(value: Record<string, unknown> | null | undefined): Prisma.InputJsonValue | undefined {
  if (!value) return undefined;
  const clean = JSON.parse(
    JSON.stringify(value, (key, v) => (REDACTED_KEYS.has(key) ? '[removido]' : v)),
  ) as Prisma.InputJsonValue;
  return clean;
}

/** Retorna somente os campos alterados, no formato { before, after }. */
export function diff(
  before: Record<string, unknown>,
  after: Record<string, unknown>,
): { before: Record<string, unknown>; after: Record<string, unknown> } {
  const b: Record<string, unknown> = {};
  const a: Record<string, unknown> = {};
  for (const key of Object.keys(after)) {
    if (after[key] === undefined) continue;
    if (JSON.stringify(before[key]) !== JSON.stringify(after[key])) {
      b[key] = before[key];
      a[key] = after[key];
    }
  }
  return { before: b, after: a };
}

@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  /** Grava um registro de auditoria. Passe `tx` para gravar na mesma transação da alteração. */
  async log(entry: AuditEntry, tx?: Tx): Promise<void> {
    const client = tx ?? this.prisma;
    await client.auditLog.create({
      data: {
        actorId: entry.actorId ?? null,
        actorRole: entry.actorRole ?? null,
        action: entry.action,
        entityType: entry.entityType,
        entityId: entry.entityId ?? null,
        before: sanitize(entry.before),
        after: sanitize(entry.after),
        ip: entry.meta?.ip?.slice(0, 64),
        userAgent: entry.meta?.userAgent?.slice(0, 300),
      },
    });
  }

  async list(query: AuditQuery) {
    const where: Prisma.AuditLogWhereInput = {
      actorId: query.actorId,
      action: query.action,
      entityType: query.entityType,
      entityId: query.entityId,
      createdAt:
        query.from || query.to
          ? { gte: query.from ? new Date(query.from) : undefined, lte: query.to ? new Date(query.to) : undefined }
          : undefined,
    };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.auditLog.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        ...skipTake(query.page, query.pageSize),
        include: { actor: { select: { id: true, name: true, email: true, role: true } } },
      }),
      this.prisma.auditLog.count({ where }),
    ]);
    return paginate(items, total, query.page, query.pageSize);
  }
}

@Global()
@Module({
  providers: [AuditService],
  exports: [AuditService],
})
export class AuditModule {}
