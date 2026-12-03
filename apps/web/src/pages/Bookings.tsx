import { useEffect, useState, type FormEvent } from 'react';
import { AddressFields, emptyAddress, toAddressPayload, validateAddress, type AddressForm } from '../components/pickers';
import { Alert, Avatar, Badge, Button, EmptyState, InputField, Modal, Pagination, Spinner, StarInput, Stars, TextareaField, Toggle } from '../components/ui';
import { api, qs } from '../lib/api';
import { useAuth } from '../lib/auth';
import { BOOKING_STATUS, formatDate, formatDateTime, maskCep, maskPhone, money, parseMoney, priceLabel, rating, toLocalInput } from '../lib/format';
import { useDocumentTitle, useFetch } from '../lib/hooks';
import { Link, useRouter } from '../lib/router';
import type { Address, Booking, Paginated, PublicProfessional } from '../lib/types';

export function BookingBadge({ status }: { status: Booking['status'] }) {
  return <Badge tone={BOOKING_STATUS[status].tone}>{BOOKING_STATUS[status].label}</Badge>;
}

// =============================================================================
// Contratar: /contratar/:slug
// =============================================================================

export function HirePage({ slug }: { slug: string }) {
  useDocumentTitle('Contratar profissional');
  const { user } = useAuth();
  const { navigate } = useRouter();
  const pro = useFetch(() => api.get<PublicProfessional>(`/professionals/${encodeURIComponent(slug)}`, false), [slug]);
  const isCustomer = user?.role === 'CUSTOMER';
  const addresses = useFetch(() => (isCustomer ? api.get<Address[]>('/customers/me/addresses') : Promise.resolve([] as Address[])), [isCustomer]);

  const [serviceId, setServiceId] = useState('');
  const [description, setDescription] = useState('');
  const [addressId, setAddressId] = useState('');
  const [newAddress, setNewAddress] = useState<AddressForm>(emptyAddress);
  const [addrErrors, setAddrErrors] = useState<Partial<Record<keyof AddressForm, string>>>({});
  const [flexible, setFlexible] = useState(true);
  const [date, setDate] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  useEffect(() => {
    const list = addresses.data;
    if (list && !addressId) setAddressId(list.find((a) => a.isDefault)?.id ?? list[0]?.id ?? 'new');
  }, [addresses.data, addressId]);

  if (!isCustomer) {
    return (
      <div className="container narrow section">
        <Alert kind="warning" title="Contratação disponível só para clientes">
          Você está conectado como {user?.role === 'PROFESSIONAL' ? 'profissional' : 'administrador'}. Para contratar, saia e entre com uma conta de cliente.
        </Alert>
      </div>
    );
  }
  if (pro.loading || addresses.loading) return <Spinner />;
  if (pro.error || !pro.data) return <div className="container narrow section"><Alert kind="error">{pro.error ?? 'Profissional não encontrado.'}</Alert></div>;
  const p = pro.data;

  if (!p.isAvailable) {
    return (
      <div className="container narrow section">
        <Alert kind="warning" title={`${p.user.name} está com a agenda cheia`}>
          No momento este profissional não está aceitando novos serviços. <Link to={`/buscar?category=${p.categories[0]?.category.slug ?? ''}`}>Ver outros profissionais</Link>
        </Alert>
      </div>
    );
  }

  const selected = p.services.find((s) => s.id === serviceId);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (description.trim().length < 10) return setError('Descreva o que você precisa (mínimo de 10 caracteres).');
    if (!flexible && !date) return setError('Escolha a data e o horário ou marque "Combinar a data com o profissional".');
    if (!flexible && new Date(date).getTime() < Date.now()) return setError('Escolha uma data futura.');
    let finalAddressId = addressId;
    setSending(true);
    try {
      if (addressId === 'new' || !addressId) {
        const er = validateAddress(newAddress);
        setAddrErrors(er);
        if (Object.keys(er).length) {
          setSending(false);
          return setError('Confira o endereço do serviço.');
        }
        const created = await api.post<Address>('/customers/me/addresses', { ...toAddressPayload(newAddress), label: newAddress.label || 'Serviço' });
        finalAddressId = created.id;
      }
      const booking = await api.post<Booking>('/bookings', {
        professionalId: p.id,
        serviceId: serviceId || undefined,
        description: description.trim(),
        addressId: finalAddressId,
        preferredDate: flexible ? undefined : new Date(date).toISOString(),
        wantsAvailabilityCheck: flexible,
      });
      navigate(`/contratacoes/${booking.id}?enviado=1`, { replace: true });
    } catch (err) {
      setError((err as Error).message);
      setSending(false);
    }
  };

  return (
    <div className="container narrow section">
      <Link to={`/profissional/${p.slug}`} className="small">
        ← Voltar ao perfil
      </Link>
      <h1>Contratar profissional</h1>
      <div className="card hire-pro">
        <Avatar name={p.user.name} url={p.user.avatarUrl} size={56} />
        <div>
          <b>{p.user.name}</b>
          <div className="muted small">
            {p.profession}
            {p.baseCity ? ` · ${p.baseCity.name} - ${p.baseCity.state.uf}` : ''}
          </div>
          <Stars value={rating(p.ratingAvg)} count={p.ratingCount} size="sm" />
        </div>
      </div>

      <form className="card stack" onSubmit={submit} noValidate>
        {error && <Alert kind="error">{error}</Alert>}

        <fieldset className="stack">
          <legend className="legend">1. Qual serviço?</legend>
          <div className="option-list">
            {p.services.map((s) => (
              <label key={s.id} className={`option${serviceId === s.id ? ' on' : ''}`}>
                <input type="radio" name="service" checked={serviceId === s.id} onChange={() => setServiceId(s.id)} />
                <span>
                  <b>{s.title}</b>
                  <span className="muted small"> · {priceLabel(s)}</span>
                </span>
              </label>
            ))}
            <label className={`option${serviceId === '' ? ' on' : ''}`}>
              <input type="radio" name="service" checked={serviceId === ''} onChange={() => setServiceId('')} />
              <span>
                <b>Outro serviço / pedir orçamento</b>
              </span>
            </label>
          </div>
        </fieldset>

        <TextareaField
          label="2. Descreva o que você precisa"
          rows={5}
          maxLength={3000}
          placeholder="Ex.: Trocar 3 tomadas na cozinha e instalar um chuveiro novo (já comprei o chuveiro)."
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          hint="Quanto mais detalhes, mais preciso fica o orçamento."
        />

        <fieldset className="stack">
          <legend className="legend">3. Onde será o serviço?</legend>
          <div className="option-list">
            {(addresses.data ?? []).map((a) => (
              <label key={a.id} className={`option${addressId === a.id ? ' on' : ''}`}>
                <input type="radio" name="address" checked={addressId === a.id} onChange={() => setAddressId(a.id)} />
                <span>
                  <b>{a.label || 'Endereço'}</b>
                  <span className="muted small">
                    {' '}
                    · {a.street}, {a.number} · {a.neighborhood} · {a.city.name} - {a.city.state.uf}
                  </span>
                </span>
              </label>
            ))}
            <label className={`option${addressId === 'new' ? ' on' : ''}`}>
              <input type="radio" name="address" checked={addressId === 'new'} onChange={() => setAddressId('new')} />
              <span>
                <b>Novo endereço</b>
              </span>
            </label>
          </div>
          {addressId === 'new' && <AddressFields value={newAddress} onChange={setNewAddress} errors={addrErrors} />}
          <p className="muted small">O endereço completo só é mostrado ao profissional depois que ele aceitar o pedido.</p>
        </fieldset>

        <fieldset className="stack">
          <legend className="legend">4. Quando?</legend>
          <Toggle checked={flexible} onChange={setFlexible} label="Combinar a data com o profissional" />
          {!flexible && (
            <InputField label="Data e horário de preferência" type="datetime-local" min={toLocalInput(new Date())} value={date} onChange={(e) => setDate(e.target.value)} />
          )}
        </fieldset>

        <div className="hire-summary">
          <span>
            {selected?.priceType === 'FIXED' && selected.priceCents ? (
              <>
                Valor do serviço: <b>{money(selected.priceCents)}</b>
              </>
            ) : (
              'O profissional vai informar o valor ao responder.'
            )}
          </span>
          <Button type="submit" size="lg" loading={sending}>
            Enviar pedido
          </Button>
        </div>
        <p className="muted small">Você só paga ao profissional, como combinarem. O pedido pode ser cancelado enquanto ele não tiver começado.</p>
      </form>
    </div>
  );
}

// =============================================================================
// Lista: cliente (minhas contratações) e profissional (solicitações)
// =============================================================================

export function BookingsList({ role }: { role: 'CUSTOMER' | 'PROFESSIONAL' }) {
  const [group, setGroup] = useState<'open' | 'closed'>('open');
  const [page, setPage] = useState(1);
  const { data, error, loading } = useFetch(() => api.get<Paginated<Booking>>(`/bookings${qs({ group, page, pageSize: 10 })}`), [group, page]);

  return (
    <div className="stack">
      <div className="section-head">
        <h2>{role === 'CUSTOMER' ? 'Minhas contratações' : 'Solicitações de serviço'}</h2>
        {role === 'CUSTOMER' && (
          <Link to="/buscar" className="btn btn-primary btn-sm">
            Contratar um profissional
          </Link>
        )}
      </div>
      <div className="tabs" role="tablist">
        {(['open', 'closed'] as const).map((g) => (
          <button key={g} role="tab" aria-selected={group === g} className={group === g ? 'tab active' : 'tab'} onClick={() => (setGroup(g), setPage(1))}>
            {g === 'open' ? 'Em aberto' : 'Encerradas'}
          </button>
        ))}
      </div>
      {loading && <Spinner />}
      {error && <Alert kind="error">{error}</Alert>}
      {data && data.items.length === 0 && (
        <EmptyState title={group === 'open' ? 'Nada em aberto' : 'Nenhuma contratação encerrada'}>
          {role === 'CUSTOMER' ? 'Encontre um profissional e envie seu pedido.' : 'Quando um cliente enviar um pedido, ele aparece aqui.'}
        </EmptyState>
      )}
      {data?.items.map((b) => {
        const other = role === 'CUSTOMER' ? b.professional.user : b.customer.user;
        return (
          <Link key={b.id} to={`/contratacoes/${b.id}`} className="booking-row">
            <Avatar name={other.name} url={other.avatarUrl} size={44} />
            <div className="booking-row-main">
              <div>
                <b>{other.name}</b> <span className="muted small">· {b.code}</span>
              </div>
              <div className="small">{b.service?.title ?? 'Pedido de orçamento'}</div>
              <div className="muted small">
                {b.address.neighborhood}, {b.address.city.name} ·{' '}
                {b.scheduledFor ? `agendado para ${formatDateTime(b.scheduledFor)}` : b.preferredDate ? `preferência: ${formatDateTime(b.preferredDate)}` : 'data a combinar'}
              </div>
            </div>
            {role === 'CUSTOMER' && b.status === 'COMPLETED' && !b.review ? <Badge tone="yellow">Avaliar</Badge> : <BookingBadge status={b.status} />}
          </Link>
        );
      })}
      {data && <Pagination page={data.page} totalPages={data.totalPages} onChange={setPage} />}
    </div>
  );
}

// =============================================================================
// Detalhe: /contratacoes/:id
// =============================================================================

type ModalKind = 'accept' | 'reject' | 'schedule' | 'cancel' | 'confirm' | null;

export function BookingDetailPage({ id }: { id: string }) {
  useDocumentTitle('Contratação');
  const { user } = useAuth();
  const { query } = useRouter();
  const { data: b, setData, error, loading } = useFetch(() => api.get<Booking>(`/bookings/${id}`), [id]);
  const [modal, setModal] = useState<ModalKind>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const [reason, setReason] = useState('');
  const [when, setWhen] = useState('');
  const [price, setPrice] = useState('');
  const [stars, setStars] = useState(0);
  const [comment, setComment] = useState('');
  const [reviewError, setReviewError] = useState<string | null>(null);

  if (loading && !b) return <Spinner />;
  if (error || !b || !user) return <div className="container narrow section"><Alert kind="error">{error ?? 'Contratação não encontrada.'}</Alert></div>;

  const isPro = user.role === 'PROFESSIONAL';
  const isCustomer = user.role === 'CUSTOMER';
  const other = isPro ? b.customer.user : b.professional.user;
  const s = b.status;
  const backTo = isPro ? '/area-profissional?aba=solicitacoes' : isCustomer ? '/minha-conta?aba=contratacoes' : '/admin';

  const act = async (action: string, body: Record<string, unknown> = {}, ok = 'Atualizado.') => {
    setBusy(true);
    setMsg(null);
    try {
      setData(await api.post<Booking>(`/bookings/${b.id}/${action}`, body));
      setModal(null);
      setReason('');
      setMsg({ kind: 'success', text: ok });
    } catch (err) {
      setMsg({ kind: 'error', text: (err as Error).message });
    } finally {
      setBusy(false);
    }
  };

  const openModal = (k: ModalKind) => {
    setReason('');
    setWhen(b.scheduledFor ? toLocalInput(new Date(b.scheduledFor)) : b.preferredDate ? toLocalInput(new Date(b.preferredDate)) : '');
    setPrice(b.agreedPriceCents ? (b.agreedPriceCents / 100).toFixed(2).replace('.', ',') : '');
    setModal(k);
  };

  const next = nextStepText(s, isPro);

  /** Confirma a conclusão e, se o cliente deu estrelas, já registra a avaliação. */
  const confirmAndReview = async (alsoReview: boolean) => {
    if (alsoReview && !stars) return setReviewError('Escolha de 1 a 5 estrelas, ou confirme sem avaliar agora.');
    setBusy(true);
    setReviewError(null);
    setMsg(null);
    try {
      let current = b;
      if (current.status === 'AWAITING_CUSTOMER_CONFIRMATION') current = await api.post<Booking>(`/bookings/${b.id}/confirm`, {});
      if (alsoReview) current = await api.post<Booking>(`/bookings/${b.id}/review`, { rating: stars, comment: comment.trim() || undefined });
      setData(current);
      setModal(null);
      setMsg({ kind: 'success', text: alsoReview ? 'Obrigado! Serviço concluído e avaliação publicada.' : 'Serviço concluído. Você pode avaliar quando quiser, aqui nesta página.' });
    } catch (err) {
      setReviewError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const reviewFields = (
    <>
      <StarInput value={stars} onChange={(v) => (setStars(v), setReviewError(null))} />
      <TextareaField
        label="Comentário"
        optional
        rows={4}
        maxLength={1000}
        placeholder="Conte como foi: pontualidade, qualidade, cuidado com o local…"
        value={comment}
        onChange={(e) => setComment(e.target.value)}
        hint="Aparece no perfil público do profissional, com seu primeiro nome."
      />
      {reviewError && <Alert kind="error">{reviewError}</Alert>}
    </>
  );

  return (
    <div className="container narrow section stack">
      <Link to={backTo} className="small">
        ← Voltar
      </Link>
      <div className="section-head">
        <h1>
          {b.service?.title ?? 'Pedido de orçamento'} <span className="muted small">{b.code}</span>
        </h1>
        <BookingBadge status={s} />
      </div>
      {query.get('enviado') === '1' && s === 'AWAITING_RESPONSE' && (
        <Alert kind="success" title="Pedido enviado!">
          {b.professional.user.name} foi avisado e vai responder em breve. Você recebe uma notificação quando houver resposta.
        </Alert>
      )}
      {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
      {next && <Alert kind="info">{next}</Alert>}

      <div className="card stack">
        <div className="hire-pro">
          <Avatar name={other.name} url={other.avatarUrl} size={56} />
          <div>
            <div className="muted small">{isPro ? 'Cliente' : 'Profissional'}</div>
            <b>{other.name}</b>
            {!isPro && <div className="muted small">{b.professional.profession}</div>}
            {(other.whatsapp || other.phone) && <div className="small">Contato: {maskPhone(other.whatsapp ?? other.phone ?? '')}</div>}
          </div>
          {!isPro && (
            <Link to={`/profissional/${b.professional.slug}`} className="btn btn-ghost btn-sm area-head-action">
              Ver perfil
            </Link>
          )}
        </div>
        <WhatsAppContact
          number={other.whatsapp ?? other.phone ?? null}
          otherName={other.name}
          isPro={isPro}
          code={b.code}
          title={b.service?.title ?? 'pedido de orçamento'}
          waiting={s === 'AWAITING_RESPONSE'}
        />
        <dl className="details">
          <dt>Pedido</dt>
          <dd className="pre-line">{b.description}</dd>
          <dt>Quando</dt>
          <dd>
            {b.scheduledFor ? <b>{formatDateTime(b.scheduledFor)}</b> : b.preferredDate ? `Preferência do cliente: ${formatDateTime(b.preferredDate)}` : 'A combinar'}
          </dd>
          <dt>Onde</dt>
          <dd>
            {b.address.street ? (
              <>
                {b.address.street}, {b.address.number}
                {b.address.complement ? ` - ${b.address.complement}` : ''} · {b.address.neighborhood} · {b.address.city.name} - {b.address.city.state.uf}
                {b.address.cep ? ` · CEP ${maskCep(b.address.cep)}` : ''}
                {b.address.reference ? ` · Ref.: ${b.address.reference}` : ''}
              </>
            ) : (
              <>
                {b.address.neighborhood}, {b.address.city.name} - {b.address.city.state.uf}
                <div className="muted small">O endereço completo aparece quando você aceitar o pedido.</div>
              </>
            )}
          </dd>
          <dt>Valor</dt>
          <dd>{b.agreedPriceCents ? money(b.agreedPriceCents) : b.service ? priceLabel(b.service) : 'A combinar'}</dd>
          {b.cancelReason && (
            <>
              <dt>{s === 'REJECTED' ? 'Motivo da recusa' : 'Motivo do cancelamento'}</dt>
              <dd>{b.cancelReason}</dd>
            </>
          )}
        </dl>

        <div className="form-actions booking-actions">
          {isPro && s === 'AWAITING_RESPONSE' && (
            <>
              <Button variant="secondary" onClick={() => openModal('reject')}>
                Recusar
              </Button>
              <Button variant="success" onClick={() => openModal('accept')}>
                Aceitar pedido
              </Button>
            </>
          )}
          {isPro && (s === 'ACCEPTED' || s === 'SCHEDULED') && (
            <>
              <Button variant="ghost" onClick={() => openModal('cancel')}>
                Cancelar
              </Button>
              <Button variant="secondary" onClick={() => openModal('schedule')}>
                {s === 'SCHEDULED' ? 'Alterar data' : 'Definir data'}
              </Button>
              <Button loading={busy} onClick={() => act('start', {}, 'Serviço iniciado. O cliente foi avisado.')}>
                Iniciar serviço
              </Button>
            </>
          )}
          {isPro && s === 'IN_PROGRESS' && (
            <Button variant="success" loading={busy} onClick={() => act('complete', {}, 'Conclusão informada. Agora o cliente confirma.')}>
              Informar conclusão
            </Button>
          )}
          {isCustomer && ['AWAITING_RESPONSE', 'ACCEPTED', 'SCHEDULED'].includes(s) && (
            <Button variant="ghost" onClick={() => openModal('cancel')}>
              Cancelar pedido
            </Button>
          )}
          {isCustomer && s === 'AWAITING_CUSTOMER_CONFIRMATION' && (
            <Button variant="success" onClick={() => (setStars(0), setComment(''), setReviewError(null), setModal('confirm'))}>
              Confirmar e avaliar
            </Button>
          )}
        </div>
      </div>

      {isCustomer && s === 'COMPLETED' && !b.review && (
        <div className="card stack review-card">
          <h2>Avalie {b.professional.user.name.split(' ')[0]}</h2>
          <p className="muted small">Sua avaliação ajuda outros clientes a escolher. Ela não pode ser alterada pelo profissional.</p>
          {reviewFields}
          <div className="form-actions">
            <Button variant="success" loading={busy} onClick={() => confirmAndReview(true)}>
              Publicar avaliação
            </Button>
          </div>
        </div>
      )}

      {b.review && (
        <div className="card stack">
          <h2>{isCustomer ? 'Sua avaliação' : 'Avaliação do cliente'}</h2>
          <Stars value={b.review.rating} size="lg" />
          {b.review.comment ? <p className="pre-line review-comment">“{b.review.comment}”</p> : <p className="muted small">Sem comentário.</p>}
          <p className="muted small">Publicada em {formatDate(b.review.createdAt)}</p>
        </div>
      )}

      {b.history && b.history.length > 0 && (
        <div className="card">
          <h2>Andamento</h2>
          <ol className="timeline">
            {b.history.map((h) => (
              <li key={h.id}>
                <BookingBadge status={h.toStatus} />
                <span className="muted small">
                  {formatDate(h.createdAt)} {new Date(h.createdAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
                  {h.changedBy ? ` · ${h.changedBy.name}` : ''}
                </span>
                {h.note && <div className="small">{h.note}</div>}
              </li>
            ))}
          </ol>
        </div>
      )}

      <Modal open={modal === 'confirm'} title="O serviço foi concluído?" onClose={() => setModal(null)}>
        <div className="stack">
          <p>
            Ao confirmar, a contratação é encerrada como <b>concluída</b>. Aproveite para avaliar {b.professional.user.name.split(' ')[0]}:
          </p>
          {reviewFields}
          <div className="form-actions">
            <Button variant="ghost" loading={busy && !stars} onClick={() => confirmAndReview(false)}>
              Só confirmar, avaliar depois
            </Button>
            <Button variant="success" loading={busy && !!stars} onClick={() => confirmAndReview(true)}>
              Confirmar e publicar avaliação
            </Button>
          </div>
        </div>
      </Modal>

      <Modal open={modal === 'accept'} title="Aceitar pedido" onClose={() => setModal(null)}>
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            const cents = price ? parseMoney(price) : undefined;
            if (price && !cents) return setMsg({ kind: 'error', text: 'Valor inválido.' });
            void act('accept', { scheduledFor: when ? new Date(when).toISOString() : undefined, agreedPriceCents: cents ?? undefined }, 'Pedido aceito. O cliente foi avisado.');
          }}
        >
          <InputField label="Data e horário" optional type="datetime-local" min={toLocalInput(new Date())} value={when} onChange={(e) => setWhen(e.target.value)} hint="Pode definir depois, ao combinar com o cliente." />
          <InputField label="Valor combinado (R$)" optional inputMode="decimal" placeholder="150,00" value={price} onChange={(e) => setPrice(e.target.value.replace(/[^\d,.]/g, ''))} />
          <div className="form-actions">
            <Button type="submit" variant="success" loading={busy}>
              Aceitar
            </Button>
          </div>
        </form>
      </Modal>

      <Modal open={modal === 'schedule'} title="Data do serviço" onClose={() => setModal(null)}>
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            if (!when) return;
            void act('schedule', { scheduledFor: new Date(when).toISOString() }, 'Data definida. O cliente foi avisado.');
          }}
        >
          <InputField label="Data e horário" type="datetime-local" min={toLocalInput(new Date())} value={when} onChange={(e) => setWhen(e.target.value)} />
          <div className="form-actions">
            <Button type="submit" loading={busy} disabled={!when}>
              Salvar data
            </Button>
          </div>
        </form>
      </Modal>

      <Modal open={modal === 'reject' || modal === 'cancel'} title={modal === 'reject' ? 'Recusar pedido' : 'Cancelar contratação'} onClose={() => setModal(null)}>
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            if (!reason.trim()) return;
            void act(modal === 'reject' ? 'reject' : 'cancel', { reason: reason.trim() }, modal === 'reject' ? 'Pedido recusado.' : 'Contratação cancelada.');
          }}
        >
          <TextareaField label="Motivo" rows={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} hint={`${isPro ? 'O cliente' : 'O profissional'} verá este motivo.`} />
          <div className="form-actions">
            <Button type="submit" variant="danger" loading={busy} disabled={!reason.trim()}>
              {modal === 'reject' ? 'Recusar' : 'Cancelar contratação'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

function nextStepText(s: Booking['status'], isPro: boolean): string | null {
  if (isPro) {
    return (
      {
        AWAITING_RESPONSE: 'Novo pedido: aceite ou recuse. O endereço completo e o contato do cliente aparecem depois que você aceitar.',
        ACCEPTED: 'Combine a data com o cliente e defina-a aqui. No dia, toque em "Iniciar serviço".',
        SCHEDULED: 'No dia combinado, toque em "Iniciar serviço".',
        IN_PROGRESS: 'Ao terminar, toque em "Informar conclusão".',
        AWAITING_CUSTOMER_CONFIRMATION: 'Aguardando o cliente confirmar que o serviço foi feito.',
      } as Partial<Record<Booking['status'], string>>
    )[s] ?? null;
  }
  return (
    {
      AWAITING_RESPONSE: 'Aguardando o profissional responder.',
      ACCEPTED: 'O profissional aceitou! Ele vai combinar a data com você.',
      SCHEDULED: 'Serviço agendado.',
      IN_PROGRESS: 'O profissional iniciou o serviço.',
      AWAITING_CUSTOMER_CONFIRMATION: 'O profissional informou que terminou. Confirme se o serviço foi feito.',
      COMPLETED: 'Serviço concluído.',
    } as Partial<Record<Booking['status'], string>>
  )[s] ?? null;
}

/** Botão que abre a conversa no WhatsApp com o número do cadastro da outra parte. */
function WhatsAppContact({ number, otherName, isPro, code, title, waiting }: { number: string | null; otherName: string; isPro: boolean; code: string; title: string; waiting: boolean }) {
  const digits = (number ?? '').replace(/\D/g, '');
  if (digits.length < 10) {
    if (!waiting) return null;
    return (
      <p className="muted small">
        {isPro
          ? 'O botão de WhatsApp do cliente aparece assim que você aceitar o pedido.'
          : 'O botão de WhatsApp do profissional aparece assim que ele aceitar o pedido.'}
      </p>
    );
  }
  const full = digits.startsWith('55') && digits.length > 11 ? digits : `55${digits}`;
  const first = otherName.split(' ')[0];
  const text = isPro
    ? `Olá, ${first}! Sou o profissional do Serviço Feito e estou falando sobre o seu pedido ${code} (${title}).`
    : `Olá, ${first}! Vi seu perfil no Serviço Feito e estou falando sobre o pedido ${code} (${title}).`;
  const href = `https://wa.me/${full}?text=${encodeURIComponent(text)}`;
  return (
    <a className="btn btn-whatsapp" href={href} target="_blank" rel="noopener noreferrer">
      <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="currentColor">
        <path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm0 18.2a8.2 8.2 0 0 1-4.2-1.1l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2Zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8s-.4-.1-.6.1-.7.8-.8 1-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.2-.4.7-1.4.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.7 11.8 11.8 0 0 0 4.5 4c1.7.7 2.3.8 3.2.6a2.7 2.7 0 0 0 1.8-1.3 2.2 2.2 0 0 0 .2-1.3c-.1-.1-.3-.2-.5-.3Z" />
      </svg>
      Conversar com {first} no WhatsApp
    </a>
  );
}
