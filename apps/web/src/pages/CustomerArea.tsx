import { useState, type FormEvent } from 'react';
import { AddressesManager, SecurityPanel, Tabs } from '../components/account';
import { Alert, Avatar, Button, ImagePicker, InputField, Spinner, Toggle } from '../components/ui';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { isValidCpf, maskCpf, maskPhone, onlyDigits } from '../lib/format';
import { useDocumentTitle, useFetch } from '../lib/hooks';
import { Link, useRouter } from '../lib/router';
import { BookingsList } from './Bookings';

interface CustomerMe {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  whatsapp: string | null;
  avatarUrl: string | null;
  cpf: string | null;
  whatsappOptIn: boolean;
}

type TabId = 'contratacoes' | 'dados' | 'enderecos' | 'seguranca';
const TABS: { id: TabId; label: string }[] = [
  { id: 'contratacoes', label: 'Contratações' },
  { id: 'dados', label: 'Meus dados' },
  { id: 'enderecos', label: 'Endereços' },
  { id: 'seguranca', label: 'Segurança' },
];

export default function CustomerArea() {
  useDocumentTitle('Minha conta');
  const { reload: reloadMe } = useAuth();
  const { query, navigate } = useRouter();
  const tab = (TABS.find((t) => t.id === query.get('aba'))?.id ?? 'contratacoes') as TabId;
  const { data: me, setData, error, loading } = useFetch(() => api.get<CustomerMe>('/customers/me'), []);

  if (loading && !me) return <Spinner />;
  if (error || !me) return <div className="container section"><Alert kind="error">{error ?? 'Não foi possível carregar seus dados.'}</Alert></div>;

  const saved = (m: CustomerMe) => {
    setData(m);
    void reloadMe();
  };

  return (
    <div className="container section area">
      <div className="area-head">
        <Avatar name={me.name} url={me.avatarUrl} size={64} />
        <div>
          <h1>Olá, {me.name.split(' ')[0]}!</h1>
          <p className="muted">{me.email}</p>
        </div>
        <Link to="/buscar" className="btn btn-primary btn-sm area-head-action">
          Buscar profissionais
        </Link>
      </div>
      {query.get('bemvindo') === '1' && (
        <Alert kind="success" title="Conta criada!">
          Agora é só buscar o serviço que você precisa na sua cidade.
        </Alert>
      )}
      <Tabs tabs={TABS} active={tab} onChange={(t) => navigate(`/minha-conta?aba=${t}`, { replace: true, keepScroll: true })} />
      <div className="card tab-panel">
        {tab === 'contratacoes' && <BookingsList role="CUSTOMER" />}
        {tab === 'dados' && <DataTab me={me} onSaved={saved} />}
        {tab === 'enderecos' && <AddressesManager basePath="/customers/me" />}
        {tab === 'seguranca' && <SecurityPanel />}
      </div>
    </div>
  );
}

function DataTab({ me, onSaved }: { me: CustomerMe; onSaved: (m: CustomerMe) => void }) {
  const [form, setForm] = useState({ name: me.name, phone: maskPhone(me.phone ?? ''), whatsapp: maskPhone(me.whatsapp ?? ''), cpf: '', whatsappOptIn: me.whatsappOptIn !== false });
  const [msg, setMsg] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (form.cpf && !isValidCpf(form.cpf)) return setMsg({ kind: 'error', text: 'CPF inválido.' });
    setSaving(true);
    setMsg(null);
    try {
      onSaved(
        await api.patch<CustomerMe>('/customers/me', {
          name: form.name.trim(),
          phone: onlyDigits(form.phone) || undefined,
          whatsapp: onlyDigits(form.whatsapp) || undefined,
          cpf: form.cpf ? onlyDigits(form.cpf) : undefined,
          whatsappOptIn: form.whatsappOptIn,
        }),
      );
      setForm((f) => ({ ...f, cpf: '' }));
      setMsg({ kind: 'success', text: 'Dados atualizados.' });
    } catch (err) {
      setMsg({ kind: 'error', text: (err as Error).message });
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={submit} className="stack" noValidate>
      <h2>Meus dados</h2>
      <div className="avatar-row">
        <Avatar name={me.name} url={me.avatarUrl} size={80} />
        <ImagePicker
          label={me.avatarUrl ? 'Trocar foto' : 'Adicionar foto'}
          loading={uploading}
          onPick={async (file) => {
            setUploading(true);
            try {
              onSaved(await api.upload<CustomerMe>('/customers/me/avatar', file));
            } catch (err) {
              setMsg({ kind: 'error', text: (err as Error).message });
            } finally {
              setUploading(false);
            }
          }}
        />
      </div>
      {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
      <div className="grid-form">
        <div className="span-2">
          <InputField label="Nome completo" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        </div>
        <InputField label="Telefone" type="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: maskPhone(e.target.value) })} />
        <InputField label="WhatsApp" type="tel" value={form.whatsapp} onChange={(e) => setForm({ ...form, whatsapp: maskPhone(e.target.value) })} />
        <InputField label="E-mail" value={me.email} readOnly hint="Para alterar o e-mail, fale com o suporte." />
        {me.cpf ? (
          <InputField label="CPF" value={me.cpf} readOnly hint="Por segurança, o CPF aparece parcialmente." />
        ) : (
          <InputField label="CPF" optional inputMode="numeric" placeholder="000.000.000-00" value={form.cpf} hint="Necessário para algumas contratações." onChange={(e) => setForm({ ...form, cpf: maskCpf(e.target.value) })} />
        )}
      </div>
      <Toggle checked={form.whatsappOptIn} onChange={(whatsappOptIn) => setForm({ ...form, whatsappOptIn })} label="Receber avisos dos meus pedidos no WhatsApp" />
      <div className="form-actions">
        <Button type="submit" loading={saving}>
          Salvar
        </Button>
      </div>
    </form>
  );
}
