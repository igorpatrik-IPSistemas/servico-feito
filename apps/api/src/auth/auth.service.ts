import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { AddressType, NotificationType, Prisma, UserRole, UserStatus } from '@prisma/client';
import * as argon2 from 'argon2';
import { randomUUID } from 'node:crypto';
import { AuditService } from '../audit/audit.service';
import { CryptoService } from '../common/crypto/crypto.service';
import { AddressInputDto } from '../common/dto/address.dto';
import { JWT_AUDIENCE, JWT_ISSUER } from '../common/guards/jwt-auth.guard';
import { safeUserSelect } from '../common/selects';
import { RequestMeta } from '../common/types/auth-user';
import { ageInYears, slugify } from '../common/utils/br.util';
import { MailService } from '../mail/mail.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService, Tx } from '../prisma/prisma.service';
import {
  ChangePasswordDto,
  ForgotPasswordDto,
  LoginDto,
  RegisterCustomerDto,
  RegisterProfessionalDto,
  ResetPasswordDto,
} from './dto/auth.dto';

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
  /** Validade do token de acesso, em segundos */
  expiresIn: number;
}

const ARGON_OPTIONS = { type: argon2.argon2id } as const;
const RESET_TOKEN_MINUTES = 30;
const INVALID_LOGIN = 'E-mail ou senha inválidos.';

@Injectable()
export class AuthService {
  private readonly accessTtl: number;
  private readonly refreshTtlDays: number;
  private readonly maxAttempts: number;
  private readonly lockMinutes: number;
  private readonly webUrl: string;
  /** Hash fictício para igualar o tempo de resposta quando o e-mail não existe. */
  private dummyHash?: string;

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly crypto: CryptoService,
    private readonly audit: AuditService,
    private readonly mail: MailService,
    private readonly notifications: NotificationsService,
    config: ConfigService,
  ) {
    this.accessTtl = Number(config.get('JWT_ACCESS_TTL_SECONDS') ?? 900);
    this.refreshTtlDays = Number(config.get('REFRESH_TOKEN_TTL_DAYS') ?? 30);
    this.maxAttempts = Number(config.get('LOGIN_MAX_ATTEMPTS') ?? 5);
    this.lockMinutes = Number(config.get('LOGIN_LOCK_MINUTES') ?? 15);
    this.webUrl = config.get<string>('WEB_URL') ?? 'http://localhost:3000';
  }

  // ---------------------------------------------------------------------------
  // Cadastro
  // ---------------------------------------------------------------------------

  async registerCustomer(dto: RegisterCustomerDto, meta: RequestMeta) {
    const cpfHash = dto.cpf ? this.crypto.blindIndex(dto.cpf) : undefined;
    await this.ensureUnique(dto.email, cpfHash);
    if (dto.address) await this.assertCity(dto.address.cityId);

    const passwordHash = await argon2.hash(dto.password, ARGON_OPTIONS);
    const now = new Date();

    const user = await this.prisma.$transaction(async (tx) => {
      const created = await tx.user.create({
        data: {
          role: UserRole.CUSTOMER,
          name: dto.name,
          email: dto.email,
          phone: dto.phone,
          whatsapp: dto.whatsapp,
          passwordHash,
          cpfEncrypted: dto.cpf ? this.crypto.encrypt(dto.cpf) : undefined,
          cpfHash,
          whatsappOptIn: dto.whatsappOptIn ?? true,
          termsAcceptedAt: now,
          privacyAcceptedAt: now,
          customer: { create: {} },
          addresses: dto.address
            ? { create: [{ ...toAddressData(dto.address, AddressType.RESIDENTIAL), isDefault: true }] }
            : undefined,
        },
        select: { id: true, role: true, name: true, email: true },
      });
      await this.audit.log(
        { actorId: created.id, actorRole: created.role, action: 'CUSTOMER_REGISTERED', entityType: 'User', entityId: created.id, meta },
        tx,
      );
      return created;
    });

    void this.mail.sendWelcome(user.email, user.name, false);
    const tokens = await this.issueTokens(user.id, user.role, meta);
    return { user: await this.me(user.id), ...tokens };
  }

  async registerProfessional(dto: RegisterProfessionalDto, meta: RequestMeta) {
    const birthDate = new Date(`${dto.birthDate}T00:00:00.000Z`);
    if (Number.isNaN(birthDate.getTime()) || ageInYears(birthDate) < 18) {
      throw new BadRequestException('É necessário ter 18 anos ou mais para se cadastrar como profissional.');
    }
    if (ageInYears(birthDate) > 110) throw new BadRequestException('Data de nascimento inválida.');

    const cpfHash = this.crypto.blindIndex(dto.cpf);
    await this.ensureUnique(dto.email, cpfHash);
    await this.assertCity(dto.address.cityId);
    const categoryIds = [...new Set(dto.categoryIds)];
    await this.assertCategories(categoryIds);

    const passwordHash = await argon2.hash(dto.password, ARGON_OPTIONS);
    const now = new Date();
    const slug = `${slugify(dto.name)}-${randomUUID().slice(0, 6)}`;

    const user = await this.prisma.$transaction(async (tx) => {
      const created = await tx.user.create({
        data: {
          role: UserRole.PROFESSIONAL,
          name: dto.name,
          email: dto.email,
          phone: dto.phone,
          whatsapp: dto.whatsapp ?? dto.phone,
          passwordHash,
          cpfEncrypted: this.crypto.encrypt(dto.cpf),
          cpfHash,
          birthDate,
          whatsappOptIn: dto.whatsappOptIn ?? true,
          termsAcceptedAt: now,
          privacyAcceptedAt: now,
          addresses: { create: [{ ...toAddressData(dto.address, AddressType.BUSINESS), isDefault: true }] },
          professional: {
            create: {
              slug,
              profession: dto.profession,
              bio: dto.bio,
              baseCityId: dto.address.cityId,
              categories: { create: categoryIds.map((categoryId) => ({ categoryId })) },
              serviceAreas: { create: [{ cityId: dto.address.cityId }] },
            },
          },
        },
        select: { id: true, role: true, name: true, email: true, professional: { select: { id: true } } },
      });

      await this.audit.log(
        {
          actorId: created.id,
          actorRole: created.role,
          action: 'PROFESSIONAL_REGISTERED',
          entityType: 'Professional',
          entityId: created.professional!.id,
          after: { profession: dto.profession, categoryIds, cityId: dto.address.cityId },
          meta,
        },
        tx,
      );
      await this.notifications.notifyAdmins(
        NotificationType.REGISTRATION_RECEIVED,
        'Novo profissional aguardando aprovação',
        `${dto.name} (${dto.profession}) se cadastrou e aguarda análise.`,
        { professionalId: created.professional!.id },
        tx,
      );
      return created;
    });

    void this.mail.sendWelcome(user.email, user.name, true);
    const tokens = await this.issueTokens(user.id, user.role, meta);
    return { user: await this.me(user.id), ...tokens };
  }

  // ---------------------------------------------------------------------------
  // Login, sessão e logout
  // ---------------------------------------------------------------------------

  async login(dto: LoginDto, meta: RequestMeta) {
    const user = await this.prisma.user.findUnique({
      where: { email: dto.email },
      select: {
        id: true,
        role: true,
        status: true,
        deletedAt: true,
        passwordHash: true,
        failedLoginCount: true,
        lockedUntil: true,
      },
    });

    if (!user || user.deletedAt || user.status === UserStatus.DELETED) {
      await this.fakeVerify(dto.password);
      throw new UnauthorizedException(INVALID_LOGIN);
    }

    if (user.lockedUntil && user.lockedUntil > new Date()) {
      const minutes = Math.ceil((user.lockedUntil.getTime() - Date.now()) / 60000);
      throw new HttpException(
        `Muitas tentativas de login. Tente novamente em ${minutes} minuto(s) ou redefina sua senha.`,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const valid = await argon2.verify(user.passwordHash, dto.password);
    if (!valid) {
      const attempts = user.failedLoginCount + 1;
      const lock = attempts >= this.maxAttempts;
      await this.prisma.user.update({
        where: { id: user.id },
        data: {
          failedLoginCount: lock ? 0 : attempts,
          lockedUntil: lock ? new Date(Date.now() + this.lockMinutes * 60000) : undefined,
        },
      });
      await this.audit.log({
        actorId: user.id,
        actorRole: user.role,
        action: lock ? 'LOGIN_LOCKED' : 'LOGIN_FAILED',
        entityType: 'User',
        entityId: user.id,
        meta,
      });
      throw new UnauthorizedException(INVALID_LOGIN);
    }

    if (user.status === UserStatus.BLOCKED) {
      throw new ForbiddenException('Sua conta está bloqueada. Entre em contato com o suporte.');
    }

    await this.prisma.user.update({
      where: { id: user.id },
      data: { failedLoginCount: 0, lockedUntil: null, lastLoginAt: new Date() },
    });
    await this.audit.log({ actorId: user.id, actorRole: user.role, action: 'LOGIN', entityType: 'User', entityId: user.id, meta });

    const tokens = await this.issueTokens(user.id, user.role, meta);
    return { user: await this.me(user.id), ...tokens };
  }

  /**
   * Rotação de refresh token. Se um token já revogado for reapresentado
   * (sinal de roubo), toda a sessão (família) é encerrada.
   */
  async refresh(refreshToken: string, meta: RequestMeta): Promise<AuthTokens> {
    const tokenHash = this.crypto.hashToken(refreshToken);
    const stored = await this.prisma.refreshToken.findUnique({
      where: { tokenHash },
      include: { user: { select: { id: true, role: true, status: true, deletedAt: true } } },
    });

    if (!stored) throw new UnauthorizedException('Sessão inválida. Faça login novamente.');

    if (stored.revokedAt) {
      await this.prisma.refreshToken.updateMany({
        where: { familyId: stored.familyId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await this.audit.log({
        actorId: stored.userId,
        action: 'REFRESH_TOKEN_REUSE_DETECTED',
        entityType: 'User',
        entityId: stored.userId,
        meta,
      });
      throw new UnauthorizedException('Sessão encerrada por segurança. Faça login novamente.');
    }

    if (stored.expiresAt < new Date()) throw new UnauthorizedException('Sessão expirada. Faça login novamente.');

    const { user } = stored;
    if (user.status !== UserStatus.ACTIVE || user.deletedAt) {
      throw new UnauthorizedException('Conta indisponível. Entre em contato com o suporte.');
    }

    // Revogação atômica: se duas requisições usarem o mesmo token ao mesmo tempo, só uma vence.
    const revoked = await this.prisma.refreshToken.updateMany({
      where: { id: stored.id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    if (revoked.count === 0) throw new UnauthorizedException('Sessão inválida. Faça login novamente.');

    const tokens = await this.issueTokens(user.id, user.role, meta, stored.familyId);
    const newHash = this.crypto.hashToken(tokens.refreshToken);
    const replacement = await this.prisma.refreshToken.findUnique({ where: { tokenHash: newHash }, select: { id: true } });
    await this.prisma.refreshToken.update({ where: { id: stored.id }, data: { replacedById: replacement?.id } });
    return tokens;
  }

  async logout(refreshToken: string) {
    await this.prisma.refreshToken.updateMany({
      where: { tokenHash: this.crypto.hashToken(refreshToken), revokedAt: null },
      data: { revokedAt: new Date() },
    });
    return { ok: true };
  }

  async logoutAll(userId: string, meta: RequestMeta) {
    await this.revokeAllSessions(userId);
    await this.audit.log({ actorId: userId, action: 'LOGOUT_ALL', entityType: 'User', entityId: userId, meta });
    return { ok: true };
  }

  async me(userId: string) {
    return this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: {
        ...safeUserSelect,
        professional: { select: { id: true, slug: true, status: true, statusReason: true, profession: true, isAvailable: true } },
        customer: { select: { id: true } },
        administrator: { select: { id: true, level: true } },
      },
    });
  }

  // ---------------------------------------------------------------------------
  // Senha
  // ---------------------------------------------------------------------------

  /** Sempre responde igual, exista ou não o e-mail (evita descobrir contas cadastradas). */
  async forgotPassword(dto: ForgotPasswordDto, meta: RequestMeta) {
    const user = await this.prisma.user.findUnique({
      where: { email: dto.email },
      select: { id: true, name: true, email: true, status: true, deletedAt: true },
    });

    if (user && user.status === UserStatus.ACTIVE && !user.deletedAt) {
      const token = this.crypto.randomToken(32);
      await this.prisma.$transaction([
        this.prisma.passwordResetToken.updateMany({
          where: { userId: user.id, usedAt: null },
          data: { usedAt: new Date() },
        }),
        this.prisma.passwordResetToken.create({
          data: {
            userId: user.id,
            tokenHash: this.crypto.hashToken(token),
            expiresAt: new Date(Date.now() + RESET_TOKEN_MINUTES * 60000),
          },
        }),
      ]);
      const link = `${this.webUrl}/redefinir-senha?token=${encodeURIComponent(token)}`;
      void this.mail.sendPasswordReset(user.email, user.name, link, RESET_TOKEN_MINUTES);
      await this.audit.log({ actorId: user.id, action: 'PASSWORD_RESET_REQUESTED', entityType: 'User', entityId: user.id, meta });
    }

    return { message: 'Se o e-mail estiver cadastrado, você receberá um link para redefinir a senha.' };
  }

  async resetPassword(dto: ResetPasswordDto, meta: RequestMeta) {
    const record = await this.prisma.passwordResetToken.findUnique({
      where: { tokenHash: this.crypto.hashToken(dto.token) },
      include: { user: { select: { id: true, status: true, deletedAt: true } } },
    });
    if (!record || record.usedAt || record.expiresAt < new Date() || record.user.deletedAt) {
      throw new BadRequestException('Link inválido ou expirado. Solicite uma nova redefinição de senha.');
    }

    const passwordHash = await argon2.hash(dto.password, ARGON_OPTIONS);
    await this.prisma.$transaction(async (tx) => {
      const consumed = await tx.passwordResetToken.updateMany({
        where: { id: record.id, usedAt: null },
        data: { usedAt: new Date() },
      });
      if (consumed.count === 0) throw new BadRequestException('Este link já foi utilizado.');
      await tx.user.update({
        where: { id: record.userId },
        data: { passwordHash, failedLoginCount: 0, lockedUntil: null },
      });
      await this.revokeAllSessions(record.userId, tx);
      await this.audit.log(
        { actorId: record.userId, action: 'PASSWORD_RESET', entityType: 'User', entityId: record.userId, meta },
        tx,
      );
    });
    return { message: 'Senha redefinida com sucesso. Faça login com a nova senha.' };
  }

  async changePassword(userId: string, dto: ChangePasswordDto, meta: RequestMeta) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { passwordHash: true } });
    if (!(await argon2.verify(user.passwordHash, dto.currentPassword))) {
      throw new BadRequestException('Senha atual incorreta.');
    }
    if (dto.currentPassword === dto.newPassword) {
      throw new BadRequestException('A nova senha deve ser diferente da atual.');
    }
    const passwordHash = await argon2.hash(dto.newPassword, ARGON_OPTIONS);
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id: userId }, data: { passwordHash } });
      await this.revokeAllSessions(userId, tx);
      await this.audit.log({ actorId: userId, action: 'PASSWORD_CHANGED', entityType: 'User', entityId: userId, meta }, tx);
    });
    return { message: 'Senha alterada. Por segurança, faça login novamente nos seus dispositivos.' };
  }

  // ---------------------------------------------------------------------------
  // Auxiliares
  // ---------------------------------------------------------------------------

  async revokeAllSessions(userId: string, tx?: Tx) {
    const client = tx ?? this.prisma;
    await client.refreshToken.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });
  }

  private async issueTokens(userId: string, role: UserRole, meta: RequestMeta, familyId?: string): Promise<AuthTokens> {
    const accessToken = await this.jwt.signAsync(
      { sub: userId, role },
      { expiresIn: this.accessTtl, issuer: JWT_ISSUER, audience: JWT_AUDIENCE },
    );
    const refreshToken = this.crypto.randomToken(48);
    await this.prisma.refreshToken.create({
      data: {
        userId,
        tokenHash: this.crypto.hashToken(refreshToken),
        familyId: familyId ?? randomUUID(),
        expiresAt: new Date(Date.now() + this.refreshTtlDays * 86400000),
        ip: meta.ip?.slice(0, 64),
        userAgent: meta.userAgent?.slice(0, 300),
      },
    });
    return { accessToken, refreshToken, expiresIn: this.accessTtl };
  }

  private async ensureUnique(email: string, cpfHash?: string) {
    const conditions: Prisma.UserWhereInput[] = [{ email }];
    if (cpfHash) conditions.push({ cpfHash });
    const existing = await this.prisma.user.findFirst({ where: { OR: conditions }, select: { email: true } });
    if (existing) {
      throw new ConflictException(
        existing.email === email ? 'Este e-mail já está cadastrado.' : 'Este CPF já está cadastrado.',
      );
    }
  }

  private async assertCity(cityId: number) {
    const city = await this.prisma.city.findUnique({ where: { id: cityId }, select: { isActive: true } });
    if (!city) throw new BadRequestException('Cidade não encontrada. Consulte o CEP novamente.');
    if (!city.isActive) throw new BadRequestException('Esta cidade ainda não é atendida pela plataforma.');
  }

  private async assertCategories(ids: number[]) {
    const count = await this.prisma.category.count({ where: { id: { in: ids }, isActive: true } });
    if (count !== ids.length) throw new BadRequestException('Uma ou mais categorias são inválidas ou estão inativas.');
  }

  private async fakeVerify(password: string) {
    this.dummyHash ??= await argon2.hash('senha-ficticia-para-tempo-constante', ARGON_OPTIONS);
    await argon2.verify(this.dummyHash, password).catch(() => false);
  }
}

export function toAddressData(dto: AddressInputDto, fallbackType: AddressType) {
  return {
    type: dto.type ?? fallbackType,
    label: dto.label,
    cep: dto.cep,
    street: dto.street,
    number: dto.number,
    complement: dto.complement,
    neighborhood: dto.neighborhood,
    reference: dto.reference,
    cityId: dto.cityId,
  };
}
