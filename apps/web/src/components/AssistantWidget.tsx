import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api, ApiError } from '../lib/api';
import { Link } from '../lib/router';
import { Avatar, Stars } from './ui';
import './AssistantWidget.css';

/** Assistente virtual (Claude) — botão flutuante em todas as páginas do site. */

interface ProfessionalCard {
  slug: string;
  name: string;
  profession: string | null;
  avatarUrl: string | null;
  ratingAvg: number;
  ratingCount: number;
  city: string | null;
  uf: string | null;
  isAvailable: boolean;
}

interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
  professionals?: ProfessionalCard[];
  error?: boolean;
}

interface ChatResponse {
  reply: string;
  professionals: ProfessionalCard[];
}

const GREETING =
  'Olá! Sou o assistente do Serviço Feito. Me conte o que você precisa e em qual cidade, que eu procuro profissionais para você.';
const SUGGESTIONS = ['Preciso de um eletricista', 'Quero uma diarista', 'Como faço para contratar?'];
const MAX_HISTORY = 20;

export function AssistantWidget() {
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [text, setText] = useState('');
  const [loading, setLoading] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages, loading]);

  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);

  async function send(content: string) {
    const question = content.trim();
    if (!question || loading) return;
    const next: ChatMessage[] = [...messages, { role: 'user', content: question }];
    setMessages(next);
    setText('');
    setLoading(true);
    try {
      // Só o texto vai para a API (sem os cartões nem mensagens de erro).
      const history = next
        .filter((m) => !m.error)
        .slice(-MAX_HISTORY)
        .map(({ role, content: c }) => ({ role, content: c.slice(0, 2000) }));
      const res = await api.post<ChatResponse>('/assistant/chat', { messages: history }, false);
      setMessages((m) => [...m, { role: 'assistant', content: res.reply, professionals: res.professionals }]);
    } catch (error) {
      const message = error instanceof ApiError ? error.message : 'Não foi possível falar com o assistente agora.';
      setMessages((m) => [...m, { role: 'assistant', content: message, error: true }]);
    } finally {
      setLoading(false);
    }
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    void send(text);
  }

  return (
    <>
      {open && (
        <section className="assistant-panel" role="dialog" aria-label="Assistente do Serviço Feito">
          <header className="assistant-head">
            <div>
              <strong>Assistente</strong>
              <span className="assistant-sub">Respostas geradas por IA — confira no perfil</span>
            </div>
            <button className="icon-btn" onClick={() => setOpen(false)} aria-label="Fechar assistente">
              ×
            </button>
          </header>

          <div className="assistant-list" ref={listRef} aria-live="polite">
            <div className="assistant-msg assistant-msg-bot">{GREETING}</div>
            {!messages.length && (
              <div className="assistant-suggestions">
                {SUGGESTIONS.map((s) => (
                  <button key={s} className="chip" onClick={() => void send(s)}>
                    {s}
                  </button>
                ))}
              </div>
            )}
            {messages.map((m, i) => (
              <div key={i} className="assistant-turn">
                <div
                  className={`assistant-msg ${m.role === 'user' ? 'assistant-msg-user' : 'assistant-msg-bot'}${m.error ? ' assistant-msg-error' : ''}`}
                >
                  {m.content}
                </div>
                {m.professionals?.map((p) => (
                  <Link key={p.slug} to={`/profissional/${p.slug}`} className="assistant-card" onClick={() => setOpen(false)}>
                    <Avatar name={p.name} url={p.avatarUrl} size={40} />
                    <span className="assistant-card-info">
                      <b>{p.name}</b>
                      <span className="muted small">
                        {[p.profession, p.city && p.uf ? `${p.city}/${p.uf}` : null].filter(Boolean).join(' · ')}
                      </span>
                      <Stars value={p.ratingAvg} count={p.ratingCount} size="sm" />
                    </span>
                  </Link>
                ))}
              </div>
            ))}
            {loading && (
              <div className="assistant-msg assistant-msg-bot assistant-typing" aria-label="Digitando">
                <span />
                <span />
                <span />
              </div>
            )}
          </div>

          <form className="assistant-form" onSubmit={onSubmit}>
            <textarea
              ref={inputRef}
              className="input"
              rows={1}
              maxLength={2000}
              placeholder="Escreva sua pergunta…"
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void send(text);
                }
              }}
              aria-label="Sua pergunta"
            />
            <button className="btn btn-primary btn-md" disabled={loading || !text.trim()}>
              Enviar
            </button>
          </form>
        </section>
      )}

      <button
        className="assistant-fab"
        onClick={() => setOpen((o) => !o)}
        aria-label={open ? 'Fechar assistente' : 'Abrir assistente'}
        aria-expanded={open}
      >
        {open ? (
          '×'
        ) : (
          <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z" />
          </svg>
        )}
      </button>
    </>
  );
}
