import { Prisma } from '@prisma/client';

/**
 * Seleções seguras: nunca incluem passwordHash, cpfEncrypted, cpfHash
 * nem campos de controle de login.
 */
export const safeUserSelect = {
  id: true,
  role: true,
  status: true,
  name: true,
  email: true,
  phone: true,
  whatsapp: true,
  avatarUrl: true,
  whatsappOptIn: true,
  birthDate: true,
  createdAt: true,
  lastLoginAt: true,
} satisfies Prisma.UserSelect;

export const citySelect = {
  id: true,
  name: true,
  slug: true,
  state: { select: { uf: true, name: true } },
} satisfies Prisma.CitySelect;

export const addressSelect = {
  id: true,
  type: true,
  label: true,
  cep: true,
  street: true,
  number: true,
  complement: true,
  neighborhood: true,
  reference: true,
  isDefault: true,
  city: { select: citySelect },
} satisfies Prisma.AddressSelect;

/** Perfil do profissional visto por ele mesmo (inclui dados de contato próprios). */
export const ownProfessionalSelect = {
  id: true,
  slug: true,
  profession: true,
  headline: true,
  bio: true,
  coverUrl: true,
  priceNote: true,
  isAvailable: true,
  status: true,
  statusReason: true,
  approvedAt: true,
  ratingAvg: true,
  ratingCount: true,
  completedJobs: true,
  baseCity: { select: citySelect },
  user: { select: safeUserSelect },
  categories: { select: { category: { select: { id: true, name: true, slug: true, icon: true } } } },
  services: {
    where: { deletedAt: null },
    orderBy: { createdAt: 'asc' },
    select: {
      id: true,
      title: true,
      description: true,
      priceType: true,
      priceCents: true,
      isActive: true,
      category: { select: { id: true, name: true, slug: true } },
    },
  },
  serviceAreas: { select: { id: true, neighborhood: true, city: { select: citySelect } } },
  availability: {
    orderBy: [{ weekday: 'asc' }, { startTime: 'asc' }],
    select: { id: true, weekday: true, startTime: true, endTime: true },
  },
  portfolio: { orderBy: { sortOrder: 'asc' }, select: { id: true, imageUrl: true, caption: true, sortOrder: true } },
} satisfies Prisma.ProfessionalSelect;

/**
 * Perfil PÚBLICO do profissional: sem CPF, telefone, e-mail ou endereço completo
 * (seção 11 do escopo). Mostra apenas cidade/UF e bairros atendidos.
 */
export const publicProfessionalSelect = {
  id: true,
  slug: true,
  profession: true,
  headline: true,
  bio: true,
  coverUrl: true,
  priceNote: true,
  isAvailable: true,
  ratingAvg: true,
  ratingCount: true,
  completedJobs: true,
  createdAt: true,
  baseCity: { select: citySelect },
  user: { select: { name: true, avatarUrl: true } },
  categories: { select: { category: { select: { id: true, name: true, slug: true, icon: true } } } },
  services: {
    where: { deletedAt: null, isActive: true },
    orderBy: { createdAt: 'asc' },
    select: {
      id: true,
      title: true,
      description: true,
      priceType: true,
      priceCents: true,
      category: { select: { id: true, name: true, slug: true } },
    },
  },
  serviceAreas: { select: { neighborhood: true, city: { select: citySelect } } },
  availability: {
    orderBy: [{ weekday: 'asc' }, { startTime: 'asc' }],
    select: { weekday: true, startTime: true, endTime: true },
  },
  portfolio: { orderBy: { sortOrder: 'asc' }, select: { id: true, imageUrl: true, caption: true } },
} satisfies Prisma.ProfessionalSelect;
