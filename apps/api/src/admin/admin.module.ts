import { Body, Controller, Delete, Get, Module, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { AdminLevel, UserRole } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { AdminLevels, CurrentUser, ReqMeta, Roles } from '../common/decorators';
import { PaginationQueryDto } from '../common/dto/pagination.dto';
import { AuthUser, RequestMeta } from '../common/types/auth-user';
import { AdminProfessionalsService } from './admin-professionals.service';
import { AdminUsersService } from './admin-users.service';
import {
  AdminCustomersQueryDto,
  AdminProfessionalsQueryDto,
  AdminUpdateCustomerDto,
  AdminUpdateProfessionalDto,
  AuditQueryDto,
  ChangeProfessionalStatusDto,
  CreateAdministratorDto,
  ReasonDto,
  UpdateAdministratorDto,
} from './dto/admin.dto';

const { SUPER_ADMIN, ADMIN } = AdminLevel;

/**
 * Painel administrativo — todas as rotas exigem perfil ADMIN.
 * MODERATOR consulta; ADMIN e SUPER_ADMIN alteram; só SUPER_ADMIN gerencia administradores.
 */
@Roles(UserRole.ADMIN)
@Controller('admin/professionals')
export class AdminProfessionalsController {
  constructor(private readonly service: AdminProfessionalsService) {}

  @Get()
  list(@Query() query: AdminProfessionalsQueryDto) {
    return this.service.list(query);
  }

  @Get(':id')
  detail(@CurrentUser() admin: AuthUser, @Param('id', ParseUUIDPipe) id: string, @ReqMeta() meta: RequestMeta) {
    return this.service.detail(admin, id, meta);
  }

  @AdminLevels(SUPER_ADMIN, ADMIN)
  @Patch(':id')
  update(
    @CurrentUser() admin: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AdminUpdateProfessionalDto,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.service.update(admin, id, dto, meta);
  }

  /** approve | reject | suspend | deactivate | reactivate */
  @AdminLevels(SUPER_ADMIN, ADMIN)
  @Post(':id/status')
  changeStatus(
    @CurrentUser() admin: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ChangeProfessionalStatusDto,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.service.changeStatus(admin, id, dto, meta);
  }

  @AdminLevels(SUPER_ADMIN, ADMIN)
  @Delete(':id')
  remove(
    @CurrentUser() admin: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReasonDto,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.service.remove(admin, id, dto.reason, meta);
  }
}

@Roles(UserRole.ADMIN)
@Controller('admin/customers')
export class AdminCustomersController {
  constructor(private readonly service: AdminUsersService) {}

  @Get()
  list(@Query() query: AdminCustomersQueryDto) {
    return this.service.listCustomers(query);
  }

  @Get(':id')
  detail(@CurrentUser() admin: AuthUser, @Param('id', ParseUUIDPipe) id: string, @ReqMeta() meta: RequestMeta) {
    return this.service.customerDetail(admin, id, meta);
  }

  @AdminLevels(SUPER_ADMIN, ADMIN)
  @Patch(':id')
  update(
    @CurrentUser() admin: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AdminUpdateCustomerDto,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.service.updateCustomer(admin, id, dto, meta);
  }
}

/** Bloqueio vale para qualquer perfil (cliente, profissional ou admin). */
@Roles(UserRole.ADMIN)
@AdminLevels(SUPER_ADMIN, ADMIN)
@Controller('admin/users')
export class AdminUsersController {
  constructor(private readonly service: AdminUsersService) {}

  @Post(':id/block')
  block(
    @CurrentUser() admin: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReasonDto,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.service.block(admin, id, dto.reason, meta);
  }

  @Post(':id/unblock')
  unblock(@CurrentUser() admin: AuthUser, @Param('id', ParseUUIDPipe) id: string, @ReqMeta() meta: RequestMeta) {
    return this.service.unblock(admin, id, meta);
  }
}

@Roles(UserRole.ADMIN)
@AdminLevels(SUPER_ADMIN)
@Controller('admin/administrators')
export class AdminAdministratorsController {
  constructor(private readonly service: AdminUsersService) {}

  @Get()
  list(@Query() query: PaginationQueryDto) {
    return this.service.listAdministrators(query);
  }

  @Post()
  create(@CurrentUser() admin: AuthUser, @Body() dto: CreateAdministratorDto, @ReqMeta() meta: RequestMeta) {
    return this.service.createAdministrator(admin, dto, meta);
  }

  @Patch(':id')
  updateLevel(
    @CurrentUser() admin: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateAdministratorDto,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.service.updateAdministratorLevel(admin, id, dto, meta);
  }
}

@Roles(UserRole.ADMIN)
@AdminLevels(SUPER_ADMIN, ADMIN)
@Controller('admin/audit-logs')
export class AdminAuditController {
  constructor(private readonly audit: AuditService) {}

  @Get()
  list(@Query() query: AuditQueryDto) {
    return this.audit.list(query);
  }
}

@Module({
  controllers: [
    AdminProfessionalsController,
    AdminCustomersController,
    AdminUsersController,
    AdminAdministratorsController,
    AdminAuditController,
  ],
  providers: [AdminProfessionalsService, AdminUsersService],
})
export class AdminModule {}
