import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { css } from '@emotion/css';
import { GrafanaTheme2, locationUtil } from '@grafana/data';
import { config, getBackendSrv } from '@grafana/runtime';
import { Button, Icon, IconName, Input, LinkButton, Stack, Text, TextLink, useStyles2 } from '@grafana/ui';
import { Destination, EXAMPLES, MAX_QUESTION, Reply, Suggestion, ask as askTelopi, searchTerms } from './assistant';
import { findDataSource } from '../../dataSources';
import { exploreUrl } from '../../explore';
import { PLUGIN_BASE_URL, ROUTES, RUM_APP_ID } from '../../constants';
import { telopiPanelUrl } from '../../telopiPanel';

interface DashboardHit {
  uid: string;
  title: string;
  url: string;
  tags?: string[];
  folderTitle?: string;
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
      if (to.page === 'cardinality') {
        return { href: internal(`${PLUGIN_BASE_URL}/${ROUTES.Cardinality}`), external: false };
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

function useDashboards(query?: string) {
  const [hits, setHits] = useState<DashboardHit[] | undefined>(undefined);
  useEffect(() => {
    let live = true;
    getBackendSrv()
      .get<DashboardHit[]>('/api/search', { type: 'dash-db', limit: 50, ...(query ? { query } : {}) })
      .then((r) => live && setHits(r))
      .catch(() => live && setHits([]));
    return () => {
      live = false;
    };
  }, [query]);
  return hits;
}

/** Dashboards whose title has any of the words, searched by Grafana (not only the first page). */
function useMatches(terms: string[]) {
  const key = terms.slice(0, 3).join(' ');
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

function Card({
  icon,
  title,
  text,
  href,
  external,
}: {
  icon: IconName;
  title: string;
  text: string;
  href: string;
  external?: boolean;
}) {
  const s = useStyles2(getStyles);
  return (
    <a
      className={s.card}
      href={external ? href : internal(href)}
      target={external ? '_blank' : undefined}
      rel={external ? 'noreferrer' : undefined}
    >
      <Icon name={icon} size="xl" className={s.cardIcon} />
      <div>
        <div className={s.cardTitle}>
          {title} {external && <Icon name="external-link-alt" size="sm" />}
        </div>
        <div className={s.cardText}>{text}</div>
      </div>
    </a>
  );
}

function SuggestionRow({ s }: { s: Suggestion }) {
  const styles = useStyles2(getStyles);
  const link = hrefFor(s.to);
  if (!link) {
    return null;
  }
  return (
    <div className={styles.suggestion}>
      <div>
        <Text weight="medium">{s.title}</Text>
        <div className={styles.cardText}>{s.why}</div>
      </div>
      <LinkButton
        href={link.href}
        target={link.external ? '_blank' : undefined}
        variant={link.external ? 'secondary' : 'primary'}
        icon={link.external ? 'external-link-alt' : 'arrow-right'}
        size="sm"
      >
        {link.external ? 'Open the Telopi panel' : 'Go'}
      </LinkButton>
    </div>
  );
}

/** Seconds the Ask button stays off after each answer. */
export const COOLDOWN_SECONDS = 5;
/** The longest a 429's Retry-After keeps the button off; the note still says the full wait. */
const MAX_COOLDOWN_SECONDS = 60;

/** "45 s", "3 min", "5 h": how long to wait, for the rate-limit note. */
export function waitText(seconds: number): string {
  if (seconds <= 120) {
    return `${seconds} s`;
  }
  if (seconds < 2 * 3600) {
    return `${Math.ceil(seconds / 60)} min`;
  }
  return `${Math.ceil(seconds / 3600)} h`;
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

export function Ask() {
  const s = useStyles2(getStyles);
  const [text, setText] = useState('');
  const [asked, setAsked] = useState('');
  const [reply, setReply] = useState<Reply | undefined>(undefined);
  const [remaining, startCooldown] = useCooldown();
  // Only the latest question's answer is shown, however the calls finish.
  const latest = useRef(0);
  // Only the suggestions this Grafana can act on: no RUM link without the RUM app, no new dashboard for a Viewer.
  const suggestions = useMemo(() => (reply?.suggestions ?? []).filter((sg) => hrefFor(sg.to)), [reply]);
  const offTopic = Boolean(reply?.offTopic);
  const terms = useMemo(() => searchTerms(asked), [asked]);
  const found = useMatches(terms);
  const matches = offTopic ? [] : found;
  const loading = Boolean(asked) && !reply;
  // One question at a time, and a pause after each answer, so nobody can hammer the model.
  const busy = loading || remaining > 0;

  const ask = (question: string) => {
    const q = question.slice(0, MAX_QUESTION);
    if (busy || !q.trim()) {
      return;
    }
    setText(q);
    setAsked(q);
    setReply(undefined);
    const id = ++latest.current;
    // Claude through Telopi's API when the tenant has AI on; keyword answers otherwise.
    askTelopi(q).then((r) => {
      if (id === latest.current) {
        setReply(r);
        // A 429 without a known wait (retryAfter 0) waits the minute the note shows.
        const wait =
          r.retryAfter === 0
            ? MAX_COOLDOWN_SECONDS
            : Math.max(COOLDOWN_SECONDS, Math.min(r.retryAfter ?? 0, MAX_COOLDOWN_SECONDS));
        startCooldown(wait);
      }
    });
  };

  return (
    <section className={s.ask}>
      <Text element="h2" variant="h3">
        What do you want to do?
      </Text>
      <form
        className={s.askRow}
        onSubmit={(e) => {
          e.preventDefault();
          ask(text);
        }}
      >
        <Input
          value={text}
          onChange={(e) => setText(e.currentTarget.value.slice(0, MAX_QUESTION))}
          placeholder="Ask Telopi, e.g. which metrics cost the most?"
          prefix={<Icon name="ai" />}
          suffix={
            <span className={s.cardText} aria-label="Characters used">
              {text.length}/{MAX_QUESTION}
            </span>
          }
          maxLength={MAX_QUESTION}
          disabled={loading}
          aria-label="Ask Telopi"
        />
        <Button type="submit" icon="arrow-right" disabled={busy || !text.trim()}>
          {remaining > 0 ? `Ask (${remaining} s)` : 'Ask'}
        </Button>
      </form>
      <Stack gap={1} wrap="wrap">
        {EXAMPLES.map((e) => (
          <Button key={e} size="sm" variant="secondary" fill="outline" disabled={busy} onClick={() => ask(e)}>
            {e}
          </Button>
        ))}
      </Stack>
      {asked && (
        <div className={s.answers} aria-busy={loading}>
          {loading && (
            <div className={s.cardText}>
              <Icon name="spinner" /> Thinking…
            </div>
          )}
          {reply?.retryAfter !== undefined && (
            <div className={s.cardText} role="status">
              Too many questions, try again in {waitText(reply.retryAfter || MAX_COOLDOWN_SECONDS)}.
            </div>
          )}
          {/* The model's answer is plain text: React escapes it, nothing is parsed as HTML, markdown or links. */}
          {reply?.text && (
            <div className={s.modelText}>
              <Icon name="ai" className={s.cardIcon} />
              <div>
                <div>{reply.text}</div>
                <div className={s.cardText}>Answered by Claude. Check before you act on it.</div>
              </div>
            </div>
          )}
          {suggestions.map((sg) => (
            <SuggestionRow key={sg.title} s={sg} />
          ))}
          {matches.map((d) => (
            <div key={d.uid} className={s.suggestion}>
              <div>
                <Text weight="medium">{d.title}</Text>
                <div className={s.cardText}>Dashboard{d.folderTitle ? ` in ${d.folderTitle}` : ''}</div>
              </div>
              <LinkButton href={internal(d.url)} icon="arrow-right" size="sm">
                Open
              </LinkButton>
            </div>
          ))}
          {!loading && !reply?.text && reply?.retryAfter === undefined && !suggestions.length && !matches.length && (
            <div className={s.cardText}>
              Nothing matched “{asked}”. Try Explore, or search{' '}
              <TextLink href={internal(`/dashboards?query=${encodeURIComponent(asked)}`)} inline>
                your dashboards
              </TextLink>
              .
            </div>
          )}
        </div>
      )}
    </section>
  );
}

export function HomeView() {
  const s = useStyles2(getStyles);
  const dashboards = useDashboards();
  const metrics = findDataSource('prometheus');
  const logs = findDataSource('loki');
  const traces = findDataSource('tempo');

  return (
    <div className={s.page}>
      <Ask />

      <section>
        <Text element="h2" variant="h4">
          Every day
        </Text>
        <div className={s.grid}>
          {metrics && (
            <Card
              icon="chart-line"
              title="Explore metrics"
              text="Query Mimir with PromQL."
              href={exploreUrl(metrics.uid)}
            />
          )}
          {logs && (
            <Card icon="gf-logs" title="Explore logs" text="Search and filter your logs." href={exploreUrl(logs.uid)} />
          )}
          {traces && (
            <Card
              icon="gf-traces"
              title="Explore traces"
              text="Follow a request across services."
              href={exploreUrl(traces.uid)}
            />
          )}
          <Card icon="apps" title="Dashboards" text="Kubernetes, Machines, Uptime and your own." href="/dashboards" />
          <Card icon="bell" title="Alerting" text="Rules, what is firing, and where it goes." href="/alerting/list" />
          <Card
            icon="layer-group"
            title="Cardinality"
            text="Which metrics and labels drive your series."
            href={`${PLUGIN_BASE_URL}/${ROUTES.Cardinality}`}
          />
          {rumInstalled() && (
            <Card
              icon="globe"
              title="Real User Monitoring"
              text="How real visitors experience your sites."
              href={`/a/${RUM_APP_ID}/home`}
            />
          )}
        </div>
      </section>

      <section>
        <Text element="h2" variant="h4">
          Your dashboards
        </Text>
        {dashboards === undefined ? (
          <div className={s.cardText}>Loading…</div>
        ) : dashboards.length === 0 ? (
          <div className={s.cardText}>
            No dashboards yet.
            {canEdit() && (
              <>
                {' '}
                <TextLink href={internal('/dashboard/new')} inline>
                  Create one
                </TextLink>
                .
              </>
            )}
          </div>
        ) : (
          <ul className={s.list}>
            {dashboards.slice(0, 12).map((d) => (
              <li key={d.uid}>
                <TextLink href={d.url} inline={false}>
                  {d.title}
                </TextLink>
                {d.folderTitle && <span className={s.cardText}> · {d.folderTitle}</span>}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className={s.panel}>
        <div>
          <Text weight="medium">Billing, plan, keys and members</Text>
          <div className={s.cardText}>
            Everything that is not daily work stays in the Telopi panel: your subscription and invoices, ingest keys,
            who can sign in, and connecting new sources.
          </div>
        </div>
        <LinkButton href={telopiPanelUrl()} target="_blank" variant="secondary" icon="external-link-alt">
          Open the Telopi panel
        </LinkButton>
      </section>
    </div>
  );
}

const getStyles = (theme: GrafanaTheme2) => ({
  page: css({ display: 'flex', flexDirection: 'column', gap: theme.spacing(4), maxWidth: 1200 }),
  ask: css({
    display: 'flex',
    flexDirection: 'column',
    gap: theme.spacing(1.5),
    padding: theme.spacing(3),
    borderRadius: theme.shape.radius.lg,
    background: theme.colors.background.secondary,
    border: `1px solid ${theme.colors.border.weak}`,
  }),
  askRow: css({ display: 'flex', gap: theme.spacing(1) }),
  modelText: css({
    display: 'flex',
    gap: theme.spacing(1.5),
    alignItems: 'flex-start',
    whiteSpace: 'pre-line',
    padding: theme.spacing(1.5, 2),
  }),
  answers: css({ display: 'flex', flexDirection: 'column', gap: theme.spacing(1), marginTop: theme.spacing(1) }),
  suggestion: css({
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: theme.spacing(2),
    padding: theme.spacing(1.5, 2),
    borderRadius: theme.shape.radius.default,
    background: theme.colors.background.primary,
    border: `1px solid ${theme.colors.border.weak}`,
  }),
  grid: css({
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))',
    gap: theme.spacing(2),
    marginTop: theme.spacing(1.5),
  }),
  card: css({
    display: 'flex',
    gap: theme.spacing(2),
    alignItems: 'flex-start',
    padding: theme.spacing(2),
    borderRadius: theme.shape.radius.default,
    background: theme.colors.background.secondary,
    border: `1px solid ${theme.colors.border.weak}`,
    color: theme.colors.text.primary,
    '&:hover': { borderColor: theme.colors.border.strong, background: theme.colors.action.hover },
  }),
  cardIcon: css({ color: theme.colors.primary.text, flexShrink: 0 }),
  cardTitle: css({ fontWeight: theme.typography.fontWeightMedium, marginBottom: theme.spacing(0.5) }),
  cardText: css({ color: theme.colors.text.secondary, fontSize: theme.typography.bodySmall.fontSize }),
  list: css({
    listStyle: 'none',
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))',
    gap: theme.spacing(1),
    marginTop: theme.spacing(1.5),
  }),
  panel: css({
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: theme.spacing(2),
    padding: theme.spacing(2),
    borderRadius: theme.shape.radius.default,
    border: `1px dashed ${theme.colors.border.medium}`,
  }),
});
