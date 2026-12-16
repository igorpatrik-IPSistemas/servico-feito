import { useEffect, useState, type FormEvent } from 'react';
import { AddressesManager, SecurityPanel, Tabs } from '../components/account';
import { CategoryPicker, CityPicker, type CityValue } from '../components/pickers';
import {
  Alert,
  Avatar,
  Badge,
  Button,
  EmptyState,
  ImagePicker,
  InputField,
  Modal,
  SelectField,
  Spinner,
  TextareaField,
  Toggle,
} from '../components/ui';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { centsToInput, maskPhone, onlyDigits, parseMoney, priceLabel, PRICE_TYPE_LABEL, STATUS_LABEL, WEEKDAYS } from '../lib/format';
import { useCategories, useDocumentTitle, useFetch } from '../lib/hooks';
import { Link, useRouter } from '../lib/router';
import type { MySubscription, OwnProfessional, PriceType, Service, Slot } from '../lib/types';
import { BookingsList } from './Bookings';
import { SubscriptionTab } from './SubscriptionTab';

type TabId = 'solicitacoes' | 'perfil' | 'servicos' | 'fotos' | 'atendimento' | 'horarios' | 'assinatura' | 'enderecos' | 'seguranca';
const TABS: { id: TabId; label: string }[] = [
  { id: 'solicitacoes', label: 'Solicitações' },
  { id: 'perfil', label: 'Perfil' },
  { id: 'servicos', label: 'Serviços' },
  { id: 'fotos', label: 'Fotos' },
  { id: 'atendimento', label: 'Onde atendo' },
  { id: 'horarios', label: 'Horários' },
  { id: 'assinatura', label: 'Assinatura' },
  { id: 'enderecos', label: 'Endereços' },
  { id: 'seguranca', label: 'Segurança' },
];

type Msg = { kind: 'success' | 'error'; text: string } | null;
type SetPro = (p: OwnProfessional) => void;

export default function ProfessionalArea() {
  useDocumentTitle('Área do profissional');
  const { reload: reloadMe } = useAuth();
  const { query, navigate } = useRouter();
  const tab = (TABS.find((t) => t.id === query.get('aba'))?.id ?? (query.get('bemvindo') ? 'perfil' : 'solicitacoes')) as TabId;
  const { data: pro, setData, error, loading, reload } = useFetch(() => api.get<OwnProfessional>('/professionals/me'), []);
  const [resubmitting, setResubmitting] = useState(false);
  const subscription = useFetch(() => api.get<MySubscription>('/subscriptions/me'), []);
  const sub = subscription.data;

  if (loading && !pro) return <Spinner />;
  if (error || !pro) return <div className="container section"><Alert kind="error">{error ?? 'Não foi possível carregar seu perfil.'}</Alert></div>;

  const readOnly = pro.status === 'SUSPENDED' || pro.status === 'DEACTIVATED';
  const update: SetPro = (p) => {
    setData(p);
    void reloadMe();
  };

  return (
    <div className="container section area">
      <div className="area-head">
        <Avatar name={pro.user.name} url={pro.user.avatarUrl} size={64} />
        <div>
          <h1>Olá, {pro.user.name.split(' ')[0]}!</h1>
          <p className="muted">
            {pro.profession} · <StatusBadge status={pro.status} />
          </p>
        </div>
        {pro.status === 'APPROVED' && (
          <Link to={`/profissional/${pro.slug}`} className="btn btn-secondary btn-sm area-head-action">
            Ver meu perfil público
          </Link>
        )}
      </div>

      {query.get('bemvindo') === '1' && (
        <Alert kind="success" title="Cadastro enviado!">
          Nossa equipe vai analisar seu perfil. Enquanto isso, complete as abas abaixo: perfis com foto, serviços e trabalhos realizados são aprovados mais rápido e aparecem melhor nas buscas.
        </Alert>
      )}
      {pro.status === 'PENDING_APPROVAL' && (
        <Alert kind="info" title="Cadastro em análise">
          Seu perfil ainda não aparece nas buscas. Você receberá um aviso e um e-mail quando for aprovado.
        </Alert>
      )}
      {pro.status === 'REJECTED' && (
        <Alert kind="warning" title="Cadastro não aprovado">
          <p>Motivo: {pro.statusReason ?? 'não informado'}.</p>
          <p>Corrija as informações e reenvie para nova análise.</p>
          <Button
            size="sm"
            loading={resubmitting}
            onClick={async () => {
              setResubmitting(true);
              try {
                update(await api.post<OwnProfessional>('/professionals/me/resubmit'));
              } catch (e) {
                window.alert((e as Error).message);
              } finally {
                setResubmitting(false);
              }
            }}
          >
            Já corrigi — reenviar para análise
          </Button>
        </Alert>
      )}
      {pro.status === 'APPROVED' && sub && !sub.active && tab !== 'assinatura' && (
        <Alert kind={sub.required ? 'warning' : 'info'} title={sub.required ? 'Assinatura pendente' : 'Ative sua assinatura'}>
          <p>
            {sub.required
              ? 'Seu perfil não aparece nas buscas e você não pode aceitar novos pedidos enquanto a assinatura não estiver em dia.'
              : 'Assine um plano para manter seu perfil ativo no Serviço Feito.'}
          </p>
          <Button size="sm" onClick={() => navigate('/area-profissional?aba=assinatura', { replace: true, keepScroll: true })}>
            {sub.openInvoiceUrl ? 'Pagar agora' : 'Ver planos'}
          </Button>
        </Alert>
      )}
      {readOnly && (
        <Alert kind="error" title={pro.status === 'SUSPENDED' ? 'Conta suspensa' : 'Conta desativada'}>
          Motivo: {pro.statusReason ?? 'não informado'}. Seu perfil não aparece nas buscas e as alterações estão bloqueadas. Em caso de dúvida, fale com o suporte.
        </Alert>
      )}

      <Tabs tabs={TABS} active={tab} onChange={(t) => navigate(`/area-profissional?aba=${t}`, { replace: true, keepScroll: true })} />

      <div className="card tab-panel">
        {tab === 'solicitacoes' && <BookingsList role="PROFESSIONAL" />}
        {tab === 'perfil' && <ProfileTab pro={pro} onSaved={update} readOnly={readOnly} />}
        {tab === 'servicos' && <ServicesTab pro={pro} onChanged={() => void reload()} readOnly={readOnly} />}
        {tab === 'fotos' && <PhotosTab pro={pro} onSaved={update} readOnly={readOnly} />}
        {tab === 'atendimento' && <AreasTab pro={pro} onSaved={update} readOnly={readOnly} />}
        {tab === 'horarios' && <ScheduleTab pro={pro} onSaved={update} readOnly={readOnly} />}
        {tab === 'assinatura' &&
          (sub ? (
            <SubscriptionTab proStatus={pro.status} data={sub} onChanged={() => void subscription.reload()} />
          ) : subscription.error ? (
            <Alert kind="error">{subscription.error}</Alert>
          ) : (
            <Spinner />
          ))}
        {tab === 'enderecos' && <AddressesManager basePath="/professionals/me" readOnly={readOnly} />}
        {tab === 'seguranca' && <SecurityPanel />}
      </div>
    </div>
  );
}

export function StatusBadge({ status }: { status: OwnProfessional['status'] }) {
  const tone = status === 'APPROVED' ? 'green' : status === 'PENDING_APPROVAL' ? 'yellow' : status === 'REJECTED' ? 'red' : 'gray';
  return <Badge tone={tone}>{STATUS_LABEL[status]}</Badge>;
}

function MsgBox({ msg }: { msg: Msg }) {
  return msg ? <Alert kind={msg.kind}>{msg.text}</Alert> : null;
}

// ---------------------------------------------------------------------------
// Perfil
// ---------------------------------------------------------------------------

function ProfileTab({ pro, onSaved, readOnly }: { pro: OwnProfessional; onSaved: SetPro; readOnly: boolean }) {
  const initial = () => ({
    name: pro.user.name,
    phone: maskPhone(pro.user.phone ?? ''),
    whatsapp: maskPhone(pro.user.whatsapp ?? ''),
    profession: pro.profession,
    headline: pro.headline ?? '',
    bio: pro.bio ?? '',
    priceNote: pro.priceNote ?? '',
    isAvailable: pro.isAvailable,
    whatsappOptIn: pro.user.whatsappOptIn !== false,
    categoryIds: pro.categories.map((c) => c.category.id),
  });
  const [form, setForm] = useState(initial);
  const [msg, setMsg] = useState<Msg>(null);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const set = (patch: Partial<ReturnType<typeof initial>>) => setForm((f) => ({ ...f, ...patch }));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!form.profession.trim()) return setMsg({ kind: 'error', text: 'Informe a profissão.' });
    if (!form.categoryIds.length) return setMsg({ kind: 'error', text: 'Mantenha pelo menos uma categoria.' });
    setSaving(true);
    setMsg(null);
    try {
      const updated = await api.patch<OwnProfessional>('/professionals/me', {
        name: form.name.trim(),
        phone: onlyDigits(form.phone) || undefined,
        whatsapp: onlyDigits(form.whatsapp) || undefined,
        profession: form.profession.trim(),
        // null limpa o campo; string vazia seria ignorada pela API
        headline: form.headline.trim() || null,
        bio: form.bio.trim() || null,
        priceNote: form.priceNote.trim() || null,
        isAvailable: form.isAvailable,
        whatsappOptIn: form.whatsappOptIn,
        categoryIds: form.categoryIds,
      });
      onSaved(updated);
      setMsg({ kind: 'success', text: 'Perfil atualizado.' });
    } catch (err) {
      setMsg({ kind: 'error', text: (err as Error).message });
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={submit} className="stack" noValidate>
      <h2>Seu perfil</h2>
      <div className="avatar-row">
        <Avatar name={pro.user.name} url={pro.user.avatarUrl} size={88} />
        <div>
          <ImagePicker
            label={pro.user.avatarUrl ? 'Trocar foto' : 'Adicionar foto de perfil'}
            loading={uploading}
            disabled={readOnly}
            onPick={async (file) => {
              setUploading(true);
              try {
                onSaved(await api.upload<OwnProfessional>('/professionals/me/avatar', file));
                setMsg({ kind: 'success', text: 'Foto atualizada.' });
              } catch (err) {
                setMsg({ kind: 'error', text: (err as Error).message });
              } finally {
                setUploading(false);
              }
            }}
          />
          <p className="muted small">Uma foto nítida do rosto transmite confiança. JPG, PNG ou WEBP até 5 MB.</p>
        </div>
      </div>
      <MsgBox msg={msg} />
      <fieldset disabled={readOnly} className="stack">
        <Toggle checked={form.isAvailable} onChange={(isAvailable) => set({ isAvailable })} label={form.isAvailable ? 'Disponível para novos serviços' : 'Agenda cheia (não recebo novos pedidos)'} />
        <div className="grid-form">
          <InputField label="Nome completo" value={form.name} onChange={(e) => set({ name: e.target.value })} />
          <InputField label="Profissão" value={form.profession} maxLength={100} onChange={(e) => set({ profession: e.target.value })} />
          <InputField label="Telefone" type="tel" value={form.phone} onChange={(e) => set({ phone: maskPhone(e.target.value) })} hint="Privado: não aparece no perfil." />
          <InputField label="WhatsApp" type="tel" value={form.whatsapp} onChange={(e) => set({ whatsapp: maskPhone(e.target.value) })} hint="Privado: não aparece no perfil." />
        </div>
        <InputField label="Frase de apresentação" optional maxLength={160} placeholder="Ex.: Eletricista há 10 anos — atendo no mesmo dia" value={form.headline} onChange={(e) => set({ headline: e.target.value })} />
        <TextareaField label="Sobre você" optional rows={5} maxLength={2000} value={form.bio} onChange={(e) => set({ bio: e.target.value })} />
        <InputField label="Observação sobre preços" optional maxLength={200} placeholder="Ex.: Visita técnica gratuita em Fortaleza" value={form.priceNote} onChange={(e) => set({ priceNote: e.target.value })} />
        <CategoryPicker value={form.categoryIds} onChange={(categoryIds) => set({ categoryIds })} disabled={readOnly} />
        <p className="muted small">E-mail, CPF e data de nascimento só podem ser alterados pelo suporte.</p>
        <div className="form-actions">
          <Button type="submit" loading={saving}>
            Salvar perfil
          </Button>
        </div>
      </fieldset>
    </form>
  );
}

// ---------------------------------------------------------------------------
// Serviços
// ---------------------------------------------------------------------------

interface ServiceForm {
  id?: string;
  categoryId: string;
  title: string;
  description: string;
  priceType: PriceType;
  price: string;
  isActive: boolean;
}

function ServicesTab({ pro, onChanged, readOnly }: { pro: OwnProfessional; onChanged: () => void; readOnly: boolean }) {
  const categories = useCategories();
  const [editing, setEditing] = useState<ServiceForm | null>(null);
  const [msg, setMsg] = useState<Msg>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const open = (s?: Service) =>
    setEditing(
      s
        ? { id: s.id, categoryId: String(s.category.id), title: s.title, description: s.description, priceType: s.priceType, price: centsToInput(s.priceCents), isActive: s.isActive ?? true }
        : { categoryId: String(pro.categories[0]?.category.id ?? ''), title: '', description: '', priceType: 'FIXED', price: '', isActive: true },
    );

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    const priceCents = editing.priceType === 'ON_QUOTE' ? undefined : parseMoney(editing.price);
    if (!editing.categoryId) return setFormError('Escolha a categoria.');
    if (!editing.title.trim() || !editing.description.trim()) return setFormError('Preencha título e descrição.');
    if (editing.priceType !== 'ON_QUOTE' && !priceCents) return setFormError('Informe o preço (ex.: 150,00).');
    setSaving(true);
    setFormError(null);
    const body = {
      categoryId: Number(editing.categoryId),
      title: editing.title.trim(),
      description: editing.description.trim(),
      priceType: editing.priceType,
      priceCents: priceCents ?? undefined,
      isActive: editing.isActive,
    };
    try {
      if (editing.id) await api.patch(`/professionals/me/services/${editing.id}`, body);
      else await api.post('/professionals/me/services', body);
      setEditing(null);
      setMsg({ kind: 'success', text: 'Serviço salvo.' });
      onChanged();
    } catch (err) {
      setFormError((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="stack">
      <div className="section-head">
        <h2>Serviços oferecidos</h2>
        {!readOnly && (
          <Button size="sm" onClick={() => open()}>
            + Novo serviço
          </Button>
        )}
      </div>
      <MsgBox msg={msg} />
      {pro.services.length === 0 && (
        <EmptyState title="Nenhum serviço cadastrado">Cadastre os serviços que você faz, com preço fixo, por hora ou orçamento sob consulta.</EmptyState>
      )}
      {pro.services.map((s) => (
        <div key={s.id} className="list-row">
          <div>
            <b>{s.title}</b> {s.isActive === false && <Badge>Pausado</Badge>}
            <p className="muted small">
              {s.category.name} · {priceLabel(s)}
            </p>
            <p className="small">{s.description}</p>
          </div>
          {!readOnly && (
            <div className="row-actions">
              <Button size="sm" variant="secondary" onClick={() => open(s)}>
                Editar
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={async () => {
                  if (!window.confirm(`Remover o serviço "${s.title}"?`)) return;
                  try {
                    await api.del(`/professionals/me/services/${s.id}`);
                    setMsg({ kind: 'success', text: 'Serviço removido.' });
                    onChanged();
                  } catch (err) {
                    setMsg({ kind: 'error', text: (err as Error).message });
                  }
                }}
              >
                Remover
              </Button>
            </div>
          )}
        </div>
      ))}

      <Modal open={!!editing} title={editing?.id ? 'Editar serviço' : 'Novo serviço'} onClose={() => setEditing(null)}>
        {editing && (
          <form onSubmit={save} className="stack" noValidate>
            {formError && <Alert kind="error">{formError}</Alert>}
            <SelectField label="Categoria" value={editing.categoryId} onChange={(e) => setEditing({ ...editing, categoryId: e.target.value })}>
              <option value="">Selecione…</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </SelectField>
            <InputField label="Título" maxLength={120} placeholder="Ex.: Instalação de chuveiro elétrico" value={editing.title} onChange={(e) => setEditing({ ...editing, title: e.target.value })} />
            <TextareaField label="Descrição" rows={4} maxLength={3000} value={editing.description} onChange={(e) => setEditing({ ...editing, description: e.target.value })} />
            <div className="radio-group" role="radiogroup" aria-label="Tipo de preço">
              {(Object.keys(PRICE_TYPE_LABEL) as PriceType[]).map((t) => (
                <label key={t} className={`radio-card${editing.priceType === t ? ' on' : ''}`}>
                  <input type="radio" name="priceType" checked={editing.priceType === t} onChange={() => setEditing({ ...editing, priceType: t })} />
                  {PRICE_TYPE_LABEL[t]}
                </label>
              ))}
            </div>
            {editing.priceType !== 'ON_QUOTE' && (
              <InputField
                label={editing.priceType === 'HOURLY' ? 'Valor por hora (R$)' : 'Valor (R$)'}
                inputMode="decimal"
                placeholder="150,00"
                value={editing.price}
                onChange={(e) => setEditing({ ...editing, price: e.target.value.replace(/[^\d,.]/g, '') })}
              />
            )}
            <Toggle checked={editing.isActive} onChange={(isActive) => setEditing({ ...editing, isActive })} label={editing.isActive ? 'Serviço ativo (aparece no perfil)' : 'Serviço pausado'} />
            <div className="form-actions">
              <Button type="button" variant="secondary" onClick={() => setEditing(null)}>
                Cancelar
              </Button>
              <Button type="submit" loading={saving}>
                Salvar serviço
              </Button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Fotos: capa e portfólio
// ---------------------------------------------------------------------------

function PhotosTab({ pro, onSaved, readOnly }: { pro: OwnProfessional; onSaved: SetPro; readOnly: boolean }) {
  const [msg, setMsg] = useState<Msg>(null);
  const [busy, setBusy] = useState<'cover' | 'portfolio' | null>(null);
  const [caption, setCaption] = useState('');

  const upload = async (kind: 'cover' | 'portfolio', file: File) => {
    setBusy(kind);
    setMsg(null);
    try {
      const fields: Record<string, string> = kind === 'portfolio' && caption.trim() ? { caption: caption.trim() } : {};
      onSaved(await api.upload<OwnProfessional>(`/professionals/me/${kind}`, file, fields));
      setCaption('');
      setMsg({ kind: 'success', text: kind === 'cover' ? 'Capa atualizada.' : 'Foto adicionada ao portfólio.' });
    } catch (err) {
      setMsg({ kind: 'error', text: (err as Error).message });
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="stack">
      <h2>Fotos</h2>
      <MsgBox msg={msg} />
      <h3>Imagem de capa</h3>
      <div className="cover-preview" style={pro.coverUrl ? { backgroundImage: `url("${pro.coverUrl}")` } : undefined}>
        {!pro.coverUrl && <span className="muted">Sem capa</span>}
      </div>
      <ImagePicker label={pro.coverUrl ? 'Trocar capa' : 'Adicionar capa'} loading={busy === 'cover'} disabled={readOnly} onPick={(f) => upload('cover', f)} />

      <hr />
      <h3>Portfólio ({pro.portfolio.length}/20)</h3>
      <p className="muted small">Mostre trabalhos que você fez. Fotos reais aumentam muito as chances de contratação.</p>
      {!readOnly && pro.portfolio.length < 20 && (
        <div className="inline-form">
          <input className="input" placeholder="Legenda (opcional) — ex.: Quadro elétrico novo" maxLength={200} value={caption} onChange={(e) => setCaption(e.target.value)} />
          <ImagePicker label="Adicionar foto" variant="primary" loading={busy === 'portfolio'} onPick={(f) => upload('portfolio', f)} />
        </div>
      )}
      {pro.portfolio.length === 0 ? (
        <EmptyState title="Nenhuma foto ainda" />
      ) : (
        <div className="gallery">
          {pro.portfolio.map((item) => (
            <figure key={item.id} className="gallery-item editable">
              <img src={item.imageUrl} alt={item.caption ?? 'Foto do portfólio'} loading="lazy" />
              {item.caption && <figcaption>{item.caption}</figcaption>}
              {!readOnly && (
                <button
                  className="gallery-remove"
                  aria-label="Remover foto"
                  onClick={async () => {
                    if (!window.confirm('Remover esta foto?')) return;
                    try {
                      onSaved(await api.del<OwnProfessional>(`/professionals/me/portfolio/${item.id}`));
                    } catch (err) {
                      setMsg({ kind: 'error', text: (err as Error).message });
                    }
                  }}
                >
                  ×
                </button>
              )}
            </figure>
          ))}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Onde atendo
// ---------------------------------------------------------------------------

interface AreaRow {
  cityId: number;
  cityLabel: string;
  neighborhood: string;
}

function AreasTab({ pro, onSaved, readOnly }: { pro: OwnProfessional; onSaved: SetPro; readOnly: boolean }) {
  const [rows, setRows] = useState<AreaRow[]>(() =>
    pro.serviceAreas.map((a) => ({ cityId: a.city.id, cityLabel: `${a.city.name} - ${a.city.state.uf}`, neighborhood: a.neighborhood ?? '' })),
  );
  const [city, setCity] = useState<CityValue>({ label: '' });
  const [hood, setHood] = useState('');
  const [msg, setMsg] = useState<Msg>(null);
  const [saving, setSaving] = useState(false);

  const add = () => {
    if (!city.cityId) return setMsg({ kind: 'error', text: 'Selecione uma cidade da lista.' });
    const n = hood.trim();
    if (rows.some((r) => r.cityId === city.cityId && r.neighborhood.toLowerCase() === n.toLowerCase())) return;
    setRows([...rows, { cityId: city.cityId, cityLabel: city.label, neighborhood: n }]);
    setHood('');
    setMsg(null);
  };

  const save = async () => {
    if (!rows.length) return setMsg({ kind: 'error', text: 'Informe pelo menos uma área.' });
    setSaving(true);
    try {
      onSaved(
        await api.put<OwnProfessional>('/professionals/me/service-areas', {
          areas: rows.map((r) => ({ cityId: r.cityId, neighborhood: r.neighborhood || undefined })),
        }),
      );
      setMsg({ kind: 'success', text: 'Áreas de atendimento salvas.' });
    } catch (err) {
      setMsg({ kind: 'error', text: (err as Error).message });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="stack">
      <h2>Onde você atende</h2>
      <p className="muted small">Adicione cidades inteiras ou bairros específicos. Clientes que buscarem nesses locais vão encontrar você.</p>
      <MsgBox msg={msg} />
      {!readOnly && (
        <div className="grid-form align-end">
          <CityPicker label="Cidade" allowCep={false} value={city} onChange={setCity} />
          <InputField label="Bairro" optional placeholder="Vazio = cidade inteira" value={hood} onChange={(e) => setHood(e.target.value)} />
          <Button type="button" variant="secondary" onClick={add}>
            Adicionar
          </Button>
        </div>
      )}
      <ul className="area-list">
        {rows.map((r, i) => (
          <li key={`${r.cityId}-${r.neighborhood}`}>
            <span>
              <b>{r.cityLabel}</b> — {r.neighborhood || 'cidade inteira'}
            </span>
            {!readOnly && (
              <button className="icon-btn" aria-label="Remover" onClick={() => setRows(rows.filter((_, j) => j !== i))}>
                ×
              </button>
            )}
          </li>
        ))}
      </ul>
      {!readOnly && (
        <div className="form-actions">
          <Button onClick={save} loading={saving}>
            Salvar áreas
          </Button>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Horários
// ---------------------------------------------------------------------------

function ScheduleTab({ pro, onSaved, readOnly }: { pro: OwnProfessional; onSaved: SetPro; readOnly: boolean }) {
  const [slots, setSlots] = useState<Slot[]>(() => pro.availability.map(({ weekday, startTime, endTime }) => ({ weekday, startTime, endTime })));
  const [msg, setMsg] = useState<Msg>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => setMsg(null), [slots]);

  const updateSlot = (index: number, patch: Partial<Slot>) => setSlots(slots.map((s, i) => (i === index ? { ...s, ...patch } : s)));

  const copyWeekdays = () => {
    const monday = slots.filter((s) => s.weekday === 1);
    if (!monday.length) return setMsg({ kind: 'error', text: 'Defina primeiro os horários de segunda-feira.' });
    setSlots([...slots.filter((s) => s.weekday === 0 || s.weekday === 1 || s.weekday === 6), ...[2, 3, 4, 5].flatMap((d) => monday.map((m) => ({ ...m, weekday: d })))]);
  };

  const save = async () => {
    for (const s of slots) if (s.startTime >= s.endTime) return setMsg({ kind: 'error', text: `${WEEKDAYS[s.weekday]}: o início deve ser antes do fim.` });
    setSaving(true);
    try {
      onSaved(await api.put<OwnProfessional>('/professionals/me/availability', { slots }));
      setMsg({ kind: 'success', text: 'Horários salvos.' });
    } catch (err) {
      setMsg({ kind: 'error', text: (err as Error).message });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="stack">
      <div className="section-head">
        <h2>Horários de atendimento</h2>
        {!readOnly && (
          <Button size="sm" variant="ghost" onClick={copyWeekdays}>
            Copiar segunda para terça–sexta
          </Button>
        )}
      </div>
      <MsgBox msg={msg} />
      <div className="schedule">
        {WEEKDAYS.map((day, d) => {
          const indexes = slots.map((s, i) => (s.weekday === d ? i : -1)).filter((i) => i >= 0);
          return (
            <div key={day} className="schedule-day">
              <b>{day}</b>
              <div className="schedule-slots">
                {indexes.length === 0 && <span className="muted small">Não atende</span>}
                {indexes.map((i) => (
                  <span key={i} className="slot">
                    <input type="time" className="input" aria-label={`${day} início`} value={slots[i].startTime} disabled={readOnly} onChange={(e) => updateSlot(i, { startTime: e.target.value })} />
                    <span>às</span>
                    <input type="time" className="input" aria-label={`${day} fim`} value={slots[i].endTime} disabled={readOnly} onChange={(e) => updateSlot(i, { endTime: e.target.value })} />
                    {!readOnly && (
                      <button className="icon-btn" aria-label="Remover horário" onClick={() => setSlots(slots.filter((_, j) => j !== i))}>
                        ×
                      </button>
                    )}
                  </span>
                ))}
                {!readOnly && indexes.length < 4 && (
                  <button className="link-btn" onClick={() => setSlots([...slots, { weekday: d, startTime: '08:00', endTime: '12:00' }])}>
                    + horário
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
      {!readOnly && (
        <div className="form-actions">
          <Button onClick={save} loading={saving}>
            Salvar horários
          </Button>
        </div>
      )}
    </div>
  );
}
