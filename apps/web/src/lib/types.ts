export type UserRole = 'CUSTOMER' | 'PROFESSIONAL' | 'ADMIN';
export type ProfessionalStatus = 'PENDING_APPROVAL' | 'APPROVED' | 'REJECTED' | 'SUSPENDED' | 'DEACTIVATED';
export type PriceType = 'FIXED' | 'HOURLY' | 'ON_QUOTE';
export type AdminLevel = 'SUPER_ADMIN' | 'ADMIN' | 'MODERATOR';

export interface Me {
  id: string;
  role: UserRole;
  status: string;
  name: string;
  email: string;
  phone: string | null;
  whatsapp: string | null;
  avatarUrl: string | null;
  professional: {
    id: string;
    slug: string;
    status: ProfessionalStatus;
    statusReason: string | null;
    profession: string;
    isAvailable: boolean;
  } | null;
  customer: { id: string } | null;
  administrator: { id: string; level: AdminLevel } | null;
}

export interface Category {
  id: number;
  name: string;
  slug: string;
  description: string | null;
  icon: string | null;
}

export interface CityRef {
  id: number;
  name: string;
  slug: string;
  state: { uf: string; name: string };
}

export interface Address {
  id: string;
  type: string;
  label: string | null;
  cep: string;
  street: string;
  number: string;
  complement: string | null;
  neighborhood: string;
  reference: string | null;
  isDefault: boolean;
  city: CityRef;
}

export interface Service {
  id: string;
  title: string;
  description: string;
  priceType: PriceType;
  priceCents: number | null;
  isActive?: boolean;
  category: { id: number; name: string; slug: string };
}

export interface ServiceArea {
  id?: string;
  neighborhood: string | null;
  city: CityRef;
}

export interface Slot {
  id?: string;
  weekday: number;
  startTime: string;
  endTime: string;
}

export interface PortfolioItem {
  id: string;
  imageUrl: string;
  caption: string | null;
  sortOrder?: number;
}

export interface ProfessionalCard {
  id: string;
  slug: string;
  profession: string;
  headline: string | null;
  priceNote: string | null;
  isAvailable: boolean;
  ratingAvg: string | number;
  ratingCount: number;
  completedJobs: number;
  minPriceCents: number | null;
  baseCity: CityRef | null;
  user: { name: string; avatarUrl: string | null };
  categories: { category: { name: string; slug: string } }[];
}

export interface PublicProfessional {
  id: string;
  slug: string;
  profession: string;
  headline: string | null;
  bio: string | null;
  coverUrl: string | null;
  priceNote: string | null;
  isAvailable: boolean;
  ratingAvg: string | number;
  ratingCount: number;
  completedJobs: number;
  createdAt: string;
  baseCity: CityRef | null;
  user: { name: string; avatarUrl: string | null };
  categories: { category: { id: number; name: string; slug: string; icon: string | null } }[];
  services: Service[];
  serviceAreas: ServiceArea[];
  availability: Slot[];
  portfolio: PortfolioItem[];
}

export interface OwnProfessional extends Omit<PublicProfessional, 'user' | 'createdAt'> {
  status: ProfessionalStatus;
  statusReason: string | null;
  approvedAt: string | null;
  user: {
    id: string;
    name: string;
    email: string;
    phone: string | null;
    whatsapp: string | null;
    avatarUrl: string | null;
    whatsappOptIn?: boolean;
  };
}

export interface Paginated<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface CepInfo {
  cep: string;
  street: string | null;
  complement: string | null;
  neighborhood: string | null;
  city: { id: number; name: string; isActive: boolean };
  state: { uf: string; name: string };
}

export type BookingStatus =
  | 'AWAITING_RESPONSE'
  | 'ACCEPTED'
  | 'REJECTED'
  | 'SCHEDULED'
  | 'IN_PROGRESS'
  | 'AWAITING_CUSTOMER_CONFIRMATION'
  | 'COMPLETED'
  | 'CANCELLED';

export interface BookingPerson {
  id: string;
  name: string;
  avatarUrl: string | null;
  phone: string | null;
  whatsapp: string | null;
}

export interface Booking {
  id: string;
  code: string;
  status: BookingStatus;
  description: string;
  preferredDate: string | null;
  scheduledFor: string | null;
  wantsAvailabilityCheck: boolean;
  agreedPriceCents: number | null;
  cancelReason: string | null;
  cancelledByRole: UserRole | null;
  createdAt: string;
  updatedAt: string;
  service: { id: string; title: string; priceType: PriceType; priceCents: number | null } | null;
  address: {
    id: string;
    label: string | null;
    cep: string | null;
    street: string | null;
    number: string | null;
    complement: string | null;
    neighborhood: string;
    reference: string | null;
    city: CityRef;
  };
  customer: { id: string; user: BookingPerson };
  professional: { id: string; slug: string; profession: string; user: BookingPerson };
  review: { id: string; rating: number; comment: string | null; createdAt: string } | null;
  history?: { id: string; fromStatus: BookingStatus | null; toStatus: BookingStatus; note: string | null; createdAt: string; changedBy: { name: string; role: UserRole } | null }[];
}

export interface PublicReview {
  id: string;
  rating: number;
  comment: string | null;
  createdAt: string;
  customerName: string;
  customerAvatarUrl: string | null;
  serviceTitle: string | null;
}

// ---------------------------------------------------------------------------
// Assinatura do profissional (Asaas)
// ---------------------------------------------------------------------------

export type BillingCycle = 'MONTHLY' | 'QUARTERLY' | 'SEMIANNUALLY' | 'YEARLY';
export type SubscriptionStatus = 'NONE' | 'TRIAL' | 'PENDING' | 'ACTIVE' | 'OVERDUE' | 'SUSPENDED' | 'CANCELLED';

export interface SubscriptionPlan {
  id: number;
  name: string;
  description: string | null;
  priceCents: number;
  cycle: BillingCycle;
  /** Plano de teste grátis (preço 0): dias liberados */
  trialDays: number | null;
}

export interface SubscriptionPaymentRow {
  asaasPaymentId: string;
  valueCents: number;
  status: string;
  billingType: string | null;
  dueDate: string;
  paidAt: string | null;
  invoiceUrl: string | null;
}

export interface MySubscription {
  required: boolean;
  configured: boolean;
  sandbox: boolean;
  active: boolean;
  status: SubscriptionStatus;
  activeUntil: string | null;
  trialAvailable: boolean;
  trialUsedAt: string | null;
  subscription: {
    id: string;
    status: SubscriptionStatus;
    priceCents: number;
    cycle: BillingCycle;
    nextDueDate: string | null;
    plan: { id: number; name: string } | null;
  } | null;
  openInvoiceUrl: string | null;
  payments: SubscriptionPaymentRow[];
}
