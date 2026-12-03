import {
  BadGatewayException,
  BadRequestException,
  Body,
  Controller,
  Get,
  Injectable,
  Logger,
  Module,
  NotFoundException,
  Param,
  ParseIntPipe,
  Patch,
  Query,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CitySource, Prisma, UserRole } from '@prisma/client';
import { Transform } from 'class-transformer';
import { IsBoolean, IsOptional, IsString, Length, MaxLength } from 'class-validator';
import { AuditService } from '../audit/audit.service';
import { AdminLevels, CurrentUser, Public, ReqMeta, Roles } from '../common/decorators';
import { PaginationQueryDto, paginate, skipTake } from '../common/dto/pagination.dto';
import { citySelect } from '../common/selects';
import { AuthUser, RequestMeta } from '../common/types/auth-user';
import { formatCep, onlyDigits, slugify } from '../common/utils/br.util';
import { Trim } from '../common/validators/br.validators';
import { PrismaService } from '../prisma/prisma.service';

interface ViaCepResponse {
  cep: string;
  logradouro: string;
  complemento: string;
  bairro: string;
  localidade: string;
  uf: string;
  ibge: string;
  erro?: boolean | string;
}

class CitiesQueryDto {
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.toUpperCase() : value))
  @IsString()
  @Length(2, 2)
  uf?: string;

  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(80)
  q?: string;
}

class AdminCitiesQueryDto extends PaginationQueryDto {
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.toUpperCase() : value))
  @IsString()
  @Length(2, 2)
  uf?: string;

  @IsOptional()
  @Transform(({ value }) => (value === undefined ? undefined : value === true || value === 'true'))
  @IsBoolean()
  active?: boolean;
}

class UpdateCityDto {
  @IsBoolean()
  isActive: boolean;
}

@Injectable()
export class LocationsService {
  private readonly logger = new Logger(LocationsService.name);
  private readonly viaCepUrl: string;
  private readonly autoActivate: boolean;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    config: ConfigService,
  ) {
    this.viaCepUrl = config.get<string>('VIACEP_URL') ?? 'https://viacep.com.br/ws';
    this.autoActivate = (config.get<string>('AUTO_ACTIVATE_NEW_CITIES') ?? 'true') === 'true';
  }

  states() {
    return this.prisma.state.findMany({ orderBy: { name: 'asc' }, select: { id: true, uf: true, name: true } });
  }

  cities(query: CitiesQueryDto) {
    return this.prisma.city.findMany({
      where: {
        isActive: true,
        state: query.uf ? { uf: query.uf } : undefined,
        name: query.q ? { contains: query.q, mode: 'insensitive' } : undefined,
      },
      orderBy: { name: 'asc' },
      take: 100,
      select: citySelect,
    });
  }

  /**
   * Consulta o CEP no ViaCEP e garante que a cidade exista no banco
   * (cidades novas são criadas automaticamente — "inclusão de novas localidades").
   */
  async lookupCep(rawCep: string) {
    const cep = onlyDigits(rawCep);
    if (cep.length !== 8) throw new BadRequestException('O CEP deve conter 8 dígitos.');

    let data: ViaCepResponse;
    try {
      const res = await fetch(`${this.viaCepUrl}/${cep}/json/`, { signal: AbortSignal.timeout(6000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      data = (await res.json()) as ViaCepResponse;
    } catch (error) {
      this.logger.warn(`Falha ao consultar ViaCEP (${cep}): ${(error as Error).message}`);
      throw new BadGatewayException('Não foi possível consultar o CEP agora. Preencha o endereço manualmente.');
    }
    if (data.erro) throw new NotFoundException('CEP não encontrado.');

    const state = await this.prisma.state.findUnique({ where: { uf: data.uf } });
    if (!state) throw new NotFoundException('Estado do CEP não cadastrado.');

    const city = await this.findOrCreateCity(data.localidade, state.id, data.ibge);

    return {
      cep: formatCep(cep),
      street: data.logradouro || null,
      complement: data.complemento || null,
      neighborhood: data.bairro || null,
      city: { id: city.id, name: city.name, isActive: city.isActive },
      state: { uf: state.uf, name: state.name },
    };
  }

  private async findOrCreateCity(name: string, stateId: number, ibgeCode?: string) {
    if (ibgeCode) {
      const byIbge = await this.prisma.city.findUnique({ where: { ibgeCode } });
      if (byIbge) return byIbge;
    }
    const slug = slugify(name);
    const existing = await this.prisma.city.findUnique({ where: { stateId_slug: { stateId, slug } } });
    if (existing) {
      if (!existing.ibgeCode && ibgeCode) {
        return this.prisma.city.update({ where: { id: existing.id }, data: { ibgeCode } });
      }
      return existing;
    }
    try {
      return await this.prisma.city.create({
        data: { name, slug, stateId, ibgeCode: ibgeCode || null, isActive: this.autoActivate, source: CitySource.VIACEP },
      });
    } catch (error) {
      // Corrida: outra requisição criou a mesma cidade ao mesmo tempo.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        return this.prisma.city.findUniqueOrThrow({ where: { stateId_slug: { stateId, slug } } });
      }
      throw error;
    }
  }

  // ---- Administração de cidades ----

  async adminList(query: AdminCitiesQueryDto) {
    const where: Prisma.CityWhereInput = {
      isActive: query.active,
      state: query.uf ? { uf: query.uf } : undefined,
      name: query.q ? { contains: query.q, mode: 'insensitive' } : undefined,
    };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.city.findMany({
        where,
        orderBy: [{ state: { uf: 'asc' } }, { name: 'asc' }],
        ...skipTake(query.page, query.pageSize),
        select: {
          ...citySelect,
          isActive: true,
          source: true,
          ibgeCode: true,
          _count: { select: { professionals: true } },
        },
      }),
      this.prisma.city.count({ where }),
    ]);
    return paginate(items, total, query.page, query.pageSize);
  }

  async adminSetActive(admin: AuthUser, id: number, isActive: boolean, meta: RequestMeta) {
    const before = await this.prisma.city.findUnique({ where: { id } });
    if (!before) throw new NotFoundException('Cidade não encontrada.');
    return this.prisma.$transaction(async (tx) => {
      const city = await tx.city.update({ where: { id }, data: { isActive }, select: { ...citySelect, isActive: true } });
      await this.audit.log(
        {
          actorId: admin.id,
          actorRole: admin.role,
          action: isActive ? 'CITY_ACTIVATED' : 'CITY_DEACTIVATED',
          entityType: 'City',
          entityId: String(id),
          before: { isActive: before.isActive },
          after: { isActive },
          meta,
        },
        tx,
      );
      return city;
    });
  }
}

@Public()
@Controller('locations')
export class LocationsController {
  constructor(private readonly locations: LocationsService) {}

  @Get('states')
  states() {
    return this.locations.states();
  }

  @Get('cities')
  cities(@Query() query: CitiesQueryDto) {
    return this.locations.cities(query);
  }

  @Get('cep/:cep')
  cep(@Param('cep') cep: string) {
    return this.locations.lookupCep(cep);
  }
}

@Roles(UserRole.ADMIN)
@Controller('admin/cities')
export class AdminCitiesController {
  constructor(private readonly locations: LocationsService) {}

  @Get()
  list(@Query() query: AdminCitiesQueryDto) {
    return this.locations.adminList(query);
  }

  @AdminLevels('SUPER_ADMIN', 'ADMIN')
  @Patch(':id')
  update(
    @CurrentUser() admin: AuthUser,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateCityDto,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.locations.adminSetActive(admin, id, dto.isActive, meta);
  }
}

@Module({
  controllers: [LocationsController, AdminCitiesController],
  providers: [LocationsService],
  exports: [LocationsService],
})
export class LocationsModule {}
