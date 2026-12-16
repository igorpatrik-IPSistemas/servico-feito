import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { NotificationType, PriceType, ProfessionalStatus, UserStatus } from '@prisma/client';
import { AuditService, diff } from '../audit/audit.service';
import { ownProfessionalSelect, publicProfessionalSelect } from '../common/selects';
import { AuthUser, RequestMeta } from '../common/types/auth-user';
import { timeToMinutes } from '../common/utils/br.util';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService, Tx } from '../prisma/prisma.service';
import { IncomingFile, StorageService } from '../storage/storage.service';
import {
  CreateServiceDto,
  ReplaceAvailabilityDto,
  ReplaceServiceAreasDto,
  UpdateMyProfessionalDto,
  UpdateServiceDto,
} from './dto/professional.dto';
import { activeSubscriptionWhere } from '../subscriptions/subscription.util';

const MAX_SERVICES = 30;
const MAX_PORTFOLIO = 20;

/** Mantém professionals.minPriceCents (usado para ordenar a busca por preço). */
export async function recomputeMinPrice(tx: Tx, professionalId: string) {
  const agg = await tx.professionalService.aggregate({
    where: { professionalId, isActive: true, deletedAt: null, priceCents: { not: null } },
    _min: { priceCents: true },
  });
  await tx.professional.update({ where: { id: professionalId }, data: { minPriceCents: agg._min.priceCents } });
}

@Injectable()
export class ProfessionalsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
    private readonly storage: StorageService,
  ) {}

  // ---------------------------------------------------------------------------
  // Perfil público
  // ---------------------------------------------------------------------------

  /** Só profissionais APROVADOS com conta ativa aparecem publicamente (regra 8). */
  async getPublicProfile(slug: string) {
    const professional = await this.prisma.professional.findFirst({
      where: { slug, status: ProfessionalStatus.APPROVED, ...activeSubscriptionWhere(), user: { status: UserStatus.ACTIVE, deletedAt: null } },
      select: publicProfessionalSelect,
    });
    if (!professional) throw new NotFoundException('Profissional não encontrado.');
    return professional;
  }

  /** Avaliações visíveis no perfil público. Do cliente, só o primeiro nome e a inicial do sobrenome. */
  async getPublicReviews(slug: string, page: number, pageSize: number) {
    const professional = await this.prisma.professional.findFirst({
      where: { slug, status: ProfessionalStatus.APPROVED, ...activeSubscriptionWhere(), user: { status: UserStatus.ACTIVE, deletedAt: null } },
      select: { id: true },
    });
    if (!professional) throw new NotFoundException('Profissional não encontrado.');
    const where = { professionalId: professional.id, status: 'VISIBLE' as const };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.review.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
        select: {
          id: true,
          rating: true,
          comment: true,
          createdAt: true,
          customer: { select: { user: { select: { name: true, avatarUrl: true } } } },
          booking: { select: { service: { select: { title: true } } } },
        },
      }),
      this.prisma.review.count({ where }),
    ]);
    return {
      items: items.map((r) => {
        const parts = r.customer.user.name.trim().split(/\s+/);
        const shortName = parts.length > 1 ? `${parts[0]} ${parts[parts.length - 1][0]}.` : parts[0];
        return { id: r.id, rating: r.rating, comment: r.comment, createdAt: r.createdAt, customerName: shortName, customerAvatarUrl: r.customer.user.avatarUrl, serviceTitle: r.booking.service?.title ?? null };
      }),
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    };
  }

  // ---------------------------------------------------------------------------
  // Área do profissional
  // ---------------------------------------------------------------------------

  getMine(user: AuthUser) {
    return this.prisma.professional.findUniqueOrThrow({ where: { id: user.professionalId! }, select: ownProfessionalSelect });
  }

  async updateMine(user: AuthUser, dto: UpdateMyProfessionalDto, meta: RequestMeta) {
    const professionalId = user.professionalId!;
    const { name, phone, whatsapp, whatsappOptIn, categoryIds, ...profile } = dto;

    const categories = categoryIds ? [...new Set(categoryIds)] : undefined;
    if (categories) {
      const count = await this.prisma.category.count({ where: { id: { in: categories }, isActive: true } });
      if (count !== categories.length) throw new BadRequestException('Uma ou mais categorias são inválidas ou estão inativas.');
    }

    const before = await this.prisma.professional.findUniqueOrThrow({
      where: { id: professionalId },
      select: {
        profession: true,
        headline: true,
        bio: true,
        priceNote: true,
        isAvailable: true,
        user: { select: { name: true, phone: true, whatsapp: true, whatsappOptIn: true } },
        categories: { select: { categoryId: true } },
      },
    });

    await this.prisma.$transaction(async (tx) => {
      await tx.professional.update({
        where: { id: professionalId },
        data: {
          ...profile,
          user: { update: { name, phone, whatsapp, whatsappOptIn } },
        },
      });

      if (categories) {
        await tx.professionalCategory.deleteMany({ where: { professionalId, categoryId: { notIn: categories } } });
        await tx.professionalCategory.createMany({
          data: categories.map((categoryId) => ({ professionalId, categoryId })),
          skipDuplicates: true,
        });
      }

      const { user: beforeUser, categories: beforeCategories, ...beforeProfile } = before;
      const changes = diff(
        { ...beforeProfile, ...beforeUser, categoryIds: beforeCategories.map((c) => c.categoryId).sort() },
        { ...profile, name, phone, whatsapp, whatsappOptIn, categoryIds: categories?.slice().sort() },
      );
      await this.audit.log(
        {
          actorId: user.id,
          actorRole: user.role,
          action: 'PROFESSIONAL_SELF_UPDATED',
          entityType: 'Professional',
          entityId: professionalId,
          ...changes,
          meta,
        },
        tx,
      );
    });

    return this.getMine(user);
  }

  /** Único caso em que o profissional mexe no próprio status: reenviar um cadastro reprovado. */
  async resubmit(user: AuthUser, meta: RequestMeta) {
    const professionalId = user.professionalId!;
    await this.prisma.$transaction(async (tx) => {
      const result = await tx.professional.updateMany({
        where: { id: professionalId, status: ProfessionalStatus.REJECTED },
        data: { status: ProfessionalStatus.PENDING_APPROVAL, statusReason: null, statusChangedAt: new Date() },
      });
      if (result.count === 0) throw new ConflictException('Só é possível reenviar cadastros reprovados.');
      await this.audit.log(
        {
          actorId: user.id,
          actorRole: user.role,
          action: 'PROFESSIONAL_RESUBMITTED',
          entityType: 'Professional',
          entityId: professionalId,
          before: { status: ProfessionalStatus.REJECTED },
          after: { status: ProfessionalStatus.PENDING_APPROVAL },
          meta,
        },
        tx,
      );
      await this.notifications.notifyAdmins(
        NotificationType.REGISTRATION_RECEIVED,
        'Cadastro reenviado para análise',
        `${user.name} corrigiu o cadastro e aguarda nova análise.`,
        { professionalId },
        tx,
      );
    });
    return this.getMine(user);
  }

  // ---- Serviços oferecidos ----

  async createService(user: AuthUser, dto: CreateServiceDto, meta: RequestMeta) {
    const professionalId = user.professionalId!;
    this.validatePrice(dto.priceType, dto.priceCents);
    await this.assertCategory(dto.categoryId);
    const count = await this.prisma.professionalService.count({ where: { professionalId, deletedAt: null } });
    if (count >= MAX_SERVICES) throw new BadRequestException(`Limite de ${MAX_SERVICES} serviços atingido.`);

    return this.prisma.$transaction(async (tx) => {
      const service = await tx.professionalService.create({
        data: {
          professionalId,
          categoryId: dto.categoryId,
          title: dto.title,
          description: dto.description,
          priceType: dto.priceType,
          priceCents: dto.priceType === PriceType.ON_QUOTE ? null : dto.priceCents,
          isActive: dto.isActive ?? true,
        },
      });
      // A categoria do serviço passa a fazer parte das categorias do profissional.
      await tx.professionalCategory.createMany({
        data: [{ professionalId, categoryId: dto.categoryId }],
        skipDuplicates: true,
      });
      await recomputeMinPrice(tx, professionalId);
      await this.audit.log(
        { actorId: user.id, actorRole: user.role, action: 'SERVICE_CREATED', entityType: 'ProfessionalService', entityId: service.id, after: service, meta },
        tx,
      );
      return service;
    });
  }

  async updateService(user: AuthUser, serviceId: string, dto: UpdateServiceDto, meta: RequestMeta) {
    const before = await this.findOwnService(user, serviceId);
    const priceType = dto.priceType ?? before.priceType;
    const priceCents =
      priceType === PriceType.ON_QUOTE ? null : dto.priceCents !== undefined ? dto.priceCents : before.priceCents;
    this.validatePrice(priceType, priceCents ?? undefined);
    if (dto.categoryId) await this.assertCategory(dto.categoryId);

    return this.prisma.$transaction(async (tx) => {
      const service = await tx.professionalService.update({
        where: { id: serviceId },
        data: { ...dto, priceType, priceCents },
      });
      if (dto.categoryId) {
        await tx.professionalCategory.createMany({
          data: [{ professionalId: before.professionalId, categoryId: dto.categoryId }],
          skipDuplicates: true,
        });
      }
      await recomputeMinPrice(tx, before.professionalId);
      const changes = diff(before, service);
      await this.audit.log(
        { actorId: user.id, actorRole: user.role, action: 'SERVICE_UPDATED', entityType: 'ProfessionalService', entityId: serviceId, ...changes, meta },
        tx,
      );
      return service;
    });
  }

  async deleteService(user: AuthUser, serviceId: string, meta: RequestMeta) {
    await this.findOwnService(user, serviceId);
    await this.prisma.$transaction(async (tx) => {
      await tx.professionalService.update({ where: { id: serviceId }, data: { deletedAt: new Date(), isActive: false } });
      await recomputeMinPrice(tx, user.professionalId!);
      await this.audit.log(
        { actorId: user.id, actorRole: user.role, action: 'SERVICE_DELETED', entityType: 'ProfessionalService', entityId: serviceId, meta },
        tx,
      );
    });
    return { ok: true };
  }

  // ---- Área de atendimento e disponibilidade ----

  async replaceServiceAreas(user: AuthUser, dto: ReplaceServiceAreasDto, meta: RequestMeta) {
    const professionalId = user.professionalId!;
    const unique = new Map<string, { cityId: number; neighborhood: string | null }>();
    for (const a of dto.areas) {
      const neighborhood = a.neighborhood ?? null;
      unique.set(`${a.cityId}|${(neighborhood ?? '').toLowerCase()}`, { cityId: a.cityId, neighborhood });
    }
    const areas = [...unique.values()];
    const cityIds = [...new Set(areas.map((a) => a.cityId))];
    const activeCities = await this.prisma.city.count({ where: { id: { in: cityIds }, isActive: true } });
    if (activeCities !== cityIds.length) throw new BadRequestException('Uma ou mais cidades são inválidas ou não atendidas.');

    await this.prisma.$transaction(async (tx) => {
      await tx.serviceArea.deleteMany({ where: { professionalId } });
      await tx.serviceArea.createMany({ data: areas.map((a) => ({ ...a, professionalId })) });
      await this.audit.log(
        { actorId: user.id, actorRole: user.role, action: 'SERVICE_AREAS_UPDATED', entityType: 'Professional', entityId: professionalId, after: { areas }, meta },
        tx,
      );
    });
    return this.getMine(user);
  }

  async replaceAvailability(user: AuthUser, dto: ReplaceAvailabilityDto, meta: RequestMeta) {
    const professionalId = user.professionalId!;
    const byDay = new Map<number, { start: number; end: number }[]>();
    for (const slot of dto.slots) {
      const start = timeToMinutes(slot.startTime);
      const end = timeToMinutes(slot.endTime);
      if (start >= end) throw new BadRequestException('O horário inicial deve ser anterior ao final.');
      const day = byDay.get(slot.weekday) ?? [];
      if (day.some((s) => start < s.end && end > s.start)) {
        throw new BadRequestException('Há horários sobrepostos no mesmo dia.');
      }
      day.push({ start, end });
      byDay.set(slot.weekday, day);
    }

    await this.prisma.$transaction(async (tx: Tx) => {
      await tx.availabilitySlot.deleteMany({ where: { professionalId } });
      if (dto.slots.length) {
        await tx.availabilitySlot.createMany({ data: dto.slots.map((s) => ({ ...s, professionalId })) });
      }
      await this.audit.log(
        { actorId: user.id, actorRole: user.role, action: 'AVAILABILITY_UPDATED', entityType: 'Professional', entityId: professionalId, after: { slots: dto.slots }, meta },
        tx,
      );
    });
    return this.getMine(user);
  }

  // ---- Fotos: perfil, capa e portfólio ----

  async setAvatar(user: AuthUser, file: IncomingFile | undefined, meta: RequestMeta) {
    const stored = await this.storage.saveImage(file, 'avatars', user.id);
    const before = await this.prisma.user.findUniqueOrThrow({ where: { id: user.id }, select: { avatarUrl: true } });
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id: user.id }, data: { avatarUrl: stored.url } });
      await this.audit.log(
        { actorId: user.id, actorRole: user.role, action: 'AVATAR_UPDATED', entityType: 'User', entityId: user.id, meta },
        tx,
      );
    });
    void this.storage.remove(this.storage.keyFromUrl(before.avatarUrl));
    return this.getMine(user);
  }

  async setCover(user: AuthUser, file: IncomingFile | undefined, meta: RequestMeta) {
    const professionalId = user.professionalId!;
    const stored = await this.storage.saveImage(file, 'covers', professionalId);
    const before = await this.prisma.professional.findUniqueOrThrow({ where: { id: professionalId }, select: { coverUrl: true } });
    await this.prisma.$transaction(async (tx) => {
      await tx.professional.update({ where: { id: professionalId }, data: { coverUrl: stored.url } });
      await this.audit.log(
        { actorId: user.id, actorRole: user.role, action: 'COVER_UPDATED', entityType: 'Professional', entityId: professionalId, meta },
        tx,
      );
    });
    void this.storage.remove(this.storage.keyFromUrl(before.coverUrl));
    return this.getMine(user);
  }

  async addPortfolio(user: AuthUser, file: IncomingFile | undefined, caption: string | undefined, meta: RequestMeta) {
    const professionalId = user.professionalId!;
    const count = await this.prisma.portfolioItem.count({ where: { professionalId } });
    if (count >= MAX_PORTFOLIO) throw new BadRequestException(`Limite de ${MAX_PORTFOLIO} fotos no portfólio.`);
    const stored = await this.storage.saveImage(file, 'portfolio', professionalId);
    await this.prisma.$transaction(async (tx) => {
      const item = await tx.portfolioItem.create({
        data: { professionalId, imageUrl: stored.url, storageKey: stored.key, caption, sortOrder: count },
      });
      await this.audit.log(
        { actorId: user.id, actorRole: user.role, action: 'PORTFOLIO_ADDED', entityType: 'PortfolioItem', entityId: item.id, meta },
        tx,
      );
    });
    return this.getMine(user);
  }

  async removePortfolio(user: AuthUser, itemId: string, meta: RequestMeta) {
    const item = await this.prisma.portfolioItem.findFirst({ where: { id: itemId, professionalId: user.professionalId! } });
    if (!item) throw new NotFoundException('Foto não encontrada.');
    await this.prisma.$transaction(async (tx) => {
      await tx.portfolioItem.delete({ where: { id: itemId } });
      await this.audit.log(
        { actorId: user.id, actorRole: user.role, action: 'PORTFOLIO_REMOVED', entityType: 'PortfolioItem', entityId: itemId, meta },
        tx,
      );
    });
    void this.storage.remove(item.storageKey ?? this.storage.keyFromUrl(item.imageUrl));
    return this.getMine(user);
  }

  // ---- Auxiliares ----

  private validatePrice(priceType: PriceType, priceCents?: number | null) {
    if (priceType !== PriceType.ON_QUOTE && !priceCents) {
      throw new BadRequestException('Informe o preço do serviço ou escolha "orçamento sob consulta".');
    }
  }

  private async assertCategory(categoryId: number) {
    const category = await this.prisma.category.findFirst({ where: { id: categoryId, isActive: true } });
    if (!category) throw new BadRequestException('Categoria inválida ou inativa.');
  }

  private async findOwnService(user: AuthUser, serviceId: string) {
    const service = await this.prisma.professionalService.findFirst({
      where: { id: serviceId, professionalId: user.professionalId!, deletedAt: null },
    });
    if (!service) throw new NotFoundException('Serviço não encontrado.');
    return service;
  }
}
