import { useState, type FormEvent } from 'react';
import { Alert, Badge, Button, EmptyState, InputField, Modal, Spinner } from '../components/ui';
import { api } from '../lib/api';
import { CYCLE_SUFFIX, formatDate, formatDay, maskCpf, money, onlyDigits, SUBSCRIPTION_STATUS } from '../lib/format';
import { useFetch } from '../lib/hooks';
import type { MySubscription, ProfessionalStatus, SubscriptionPlan } from '../lib/types';

const PAYMENT_STATUS: Record<string, { label: string; tone: 'gray' | 'green' | 'yellow' | 'red' }> = {
  PENDING: { label: 'Aguardando', tone: 'yellow' },
  OVERDUE: { label: 'Vencida', tone: 'red' },
  RECEIVED: { label: 'Paga', tone: 'green' },
  CONFIRMED: { label: 'Paga', tone: 'green' },
  RECEIVED_IN_CASH: { label: 'Paga', tone: 'green' },
  REFUNDED: { label: 'Estornada', tone: 'gray' },
  REFUND_REQUESTED: { label: 'Estorno pedido', tone: 'gray' },
  CHARGEBACK_REQUESTED: { label: 'Contestada', tone: 'red' },
  CHARGEBACK_DISPUTE: { label: 'Contestada', tone: 'red' },
  DELETED: { label: 'Cancelada', tone: 'gray' },
};

const BILLING: Record<string, string> = { PIX: 'Pix', BOLETO: 'Boleto', CREDIT_CARD: 'Cartão', UNDEFINED: '—' };

/** CPF (11) ou CNPJ (14) com máscara */
function maskDocument(v: string) {
  const d = onlyDigits(v).slice(0, 14);
  if (d.length <= 11) return maskCpf(d);
  return d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{0,2}).*/, '$1.$2.$3/$4-$5');
}

/** Aba "Assinatura" da área do profissional. */
export function SubscriptionTab({ proStatus, data, onChanged }: { proStatus: ProfessionalStatus; data: MySubscription; onChanged: () => void }) {
  const { data: plans, loading: loadingPlans, error: plansError } = useFetch(() => api.get<SubscriptionPlan[]>('/subscriptions/plans', false), []);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ kind: 'success' | 'error' | 'info'; text: string } | null>(null);
  const [askDoc, setAskDoc] = useState<number | null>(null);
  const [doc, setDoc] = useState('');
  const [confirmCancel, setConfirmCancel] = useState(false);

  const status = data.active && data.status !== 'CANCELLED' && data.status !== 'TRIAL' ? 'ACTIVE' : data.status;
  const badge = SUBSCRIPTION_STATUS[status];
  const currentPlanId = data.subscription?.plan?.id ?? null;
  const canSubscribe = proStatus === 'APPROVED' && data.configured;

  const subscribe = async (planId: number, cpfCnpj?: string) => {
    setBusy(`plan-${planId}`);
    setMsg(null);
    try {
      const res = await api.post<{ invoiceUrl: string | null; alreadySubscribed?: boolean; trial?: boolean }>('/subscriptions/me', { planId, cpfCnpj });
      setAskDoc(null);
      if (res.trial) {
        setMsg({ kind: 'success', text: 'Teste grátis ativado! Seu perfil está liberado. Antes do fim do teste, escolha um plano para continuar.' });
        onChanged();
        return;
      }
      if (res.invoiceUrl) {
        setMsg({ kind: 'info', text: 'Abrindo a fatura para pagamento…' });
        window.location.assign(res.invoiceUrl);
        return;
      }
      setMsg({ kind: 'success', text: 'Plano registrado. A próxima cobrança será gerada no fim do período já pago.' });
      onChanged();
    } catch (e) {
      const text = (e as Error).message;
      if (/CPF ou CNPJ/i.test(text) && !cpfCnpj) {
        setDoc('');
        setAskDoc(planId);
      } else {
        setMsg({ kind: 'error', text });
      }
    } finally {
      setBusy(null);
    }
  };

  const cancel = async () => {
    setBusy('cancel');
    try {
      const res = await api.post<{ message: string }>('/subscriptions/me/cancel');
      setMsg({ kind: 'success', text: res.message });
      setConfirmCancel(false);
      onChanged();
    } catch (e) {
      setMsg({ kind: 'error', text: (e as Error).message });
    } finally {
      setBusy(null);
    }
  };

  const sandboxPay = async () => {
    setBusy('sandbox');
    try {
      const res = await api.post<{ message: string }>('/subscriptions/me/sandbox-pay');
      setMsg({ kind: 'success', text: res.message });
      setTimeout(onChanged, 4000);
    } catch (e) {
      setMsg({ kind: 'error', text: (e as Error).message });
    } finally {
      setBusy(null);
    }
  };

  const submitDoc = (e: FormEvent) => {
    e.preventDefault();
    const d = onlyDigits(doc);
    if (askDoc && (d.length === 11 || d.length === 14)) void subscribe(askDoc, d);
  };

  return (
    <div className="stack">
      <h2>Assinatura</h2>
      {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}

      {!data.configured && (
        <Alert kind="info" title="Pagamentos em configuração">
          A cobrança das assinaturas ainda está sendo configurada. Em breve você poderá assinar por aqui.
        </Alert>
      )}
      {data.sandbox && (
        <Alert kind="warning" title="Ambiente de testes">
          Os pagamentos estão no modo de teste do Asaas: nenhuma cobrança é real.
        </Alert>
      )}

      <div className="card subscription-summary">
        <div className="subscription-summary-head">
          <div>
            <div className="muted small">Situação</div>
            <Badge tone={badge.tone}>{badge.label}</Badge>
          </div>
          {data.subscription && (
            <div>
              <div className="muted small">Plano</div>
              <b>{data.subscription.plan?.name ?? '—'}</b> · {money(data.subscription.priceCents)}
              {CYCLE_SUFFIX[data.subscription.cycle]}
            </div>
          )}
          {data.activeUntil && (
            <div>
              <div className="muted small">{data.status === 'TRIAL' && data.active ? 'Teste grátis até' : data.active ? 'Perfil ativo até' : 'Ficou ativo até'}</div>
              <b>{formatDate(data.activeUntil)}</b>
            </div>
          )}
          {data.subscription?.nextDueDate && data.subscription.status !== 'CANCELLED' && (
            <div>
              <div className="muted small">Próximo vencimento</div>
              <b>{formatDay(data.subscription.nextDueDate)}</b>
            </div>
          )}
        </div>

        {data.required && !data.active && proStatus === 'APPROVED' && (
          <p className="muted">Enquanto a assinatura não estiver em dia, seu perfil não aparece nas buscas e você não pode aceitar novos pedidos.</p>
        )}
        {data.status === 'TRIAL' && data.active && (
          <p className="muted">
            Você está no teste grátis. Escolha um plano abaixo: a primeira cobrança só vence quando o teste acabar.
          </p>
        )}
        {!data.required && !data.active && proStatus === 'APPROVED' && (
          <p className="muted">Assine um plano para manter seu perfil ativo no Serviço Feito.</p>
        )}

        <div className="form-actions">
          {data.openInvoiceUrl && (
            <a className="btn btn-primary btn-md" href={data.openInvoiceUrl} target="_blank" rel="noopener noreferrer">
              Pagar fatura em aberto
            </a>
          )}
          {data.sandbox && data.openInvoiceUrl && (
            <Button variant="secondary" loading={busy === 'sandbox'} onClick={() => void sandboxPay()}>
              Simular pagamento (teste)
            </Button>
          )}
          {data.subscription && data.subscription.status !== 'CANCELLED' && (
            <Button variant="ghost" onClick={() => setConfirmCancel(true)}>
              Cancelar renovação
            </Button>
          )}
        </div>
      </div>

      {proStatus !== 'APPROVED' && (
        <Alert kind="info">Você poderá assinar um plano assim que seu cadastro for aprovado.</Alert>
      )}

      <h3>Planos</h3>
      {loadingPlans && <Spinner />}
      {plansError && <Alert kind="error">{plansError}</Alert>}
      {plans && plans.length === 0 && <EmptyState title="Nenhum plano disponível no momento" />}
      {plans && plans.length > 0 && (
        <div className="plan-grid">
          {plans.map((p) => {
            if (p.priceCents === 0) {
              if (!data.trialAvailable && data.status !== 'TRIAL') return null; // já usado e encerrado: some da lista
              const onTrial = data.status === 'TRIAL' && data.active;
              return (
                <div key={p.id} className={onTrial ? 'plan-card current' : 'plan-card'}>
                  <b>{p.name}</b>
                  <div className="plan-price">
                    Grátis
                    <span className="muted small">por {p.trialDays} dias</span>
                  </div>
                  {p.description && <p className="muted small">{p.description}</p>}
                  <Button
                    block
                    variant={onTrial ? 'secondary' : 'success'}
                    disabled={proStatus !== 'APPROVED' || !data.trialAvailable || (busy !== null && busy !== `plan-${p.id}`)}
                    loading={busy === `plan-${p.id}`}
                    onClick={() => void subscribe(p.id)}
                  >
                    {onTrial ? 'Teste em andamento' : 'Começar teste grátis'}
                  </Button>
                </div>
              );
            }
            const current = p.id === currentPlanId && data.subscription?.status !== 'CANCELLED';
            return (
              <div key={p.id} className={current ? 'plan-card current' : 'plan-card'}>
                <b>{p.name}</b>
                <div className="plan-price">
                  {money(p.priceCents)}
                  <span className="muted small">{CYCLE_SUFFIX[p.cycle]}</span>
                </div>
                {p.description && <p className="muted small">{p.description}</p>}
                <Button
                  block
                  variant={current ? 'secondary' : 'primary'}
                  disabled={!canSubscribe || (busy !== null && busy !== `plan-${p.id}`)}
                  loading={busy === `plan-${p.id}`}
                  onClick={() => void subscribe(p.id)}
                >
                  {current ? (data.openInvoiceUrl ? 'Ver fatura' : 'Plano atual') : data.subscription && data.subscription.status !== 'CANCELLED' ? 'Trocar para este' : 'Assinar'}
                </Button>
              </div>
            );
          })}
        </div>
      )}
      <p className="muted small">
        O pagamento é feito pelo Asaas, por Pix, boleto ou cartão. No cartão, as renovações são cobradas automaticamente. Trocar de plano não gera cobrança dupla: o novo plano começa quando acaba o período já pago.
      </p>

      <h3>Histórico de pagamentos</h3>
      {data.payments.length === 0 ? (
        <p className="muted">Nenhum pagamento ainda.</p>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Vencimento</th>
                <th>Valor</th>
                <th>Forma</th>
                <th>Situação</th>
                <th aria-label="Fatura" />
              </tr>
            </thead>
            <tbody>
              {data.payments.map((p) => {
                const st = PAYMENT_STATUS[p.status] ?? { label: p.status, tone: 'gray' as const };
                const open = p.status === 'PENDING' || p.status === 'OVERDUE';
                return (
                  <tr key={p.asaasPaymentId}>
                    <td className="nowrap">{formatDay(p.dueDate)}</td>
                    <td>{money(p.valueCents)}</td>
                    <td>{BILLING[p.billingType ?? ''] ?? p.billingType ?? '—'}</td>
                    <td>
                      <Badge tone={st.tone}>{st.label}</Badge>
                    </td>
                    <td>
                      {p.invoiceUrl && (
                        <a href={p.invoiceUrl} target="_blank" rel="noopener noreferrer">
                          {open ? 'Pagar' : 'Comprovante'}
                        </a>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <Modal open={askDoc !== null} title="CPF ou CNPJ para a cobrança" onClose={() => setAskDoc(null)}>
        <form className="stack" onSubmit={submitDoc}>
          <InputField
            label="CPF ou CNPJ"
            inputMode="numeric"
            value={doc}
            onChange={(e) => setDoc(maskDocument(e.target.value))}
            hint="O sistema de pagamentos exige um documento para emitir a fatura."
          />
          <div className="form-actions">
            <Button type="button" variant="secondary" onClick={() => setAskDoc(null)}>
              Voltar
            </Button>
            <Button type="submit" loading={busy !== null} disabled={![11, 14].includes(onlyDigits(doc).length)}>
              Continuar
            </Button>
          </div>
        </form>
      </Modal>

      <Modal open={confirmCancel} title="Cancelar renovação?" onClose={() => setConfirmCancel(false)}>
        <div className="stack">
          <p>Seu perfil continua ativo até o fim do período já pago. Depois disso, você precisará assinar de novo.</p>
          <div className="form-actions">
            <Button variant="secondary" onClick={() => setConfirmCancel(false)}>
              Manter assinatura
            </Button>
            <Button variant="danger" loading={busy === 'cancel'} onClick={() => void cancel()}>
              Cancelar renovação
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
