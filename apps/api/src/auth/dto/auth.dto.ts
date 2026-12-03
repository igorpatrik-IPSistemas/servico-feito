import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  Equals,
  IsArray,
  IsBoolean,
  IsDateString,
  IsEmail,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { AddressInputDto } from '../../common/dto/address.dto';
import { DigitsOnly, IsCpf, NormalizeEmail, Trim } from '../../common/validators/br.validators';

const PASSWORD_RULE = /^(?=.*[A-Za-z])(?=.*\d).{8,128}$/;
const PASSWORD_MESSAGE = 'A senha deve ter de 8 a 128 caracteres, com letras e números.';
const PHONE_RULE = /^\d{10,11}$/;
const PHONE_MESSAGE = 'Telefone deve ter DDD + número (10 ou 11 dígitos).';

export class RegisterCustomerDto {
  @Trim()
  @IsString()
  @MinLength(3, { message: 'Informe o nome completo.' })
  @MaxLength(150)
  name: string;

  @NormalizeEmail()
  @IsEmail({}, { message: 'E-mail inválido.' })
  @MaxLength(180)
  email: string;

  @IsString()
  @Matches(PASSWORD_RULE, { message: PASSWORD_MESSAGE })
  password: string;

  @IsOptional()
  @DigitsOnly()
  @Matches(PHONE_RULE, { message: PHONE_MESSAGE })
  phone?: string;

  @IsOptional()
  @DigitsOnly()
  @Matches(PHONE_RULE, { message: PHONE_MESSAGE })
  whatsapp?: string;

  /** CPF é opcional para clientes ("quando necessário"). */
  @IsOptional()
  @DigitsOnly()
  @IsCpf()
  cpf?: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => AddressInputDto)
  address?: AddressInputDto;

  /** Aceita receber avisos automáticos pelo WhatsApp */
  @IsOptional()
  @IsBoolean()
  whatsappOptIn?: boolean;

  @Equals(true, { message: 'É necessário aceitar os Termos de Uso e a Política de Privacidade.' })
  acceptTerms: boolean;
}

export class RegisterProfessionalDto {
  @Trim()
  @IsString()
  @MinLength(3, { message: 'Informe o nome completo.' })
  @MaxLength(150)
  name: string;

  @DigitsOnly()
  @IsCpf()
  cpf: string;

  @IsDateString({ strict: true }, { message: 'Data de nascimento inválida (use AAAA-MM-DD).' })
  birthDate: string;

  @NormalizeEmail()
  @IsEmail({}, { message: 'E-mail inválido.' })
  @MaxLength(180)
  email: string;

  @IsString()
  @Matches(PASSWORD_RULE, { message: PASSWORD_MESSAGE })
  password: string;

  @DigitsOnly()
  @Matches(PHONE_RULE, { message: PHONE_MESSAGE })
  phone: string;

  @IsOptional()
  @DigitsOnly()
  @Matches(PHONE_RULE, { message: PHONE_MESSAGE })
  whatsapp?: string;

  @Trim()
  @IsString()
  @IsNotEmpty({ message: 'Informe sua profissão ou especialidade.' })
  @MaxLength(100)
  profession: string;

  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(2000)
  bio?: string;

  @IsArray()
  @ArrayMinSize(1, { message: 'Escolha pelo menos uma categoria de serviço.' })
  @ArrayMaxSize(10, { message: 'Escolha no máximo 10 categorias.' })
  @Type(() => Number)
  @IsInt({ each: true })
  categoryIds: number[];

  @ValidateNested()
  @Type(() => AddressInputDto)
  address: AddressInputDto;

  /** Aceita receber avisos automáticos pelo WhatsApp */
  @IsOptional()
  @IsBoolean()
  whatsappOptIn?: boolean;

  @Equals(true, { message: 'É necessário aceitar os Termos de Uso e a Política de Privacidade.' })
  acceptTerms: boolean;
}

export class LoginDto {
  @NormalizeEmail()
  @IsEmail({}, { message: 'E-mail inválido.' })
  email: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  password: string;
}

export class RefreshDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  refreshToken: string;
}

export class ForgotPasswordDto {
  @NormalizeEmail()
  @IsEmail({}, { message: 'E-mail inválido.' })
  email: string;
}

export class ResetPasswordDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  token: string;

  @IsString()
  @Matches(PASSWORD_RULE, { message: PASSWORD_MESSAGE })
  password: string;
}

export class ChangePasswordDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  currentPassword: string;

  @IsString()
  @Matches(PASSWORD_RULE, { message: PASSWORD_MESSAGE })
  newPassword: string;
}
