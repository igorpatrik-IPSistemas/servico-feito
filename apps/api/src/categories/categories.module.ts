import {
  Body,
  ConflictException,
  Controller,
  Get,
  Injectable,
  Module,
  NotFoundException,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { PartialType } from '@nestjs/mapped-types';
import { Prisma, UserRole } from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import { IsBoolean, IsInt, IsNotEmpty, IsOptional, IsString, MaxLength, Min } from 'class-validator';
import { AuditService, diff } from '../audit/audit.service';
import { AdminLevels, CurrentUser, Public, ReqMeta, Roles } from '../common/decorators';
import { PaginationQueryDto, paginate, skipTake } from '../common/dto/pagination.dto';
import { AuthUser, RequestMeta } from '../common/types/auth-user';
import { slugify } from '../common/utils/br.util';
import { Trim } from '../common/validators/br.validators';
import { PrismaService } from '../prisma/prisma.service';

class CreateCategoryDto {
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  name: string;

  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(300)
  description?: string;

  /** Nome do ícone (ex.: "zap", "droplets") ou URL de imagem */
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(200)
  icon?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  sortOrder?: number;
}

class UpdateCategoryDto extends PartialType(CreateCategoryDto) {}

class AdminCategoriesQueryDto extends PaginationQueryDto {
  @IsOptional()
  @Transform(({ value }) => (value === undefined ? undefined : value === true || value === 'true'))
  @IsBoolean()
  active?: boolean;
}

const categorySelect = {
  id: true,
  name: true,
  slug: true,
  description: true,
  icon: true,
  isActive: true,
  sortOrder: true,
} satisfies Prisma.CategorySelect;

@Injectable()
export class CategoriesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  listActive() {
    return this.prisma.category.findMany({
      where: { isActive: true },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      select: { id: true, name: true, slug: true, description: true, icon: true },
    });
  }

  async adminList(query: AdminCategoriesQueryDto) {
    const where: Prisma.CategoryWhereInput = {
      isActive: query.active,
      name: query.q ? { contains: query.q, mode: 'insensitive' } : undefined,
    };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.category.findMany({
        where,
        orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
        ...skipTake(query.page, query.pageSize),
        select: { ...categorySelect, _count: { select: { professionals: true } } },
      }),
      this.prisma.category.count({ where }),
    ]);
    return paginate(items, total, query.page, query.pageSize);
  }

  async create(admin: AuthUser, dto: CreateCategoryDto, meta: RequestMeta) {
    const slug = slugify(dto.name);
    await this.ensureUnique(dto.name, slug);
    return this.prisma.$transaction(async (tx) => {
      const category = await tx.category.create({ data: { ...dto, slug }, select: categorySelect });
      await this.audit.log(
        { actorId: admin.id, actorRole: admin.role, action: 'CATEGORY_CREATED', entityType: 'Category', entityId: String(category.id), after: category, meta },
        tx,
      );
      return category;
    });
  }

  async update(admin: AuthUser, id: number, dto: UpdateCategoryDto, meta: RequestMeta) {
    const before = await this.prisma.category.findUnique({ where: { id }, select: categorySelect });
    if (!before) throw new NotFoundException('Categoria não encontrada.');
    const slug = dto.name ? slugify(dto.name) : undefined;
    if (dto.name && slug) await this.ensureUnique(dto.name, slug, id);

    return this.prisma.$transaction(async (tx) => {
      const category = await tx.category.update({ where: { id }, data: { ...dto, slug }, select: categorySelect });
      const changes = diff(before, category);
      await this.audit.log(
        { actorId: admin.id, actorRole: admin.role, action: 'CATEGORY_UPDATED', entityType: 'Category', entityId: String(id), ...changes, meta },
        tx,
      );
      return category;
    });
  }

  private async ensureUnique(name: string, slug: string, ignoreId?: number) {
    const existing = await this.prisma.category.findFirst({
      where: {
        OR: [{ name: { equals: name, mode: 'insensitive' } }, { slug }],
        id: ignoreId ? { not: ignoreId } : undefined,
      },
    });
    if (existing) throw new ConflictException('Já existe uma categoria com este nome.');
  }
}

@Controller('categories')
export class CategoriesController {
  constructor(private readonly categories: CategoriesService) {}

  @Public()
  @Get()
  list() {
    return this.categories.listActive();
  }
}

/** Categorias não são excluídas (preservam o histórico); desative com isActive=false. */
@Roles(UserRole.ADMIN)
@Controller('admin/categories')
export class AdminCategoriesController {
  constructor(private readonly categories: CategoriesService) {}

  @Get()
  list(@Query() query: AdminCategoriesQueryDto) {
    return this.categories.adminList(query);
  }

  @AdminLevels('SUPER_ADMIN', 'ADMIN')
  @Post()
  create(@CurrentUser() admin: AuthUser, @Body() dto: CreateCategoryDto, @ReqMeta() meta: RequestMeta) {
    return this.categories.create(admin, dto, meta);
  }

  @AdminLevels('SUPER_ADMIN', 'ADMIN')
  @Patch(':id')
  update(
    @CurrentUser() admin: AuthUser,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateCategoryDto,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.categories.update(admin, id, dto, meta);
  }
}

@Module({
  controllers: [CategoriesController, AdminCategoriesController],
  providers: [CategoriesService],
})
export class CategoriesModule {}
