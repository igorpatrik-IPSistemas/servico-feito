import { AdminLevel, ProfessionalStatus, UserStatus } from '@prisma/client';
import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsEmail,
  IsEnum,
  IsIn,
  IsInt,
  IsISO8601,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';
import { PaginationQueryDto } from '../../common/dto/pagination.dto';
import { DigitsOnly, NormalizeEmail, Trim } from '../../common/validators/br.validators';

const PHONE_RULE = /^\d{10,11}$/;
const PHONE_MESSAGE = 'Telefone deve ter DDD + número (10 ou 11 dígitos).';

export class AdminProfessionalsQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsEnum(ProfessionalStatus)
  status?: ProfessionalStatus;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  cityId?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  categoryId?: number;
}

export const PROFESSIONAL_ACTIONS = ['approve', 'reject', 'suspend', 'deactivate', 'reactivate'] as const;
export type ProfessionalAction = (typeof PROFESSIONAL_ACTIONS)[number];

export class ChangeProfessionalStatusDto {
  @IsIn(PROFESSIONAL_ACTIONS, { message: `Ação inválida. Use: ${PROFESSIONAL_ACTIONS.join(', ')}` })
  action: ProfessionalAction;

  /** Obrigatório para reprovar, suspender e desativar; enviado ao profissional. */
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(500)
  reason?: string;
}

export class AdminUpdateProfessionalDto {
  @IsOptional() @Trim() @IsString() @MaxLength(150) name?: string;
  @IsOptional() @DigitsOnly() @Matches(PHONE_RULE, { message: PHONE_MESSAGE }) phone?: string;
  @IsOptional() @DigitsOnly() @Matches(PHONE_RULE, { message: PHONE_MESSAGE }) whatsapp?: string;
  @IsOptional() @Trim() @IsString() @IsNotEmpty() @MaxLength(100) profession?: string;
  @IsOptional() @Trim() @IsString() @MaxLength(160) headline?: string;
  @IsOptional() @Trim() @IsString() @MaxLength(2000) bio?: string;
  @IsOptional() @Trim() @IsString() @MaxLength(200) priceNote?: string;
  @IsOptional() @IsBoolean() isAvailable?: boolean;
}

export class AdminCustomersQueryDto extends PaginationQueryDto {
  @IsOptional()
  @IsEnum(UserStatus)
  status?: UserStatus;
}

export class AdminUpdateCustomerDto {
  @IsOptional() @Trim() @IsString() @MaxLength(150) name?: string;
  @IsOptional() @DigitsOnly() @Matches(PHONE_RULE, { message: PHONE_MESSAGE }) phone?: string;
  @IsOptional() @DigitsOnly() @Matches(PHONE_RULE, { message: PHONE_MESSAGE }) whatsapp?: string;
}

export class ReasonDto {
  @Trim()
  @IsString()
  @IsNotEmpty({ message: 'Informe o motivo.' })
  @MaxLength(500)
  reason: string;
}

export class CreateAdministratorDto {
  @Trim() @IsString() @MinLength(3) @MaxLength(150) name: string;
  @NormalizeEmail() @IsEmail({}, { message: 'E-mail inválido.' }) email: string;
  @IsString()
  @Matches(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).{12,128}$/, {
    message: 'Senha de administrador: mínimo 12 caracteres, com maiúscula, minúscula, número e símbolo.',
  })
  password: string;
  @IsEnum(AdminLevel) level: AdminLevel;
}

export class UpdateAdministratorDto {
  @IsEnum(AdminLevel) level: AdminLevel;
}

export class AuditQueryDto extends PaginationQueryDto {
  @IsOptional() @IsUUID() actorId?: string;
  @IsOptional() @IsString() @MaxLength(80) action?: string;
  @IsOptional() @IsString() @MaxLength(60) entityType?: string;
  @IsOptional() @IsString() @MaxLength(64) entityId?: string;
  @IsOptional() @IsISO8601() from?: string;
  @IsOptional() @IsISO8601() to?: string;
}
