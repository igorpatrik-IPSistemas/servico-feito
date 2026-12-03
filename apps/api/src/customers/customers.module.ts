import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  Get,
  Injectable,
  Module,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { UserRole } from '@prisma/client';
import { IsBoolean, IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import { AddressesService } from '../addresses/addresses.service';
import { AuditService, diff } from '../audit/audit.service';
import { CryptoService } from '../common/crypto/crypto.service';
import { CurrentUser, ReqMeta, Roles } from '../common/decorators';
import { AddressInputDto, UpdateAddressDto } from '../common/dto/address.dto';
import { safeUserSelect } from '../common/selects';
import { AuthUser, RequestMeta } from '../common/types/auth-user';
import { maskCpf } from '../common/utils/br.util';
import { DigitsOnly, IsCpf, Trim } from '../common/validators/br.validators';
import { PrismaService } from '../prisma/prisma.service';
import { IncomingFile, StorageService } from '../storage/storage.service';
import { UPLOAD_LIMIT } from '../storage/upload-limit';

const PHONE_RULE = /^\d{10,11}$/;
const PHONE_MESSAGE = 'Telefone deve ter DDD + número (10 ou 11 dígitos).';

class UpdateMyCustomerDto {
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(150)
  name?: string;

  @IsOptional()
  @DigitsOnly()
  @Matches(PHONE_RULE, { message: PHONE_MESSAGE })
  phone?: string;

  @IsOptional()
  @DigitsOnly()
  @Matches(PHONE_RULE, { message: PHONE_MESSAGE })
  whatsapp?: string;

  /** Receber avisos do pedido pelo WhatsApp */
  @IsOptional()
  @IsBoolean()
  whatsappOptIn?: boolean;

  /** O CPF pode ser informado uma única vez; depois, só o suporte altera. */
  @IsOptional()
  @DigitsOnly()
  @IsCpf()
  cpf?: string;
}

@Injectable()
export class CustomersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly crypto: CryptoService,
    private readonly audit: AuditService,
    private readonly storage: StorageService,
  ) {}

  async getMine(userId: string) {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { ...safeUserSelect, cpfEncrypted: true, customer: { select: { id: true } } },
    });
    const { cpfEncrypted, ...rest } = user;
    // O próprio cliente vê o CPF mascarado; o valor completo nunca volta pela API pública.
    return { ...rest, cpf: cpfEncrypted ? maskCpf(this.crypto.decrypt(cpfEncrypted)) : null };
  }

  async updateMine(user: AuthUser, dto: UpdateMyCustomerDto, meta: RequestMeta) {
    const before = await this.prisma.user.findUniqueOrThrow({
      where: { id: user.id },
      select: { name: true, phone: true, whatsapp: true, whatsappOptIn: true, cpfHash: true },
    });

    let cpfData: { cpfEncrypted: string; cpfHash: string } | undefined;
    if (dto.cpf) {
      if (before.cpfHash) throw new BadRequestException('O CPF já foi informado. Para alterá-lo, fale com o suporte.');
      const cpfHash = this.crypto.blindIndex(dto.cpf);
      const taken = await this.prisma.user.count({ where: { cpfHash } });
      if (taken) throw new ConflictException('Este CPF já está cadastrado em outra conta.');
      cpfData = { cpfEncrypted: this.crypto.encrypt(dto.cpf), cpfHash };
    }

    const { cpf: _cpf, ...fields } = dto;
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id: user.id }, data: { ...fields, ...cpfData } });
      const { cpfHash: _h, ...beforeFields } = before;
      const changes = diff(beforeFields, fields);
      if (cpfData) changes.after.cpf = 'informado';
      await this.audit.log(
        { actorId: user.id, actorRole: user.role, action: 'CUSTOMER_SELF_UPDATED', entityType: 'User', entityId: user.id, ...changes, meta },
        tx,
      );
    });
    return this.getMine(user.id);
  }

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
    return this.getMine(user.id);
  }
}

@Roles(UserRole.CUSTOMER)
@Controller('customers/me')
export class MyCustomerController {
  constructor(
    private readonly customers: CustomersService,
    private readonly addresses: AddressesService,
  ) {}

  @Get()
  me(@CurrentUser() user: AuthUser) {
    return this.customers.getMine(user.id);
  }

  @Patch()
  update(@CurrentUser() user: AuthUser, @Body() dto: UpdateMyCustomerDto, @ReqMeta() meta: RequestMeta) {
    return this.customers.updateMine(user, dto, meta);
  }

  @Post('avatar')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: UPLOAD_LIMIT } }))
  avatar(@CurrentUser() user: AuthUser, @UploadedFile() file: IncomingFile, @ReqMeta() meta: RequestMeta) {
    return this.customers.setAvatar(user, file, meta);
  }

  @Get('addresses')
  listAddresses(@CurrentUser() user: AuthUser) {
    return this.addresses.list(user.id);
  }

  @Post('addresses')
  createAddress(@CurrentUser() user: AuthUser, @Body() dto: AddressInputDto, @ReqMeta() meta: RequestMeta) {
    return this.addresses.create(user, dto, meta);
  }

  @Patch('addresses/:id')
  updateAddress(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateAddressDto,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.addresses.update(user, id, dto, meta);
  }

  @Delete('addresses/:id')
  deleteAddress(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @ReqMeta() meta: RequestMeta) {
    return this.addresses.remove(user, id, meta);
  }
}

@Module({
  controllers: [MyCustomerController],
  providers: [CustomersService, AddressesService],
})
export class CustomersModule {}
