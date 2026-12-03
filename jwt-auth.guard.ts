import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { UserRole, UserStatus } from '@prisma/client';
import type { Request } from 'express';
import { PrismaService } from '../../prisma/prisma.service';
import { IS_PUBLIC_KEY } from '../decorators';
import { AuthUser } from '../types/auth-user';

export const JWT_ISSUER = 'servico-feito';
export const JWT_AUDIENCE = 'servico-feito-app';

interface AccessPayload {
  sub: string;
  role: UserRole;
}

/**
 * Guard global: valida o JWT de acesso e recarrega o usuário do banco a cada
 * requisição. Assim, um bloqueio ou exclusão feito pelo administrador vale
 * imediatamente, sem esperar o token expirar (regra 9).
 */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly jwt: JwtService,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [ctx.getHandler(), ctx.getClass()]);
    const req = ctx.switchToHttp().getRequest<Request & { user?: AuthUser }>();
    const token = this.extractToken(req);

    if (!token) {
      if (isPublic) return true;
      throw new UnauthorizedException('Faça login para continuar.');
    }

    let payload: AccessPayload;
    try {
      payload = await this.jwt.verifyAsync<AccessPayload>(token, { issuer: JWT_ISSUER, audience: JWT_AUDIENCE });
    } catch {
      if (isPublic) return true;
      throw new UnauthorizedException('Sessão expirada ou inválida. Faça login novamente.');
    }

    const user = await this.prisma.user.findUnique({
      where: { id: payload.sub },
      select: {
        id: true,
        role: true,
        name: true,
        email: true,
        status: true,
        deletedAt: true,
        professional: { select: { id: true, status: true } },
        customer: { select: { id: true } },
        administrator: { select: { level: true } },
      },
    });

    if (!user || user.status !== UserStatus.ACTIVE || user.deletedAt) {
      if (isPublic) return true;
      throw new UnauthorizedException('Conta indisponível. Entre em contato com o suporte.');
    }

    req.user = {
      id: user.id,
      role: user.role,
      name: user.name,
      email: user.email,
      professionalId: user.professional?.id,
      professionalStatus: user.professional?.status,
      customerId: user.customer?.id,
      adminLevel: user.administrator?.level,
    };
    return true;
  }

  private extractToken(req: Request): string | undefined {
    const header = req.headers.authorization;
    if (!header) return undefined;
    const [type, value] = header.split(' ');
    return type === 'Bearer' && value ? value : undefined;
  }
}
