import { lastValueFrom } from 'rxjs';
import { getBackendSrv } from '@grafana/runtime';
import { PanelSection } from '../../telopiPanel';

/**
 * Where a question should take the user. The Chat page (Telopi AI) asks Claude
 * through the plugin's backend and Telopi's API (`ask`); when that is not available it
 * matches the question against these rules by keyword (`answer`). Either way it only
 * offers places from this list.
 */
export type Destination =
  | { kind: 'explore'; signal: 'metrics' | 'logs' | 'traces' }
  | { kind: 'route'; path: string }
  | { kind: 'app'; page: 'cardinality' | 'rum' }
  | { kind: 'dashboards'; query?: string; tag?: string }
  | { kind: 'panel'; section: PanelSection };

export interface Suggestion {
  title: string;
  why: string;
  to: Destination;
}

interface Rule extends Suggestion {
  words: RegExp;
}

const RULES: Rule[] = [
  {
    words:
      /\b(cardinality|usage|series|expensive|costs? (me |us )?(the )?most|too many metrics|too much data|drop (a |this )?metric|biggest metrics?|label values?)\b/,
    title: 'Usage',
    why: 'See which data costs you the most, and what you could stop sending.',
    to: { kind: 'app', page: 'cardinality' },
  },
  {
    words: /\b(logs?|errors?|exceptions?|stack ?traces?|loki|grep|log lines?)\b/,
    title: 'Search your logs',
    why: 'Read the messages your apps write, such as errors.',
    to: { kind: 'explore', signal: 'logs' },
  },
  {
    words: /\b(traces?|spans?|tempo|slow requests?|latency of|request path|distributed)\b/,
    title: 'Follow a request',
    why: 'Follow one request step by step through your systems and see where it slows down.',
    to: { kind: 'explore', signal: 'traces' },
  },
  {
    words: /\b(metrics?|promql|cpu|memory|disk|graph|query|prometheus|mimir)\b/,
    title: 'Chart your numbers',
    why: 'Draw a chart of any number you send, such as memory use or response time.',
    to: { kind: 'explore', signal: 'metrics' },
  },
  {
    words: /\b(create|new|build|make)\b.*\bdashboards?\b|\bdashboards?\b.*\b(create|new|build)\b/,
    title: 'New dashboard',
    why: 'Start an empty dashboard and add your first chart.',
    to: { kind: 'route', path: '/dashboard/new' },
  },
  {
    words:
      /\b(kubernetes|k8s|pods?|nodes?|clusters?|namespaces?|containers?|volumes?|pvcs?|control plane|api server|coredns)\b/,
    title: 'Your apps and servers',
    why: 'How the computers your apps run on, and the apps themselves, are doing.',
    to: { kind: 'dashboards', tag: 'kubernetes' },
  },
  {
    words: /\b(uptime|is .* down|status page|availability|sites?|websites? (down|up)|ssl|certificate)\b/,
    title: 'Uptime',
    why: 'Whether your websites are up, how fast they answer, and when their certificates run out.',
    to: { kind: 'dashboards', query: 'Uptime' },
  },
  {
    words: /\b(machines?|hosts?|servers?|vms?|node exporter)\b/,
    title: 'Servers',
    why: 'How busy each server is: processor, memory, disk and network.',
    to: { kind: 'dashboards', query: 'Machines' },
  },
  {
    words: /\b(rum|real user|web vitals|visitors?|frontend|browser|page loads?|faro)\b/,
    title: 'Your visitors',
    why: 'How fast and smooth your websites feel to real visitors.',
    to: { kind: 'app', page: 'rum' },
  },
  {
    words: /\b(alerts?|alerting|alert rules?|notifications?|contact points?|on-?call|paged?)\b/,
    title: 'Alerts',
    why: 'Your alerts, which ones are going off, and who gets told.',
    to: { kind: 'route', path: '/alerting/list' },
  },
  {
    words: /\b(bill(ing)?|invoices?|pay(ment)?|plan|subscription|pricing|price|upgrade|downgrade|trial)\b/,
    title: 'Billing in the Telopi panel',
    why: 'Your plan, subscription and invoices are in the Telopi panel.',
    to: { kind: 'panel', section: 'billing' },
  },
  {
    words: /\b(api keys?|tokens?|credentials?|passwords? for (ingest|alloy)|ingest (key|login))\b/,
    title: 'Keys in the Telopi panel',
    why: 'The logins and keys your systems use to send data are in the Telopi panel.',
    to: { kind: 'panel', section: 'keys' },
  },
  {
    words: /\b(members?|invite|team ?mates?|(?<!real )users?|roles?|permissions?|sso|security|2fa|mfa)\b/,
    title: 'People and sign-in in the Telopi panel',
    why: 'Who can sign in, and how, is set in the Telopi panel.',
    to: { kind: 'panel', section: 'security' },
  },
  {
    words: /\b(connect|install|agent|alloy|send (data|metrics|logs)|onboard(ing)?|integrations?|snippet)\b/,
    title: 'Start sending data',
    why: 'Step-by-step setup for your servers, Kubernetes and websites, in the Telopi panel.',
    to: { kind: 'panel', section: 'connect' },
  },
  {
    words: /\b(drop rules?|ingest polic(y|ies)|retention|limits?|quota)\b/,
    title: 'Data rules in the Telopi panel',
    why: 'Choose what to stop sending, your limits, and how long data is kept.',
    to: { kind: 'panel', section: 'data-policy' },
  },
  {
    words: /\b(settings?|account|organi[sz]ation|delete (my )?account)\b/,
    title: 'Settings in the Telopi panel',
    why: 'Your organization and account settings.',
    to: { kind: 'panel', section: 'settings' },
  },
];

/** The words worth searching dashboard titles for, once common words are left out. */
const STOP = new Set(
  'a an the my our your me i we to of in on for and or is are was were be show find open where what how can do does see look at with from about any all please want need give get'.split(
    ' '
  )
);

export function searchTerms(question: string): string[] {
  return question
    .toLowerCase()
    .split(/[^a-z0-9-]+/)
    .filter((w) => w.length > 2 && !STOP.has(w));
}

/** Up to four places to go for a question, best first. Empty when nothing matches. */
export function answer(question: string): Suggestion[] {
  const q = question.toLowerCase().trim();
  if (!q) {
    return [];
  }
  const out: Suggestion[] = [];
  for (const { words, ...suggestion } of RULES) {
    if (words.test(q) && !out.some((s) => s.title === suggestion.title)) {
      out.push(suggestion);
    }
  }
  return out.slice(0, 4);
}

/** Example questions on the empty chat, in plain words; each has a keyword answer too. */
export const EXAMPLES = [
  'What costs me the most?',
  'Is my website up?',
  'Show me recent errors',
  'How do I change my plan?',
];

/** The routes a model may send someone to; everything else goes through the other kinds. */
export const ROUTE_ALLOWLIST = ['/dashboard/new', '/alerting/list'];
const SIGNALS = ['metrics', 'logs', 'traces'];
const PAGES = ['cardinality', 'rum'];
const SECTIONS: PanelSection[] = ['', 'billing', 'settings', 'keys', 'security', 'connect', 'data-policy', 'usage'];

const isString = (v: unknown): v is string => typeof v === 'string';
const optString = (v: unknown) => v === undefined || isString(v);

/** A destination rebuilt with only its own fields, or undefined when it is not one the page knows. */
export function toDestination(v: unknown): Destination | undefined {
  if (!v || typeof v !== 'object') {
    return undefined;
  }
  const d = v as Record<string, unknown>;
  switch (d.kind) {
    case 'explore':
      return isString(d.signal) && SIGNALS.includes(d.signal)
        ? { kind: 'explore', signal: d.signal as 'metrics' | 'logs' | 'traces' }
        : undefined;
    case 'route':
      return isString(d.path) && ROUTE_ALLOWLIST.includes(d.path) ? { kind: 'route', path: d.path } : undefined;
    case 'app':
      return isString(d.page) && PAGES.includes(d.page)
        ? { kind: 'app', page: d.page as 'cardinality' | 'rum' }
        : undefined;
    case 'dashboards':
      if (!optString(d.query) || !optString(d.tag)) {
        return undefined;
      }
      return {
        kind: 'dashboards',
        ...(d.query ? { query: d.query as string } : {}),
        ...(d.tag ? { tag: d.tag as string } : {}),
      };
    case 'panel':
      return isString(d.section) && SECTIONS.includes(d.section as PanelSection)
        ? { kind: 'panel', section: d.section as PanelSection }
        : undefined;
  }
  return undefined;
}

/**
 * What the box shows: the model's plain-text answer (absent for keyword answers) and
 * places to go. `retryAfter` (seconds, 0 when unknown) is set when the question was
 * refused for asking too often; `offTopic` when the API declined an unrelated question.
 */
export interface Reply {
  text?: string;
  suggestions: Suggestion[];
  retryAfter?: number;
  offTopic?: boolean;
}

export const ASK_URL = '/api/plugins/optiop-telopi-app/resources/ask';

/** The most characters a question may have; the input stops there and the backend cuts there. */
export const MAX_QUESTION = 300;

/**
 * The fixed texts Telopi's API answers for a question unrelated to Telopi or Grafana
 * (optiop/gaas, internal/assistant). Shown alone, without suggestions, as OFF_TOPIC_PLAIN.
 * The first is the API's sentence before PLT-331, the second assistant.Refusal since then
 * (optiop/gaas#1240); keep both until every environment runs the second.
 */
export const OFF_TOPIC_TEXTS = [
  "I can only help with Telopi and your observability data: finding metrics, logs and traces, dashboards, alerts, cardinality, and where Telopi's settings are.",
  'I can only help with Telopi: finding your data, dashboards and alerts, what costs you the most, and where your settings are.',
];
/** The API's sentence before PLT-331, kept for the tests and older APIs. */
export const OFF_TOPIC_TEXT = OFF_TOPIC_TEXTS[0];

/** What the chat shows for either of OFF_TOPIC_TEXTS: the API's own plain sentence. */
export const OFF_TOPIC_PLAIN = OFF_TOPIC_TEXTS[1];

/** A question needs at least one letter (any script) to be worth asking. */
export const hasLetters = (q: string) => /\p{L}/u.test(q);

function retryAfterOf(err: unknown): number | undefined {
  if (!err || typeof err !== 'object' || (err as { status?: unknown }).status !== 429) {
    return undefined;
  }
  const n = Number((err as { data?: { retryAfter?: unknown } }).data?.retryAfter);
  return Number.isFinite(n) && n > 0 ? Math.ceil(n) : 0;
}

/**
 * Asks Claude through the plugin's backend, which calls Telopi's API with the Grafana's
 * token. Anything but a 200 with a usable answer (the tenant has not enabled AI, a daily
 * cap, no token, a timeout) falls back to the keyword answer, without text.
 */
export async function ask(question: string): Promise<Reply> {
  const fallback = (): Reply => ({ suggestions: answer(question) });
  const q = question.trim().slice(0, MAX_QUESTION);
  if (!q || !hasLetters(q)) {
    return fallback();
  }
  try {
    const res = await lastValueFrom(
      getBackendSrv().fetch<unknown>({
        url: ASK_URL,
        method: 'POST',
        data: { question: q },
        showErrorAlert: false,
        showSuccessAlert: false,
      })
    );
    if (res.status !== 200 || !res.data || typeof res.data !== 'object') {
      return fallback();
    }
    const body = res.data as { text?: unknown; suggestions?: unknown };
    const text = isString(body.text) ? body.text.trim().slice(0, 400) : '';
    if (OFF_TOPIC_TEXTS.includes(text)) {
      return { text, suggestions: [], offTopic: true };
    }
    const suggestions: Suggestion[] = [];
    for (const s of Array.isArray(body.suggestions) ? body.suggestions : []) {
      const to = toDestination(s?.to);
      if (to && isString(s.title) && s.title.trim() && suggestions.length < 4) {
        suggestions.push({ title: s.title.trim(), why: isString(s.why) ? s.why.trim() : '', to });
      }
    }
    if (!text && !suggestions.length) {
      return fallback();
    }
    return { ...(text ? { text } : {}), suggestions };
  } catch (err) {
    const retryAfter = retryAfterOf(err);
    return retryAfter === undefined ? fallback() : { ...fallback(), retryAfter };
  }
}
