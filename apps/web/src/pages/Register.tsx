import { useState, type FormEvent } from 'react';
import { AddressFields, CategoryPicker, emptyAddress, toAddressPayload, validateAddress, type AddressForm } from '../components/pickers';
import { Alert, Button, InputField, PasswordField, TextareaField } from '../components/ui';
import { api, ApiError, type TokenResponse } from '../lib/api';
import { useAuth } from '../lib/auth';
import { isStrongPassword, isValidCpf, isValidEmail, maskCpf, maskPhone, onlyDigits } from '../lib/format';
import { useDocumentTitle } from '../lib/hooks';
import { Link, useRouter } from '../lib/router';
import type { Me } from '../lib/types';
import { AuthCard } from './AuthPages';

type Errors = Record<string, string>;

function TermsCheckbox({ checked, onChange, error }: { checked: boolean; onChange: (v: boolean) => void; error?: string }) {
  return (
    <div className={`field${error ? ' field-error' : ''}`}>
      <label className="checkbox">
        <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
        <span>
          Li e aceito os{' '}
          <Link to="/termos" target="_blank">
            Termos de Uso
          </Link>{' '}
          e a{' '}
          <Link to="/privacidade" target="_blank">
            Política de Privacidade
          </Link>
          .
        </span>
      </label>
      {error && <p className="field-msg error-text">{error}</p>}
    </div>
  );
}

// -----------------------------------------------------------------------------
// Cliente
// -----------------------------------------------------------------------------

export function RegisterCustomerPage() {
  useDocumentTitle('Criar conta de cliente');
  const { completeAuth } = useAuth();
  const { navigate, query } = useRouter();
  const nextParam = query.get('next');
  const next = nextParam && nextParam.startsWith('/') && !nextParam.startsWith('//') ? nextParam : null;
  const [form, setForm] = useState({ name: '', email: '', phone: '', password: '', confirm: '', terms: false, whatsappOptIn: true });
  const [errors, setErrors] = useState<Errors>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const er: Errors = {};
    if (form.name.trim().split(/\s+/).length < 2) er.name = 'Informe nome e sobrenome.';
    if (!isValidEmail(form.email)) er.email = 'E-mail inválido.';
    if (form.phone && ![10, 11].includes(onlyDigits(form.phone).length)) er.phone = 'Informe DDD + número.';
    if (!isStrongPassword(form.password)) er.password = 'Mínimo de 8 caracteres, com letras e números.';
    if (form.password !== form.confirm) er.confirm = 'As senhas não conferem.';
    if (!form.terms) er.terms = 'É necessário aceitar os termos.';
    setErrors(er);
    if (Object.keys(er).length) return;

    setLoading(true);
    setServerError(null);
    try {
      const res = await api.post<TokenResponse & { user: Me }>(
        '/auth/register/customer',
        {
          name: form.name.trim(),
          email: form.email.trim().toLowerCase(),
          phone: form.phone ? onlyDigits(form.phone) : undefined,
          whatsapp: form.phone ? onlyDigits(form.phone) : undefined,
          password: form.password,
          whatsappOptIn: !!form.phone && form.whatsappOptIn,
          acceptTerms: true,
        },
        false,
      );
      completeAuth(res);
      navigate(next ?? '/minha-conta?bemvindo=1', { replace: true });
    } catch (err) {
      setServerError((err as Error).message);
      setLoading(false);
    }
  };

  return (
    <AuthCard title="Criar conta de cliente" subtitle={next?.startsWith('/contratar/') ? 'Crie sua conta e continue a contratação.' : 'Leva menos de um minuto.'}>
      <form onSubmit={submit} className="stack" noValidate>
        {serverError && <Alert kind="error">{serverError}</Alert>}
        <InputField label="Nome completo" autoComplete="name" value={form.name} error={errors.name} onChange={(e) => set({ name: e.target.value })} />
        <InputField label="E-mail" type="email" autoComplete="email" value={form.email} error={errors.email} onChange={(e) => set({ email: e.target.value })} />
        <InputField
          label="Celular / WhatsApp"
          optional
          type="tel"
          autoComplete="tel"
          value={form.phone}
          error={errors.phone}
          onChange={(e) => set({ phone: maskPhone(e.target.value) })}
          hint="Informe para receber no WhatsApp o aviso de quando o profissional aceitar seu pedido."
        />
        {form.phone && (
          <label className="checkbox">
            <input type="checkbox" checked={form.whatsappOptIn} onChange={(e) => set({ whatsappOptIn: e.target.checked })} />
            <span>Quero receber avisos dos meus pedidos pelo WhatsApp</span>
          </label>
        )}
        <PasswordField label="Senha" autoComplete="new-password" hint="Mínimo de 8 caracteres, com letras e números." value={form.password} error={errors.password} onChange={(e) => set({ password: e.target.value })} />
        <PasswordField label="Confirme a senha" autoComplete="new-password" value={form.confirm} error={errors.confirm} onChange={(e) => set({ confirm: e.target.value })} />
        <TermsCheckbox checked={form.terms} onChange={(v) => set({ terms: v })} error={errors.terms} />
        <Button type="submit" size="lg" block loading={loading}>
          Criar conta
        </Button>
        <p className="center small">
          Já tem conta? <Link to={next ? `/entrar?next=${encodeURIComponent(next)}` : '/entrar'}>Entrar</Link> · É profissional? <Link to="/cadastro/profissional">Cadastre-se aqui</Link>
        </p>
      </form>
    </AuthCard>
  );
}

// -----------------------------------------------------------------------------
// Profissional (cadastro em 4 etapas)
// -----------------------------------------------------------------------------

const STEPS = ['Seus dados', 'Endereço', 'Sua atuação', 'Acesso'];

interface ProForm {
  name: string;
  cpf: string;
  birthDate: string;
  email: string;
  phone: string;
  whatsapp: string;
  sameWhatsapp: boolean;
  whatsappOptIn: boolean;
  address: AddressForm;
  profession: string;
  categoryIds: number[];
  bio: string;
  password: string;
  confirm: string;
  terms: boolean;
}

function age(dateIso: string) {
  const d = new Date(`${dateIso}T00:00:00`);
  const now = new Date();
  let a = now.getFullYear() - d.getFullYear();
  if (now.getMonth() < d.getMonth() || (now.getMonth() === d.getMonth() && now.getDate() < d.getDate())) a--;
  return a;
}

export function RegisterProfessionalPage() {
  useDocumentTitle('Cadastro de profissional');
  const { completeAuth } = useAuth();
  const { navigate } = useRouter();
  const [step, setStep] = useState(0);
  const [form, setForm] = useState<ProForm>({
    name: '',
    cpf: '',
    birthDate: '',
    email: '',
    phone: '',
    whatsapp: '',
    sameWhatsapp: true,
    whatsappOptIn: true,
    address: emptyAddress,
    profession: '',
    categoryIds: [],
    bio: '',
    password: '',
    confirm: '',
    terms: false,
  });
  const [errors, setErrors] = useState<Errors>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const set = (patch: Partial<ProForm>) => setForm((f) => ({ ...f, ...patch }));

  const validate = (s: number): Errors => {
    const er: Errors = {};
    if (s === 0) {
      if (form.name.trim().split(/\s+/).length < 2) er.name = 'Informe nome e sobrenome.';
      if (!isValidCpf(form.cpf)) er.cpf = 'CPF inválido.';
      if (!form.birthDate) er.birthDate = 'Informe a data de nascimento.';
      else if (age(form.birthDate) < 18) er.birthDate = 'É preciso ter 18 anos ou mais.';
      else if (age(form.birthDate) > 110) er.birthDate = 'Data inválida.';
      if (!isValidEmail(form.email)) er.email = 'E-mail inválido.';
      if (![10, 11].includes(onlyDigits(form.phone).length)) er.phone = 'Informe DDD + número.';
      if (!form.sameWhatsapp && ![10, 11].includes(onlyDigits(form.whatsapp).length)) er.whatsapp = 'Informe DDD + número.';
    }
    if (s === 1) Object.assign(er, validateAddress(form.address));
    if (s === 2) {
      if (!form.profession.trim()) er.profession = 'Informe sua profissão ou especialidade.';
      if (!form.categoryIds.length) er.categoryIds = 'Escolha pelo menos uma categoria.';
    }
    if (s === 3) {
      if (!isStrongPassword(form.password)) er.password = 'Mínimo de 8 caracteres, com letras e números.';
      if (form.password !== form.confirm) er.confirm = 'As senhas não conferem.';
      if (!form.terms) er.terms = 'É necessário aceitar os termos.';
    }
    return er;
  };

  const next = (e: FormEvent) => {
    e.preventDefault();
    const er = validate(step);
    setErrors(er);
    if (Object.keys(er).length) return;
    if (step < STEPS.length - 1) {
      setStep(step + 1);
      window.scrollTo({ top: 0 });
    } else void submit();
  };

  const submit = async () => {
    setLoading(true);
    setServerError(null);
    try {
      const res = await api.post<TokenResponse & { user: Me }>(
        '/auth/register/professional',
        {
          name: form.name.trim(),
          cpf: onlyDigits(form.cpf),
          birthDate: form.birthDate,
          email: form.email.trim().toLowerCase(),
          password: form.password,
          phone: onlyDigits(form.phone),
          whatsapp: onlyDigits(form.sameWhatsapp ? form.phone : form.whatsapp),
          whatsappOptIn: form.whatsappOptIn,
          profession: form.profession.trim(),
          bio: form.bio.trim() || undefined,
          categoryIds: form.categoryIds,
          address: toAddressPayload(form.address),
          acceptTerms: true,
        },
        false,
      );
      completeAuth(res);
      navigate('/area-profissional?bemvindo=1', { replace: true });
    } catch (err) {
      const msg = (err as Error).message;
      setServerError(msg);
      setLoading(false);
      // E-mail ou CPF já cadastrados → volta para a primeira etapa
      if (err instanceof ApiError && err.status === 409) setStep(0);
    }
  };

  return (
    <div className="container narrow section">
      <h1>Cadastro de profissional</h1>
      <p className="muted">Seu perfil passa por uma análise rápida antes de aparecer nas buscas. CPF, telefone e endereço nunca ficam públicos.</p>
      <ol className="stepper" aria-label="Etapas do cadastro">
        {STEPS.map((s, i) => (
          <li key={s} className={i === step ? 'current' : i < step ? 'done' : ''} aria-current={i === step ? 'step' : undefined}>
            <span>{i < step ? '✓' : i + 1}</span>
            {s}
          </li>
        ))}
      </ol>

      <form className="card stack" onSubmit={next} noValidate>
        {serverError && <Alert kind="error">{serverError}</Alert>}

        {step === 0 && (
          <div className="grid-form">
            <div className="span-2">
              <InputField label="Nome completo" autoComplete="name" value={form.name} error={errors.name} onChange={(e) => set({ name: e.target.value })} />
            </div>
            <InputField label="CPF" inputMode="numeric" value={form.cpf} error={errors.cpf} onChange={(e) => set({ cpf: maskCpf(e.target.value) })} placeholder="000.000.000-00" />
            <InputField label="Data de nascimento" type="date" value={form.birthDate} error={errors.birthDate} onChange={(e) => set({ birthDate: e.target.value })} />
            <div className="span-2">
              <InputField label="E-mail" type="email" autoComplete="email" value={form.email} error={errors.email} onChange={(e) => set({ email: e.target.value })} />
            </div>
            <InputField label="Telefone / celular" type="tel" autoComplete="tel" value={form.phone} error={errors.phone} onChange={(e) => set({ phone: maskPhone(e.target.value) })} />
            {form.sameWhatsapp ? (
              <div className="field">
                <label>WhatsApp</label>
                <label className="checkbox">
                  <input type="checkbox" checked onChange={() => set({ sameWhatsapp: false })} />
                  <span>É o mesmo número</span>
                </label>
              </div>
            ) : (
              <InputField label="WhatsApp" type="tel" value={form.whatsapp} error={errors.whatsapp} onChange={(e) => set({ whatsapp: maskPhone(e.target.value) })} />
            )}
            <div className="span-2">
              <label className="checkbox">
                <input type="checkbox" checked={form.whatsappOptIn} onChange={(e) => set({ whatsappOptIn: e.target.checked })} />
                <span>Receber no WhatsApp um aviso a cada novo pedido de serviço (recomendado)</span>
              </label>
            </div>
          </div>
        )}

        {step === 1 && (
          <>
            <p className="muted small">Endereço de base do seu trabalho. Ele é privado: no perfil aparecem só a cidade e os bairros que você atende.</p>
            <AddressFields value={form.address} onChange={(address) => set({ address })} errors={errors} />
          </>
        )}

        {step === 2 && (
          <>
            <InputField
              label="Profissão ou especialidade"
              placeholder="Ex.: Eletricista residencial"
              value={form.profession}
              error={errors.profession}
              maxLength={100}
              onChange={(e) => set({ profession: e.target.value })}
            />
            <CategoryPicker value={form.categoryIds} onChange={(categoryIds) => set({ categoryIds })} error={errors.categoryIds} />
            <TextareaField
              label="Fale sobre você e seu trabalho"
              optional
              rows={5}
              maxLength={2000}
              placeholder="Experiência, diferenciais, certificações…"
              value={form.bio}
              onChange={(e) => set({ bio: e.target.value })}
            />
            <p className="muted small">Depois do cadastro você adiciona serviços com preços, fotos de trabalhos, bairros atendidos e horários.</p>
          </>
        )}

        {step === 3 && (
          <>
            <PasswordField label="Crie uma senha" autoComplete="new-password" hint="Mínimo de 8 caracteres, com letras e números." value={form.password} error={errors.password} onChange={(e) => set({ password: e.target.value })} />
            <PasswordField label="Confirme a senha" autoComplete="new-password" value={form.confirm} error={errors.confirm} onChange={(e) => set({ confirm: e.target.value })} />
            <TermsCheckbox checked={form.terms} onChange={(terms) => set({ terms })} error={errors.terms} />
          </>
        )}

        <div className="form-actions">
          {step > 0 && (
            <Button type="button" variant="secondary" onClick={() => setStep(step - 1)} disabled={loading}>
              Voltar
            </Button>
          )}
          <Button type="submit" loading={loading}>
            {step < STEPS.length - 1 ? 'Continuar' : 'Enviar cadastro'}
          </Button>
        </div>
      </form>
      <p className="center small">
        Já tem conta? <Link to="/entrar">Entrar</Link>
      </p>
    </div>
  );
}
