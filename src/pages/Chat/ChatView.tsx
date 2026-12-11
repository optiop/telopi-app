import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { css, keyframes } from '@emotion/css';
import { GrafanaTheme2, locationUtil } from '@grafana/data';
import { config, getBackendSrv } from '@grafana/runtime';
import { Button, Icon, TextArea, useStyles2 } from '@grafana/ui';
import { Destination, EXAMPLES, MAX_QUESTION, OFF_TOPIC_PLAIN, Reply, Suggestion, ask, searchTerms } from './assistant';
import { findDataSource } from '../../dataSources';
import { exploreUrl } from '../../explore';
import { PLUGIN_BASE_URL, ROUTES, RUM_APP_ID } from '../../constants';
import { telopiPanelUrl } from '../../telopiPanel';

interface DashboardHit {
  uid: string;
  title: string;
  url: string;
  folderTitle?: string;
}

/** One question and, once it came back, its answer. The API answers each question on its own. */
interface Turn {
  id: number;
  question: string;
  reply?: Reply;
}

const EXPLORE_TYPE = { metrics: 'prometheus', logs: 'loki', traces: 'tempo' } as const;

/** Viewers (and play's anonymous visitors) cannot create dashboards, so they are not offered it. */
function canEdit(): boolean {
  const user = config.bootData.user;
  return user.isGrafanaAdmin || user.orgRole === 'Editor' || user.orgRole === 'Admin';
}

/** A Grafana path, with the sub-path Grafana may be served under. */
const internal = (path: string) => locationUtil.assureBaseUrl(path);

function rumInstalled(): boolean {
  return Boolean((config as unknown as { apps?: Record<string, unknown> }).apps?.[RUM_APP_ID]);
}

/** Where a destination goes: a Grafana path, or the Telopi panel (external). */
function hrefFor(to: Destination): { href: string; external: boolean } | undefined {
  switch (to.kind) {
    case 'explore': {
      const ds = findDataSource(EXPLORE_TYPE[to.signal]);
      return ds ? { href: internal(exploreUrl(ds.uid)), external: false } : undefined;
    }
    case 'route':
      if (to.path === '/dashboard/new' && !canEdit()) {
        return undefined;
      }
      return { href: internal(to.path), external: false };
    case 'app':
      // The API still calls the Usage page "cardinality".
      if (to.page === 'cardinality') {
        return { href: internal(`${PLUGIN_BASE_URL}/${ROUTES.Usage}`), external: false };
      }
      return rumInstalled() ? { href: internal(`/a/${RUM_APP_ID}/home`), external: false } : undefined;
    case 'dashboards': {
      const params = new URLSearchParams();
      if (to.query) {
        params.set('query', to.query);
      }
      if (to.tag) {
        params.set('tag', to.tag);
      }
      return { href: internal(`/dashboards?${params.toString()}`), external: false };
    }
    case 'panel':
      return { href: telopiPanelUrl(to.section), external: true };
  }
}

/** Dashboards whose title has any of the words, searched by Grafana (not only the first page). */
function useMatches(terms: string[], enabled: boolean) {
  const key = enabled ? terms.slice(0, 3).join(' ') : '';
  const [hits, setHits] = useState<DashboardHit[]>([]);
  useEffect(() => {
    let live = true;
    const words = key ? key.split(' ') : [];
    Promise.all(
      words.map((query) =>
        getBackendSrv()
          .get<DashboardHit[]>('/api/search', { type: 'dash-db', limit: 5, query })
          .catch(() => [] as DashboardHit[])
      )
    ).then((lists) => {
      if (!live) {
        return;
      }
      const seen = new Set<string>();
      setHits(
        lists
          .flat()
          .filter((d) => !seen.has(d.uid) && seen.add(d.uid))
          .slice(0, 5)
      );
    });
    return () => {
      live = false;
    };
  }, [key]);
  return key ? hits : [];
}

/** Seconds the send button stays off after each answer. */
export const COOLDOWN_SECONDS = 5;
/** The longest a 429's Retry-After keeps the button off; the note still says the full wait. */
const MAX_COOLDOWN_SECONDS = 60;
/** The tallest the input grows, in pixels, before it scrolls. */
const MAX_INPUT_HEIGHT = 240;
/** The counter shows from this many characters on. */
const COUNTER_FROM = MAX_QUESTION - 50;

/** "42 seconds", "3 minutes", "5 hours": how long to wait, in plain words. */
export function waitText(seconds: number): string {
  const plural = (n: number, unit: string) => `${n} ${unit}${n === 1 ? '' : 's'}`;
  if (seconds <= 120) {
    return plural(seconds, 'second');
  }
  if (seconds < 2 * 3600) {
    return plural(Math.ceil(seconds / 60), 'minute');
  }
  return plural(Math.ceil(seconds / 3600), 'hour');
}

/**
 * A countdown in whole seconds: `start(n)` begins one, and the number re-renders as
 * each second passes. The clock is read only in timers and handlers, not in render.
 */
function useCooldown(): [number, (seconds: number) => void] {
  const [clock, setClock] = useState({ until: 0, now: 0 });
  const msLeft = clock.until - clock.now;
  const left = Math.max(0, Math.ceil(msLeft / 1000));
  useEffect(() => {
    if (left <= 0) {
      return;
    }
    // Wake up when the displayed number changes.
    const t = setTimeout(() => setClock((c) => ({ ...c, now: Date.now() })), Math.max(1, msLeft - (left - 1) * 1000));
    return () => clearTimeout(t);
  }, [left, msLeft]);
  const start = useCallback((seconds: number) => {
    const now = Date.now();
    setClock({ until: now + seconds * 1000, now });
  }, []);
  return [left, start];
}

/** Telopi AI's small round mark, next to each answer and above the greeting. */
function Mark({ large }: { large?: boolean }) {
  const s = useStyles2(getStyles);
  return (
    <span className={large ? s.markLarge : s.mark} aria-hidden="true">
      <Icon name="ai" size={large ? 'xl' : 'md'} />
    </span>
  );
}

function LinkCard({ href, external, title, text }: { href: string; external?: boolean; title: string; text?: string }) {
  const s = useStyles2(getStyles);
  return (
    <a
      className={s.card}
      href={href}
      target={external ? '_blank' : undefined}
      rel={external ? 'noreferrer' : undefined}
    >
      <span className={s.cardBody}>
        <span className={s.cardTitle}>{title}</span>
        {text && <span className={s.muted}>{text}</span>}
        {external && <span className={s.muted}>Opens the Telopi panel in a new tab.</span>}
      </span>
      <Icon name={external ? 'external-link-alt' : 'arrow-right'} className={s.cardIcon} />
    </a>
  );
}

function SuggestionCard({ suggestion }: { suggestion: Suggestion }) {
  const link = hrefFor(suggestion.to);
  if (!link) {
    return null;
  }
  return <LinkCard href={link.href} external={link.external} title={suggestion.title} text={suggestion.why} />;
}

function Thinking() {
  const s = useStyles2(getStyles);
  return (
    <div className={s.answer}>
      <Mark />
      <div className={s.thinking}>
        <span className={s.dots} aria-hidden="true">
          <span />
          <span />
          <span />
        </span>
        <span className={s.muted}>Thinking…</span>
      </div>
    </div>
  );
}

/** Telopi AI's answer: plain text (no bubble, like Claude), then places to go. */
function Answer({ question, reply }: { question: string; reply: Reply }) {
  const s = useStyles2(getStyles);
  const offTopic = Boolean(reply.offTopic);
  // Only the suggestions this Grafana can act on: no RUM link without the RUM app, no new dashboard for a Viewer.
  const suggestions = useMemo(() => reply.suggestions.filter((sg) => hrefFor(sg.to)), [reply]);
  const terms = useMemo(() => searchTerms(question), [question]);
  const matches = useMatches(terms, !offTopic);
  const limited = reply.retryAfter !== undefined;
  const text = offTopic ? OFF_TOPIC_PLAIN : reply.text;
  const hasLinks = suggestions.length > 0 || matches.length > 0;

  return (
    <div className={s.answer}>
      <Mark />
      <div className={s.answerBody}>
        {limited && (
          <p role="status" className={s.text}>
            You asked many questions in a short time. Please try again in{' '}
            {waitText(reply.retryAfter || MAX_COOLDOWN_SECONDS)}.
          </p>
        )}
        {/* The model's answer is plain text: React escapes it, nothing is parsed as HTML, markdown or links. */}
        {text && <p className={s.text}>{text}</p>}
        {!text && hasLinks && <p className={s.text}>These places may help:</p>}
        {!text && !limited && !hasLinks && (
          <p className={s.text}>
            I could not find anything for “{question}”. Try other words, or search{' '}
            <a className={s.link} href={internal(`/dashboards?query=${encodeURIComponent(question)}`)}>
              your dashboards
            </a>
            .
          </p>
        )}
        {hasLinks && (
          <div className={s.cards}>
            {suggestions.map((sg) => (
              <SuggestionCard key={sg.title} suggestion={sg} />
            ))}
            {matches.map((d) => (
              <LinkCard
                key={d.uid}
                href={internal(d.url)}
                title={d.title}
                text={`Dashboard${d.folderTitle ? ` in ${d.folderTitle}` : ''}`}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

interface ComposerProps {
  text: string;
  setText: (t: string) => void;
  onSend: () => void;
  canSend: boolean;
  focusKey: number;
}

/** The big rounded box: a growing text area and a round send button. */
function Composer({ text, setText, onSend, canSend, focusKey }: ComposerProps) {
  const s = useStyles2(getStyles);
  const ref = useRef<HTMLTextAreaElement>(null);

  // Grow with the text, up to MAX_INPUT_HEIGHT.
  useEffect(() => {
    const el = ref.current;
    if (el) {
      el.style.height = 'auto';
      el.style.height = `${Math.min(el.scrollHeight, MAX_INPUT_HEIGHT)}px`;
    }
  }, [text]);

  // Keep the cursor in the box when the page opens, after sending and after "New chat".
  useEffect(() => {
    ref.current?.focus();
  }, [focusKey]);

  return (
    <form
      className={s.composer}
      onSubmit={(e) => {
        e.preventDefault();
        onSend();
      }}
    >
      <TextArea
        ref={ref}
        className={s.input}
        value={text}
        rows={1}
        maxLength={MAX_QUESTION}
        placeholder="Ask Telopi AI anything"
        aria-label="Ask Telopi AI"
        onChange={(e) => setText(e.currentTarget.value.slice(0, MAX_QUESTION))}
        onKeyDown={(e) => {
          // Enter sends; Shift+Enter is a new line. Not while an input method is still composing.
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            onSend();
          }
        }}
      />
      <div className={s.composerRow}>
        {text.length >= COUNTER_FROM ? (
          <span className={s.muted} aria-label="Characters used">
            {text.length}/{MAX_QUESTION}
          </span>
        ) : (
          <span />
        )}
        <Button
          type="submit"
          icon="arrow-up"
          aria-label="Send"
          className={s.send}
          disabled={!canSend || !text.trim()}
        />
      </div>
    </form>
  );
}

export function ChatView() {
  const s = useStyles2(getStyles);
  const [text, setText] = useState('');
  const [turns, setTurns] = useState<Turn[]>([]);
  const [focusKey, setFocusKey] = useState(0);
  const [remaining, startCooldown] = useCooldown();
  const nextId = useRef(0);
  // Bumped by "New chat", so an answer that comes back afterwards does not pause the new chat.
  const chat = useRef(0);
  const scroller = useRef<HTMLDivElement>(null);
  const lastQuestion = useRef<HTMLDivElement>(null);

  const loading = turns.some((t) => !t.reply);
  // One question at a time, and a pause after each answer, so nobody can hammer the model.
  const busy = loading || remaining > 0;

  const send = (question: string) => {
    const q = question.slice(0, MAX_QUESTION);
    if (busy || !q.trim()) {
      return;
    }
    const id = ++nextId.current;
    const thisChat = chat.current;
    setTurns((ts) => [...ts, { id, question: q.trim() }]);
    setText('');
    setFocusKey((k) => k + 1);
    // Claude through Telopi's API when the tenant has AI on; keyword answers otherwise.
    ask(q).then((reply) => {
      if (chat.current !== thisChat) {
        return;
      }
      setTurns((ts) => ts.map((t) => (t.id === id ? { ...t, reply } : t)));
      // A 429 without a known wait (retryAfter 0) waits the minute the note shows.
      const wait =
        reply.retryAfter === 0
          ? MAX_COOLDOWN_SECONDS
          : Math.max(COOLDOWN_SECONDS, Math.min(reply.retryAfter ?? 0, MAX_COOLDOWN_SECONDS));
      startCooldown(wait);
    });
  };

  const newChat = () => {
    chat.current++;
    setTurns([]);
    setText('');
    setFocusKey((k) => k + 1);
  };

  // While waiting, show the newest question at the bottom. Once its answer arrives, bring the
  // question to the top so the answer is read from its start; links found later then sit below.
  const last = turns[turns.length - 1];
  const lastAnswered = Boolean(last?.reply);
  useEffect(() => {
    if (!last) {
      return;
    }
    if (lastAnswered) {
      lastQuestion.current?.scrollIntoView?.({ block: 'start' });
    } else if (scroller.current) {
      scroller.current.scrollTop = scroller.current.scrollHeight;
    }
  }, [last, lastAnswered]);

  const composer = (
    <Composer text={text} setText={setText} onSend={() => send(text)} canSend={!busy} focusKey={focusKey} />
  );
  const note = (
    <>
      <p className={s.note}>
        Telopi AI does not remember earlier questions and can make mistakes. Please check important answers.
      </p>
      {remaining > 0 && !loading && <p className={s.note}>You can ask again in {waitText(remaining)}.</p>}
    </>
  );

  if (!turns.length) {
    return (
      <div className={s.root}>
        <div className={s.empty}>
          <Mark large />
          <h1 className={s.greeting}>How can I help you today?</h1>
          <div className={s.column}>
            {composer}
            {note}
          </div>
          <div className={s.chips} aria-label="Example questions" role="group">
            {EXAMPLES.map((e) => (
              <button key={e} type="button" className={s.chip} disabled={busy} onClick={() => send(e)}>
                {e}
              </button>
            ))}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className={s.root}>
      <div className={s.topBar}>
        <Button variant="secondary" fill="text" size="sm" icon="plus" onClick={newChat}>
          New chat
        </Button>
      </div>
      <div className={s.scroller} ref={scroller}>
        <div className={s.column}>
          <div className={s.thread} role="log" aria-live="polite" aria-busy={loading} aria-label="Conversation">
            {turns.map((t) => (
              <React.Fragment key={t.id}>
                <div className={s.userRow} ref={t === last ? lastQuestion : undefined}>
                  <div className={s.bubble}>{t.question}</div>
                </div>
                {t.reply ? <Answer question={t.question} reply={t.reply} /> : <Thinking />}
              </React.Fragment>
            ))}
          </div>
        </div>
      </div>
      <div className={s.bottom}>
        <div className={s.column}>
          {composer}
          {note}
        </div>
      </div>
    </div>
  );
}

const pulse = keyframes({
  '0%, 80%, 100%': { opacity: 0.25, transform: 'scale(0.8)' },
  '40%': { opacity: 1, transform: 'scale(1)' },
});

const getStyles = (theme: GrafanaTheme2) => ({
  root: css({
    display: 'flex',
    flexDirection: 'column',
    flex: '1 1 auto',
    width: '100%',
    height: '100%',
    minHeight: 0,
  }),
  column: css({ width: '100%', maxWidth: 760, margin: '0 auto', padding: theme.spacing(0, 2) }),
  empty: css({
    flex: 1,
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    gap: theme.spacing(2),
    padding: theme.spacing(4, 0),
    minHeight: 480,
  }),
  greeting: css({
    margin: 0,
    textAlign: 'center',
    fontSize: theme.typography.xxl.fontSize,
    fontWeight: theme.typography.fontWeightRegular,
    color: theme.colors.text.primary,
  }),
  chips: css({
    display: 'flex',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: theme.spacing(1),
    maxWidth: 760,
    padding: theme.spacing(0, 2),
  }),
  chip: css({
    padding: theme.spacing(0.75, 1.75),
    borderRadius: theme.shape.radius.pill,
    border: `1px solid ${theme.colors.border.weak}`,
    background: theme.colors.background.primary,
    color: theme.colors.text.secondary,
    fontSize: theme.typography.sm.fontSize,
    cursor: 'pointer',
    '&:hover:not(:disabled)': { color: theme.colors.text.primary, borderColor: theme.colors.border.strong },
    '&:focus-visible': { outline: `2px solid ${theme.colors.primary.border}`, outlineOffset: 2 },
    '&:disabled': { cursor: 'not-allowed', opacity: 0.6 },
  }),
  topBar: css({ display: 'flex', justifyContent: 'flex-end', padding: theme.spacing(1, 2, 0) }),
  scroller: css({ flex: 1, minHeight: 0, overflowY: 'auto', padding: theme.spacing(2, 0) }),
  userRow: css({ display: 'flex', justifyContent: 'flex-end', scrollMarginTop: theme.spacing(2) }),
  thread: css({ display: 'flex', flexDirection: 'column', gap: theme.spacing(3) }),
  bubble: css({
    maxWidth: '80%',
    padding: theme.spacing(1.25, 2),
    borderRadius: `calc(${theme.shape.radius.lg} * 3)`,
    background: theme.colors.background.secondary,
    border: `1px solid ${theme.colors.border.weak}`,
    color: theme.colors.text.primary,
    whiteSpace: 'pre-wrap',
    overflowWrap: 'anywhere',
  }),
  answer: css({ display: 'flex', gap: theme.spacing(1.5), alignItems: 'flex-start' }),
  answerBody: css({ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: theme.spacing(1.5) }),
  text: css({ margin: 0, lineHeight: 1.65, whiteSpace: 'pre-line', overflowWrap: 'anywhere' }),
  mark: css({
    flexShrink: 0,
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    width: 28,
    height: 28,
    borderRadius: theme.shape.radius.circle,
    background: theme.colors.primary.transparent,
    color: theme.colors.primary.text,
  }),
  markLarge: css({
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    width: 48,
    height: 48,
    borderRadius: theme.shape.radius.circle,
    background: theme.colors.primary.transparent,
    color: theme.colors.primary.text,
  }),
  thinking: css({ display: 'flex', alignItems: 'center', gap: theme.spacing(1), minHeight: 28 }),
  dots: css({
    display: 'inline-flex',
    gap: 4,
    '& > span': {
      width: 6,
      height: 6,
      borderRadius: theme.shape.radius.circle,
      background: theme.colors.text.secondary,
      animation: `${pulse} 1.2s infinite ease-in-out`,
      '&:nth-child(2)': { animationDelay: '0.15s' },
      '&:nth-child(3)': { animationDelay: '0.3s' },
      '@media (prefers-reduced-motion: reduce)': { animation: 'none', opacity: 0.6 },
    },
  }),
  cards: css({ display: 'grid', gap: theme.spacing(1) }),
  card: css({
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: theme.spacing(2),
    padding: theme.spacing(1.5, 2),
    borderRadius: `calc(${theme.shape.radius.lg} * 2)`,
    border: `1px solid ${theme.colors.border.weak}`,
    background: theme.colors.background.primary,
    color: theme.colors.text.primary,
    '&:hover': { borderColor: theme.colors.border.strong, background: theme.colors.action.hover },
    '&:focus-visible': { outline: `2px solid ${theme.colors.primary.border}`, outlineOffset: 2 },
  }),
  cardBody: css({ display: 'flex', flexDirection: 'column', gap: theme.spacing(0.25), minWidth: 0 }),
  cardTitle: css({ fontWeight: theme.typography.fontWeightMedium }),
  cardIcon: css({ flexShrink: 0, color: theme.colors.text.secondary }),
  link: css({ color: theme.colors.text.link, '&:hover': { textDecoration: 'underline' } }),
  muted: css({ color: theme.colors.text.secondary, fontSize: theme.typography.sm.fontSize }),
  bottom: css({ padding: theme.spacing(0, 0, 2) }),
  composer: css({
    display: 'flex',
    flexDirection: 'column',
    padding: theme.spacing(1, 1, 1, 0),
    borderRadius: `calc(${theme.shape.radius.lg} * 3)`,
    border: `1px solid ${theme.colors.border.medium}`,
    background: theme.colors.background.primary,
    boxShadow: theme.shadows.z2,
    '&:focus-within': { borderColor: theme.colors.border.strong, boxShadow: theme.shadows.z3 },
  }),
  // Doubled class so it beats TextArea's own border and focus ring; the box above shows focus.
  input: css({
    '&&': {
      border: 'none',
      background: 'transparent',
      boxShadow: 'none',
      resize: 'none',
      minHeight: 44,
      maxHeight: MAX_INPUT_HEIGHT,
      padding: theme.spacing(1, 2),
      fontSize: theme.typography.base.fontSize,
      lineHeight: 1.5,
    },
    '&&:focus, &&:focus-visible': { outline: 'none', boxShadow: 'none' },
  }),
  composerRow: css({
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingLeft: theme.spacing(2),
  }),
  send: css({
    '&&': {
      width: 32,
      height: 32,
      padding: 0,
      justifyContent: 'center',
      borderRadius: theme.shape.radius.circle,
    },
  }),
  note: css({
    margin: theme.spacing(1, 0, 0),
    textAlign: 'center',
    color: theme.colors.text.secondary,
    fontSize: theme.typography.sm.fontSize,
  }),
});
