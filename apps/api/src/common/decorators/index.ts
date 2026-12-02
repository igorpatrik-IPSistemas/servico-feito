import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import { AdminLevel, ProfessionalStatus, UserRole } from '@prisma/client';
import type { Request } from 'express';
import { AuthUser, RequestMeta } from '../types/auth-user';

export const IS_PUBLIC_KEY = 'isPublic';
/** Rota acessível sem login (se houver token válido, o usuário ainda é anexado). */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);

export const ROLES_KEY = 'roles';
/** Restringe a rota aos perfis informados. */
export const Roles = (...roles: UserRole[]) => SetMetadata(ROLES_KEY, roles);

export const ADMIN_LEVELS_KEY = 'adminLevels';
/** Restringe a rota a níveis administrativos específicos. */
export const AdminLevels = (...levels: AdminLevel[]) => SetMetadata(ADMIN_LEVELS_KEY, levels);

export const PROFESSIONAL_STATUSES_KEY = 'professionalStatuses';
/** Exige que o profissional logado esteja em um destes status administrativos. */
export const ProfessionalStatuses = (...statuses: ProfessionalStatus[]) =>
  SetMetadata(PROFESSIONAL_STATUSES_KEY, statuses);

/** Status em que o profissional pode editar o próprio perfil e serviços. */
export const PROFESSIONAL_EDITABLE_STATUSES: ProfessionalStatus[] = [
  ProfessionalStatus.PENDING_APPROVAL,
  ProfessionalStatus.APPROVED,
  ProfessionalStatus.REJECTED,
];

export const CurrentUser = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): AuthUser => ctx.switchToHttp().getRequest().user,
);

export const ReqMeta = createParamDecorator((_data: unknown, ctx: ExecutionContext): RequestMeta => {
  const req = ctx.switchToHttp().getRequest<Request>();
  const ua = req.headers['user-agent'];
  return { ip: req.ip, userAgent: typeof ua === 'string' ? ua.slice(0, 300) : undefined };
});
