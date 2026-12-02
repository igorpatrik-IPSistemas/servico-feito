import { Transform } from 'class-transformer';
import { registerDecorator, ValidationOptions } from 'class-validator';
import { isValidCpf, onlyDigits } from '../utils/br.util';

/** Valida CPF (dígitos verificadores). Use junto com @DigitsOnly(). */
export function IsCpf(options?: ValidationOptions) {
  return (object: object, propertyName: string) =>
    registerDecorator({
      name: 'isCpf',
      target: object.constructor,
      propertyName,
      options: { message: 'CPF inválido', ...options },
      validator: {
        validate: (value: unknown) => typeof value === 'string' && isValidCpf(value),
      },
    });
}

/** Mantém apenas dígitos (CPF, CEP, telefone). */
export const DigitsOnly = () =>
  Transform(({ value }) => (typeof value === 'string' ? onlyDigits(value) : value));

/** Remove espaços nas pontas; string vazia vira undefined. */
export const Trim = () =>
  Transform(({ value }) => {
    if (typeof value !== 'string') return value;
    const trimmed = value.trim();
    return trimmed === '' ? undefined : trimmed;
  });

/** E-mail normalizado: sem espaços e em minúsculas. */
export const NormalizeEmail = () =>
  Transform(({ value }) => (typeof value === 'string' ? value.trim().toLowerCase() : value));
