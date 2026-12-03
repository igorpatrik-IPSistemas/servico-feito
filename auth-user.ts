import { AdminLevel, ProfessionalStatus, UserRole } from '@prisma/client';

/** Usuário autenticado, anexado a request.user pelo JwtAuthGuard. */
export interface AuthUser {
  id: string;
  role: UserRole;
  name: string;
  email: string;
  professionalId?: string;
  professionalStatus?: ProfessionalStatus;
  customerId?: string;
  adminLevel?: AdminLevel;
}

/** Metadados da requisição, gravados na auditoria. */
export interface RequestMeta {
  ip?: string;
  userAgent?: string;
}

export interface Paginated<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}
