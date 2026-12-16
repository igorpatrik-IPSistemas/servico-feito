import { Controller, Get, Injectable, Module, Query } from '@nestjs/common';
import { Prisma, ProfessionalStatus, UserStatus } from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import { IsBoolean, IsIn, IsInt, IsOptional, IsString, Length, Matches, Max, MaxLength, Min } from 'class-validator';
import { Public } from '../common/decorators';
import { paginate, skipTake } from '../common/dto/pagination.dto';
import { citySelect } from '../common/selects';
import { onlyDigits } from '../common/utils/br.util';
import { DigitsOnly, Trim } from '../common/validators/br.validators';
import { LocationsModule, LocationsService } from '../locations/locations.module';
import { PrismaService } from '../prisma/prisma.service';
import { activeSubscriptionWhere } from '../subscriptions/subscription.util';

export const SEARCH_SORTS = ['relevance', 'rating', 'reviews', 'price_asc', 'price_desc', 'newest'] as const;
type SearchSort = (typeof SEARCH_SORTS)[number];

export class SearchQueryDto {
  /** Texto livre: nome do profissional, profissão, serviço ou categoria */
  @IsOptional() @Trim() @IsString() @MaxLength(100) q?: string;
  /** Slug da categoria (ex.: "eletricista") */
  @IsOptional() @Trim() @IsString() @MaxLength(90) category?: string;
  @IsOptional() @Type(() => Number) @IsInt() cityId?: number;
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.toUpperCase() : value))
  @IsString()
  @Length(2, 2)
  uf?: string;
  @IsOptional() @Trim() @IsString() @MaxLength(100) neighborhood?: string;
  @IsOptional() @DigitsOnly() @Matches(/^\d{8}$/, { message: 'CEP deve ter 8 dígitos.' }) cep?: string;
  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true' || value === '1')
  @IsBoolean()
  available?: boolean;
  @IsOptional() @IsIn(SEARCH_SORTS) sort?: SearchSort;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page: number = 1;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(50) pageSize: number = 12;
}

const ORDER: Record<SearchSort, Prisma.ProfessionalOrderByWithRelationInput[]> = {
  relevance: [{ isAvailable: 'desc' }, { ratingAvg: 'desc' }, { ratingCount: 'desc' }, { completedJobs: 'desc' }],
  rating: [{ ratingAvg: 'desc' }, { ratingCount: 'desc' }],
  reviews: [{ ratingCount: 'desc' }, { ratingAvg: 'desc' }],
  price_asc: [{ minPriceCents: { sort: 'asc', nulls: 'last' } }, { ratingAvg: 'desc' }],
  price_desc: [{ minPriceCents: { sort: 'desc', nulls: 'last' } }, { ratingAvg: 'desc' }],
  newest: [{ approvedAt: 'desc' }],
};

@Injectable()
export class SearchService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly locations: LocationsService,
  ) {}

  async professionals(query: SearchQueryDto) {
    const and: Prisma.ProfessionalWhereInput[] = [];
    let resolvedLocation: { cityId: number; city: string; uf: string; neighborhood: string | null } | null = null;

    let cityId = query.cityId;
    let neighborhood = query.neighborhood;

    // CEP → cidade (e bairro, para "profissionais próximos")
    if (query.cep && !cityId) {
      const info = await this.locations.lookupCep(onlyDigits(query.cep)).catch(() => null);
      if (info) {
        cityId = info.city.id;
        neighborhood = neighborhood ?? info.neighborhood ?? undefined;
        resolvedLocation = { cityId, city: info.city.name, uf: info.state.uf, neighborhood: info.neighborhood };
      }
    }

    if (cityId) {
      and.push({ OR: [{ baseCityId: cityId }, { serviceAreas: { some: { cityId } } }] });
    } else if (query.uf) {
      and.push({
        OR: [
          { baseCity: { state: { uf: query.uf } } },
          { serviceAreas: { some: { city: { state: { uf: query.uf } } } } },
        ],
      });
    }

    if (neighborhood) {
      // Atende o bairro: área específica com esse bairro OU a cidade inteira.
      and.push({
        serviceAreas: {
          some: {
            ...(cityId ? { cityId } : {}),
            OR: [{ neighborhood: { contains: neighborhood, mode: 'insensitive' } }, { neighborhood: null }],
          },
        },
      });
    }

    if (query.category) {
      and.push({ categories: { some: { category: { slug: query.category, isActive: true } } } });
    }

    if (query.q) {
      const q = query.q;
      and.push({
        OR: [
          { user: { name: { contains: q, mode: 'insensitive' } } },
          { profession: { contains: q, mode: 'insensitive' } },
          { headline: { contains: q, mode: 'insensitive' } },
          { services: { some: { deletedAt: null, isActive: true, title: { contains: q, mode: 'insensitive' } } } },
          { categories: { some: { category: { name: { contains: q, mode: 'insensitive' } } } } },
        ],
      });
    }

    if (query.available) and.push({ isAvailable: true });

    // Regra 8: só aprovados com conta ativa aparecem nas buscas
    // (e, com SUBSCRIPTION_REQUIRED=true, só quem está com a assinatura em dia).
    const where: Prisma.ProfessionalWhereInput = {
      status: ProfessionalStatus.APPROVED,
      ...activeSubscriptionWhere(),
      user: { status: UserStatus.ACTIVE, deletedAt: null },
      AND: and,
    };

    const [items, total] = await this.prisma.$transaction([
      this.prisma.professional.findMany({
        where,
        orderBy: ORDER[query.sort ?? 'relevance'],
        ...skipTake(query.page, query.pageSize),
        select: {
          id: true,
          slug: true,
          profession: true,
          headline: true,
          priceNote: true,
          isAvailable: true,
          ratingAvg: true,
          ratingCount: true,
          completedJobs: true,
          minPriceCents: true,
          baseCity: { select: citySelect },
          user: { select: { name: true, avatarUrl: true } },
          categories: { take: 3, select: { category: { select: { name: true, slug: true } } } },
        },
      }),
      this.prisma.professional.count({ where }),
    ]);

    return { ...paginate(items, total, query.page, query.pageSize), location: resolvedLocation };
  }
}

@Public()
@Controller('search')
export class SearchController {
  constructor(private readonly search: SearchService) {}

  @Get('professionals')
  professionals(@Query() query: SearchQueryDto) {
    return this.search.professionals(query);
  }
}

@Module({
  imports: [LocationsModule],
  controllers: [SearchController],
  providers: [SearchService],
  exports: [SearchService],
})
export class SearchModule {}
