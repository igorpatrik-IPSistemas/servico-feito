import {
  Body,
  Controller,
  Delete,
  Get,
  Module,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { UserRole } from '@prisma/client';
import { AddressesService } from '../addresses/addresses.service';
import {
  CurrentUser,
  PROFESSIONAL_EDITABLE_STATUSES,
  ProfessionalStatuses,
  Public,
  ReqMeta,
  Roles,
} from '../common/decorators';
import { AddressInputDto, UpdateAddressDto } from '../common/dto/address.dto';
import { PaginationQueryDto } from '../common/dto/pagination.dto';
import { AuthUser, RequestMeta } from '../common/types/auth-user';
import { IncomingFile } from '../storage/storage.service';
import { UPLOAD_LIMIT } from '../storage/upload-limit';
import {
  CreateServiceDto,
  PortfolioCaptionDto,
  ReplaceAvailabilityDto,
  ReplaceServiceAreasDto,
  UpdateMyProfessionalDto,
  UpdateServiceDto,
} from './dto/professional.dto';
import { ProfessionalsService } from './professionals.service';

/**
 * Área do profissional. Leitura liberada em qualquer status; alterações só
 * em PENDING_APPROVAL, APPROVED ou REJECTED (suspensos/desativados ficam bloqueados).
 */
@Roles(UserRole.PROFESSIONAL)
@Controller('professionals/me')
export class MyProfessionalController {
  constructor(
    private readonly professionals: ProfessionalsService,
    private readonly addresses: AddressesService,
  ) {}

  @Get()
  me(@CurrentUser() user: AuthUser) {
    return this.professionals.getMine(user);
  }

  @ProfessionalStatuses(...PROFESSIONAL_EDITABLE_STATUSES)
  @Patch()
  update(@CurrentUser() user: AuthUser, @Body() dto: UpdateMyProfessionalDto, @ReqMeta() meta: RequestMeta) {
    return this.professionals.updateMine(user, dto, meta);
  }

  @Post('resubmit')
  resubmit(@CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.professionals.resubmit(user, meta);
  }

  // ---- Fotos (multipart/form-data, campo "file") ----

  @ProfessionalStatuses(...PROFESSIONAL_EDITABLE_STATUSES)
  @Post('avatar')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: UPLOAD_LIMIT } }))
  avatar(@CurrentUser() user: AuthUser, @UploadedFile() file: IncomingFile, @ReqMeta() meta: RequestMeta) {
    return this.professionals.setAvatar(user, file, meta);
  }

  @ProfessionalStatuses(...PROFESSIONAL_EDITABLE_STATUSES)
  @Post('cover')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: UPLOAD_LIMIT } }))
  cover(@CurrentUser() user: AuthUser, @UploadedFile() file: IncomingFile, @ReqMeta() meta: RequestMeta) {
    return this.professionals.setCover(user, file, meta);
  }

  @ProfessionalStatuses(...PROFESSIONAL_EDITABLE_STATUSES)
  @Post('portfolio')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: UPLOAD_LIMIT } }))
  addPortfolio(
    @CurrentUser() user: AuthUser,
    @UploadedFile() file: IncomingFile,
    @Body() dto: PortfolioCaptionDto,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.professionals.addPortfolio(user, file, dto.caption, meta);
  }

  @ProfessionalStatuses(...PROFESSIONAL_EDITABLE_STATUSES)
  @Delete('portfolio/:id')
  removePortfolio(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @ReqMeta() meta: RequestMeta) {
    return this.professionals.removePortfolio(user, id, meta);
  }

  // ---- Serviços ----

  @ProfessionalStatuses(...PROFESSIONAL_EDITABLE_STATUSES)
  @Post('services')
  createService(@CurrentUser() user: AuthUser, @Body() dto: CreateServiceDto, @ReqMeta() meta: RequestMeta) {
    return this.professionals.createService(user, dto, meta);
  }

  @ProfessionalStatuses(...PROFESSIONAL_EDITABLE_STATUSES)
  @Patch('services/:id')
  updateService(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateServiceDto,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.professionals.updateService(user, id, dto, meta);
  }

  @ProfessionalStatuses(...PROFESSIONAL_EDITABLE_STATUSES)
  @Delete('services/:id')
  deleteService(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @ReqMeta() meta: RequestMeta) {
    return this.professionals.deleteService(user, id, meta);
  }

  // ---- Área de atendimento e horários ----

  @ProfessionalStatuses(...PROFESSIONAL_EDITABLE_STATUSES)
  @Put('service-areas')
  serviceAreas(@CurrentUser() user: AuthUser, @Body() dto: ReplaceServiceAreasDto, @ReqMeta() meta: RequestMeta) {
    return this.professionals.replaceServiceAreas(user, dto, meta);
  }

  @ProfessionalStatuses(...PROFESSIONAL_EDITABLE_STATUSES)
  @Put('availability')
  availability(@CurrentUser() user: AuthUser, @Body() dto: ReplaceAvailabilityDto, @ReqMeta() meta: RequestMeta) {
    return this.professionals.replaceAvailability(user, dto, meta);
  }

  // ---- Endereços (privados; nunca aparecem no perfil público) ----

  @Get('addresses')
  listAddresses(@CurrentUser() user: AuthUser) {
    return this.addresses.list(user.id);
  }

  @ProfessionalStatuses(...PROFESSIONAL_EDITABLE_STATUSES)
  @Post('addresses')
  createAddress(@CurrentUser() user: AuthUser, @Body() dto: AddressInputDto, @ReqMeta() meta: RequestMeta) {
    return this.addresses.create(user, dto, meta);
  }

  @ProfessionalStatuses(...PROFESSIONAL_EDITABLE_STATUSES)
  @Patch('addresses/:id')
  updateAddress(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateAddressDto,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.addresses.update(user, id, dto, meta);
  }

  @ProfessionalStatuses(...PROFESSIONAL_EDITABLE_STATUSES)
  @Delete('addresses/:id')
  deleteAddress(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @ReqMeta() meta: RequestMeta) {
    return this.addresses.remove(user, id, meta);
  }
}

/** Perfil público: sem CPF, telefone, e-mail ou endereço. */
@Public()
@Controller('professionals')
export class PublicProfessionalsController {
  constructor(private readonly professionals: ProfessionalsService) {}

  @Get(':slug')
  profile(@Param('slug') slug: string) {
    return this.professionals.getPublicProfile(slug);
  }

  @Get(':slug/reviews')
  reviews(@Param('slug') slug: string, @Query() query: PaginationQueryDto) {
    return this.professionals.getPublicReviews(slug, query.page, Math.min(query.pageSize, 20));
  }
}

@Module({
  // A ordem importa: /professionals/me precisa ser registrado antes de /professionals/:slug
  controllers: [MyProfessionalController, PublicProfessionalsController],
  providers: [ProfessionalsService, AddressesService],
  exports: [ProfessionalsService],
})
export class ProfessionalsModule {}
