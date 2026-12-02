import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { AddressType } from '@prisma/client';
import { AuditService, diff } from '../audit/audit.service';
import { toAddressData } from '../auth/auth.service';
import { AddressInputDto, UpdateAddressDto } from '../common/dto/address.dto';
import { addressSelect } from '../common/selects';
import { AuthUser, RequestMeta } from '../common/types/auth-user';
import { PrismaService } from '../prisma/prisma.service';

const MAX_ADDRESSES = 10;

/** Endereços do próprio usuário (cliente ou profissional). Sempre filtrados por userId. */
@Injectable()
export class AddressesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  list(userId: string) {
    return this.prisma.address.findMany({
      where: { userId, deletedAt: null },
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
      select: addressSelect,
    });
  }

  async create(user: AuthUser, dto: AddressInputDto, meta: RequestMeta) {
    await this.assertCity(dto.cityId);
    const count = await this.prisma.address.count({ where: { userId: user.id, deletedAt: null } });
    if (count >= MAX_ADDRESSES) throw new BadRequestException(`Limite de ${MAX_ADDRESSES} endereços atingido.`);

    const makeDefault = dto.isDefault === true || count === 0;
    const fallbackType = user.role === 'PROFESSIONAL' ? AddressType.BUSINESS : AddressType.RESIDENTIAL;

    return this.prisma.$transaction(async (tx) => {
      if (makeDefault) {
        await tx.address.updateMany({ where: { userId: user.id, isDefault: true }, data: { isDefault: false } });
      }
      const address = await tx.address.create({
        data: { ...toAddressData(dto, fallbackType), userId: user.id, isDefault: makeDefault },
        select: addressSelect,
      });
      await this.audit.log(
        { actorId: user.id, actorRole: user.role, action: 'ADDRESS_CREATED', entityType: 'Address', entityId: address.id, meta },
        tx,
      );
      return address;
    });
  }

  async update(user: AuthUser, id: string, dto: UpdateAddressDto, meta: RequestMeta) {
    const before = await this.prisma.address.findFirst({ where: { id, userId: user.id, deletedAt: null } });
    if (!before) throw new NotFoundException('Endereço não encontrado.');
    if (dto.cityId) await this.assertCity(dto.cityId);

    return this.prisma.$transaction(async (tx) => {
      if (dto.isDefault) {
        await tx.address.updateMany({ where: { userId: user.id, isDefault: true, id: { not: id } }, data: { isDefault: false } });
      }
      const { isDefault, ...fields } = dto;
      const address = await tx.address.update({
        where: { id },
        data: { ...fields, isDefault: isDefault === true ? true : undefined },
        select: addressSelect,
      });
      const changes = diff(before as unknown as Record<string, unknown>, fields as Record<string, unknown>);
      await this.audit.log(
        { actorId: user.id, actorRole: user.role, action: 'ADDRESS_UPDATED', entityType: 'Address', entityId: id, ...changes, meta },
        tx,
      );
      return address;
    });
  }

  /** Exclusão lógica: o endereço pode estar ligado a contratações antigas. */
  async remove(user: AuthUser, id: string, meta: RequestMeta) {
    const address = await this.prisma.address.findFirst({ where: { id, userId: user.id, deletedAt: null } });
    if (!address) throw new NotFoundException('Endereço não encontrado.');
    if (user.role === 'PROFESSIONAL') {
      const remaining = await this.prisma.address.count({ where: { userId: user.id, deletedAt: null } });
      if (remaining <= 1) throw new BadRequestException('O profissional precisa manter pelo menos um endereço.');
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.address.update({ where: { id }, data: { deletedAt: new Date(), isDefault: false } });
      if (address.isDefault) {
        const next = await tx.address.findFirst({
          where: { userId: user.id, deletedAt: null },
          orderBy: { createdAt: 'asc' },
        });
        if (next) await tx.address.update({ where: { id: next.id }, data: { isDefault: true } });
      }
      await this.audit.log(
        { actorId: user.id, actorRole: user.role, action: 'ADDRESS_DELETED', entityType: 'Address', entityId: id, meta },
        tx,
      );
    });
    return { ok: true };
  }

  private async assertCity(cityId: number) {
    const city = await this.prisma.city.findUnique({ where: { id: cityId }, select: { isActive: true } });
    if (!city) throw new BadRequestException('Cidade não encontrada. Consulte o CEP novamente.');
    if (!city.isActive) throw new BadRequestException('Esta cidade ainda não é atendida pela plataforma.');
  }
}
