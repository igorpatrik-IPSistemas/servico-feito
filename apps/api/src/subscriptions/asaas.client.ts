import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

/** Erro devolvido pela API do Asaas, com a mensagem já em português. */
export class AsaasError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly details?: unknown,
  ) {
    super(message);
  }
}

export type AsaasCycle = 'MONTHLY' | 'QUARTERLY' | 'SEMIANNUALLY' | 'YEARLY';

export interface AsaasPayment {
  id: string;
  subscription?: string | null;
  customer: string;
  value: number;
  status: string;
  billingType: string;
  dueDate: string;
  paymentDate?: string | null;
  clientPaymentDate?: string | null;
  confirmedDate?: string | null;
  invoiceUrl?: string | null;
}

export interface AsaasSubscription {
  id: string;
  customer: string;
  value: number;
  cycle: AsaasCycle;
  nextDueDate: string;
  status: string;
}

interface AsaasList<T> {
  data: T[];
  hasMore: boolean;
}

/**
 * Cliente mínimo da API v3 do Asaas.
 * Sandbox:  https://api-sandbox.asaas.com/v3
 * Produção: https://api.asaas.com/v3
 */
@Injectable()
export class AsaasClient {
  private readonly logger = new Logger('Asaas');
  private readonly baseUrl: string;
  private readonly apiKey: string;

  constructor(config: ConfigService) {
    this.baseUrl = (config.get<string>('ASAAS_API_URL') || 'https://api-sandbox.asaas.com/v3').replace(/\/+$/, '');
    this.apiKey = (config.get<string>('ASAAS_API_KEY') || '').trim();
  }

  get configured(): boolean {
    return this.apiKey.length > 0;
  }

  get isSandbox(): boolean {
    return this.baseUrl.includes('sandbox');
  }

  createCustomer(data: {
    name: string;
    email: string;
    cpfCnpj: string;
    mobilePhone?: string;
    externalReference: string;
  }) {
    return this.request<{ id: string }>('POST', '/customers', { ...data, notificationDisabled: false });
  }

  createSubscription(data: {
    customer: string;
    billingType: 'UNDEFINED' | 'PIX' | 'BOLETO' | 'CREDIT_CARD';
    value: number;
    nextDueDate: string;
    cycle: AsaasCycle;
    description: string;
    externalReference: string;
  }) {
    return this.request<AsaasSubscription>('POST', '/subscriptions', data);
  }

  async subscriptionPayments(subscriptionId: string): Promise<AsaasPayment[]> {
    const res = await this.request<AsaasList<AsaasPayment>>('GET', `/subscriptions/${encodeURIComponent(subscriptionId)}/payments?limit=20`);
    return res.data ?? [];
  }

  cancelSubscription(subscriptionId: string) {
    return this.request<{ deleted: boolean }>('DELETE', `/subscriptions/${encodeURIComponent(subscriptionId)}`);
  }

  /** Só no sandbox: marca uma cobrança como recebida em dinheiro, para testar o fluxo. */
  receiveInCash(paymentId: string, value: number) {
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Fortaleza' }).format(new Date());
    return this.request<AsaasPayment>('POST', `/payments/${encodeURIComponent(paymentId)}/receiveInCash`, {
      paymentDate: today,
      value,
    });
  }

  private async request<T>(method: string, path: string, body?: unknown): Promise<T> {
    if (!this.configured) {
      throw new ServiceUnavailableException('Os pagamentos ainda não foram configurados. Tente novamente mais tarde.');
    }

    let res: Response;
    try {
      res = await fetch(this.baseUrl + path, {
        method,
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          // O Asaas exige User-Agent nas contas criadas a partir de 2024
          'User-Agent': 'ServicoFeito/1.0',
          access_token: this.apiKey,
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(20_000),
      });
    } catch (e) {
      this.logger.error(`${method} ${path}: ${(e as Error).message}`);
      throw new AsaasError('Não foi possível falar com o sistema de pagamentos. Tente novamente.', 0);
    }

    const text = await res.text();
    let data: unknown = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = null;
    }

    if (!res.ok) {
      const errors = (data as { errors?: { description?: string }[] } | null)?.errors ?? [];
      const message = errors.map((e) => e.description).filter(Boolean).join(' ') || `Erro ${res.status} no sistema de pagamentos.`;
      this.logger.warn(`${method} ${path} -> ${res.status}: ${message}`);
      throw new AsaasError(message, res.status, data);
    }
    return data as T;
  }
}
