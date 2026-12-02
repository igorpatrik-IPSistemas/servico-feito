import { useState, type FormEvent } from 'react';
import { Alert, Avatar, Button, EmptyState, Modal, Pagination, Spinner, TextareaField } from '../components/ui';
import { api, qs } from '../lib/api';
import { formatDate } from '../lib/format';
import { useDocumentTitle, useFetch } from '../lib/hooks';
import { Link, useRouter } from '../lib/router';
import type { Paginated, ProfessionalStatus } from '../lib/types';
import { StatusBadge } from './ProfessionalArea';

interface Row {
  id: string;
  slug: string;
  profession: string;
  status: ProfessionalStatus;
  statusReason: string | null;
  createdAt: string;
  baseCity: { name: string; state: { uf: string } } | null;
  user: { id: string; name: string; email: string; phone: string | null; status: string; avatarUrl: string | null };
  categories: { category: { id: number; name: string } }[];
}

type Action = 'approve' | 'reject' | 'suspend' | 'deactivate' | 'reactivate';

const ACTIONS: Record<Action, { label: string; needsReason: boolean; variant: 'success' | 'danger' | 'secondary' }> = {
  approve: { label: 'Aprovar', needsReason: false, variant: 'success' },
  reject: { label: 'Reprovar', needsReason: true, variant: 'danger' },
  suspend: { label: 'Suspender', needsReason: true, variant: 'danger' },
  deactivate: { label: 'Desativar', needsReason: true, variant: 'secondary' },
  reactivate: { label: 'Reativar', needsReason: false, variant: 'success' },
};

const ALLOWED: Record<ProfessionalStatus, Action[]> = {
  PENDING_APPROVAL: ['approve', 'reject', 'deactivate'],
  REJECTED: ['approve', 'deactivate'],
  APPROVED: ['suspend', 'deactivate'],
  SUSPENDED: ['reactivate', 'deactivate'],
  DEACTIVATED: ['reactivate'],
};

const FILTERS: { value: ProfessionalStatus | 'ALL'; label: string }[] = [
  { value: 'PENDING_APPROVAL', label: 'Pendentes' },
  { value: 'APPROVED', label: 'Aprovados' },
  { value: 'SUSPENDED', label: 'Suspensos' },
  { value: 'REJECTED', label: 'Reprovados' },
  { value: 'DEACTIVATED', label: 'Desativados' },
  { value: 'ALL', label: 'Todos' },
];

/**
 * Painel administrativo — versão inicial: aprovação e controle de status dos profissionais.
 * Dashboard, clientes, categorias, relatórios e auditoria entram na Etapa 4 (a API já existe).
 */
export default function AdminProfessionals() {
  useDocumentTitle('Painel — Profissionais');
  const { query, navigate } = useRouter();
  const status = (query.get('status') ?? 'PENDING_APPROVAL') as ProfessionalStatus | 'ALL';
  const page = Number(query.get('page') ?? 1) || 1;
  const q = query.get('q') ?? '';
  const [text, setText] = useState(q);
  const [pending, setPending] = useState<{ row: Row; action: Action } | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);

  const { data, error, loading, reload } = useFetch(
    () => api.get<Paginated<Row>>(`/admin/professionals${qs({ status: status === 'ALL' ? undefined : status, q, page, pageSize: 20 })}`),
    [status, q, page],
  );

  const go = (patch: Record<string, string | number | undefined>) =>
    navigate(`/admin${qs({ status, q, ...patch })}`, { replace: true, keepScroll: true });

  const run = async (row: Row, action: Action, why?: string) => {
    setBusy(true);
    try {
      await api.post(`/admin/professionals/${row.id}/status`, { action, reason: why || undefined });
      setMsg({ kind: 'success', text: `${row.user.name}: ${ACTIONS[action].label.toLowerCase()} — feito.` });
      setPending(null);
      setReason('');
      await reload();
    } catch (err) {
      setMsg({ kind: 'error', text: (err as Error).message });
    } finally {
      setBusy(false);
    }
  };

  const confirm = (e: FormEvent) => {
    e.preventDefault();
    if (!pending) return;
    if (ACTIONS[pending.action].needsReason && !reason.trim()) return;
    void run(pending.row, pending.action, reason.trim());
  };

  return (
    <div className="container section admin">
      <div className="section-head">
        <h1>Profissionais</h1>
      </div>
      <div className="admin-toolbar">
        <div className="tabs" role="tablist">
          {FILTERS.map((f) => (
            <button key={f.label} role="tab" aria-selected={status === f.value} className={status === f.value ? 'tab active' : 'tab'} onClick={() => go({ status: f.value, page: undefined })}>
              {f.label}
            </button>
          ))}
        </div>
        <form
          className="inline-form"
          onSubmit={(e) => {
            e.preventDefault();
            go({ q: text.trim() || undefined, page: undefined });
          }}
        >
          <input className="input" placeholder="Nome, e-mail ou profissão" value={text} onChange={(e) => setText(e.target.value)} aria-label="Pesquisar" />
          <Button type="submit" variant="secondary">
            Pesquisar
          </Button>
        </form>
      </div>

      {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
      {loading && <Spinner />}
      {error && <Alert kind="error">{error}</Alert>}
      {data && data.items.length === 0 && <EmptyState title="Nenhum profissional nesta lista" />}
      {data && data.items.length > 0 && (
        <div className="table-wrap card">
          <table className="table">
            <thead>
              <tr>
                <th>Profissional</th>
                <th>Atuação</th>
                <th>Cidade</th>
                <th>Status</th>
                <th>Cadastro</th>
                <th aria-label="Ações" />
              </tr>
            </thead>
            <tbody>
              {data.items.map((row) => (
                <tr key={row.id}>
                  <td>
                    <div className="cell-user">
                      <Avatar name={row.user.name} url={row.user.avatarUrl} size={36} />
                      <div>
                        <b>{row.user.name}</b>
                        <div className="muted small">{row.user.email}</div>
                      </div>
                    </div>
                  </td>
                  <td>
                    {row.profession}
                    <div className="muted small">{row.categories.map((c) => c.category.name).join(', ')}</div>
                  </td>
                  <td>{row.baseCity ? `${row.baseCity.name} - ${row.baseCity.state.uf}` : '—'}</td>
                  <td>
                    <StatusBadge status={row.status} />
                    {row.statusReason && <div className="muted small">{row.statusReason}</div>}
                  </td>
                  <td className="nowrap">{formatDate(row.createdAt)}</td>
                  <td>
                    <div className="row-actions">
                      {ALLOWED[row.status].map((a) => (
                        <Button
                          key={a}
                          size="sm"
                          variant={ACTIONS[a].variant}
                          disabled={busy}
                          onClick={() => (ACTIONS[a].needsReason ? (setReason(''), setPending({ row, action: a })) : void run(row, a))}
                        >
                          {ACTIONS[a].label}
                        </Button>
                      ))}
                      {row.status === 'APPROVED' && (
                        <Link to={`/profissional/${row.slug}`} target="_blank" className="btn btn-ghost btn-sm">
                          Ver perfil
                        </Link>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {data && <Pagination page={data.page} totalPages={data.totalPages} onChange={(p) => go({ page: p })} />}

      <Modal open={!!pending} title={pending ? `${ACTIONS[pending.action].label}: ${pending.row.user.name}` : ''} onClose={() => setPending(null)}>
        <form onSubmit={confirm} className="stack">
          <TextareaField
            label="Motivo"
            rows={3}
            maxLength={500}
            value={reason}
            hint="O profissional recebe este motivo por notificação e e-mail. Fica registrado na auditoria."
            onChange={(e) => setReason(e.target.value)}
          />
          <div className="form-actions">
            <Button type="button" variant="secondary" onClick={() => setPending(null)}>
              Cancelar
            </Button>
            <Button type="submit" variant="danger" loading={busy} disabled={!reason.trim()}>
              Confirmar
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
