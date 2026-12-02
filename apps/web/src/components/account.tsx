import { useState, type FormEvent } from 'react';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { isStrongPassword, maskCep } from '../lib/format';
import { useFetch } from '../lib/hooks';
import { useRouter } from '../lib/router';
import type { Address } from '../lib/types';
import { AddressFields, emptyAddress, toAddressPayload, validateAddress, type AddressForm } from './pickers';
import { Alert, Badge, Button, EmptyState, Modal, PasswordField, Spinner } from './ui';

/** Lista e edição dos endereços do usuário. basePath: "/customers/me" ou "/professionals/me". */
export function AddressesManager({ basePath, readOnly }: { basePath: string; readOnly?: boolean }) {
  const { data, error, loading, reload } = useFetch(() => api.get<Address[]>(`${basePath}/addresses`), [basePath]);
  const [editing, setEditing] = useState<{ id?: string; form: AddressForm } | null>(null);
  const [errors, setErrors] = useState<Partial<Record<keyof AddressForm, string>>>({});
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);

  const open = (a?: Address) => {
    setErrors({});
    setEditing(
      a
        ? {
            id: a.id,
            form: {
              cep: maskCep(a.cep),
              street: a.street,
              number: a.number,
              complement: a.complement ?? '',
              neighborhood: a.neighborhood,
              reference: a.reference ?? '',
              cityId: a.city.id,
              cityLabel: `${a.city.name} - ${a.city.state.uf}`,
              label: a.label ?? '',
            },
          }
        : { form: { ...emptyAddress, label: '' } },
    );
  };

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    const er = validateAddress(editing.form);
    setErrors(er);
    if (Object.keys(er).length) return;
    setSaving(true);
    try {
      const payload = toAddressPayload(editing.form);
      if (editing.id) await api.patch(`${basePath}/addresses/${editing.id}`, payload);
      else await api.post(`${basePath}/addresses`, payload);
      setEditing(null);
      setMsg({ kind: 'success', text: 'Endereço salvo.' });
      await reload();
    } catch (err) {
      setMsg({ kind: 'error', text: (err as Error).message });
    } finally {
      setSaving(false);
    }
  };

  const action = async (fn: () => Promise<unknown>, ok: string) => {
    try {
      await fn();
      setMsg({ kind: 'success', text: ok });
      await reload();
    } catch (err) {
      setMsg({ kind: 'error', text: (err as Error).message });
    }
  };

  return (
    <div className="stack">
      <div className="section-head">
        <h2>Endereços</h2>
        {!readOnly && (
          <Button size="sm" onClick={() => open()}>
            + Novo endereço
          </Button>
        )}
      </div>
      <p className="muted small">Seus endereços são privados e só são compartilhados com o profissional quando você contratar um serviço.</p>
      {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
      {loading && <Spinner />}
      {error && <Alert kind="error">{error}</Alert>}
      {data && data.length === 0 && <EmptyState title="Nenhum endereço cadastrado" />}
      {data?.map((a) => (
        <div key={a.id} className="list-row">
          <div>
            <b>{a.label || 'Endereço'}</b> {a.isDefault && <Badge tone="blue">Padrão</Badge>}
            <p className="small">
              {a.street}, {a.number}
              {a.complement ? ` - ${a.complement}` : ''} · {a.neighborhood} · {a.city.name} - {a.city.state.uf} · CEP {maskCep(a.cep)}
            </p>
          </div>
          {!readOnly && (
            <div className="row-actions">
              {!a.isDefault && (
                <Button size="sm" variant="ghost" onClick={() => action(() => api.patch(`${basePath}/addresses/${a.id}`, { isDefault: true }), 'Endereço padrão alterado.')}>
                  Tornar padrão
                </Button>
              )}
              <Button size="sm" variant="secondary" onClick={() => open(a)}>
                Editar
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => window.confirm('Remover este endereço?') && action(() => api.del(`${basePath}/addresses/${a.id}`), 'Endereço removido.')}
              >
                Remover
              </Button>
            </div>
          )}
        </div>
      ))}

      <Modal open={!!editing} title={editing?.id ? 'Editar endereço' : 'Novo endereço'} onClose={() => setEditing(null)}>
        {editing && (
          <form onSubmit={save} className="stack" noValidate>
            <AddressFields value={editing.form} onChange={(form) => setEditing({ ...editing, form })} errors={errors} showLabel />
            <div className="form-actions">
              <Button type="button" variant="secondary" onClick={() => setEditing(null)}>
                Cancelar
              </Button>
              <Button type="submit" loading={saving}>
                Salvar endereço
              </Button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}

export function SecurityPanel() {
  const { logout } = useAuth();
  const { navigate } = useRouter();
  const [form, setForm] = useState({ current: '', next: '', confirm: '' });
  const [msg, setMsg] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const [saving, setSaving] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!isStrongPassword(form.next)) return setMsg({ kind: 'error', text: 'A nova senha deve ter 8+ caracteres, com letras e números.' });
    if (form.next !== form.confirm) return setMsg({ kind: 'error', text: 'As senhas não conferem.' });
    setSaving(true);
    try {
      const r = await api.post<{ message: string }>('/auth/change-password', { currentPassword: form.current, newPassword: form.next });
      window.alert(r.message);
      await logout();
      navigate('/entrar', { replace: true });
    } catch (err) {
      setMsg({ kind: 'error', text: (err as Error).message });
      setSaving(false);
    }
  };

  return (
    <div className="stack">
      <h2>Segurança</h2>
      <form onSubmit={submit} className="stack narrow-form" noValidate>
        {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
        <PasswordField label="Senha atual" autoComplete="current-password" value={form.current} onChange={(e) => setForm({ ...form, current: e.target.value })} />
        <PasswordField label="Nova senha" autoComplete="new-password" value={form.next} onChange={(e) => setForm({ ...form, next: e.target.value })} />
        <PasswordField label="Confirme a nova senha" autoComplete="new-password" value={form.confirm} onChange={(e) => setForm({ ...form, confirm: e.target.value })} />
        <Button type="submit" loading={saving}>
          Alterar senha
        </Button>
      </form>
      <hr />
      <div>
        <h3>Sair de todos os dispositivos</h3>
        <p className="muted small">Encerra as sessões abertas em outros celulares e computadores.</p>
        <Button
          variant="secondary"
          onClick={async () => {
            if (!window.confirm('Encerrar todas as sessões, inclusive esta?')) return;
            await api.post('/auth/logout-all').catch(() => undefined);
            await logout();
            navigate('/entrar', { replace: true });
          }}
        >
          Sair de todos os dispositivos
        </Button>
      </div>
    </div>
  );
}

export function Tabs<T extends string>({ tabs, active, onChange }: { tabs: { id: T; label: string }[]; active: T; onChange: (t: T) => void }) {
  return (
    <div className="tabs" role="tablist">
      {tabs.map((t) => (
        <button key={t.id} role="tab" aria-selected={active === t.id} className={active === t.id ? 'tab active' : 'tab'} onClick={() => onChange(t.id)}>
          {t.label}
        </button>
      ))}
    </div>
  );
}
