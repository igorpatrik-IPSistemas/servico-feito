import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AdminLevel, ProfessionalStatus, UserRole } from '@prisma/client';
import { ADMIN_LEVELS_KEY, PROFESSIONAL_STATUSES_KEY, ROLES_KEY } from '../decorators';
import { AuthUser } from '../types/auth-user';

/** Guard global de controle de acesso por perfil, nível administrativo e status do profissional. */
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(ctx: ExecutionContext): boolean {
    const targets = [ctx.getHandler(), ctx.getClass()];
    const roles = this.reflector.getAllAndOverride<UserRole[] | undefined>(ROLES_KEY, targets);
    const levels = this.reflector.getAllAndOverride<AdminLevel[] | undefined>(ADMIN_LEVELS_KEY, targets);
    const statuses = this.reflector.getAllAndOverride<ProfessionalStatus[] | undefined>(
      PROFESSIONAL_STATUSES_KEY,
      targets,
    );

    if (!roles?.length && !levels?.length && !statuses?.length) return true;

    const user: AuthUser | undefined = ctx.switchToHttp().getRequest().user;
    if (!user) throw new ForbiddenException('Acesso negado.');

    if (roles?.length && !roles.includes(user.role)) {
      throw new ForbiddenException('Você não tem permissão para acessar este recurso.');
    }

    if (levels?.length) {
      if (user.role !== UserRole.ADMIN || !user.adminLevel || !levels.includes(user.adminLevel)) {
        throw new ForbiddenException('Seu nível de administrador não permite esta ação.');
      }
    }

    if (statuses?.length) {
      if (!user.professionalStatus || !statuses.includes(user.professionalStatus)) {
        throw new ForbiddenException('Sua conta profissional não permite esta operação no status atual.');
      }
    }

    return true;
  }
}
