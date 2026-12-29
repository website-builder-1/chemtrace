import { Button } from '@/components/ui/button';
import { supabase } from '@/integrations/supabase/client';
import { useState, useEffect, useMemo, useRef } from 'react';
import type { PipelineResults, ChatMessage } from '@/types/chemtrace';
import Markdown from '@/components/chemtrace/Markdown';
import SectionLabel from './SectionLabel';
import type { Currency } from '@/lib/currency';
import { catalogStatus, useSupplierCatalog } from '@/lib/stepMaterials';
import { CONTINUE_PROMPT, checkCommentary, commentaryFacts, factSheet, finishedPart, generationState, joinContinuation } from '@/lib/commentary';

const SUGGESTED_QUESTIONS = [
  'Why is this route preferred?',
  'What is the mechanism of step 2?',
  'What safety precautions are critical?',
  'Are there alternative catalysts?',
  'What are the key impurities to monitor?',
  'How does batch size affect yield?',
];

const CHAT_URL = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/chemtrace-agent`;
const INITIAL_PROMPT = 'Provide an expert analysis of the recommended synthesis route, explaining why it was chosen and what each step accomplishes chemically.';

interface Props {
  results: PipelineResults;
  currency: Currency;
}

/** `streaming`: still arriving. `stopped`: generation ended before the answer was finished. `notice`: a service message, not commentary. */
type Message = ChatMessage & { streaming?: boolean; stopped?: boolean; notice?: boolean };
type ApiMessage = { role: 'user' | 'assistant'; content: string };

export default function AIAgentPanel({ results, currency }: Props) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [initialDone, setInitialDone] = useState(false);
  const chatEndRef = useRef<HTMLDivElement>(null);

  // The commentary is given, and checked against, exactly what the route panel shows.
  const catalog = useSupplierCatalog();
  const catalogState = catalogStatus(catalog);
  const rec = results.routes.find(r => r.id === results.recommendedRouteId);
  const facts = useMemo(() => (rec ? commentaryFacts(results, rec, catalog, catalogState, currency) : null), [results, rec, catalog, catalogState, currency]);
  const factsRef = useRef(facts);
  factsRef.current = facts;

  const toApi = (list: Message[]): ApiMessage[] => [
    { role: 'user', content: INITIAL_PROMPT },
    ...list.filter(m => !m.notice).map(m => ({
      role: m.role === 'agent' ? 'assistant' as const : 'user' as const,
      content: m.role === 'agent' ? finishedPart(m.content) : m.content,
    })),
  ];

  /** Streams one answer. With `resume`, the text is added to the last (stopped) answer instead of starting a new one. */
  const streamResponse = async (apiMessages: ApiMessage[], resume?: string) => {
    setIsLoading(true);
    let accumulated = '';
    let started = resume != null;
    let finishReason: string | null = null;
    let done = false;
    let failed = false;
    const write = (flags: Partial<Message>) => {
      const content = resume != null ? joinContinuation(resume, accumulated) : accumulated;
      const replace = started;
      started = true;
      setMessages(prev => replace
        ? prev.map((m, i) => i === prev.length - 1 ? { ...m, content, ...flags } : m)
        : [...prev, { role: 'agent', content, ...flags }]);
    };
    const say = (content: string) => setMessages(prev => [...prev, { role: 'agent', content, notice: true }]);
    if (resume != null) write({ streaming: true, stopped: false });
    try {
      const resp = await fetch(CHAT_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${(await supabase.auth.getSession()).data.session?.access_token ?? import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY}`,
        },
        body: JSON.stringify({ messages: apiMessages, context: factsRef.current ? factSheet(factsRef.current) : '', type: 'commentary' }),
      });

      if (!resp.ok || !resp.body) {
        if (resume != null) write({ streaming: false, stopped: true });
        say(resp.status === 429 ? 'Rate limited. Please try again shortly.' : 'AI service unavailable.');
        setIsLoading(false);
        return;
      }

      const reader = resp.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (!done) {
        const { done: closed, value } = await reader.read();
        if (closed) break;
        buffer += decoder.decode(value, { stream: true });

        let nl: number;
        while ((nl = buffer.indexOf('\n')) !== -1) {
          let line = buffer.slice(0, nl);
          buffer = buffer.slice(nl + 1);
          if (line.endsWith('\r')) line = line.slice(0, -1);
          if (!line.startsWith('data: ')) continue;
          const json = line.slice(6).trim();
          if (json === '[DONE]') { done = true; break; }
          try {
            const parsed = JSON.parse(json);
            const choice = parsed.choices?.[0];
            if (choice?.finish_reason) finishReason = choice.finish_reason;
            const content = choice?.delta?.content;
            if (content) {
              accumulated += content;
              write({ streaming: true });
            }
          } catch { /* partial */ }
        }
      }
    } catch {
      failed = true;
    }
    if (!accumulated.trim() && resume == null) {
      say(failed ? 'Connection error. Please try again.' : 'The assistant returned no answer. Please try again.');
    } else {
      // An answer that did not finish is shown as stopped, with a way to continue it.
      const stopped = generationState({ finishReason, done, failed, text: accumulated || resume || '' }) === 'stopped';
      write({ streaming: false, stopped });
    }
    setIsLoading(false);
  };

  // The first analysis waits for the supplier catalogue, so its prices are the ones in the tables.
  useEffect(() => {
    if (initialDone || catalogState === 'loading') return;
    setInitialDone(true);
    streamResponse(toApi([]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialDone, catalogState]);

  // No auto-scroll — user controls their own scroll position

  const sendMessage = (text: string) => {
    if (!text.trim() || isLoading) return;
    const userMsg: Message = { role: 'user', content: text };
    const updated = [...messages, userMsg];
    setMessages(updated);
    setInput('');
    streamResponse(toApi(updated));
  };

  const continueAnswer = () => {
    const last = messages[messages.length - 1];
    if (isLoading || !last?.stopped) return;
    streamResponse([...toApi(messages), { role: 'user', content: CONTINUE_PROMPT }], last.content);
  };

  // Listen for per-step "Explain this" events from TopRouteCard
  useEffect(() => {
    const handler = (e: Event) => {
      const detail = (e as CustomEvent<{ prompt: string }>).detail;
      if (!detail?.prompt || isLoading) return;
      const next: Message[] = [...messages, { role: 'user', content: detail.prompt }];
      setMessages(next);
      streamResponse(toApi(next));
    };
    window.addEventListener('chemtrace:explain', handler as EventListener);
    return () => window.removeEventListener('chemtrace:explain', handler as EventListener);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLoading, currency, results, messages]);

  return (
    <section id="chemtrace-ai-panel">
      <SectionLabel label="Chemtraceit AI" />

      {/* Header bar */}
      <div className="rounded-t-[3px] px-4 py-2.5 flex items-center gap-2" style={{ backgroundColor: 'hsl(var(--ct-agent-dark))' }}>
        <span className="inline-block w-2 h-2 rounded-full animate-ct-pulse" style={{ backgroundColor: 'hsl(var(--ct-agent-pulse))' }} />
        <span className="font-mono-data uppercase text-[0.63rem] tracking-wider text-brand-paper">Chemtraceit AI · Chemistry assistant</span>
      </div>

      {/* Subheader */}
      <div className="border-x border-b px-4 py-2" style={{ borderColor: 'hsl(var(--ct-border))' }}>
        <p className="font-body text-sm" style={{ color: 'hsl(var(--ct-muted))' }}>
          Ask about mechanisms, reagents, safety, procurement or alternatives for this route.
        </p>
      </div>

      {/* Messages */}
      <div className="mt-3 space-y-3">
        {isLoading && messages.length === 0 && (
          <div className="flex items-center gap-2 p-4 border rounded-[3px]" style={{ borderColor: 'hsl(var(--ct-border))', borderLeft: '3px solid hsl(var(--ct-teal))' }}>
            <div className="w-3.5 h-3.5 border-2 rounded-full animate-ct-spin flex-shrink-0" style={{ borderColor: 'hsl(var(--ct-teal))', borderTopColor: 'transparent' }} />
            <span className="font-mono-data text-xs" style={{ color: 'hsl(var(--ct-muted))' }}>Agent analysing routes…</span>
          </div>
        )}

        {messages.map((msg, i) => {
          const commentary = msg.role === 'agent' && !msg.notice && facts;
          // Only finished sentences are shown, and only after they have been checked against the route panel.
          const checked = commentary ? checkCommentary(msg.streaming || msg.stopped ? finishedPart(msg.content) : msg.content, facts) : null;
          const last = i === messages.length - 1;
          return (
          <div
            key={i}
            className="border p-4"
            style={{
              borderColor: 'hsl(var(--ct-border))',
              borderLeft: msg.role === 'agent' ? '3px solid hsl(var(--ct-teal))' : undefined,
              backgroundColor: msg.role === 'user' ? 'hsl(var(--ct-paper2))' : 'hsl(var(--card))',
              borderRadius: msg.role === 'agent' ? '0 3px 3px 0' : '3px 0 3px 3px',
            }}
          >
            <div className="font-mono-data uppercase text-[0.58rem] tracking-wider mb-1" style={{ color: 'hsl(var(--ct-muted))' }}>
              {msg.role === 'agent' ? 'Chemtraceit AI' : 'YOU'}
            </div>
            <div className="font-body text-sm leading-relaxed max-w-none" style={{ color: 'hsl(var(--ct-ink))' }}>
              <Markdown>{checked ? checked.markdown : msg.content}</Markdown>
            </div>
            {msg.streaming && (
              <div className="mt-2 flex items-center gap-2">
                <div className="w-3 h-3 border-2 rounded-full animate-ct-spin flex-shrink-0" style={{ borderColor: 'hsl(var(--ct-teal))', borderTopColor: 'transparent' }} />
                <span className="font-mono-data text-xs" style={{ color: 'hsl(var(--ct-muted))' }}>Writing…</span>
              </div>
            )}
            {msg.stopped && (
              <div data-testid="commentary-stopped" className="mt-3 p-3 rounded-[3px] font-body text-sm" style={{ backgroundColor: 'hsl(var(--ct-review-bg))', borderLeft: '3px solid hsl(var(--ct-status-gold))', color: 'hsl(var(--ct-ink))' }}>
                <p>This answer stopped before it was finished. What is shown above ends at the last complete sentence.</p>
                {last && (
                  <Button variant="secondary" onClick={continueAnswer} disabled={isLoading} className="mt-2 text-xs border border-border">
                    Continue answer
                  </Button>
                )}
              </div>
            )}
            {checked && !msg.streaming && (
              <p data-testid="commentary-check" className="mt-3 font-mono-data text-[0.6rem] leading-relaxed" style={{ color: 'hsl(var(--ct-muted))' }}>
                Checked against the route panel · {checked.backed} {checked.backed === 1 ? 'statement' : 'statements'} tied to route data
                {' · '}{checked.unverified} marked unverified{' · '}{checked.removed} removed for contradicting the panel
              </p>
            )}
          </div>
          );
        })}

        {isLoading && messages.length > 0 && messages[messages.length - 1]?.role === 'user' && (
          <div className="flex items-center gap-2 p-3">
            <div className="w-3.5 h-3.5 border-2 rounded-full animate-ct-spin flex-shrink-0" style={{ borderColor: 'hsl(var(--ct-teal))', borderTopColor: 'transparent' }} />
            <span className="font-mono-data text-xs" style={{ color: 'hsl(var(--ct-muted))' }}>Generating response…</span>
          </div>
        )}

        <div ref={chatEndRef} />
      </div>

      {/* Suggested questions */}
      {!isLoading && (
        <div className="mt-4">
          <div className="font-mono-data uppercase text-[0.58rem] tracking-wider mb-2" style={{ color: 'hsl(var(--ct-muted))' }}>SUGGESTED QUESTIONS</div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {SUGGESTED_QUESTIONS.map(q => (
              <Button key={q} variant="secondary" onClick={() => sendMessage(q)}
                className="h-auto min-h-10 whitespace-normal justify-start text-left text-xs font-body border border-border">
                {q}
              </Button>
            ))}
          </div>
        </div>
      )}

      {/* Chat input */}
      <div className="mt-4">
        <textarea
          value={input}
          onChange={e => setInput(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendMessage(input); } }}
          placeholder="e.g. Why is Pd(OAc)₂ used here? What is the mechanism of step 2?"
          className="w-full border rounded-[3px] p-3 font-body text-sm resize-none bg-card"
          style={{ borderColor: 'hsl(var(--ct-border))', color: 'hsl(var(--ct-ink))' }}
          rows={2}
          disabled={isLoading}
        />
        <Button onClick={() => sendMessage(input)} disabled={isLoading || !input.trim()} className="mt-2 text-xs">
          Send →
        </Button>
      </div>
    </section>
  );
}
