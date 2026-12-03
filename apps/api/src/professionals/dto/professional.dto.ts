import { PartialType } from '@nestjs/mapped-types';
import { PriceType } from '@prisma/client';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { DigitsOnly, Trim } from '../../common/validators/br.validators';

const PHONE_RULE = /^\d{10,11}$/;
const PHONE_MESSAGE = 'Telefone deve ter DDD + número (10 ou 11 dígitos).';
const TIME_RULE = /^([01]\d|2[0-3]):[0-5]\d$/;

/**
 * Campos que o PRÓPRIO profissional pode alterar.
 * Status, aprovação, avaliações, CPF, nascimento e e-mail NÃO estão aqui —
 * com forbidNonWhitelisted, qualquer tentativa de enviá-los é rejeitada (regra 2).
 */
export class UpdateMyProfessionalDto {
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

  @IsOptional()
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  profession?: string;

  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(160)
  headline?: string;

  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(2000)
  bio?: string;

  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(200)
  priceNote?: string;

  /** Receber avisos de novos pedidos pelo WhatsApp */
  @IsOptional()
  @IsBoolean()
  whatsappOptIn?: boolean;

  /** Disponível para novos serviços (o profissional controla; não é o status administrativo). */
  @IsOptional()
  @IsBoolean()
  isAvailable?: boolean;

  @IsOptional()
  @IsArray()
  @ArrayMinSize(1, { message: 'Mantenha pelo menos uma categoria.' })
  @ArrayMaxSize(10)
  @Type(() => Number)
  @IsInt({ each: true })
  categoryIds?: number[];
}

export class CreateServiceDto {
  @Type(() => Number)
  @IsInt()
  categoryId: number;

  @Trim()
  @IsString()
  @IsNotEmpty({ message: 'Informe o título do serviço.' })
  @MaxLength(120)
  title: string;

  @Trim()
  @IsString()
  @IsNotEmpty({ message: 'Descreva o serviço.' })
  @MaxLength(3000)
  description: string;

  @IsEnum(PriceType)
  priceType: PriceType;

  /** Preço em centavos (obrigatório para FIXED/HOURLY; ausente para ON_QUOTE). */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100_000_000)
  priceCents?: number;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class UpdateServiceDto extends PartialType(CreateServiceDto) {}

export class ServiceAreaItemDto {
  @Type(() => Number)
  @IsInt()
  cityId: number;

  /** Vazio = cidade inteira */
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(100)
  neighborhood?: string;
}

export class ReplaceServiceAreasDto {
  @IsArray()
  @ArrayMinSize(1, { message: 'Informe pelo menos uma área de atendimento.' })
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => ServiceAreaItemDto)
  areas: ServiceAreaItemDto[];
}

export class AvailabilitySlotDto {
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(6)
  weekday: number;

  @Matches(TIME_RULE, { message: 'Horário inicial inválido (use HH:mm).' })
  startTime: string;

  @Matches(TIME_RULE, { message: 'Horário final inválido (use HH:mm).' })
  endTime: string;
}

export class ReplaceAvailabilityDto {
  @IsArray()
  @ArrayMaxSize(42)
  @ValidateNested({ each: true })
  @Type(() => AvailabilitySlotDto)
  slots: AvailabilitySlotDto[];
}

export class PortfolioCaptionDto {
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(200)
  caption?: string;
}
