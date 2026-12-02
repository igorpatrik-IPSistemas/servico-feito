import { PartialType } from '@nestjs/mapped-types';
import { AddressType } from '@prisma/client';
import { Type } from 'class-transformer';
import { IsBoolean, IsEnum, IsInt, IsNotEmpty, IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import { DigitsOnly, Trim } from '../validators/br.validators';

export class AddressInputDto {
  @IsOptional()
  @IsEnum(AddressType)
  type?: AddressType;

  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(40)
  label?: string;

  @DigitsOnly()
  @Matches(/^\d{8}$/, { message: 'O CEP deve conter 8 dígitos' })
  cep: string;

  @Trim()
  @IsString()
  @IsNotEmpty({ message: 'Informe a rua' })
  @MaxLength(150)
  street: string;

  @Trim()
  @IsString()
  @IsNotEmpty({ message: 'Informe o número (use "S/N" se não houver)' })
  @MaxLength(20)
  number: string;

  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(100)
  complement?: string;

  @Trim()
  @IsString()
  @IsNotEmpty({ message: 'Informe o bairro' })
  @MaxLength(100)
  neighborhood: string;

  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(150)
  reference?: string;

  /** ID da cidade retornado por GET /locations/cep/:cep */
  @Type(() => Number)
  @IsInt({ message: 'Cidade inválida' })
  cityId: number;

  @IsOptional()
  @IsBoolean()
  isDefault?: boolean;
}

export class UpdateAddressDto extends PartialType(AddressInputDto) {}
