import { PanelSection } from '../../telopiPanel';

/**
 * Where a question should take the user. The home page's "Ask Telopi" box matches a
 * question against these by keyword, so it always answers with a place to go and never
 * makes something up. A language model can replace `answer` later behind the same shape.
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
      /\b(cardinality|series|expensive|costs? (the )?most|too many metrics|drop (a |this )?metric|biggest metrics?|label values?)\b/,
    title: 'Cardinality',
    why: 'Your metrics and labels ranked by active series, the main driver of cost.',
    to: { kind: 'app', page: 'cardinality' },
  },
  {
    words: /\b(logs?|errors?|exceptions?|stack ?traces?|loki|grep|log lines?)\b/,
    title: 'Explore logs',
    why: 'Search and filter your logs in Loki.',
    to: { kind: 'explore', signal: 'logs' },
  },
  {
    words: /\b(traces?|spans?|tempo|slow requests?|latency of|request path|distributed)\b/,
    title: 'Explore traces',
    why: 'Find a request and follow it across your services in Tempo.',
    to: { kind: 'explore', signal: 'traces' },
  },
  {
    words: /\b(metrics?|promql|cpu|memory|disk|graph|query|prometheus|mimir)\b/,
    title: 'Explore metrics',
    why: 'Query your metrics in Mimir with PromQL.',
    to: { kind: 'explore', signal: 'metrics' },
  },
  {
    words: /\b(create|new|build|make)\b.*\bdashboards?\b|\bdashboards?\b.*\b(create|new|build)\b/,
    title: 'New dashboard',
    why: 'Start an empty dashboard and add your first panel.',
    to: { kind: 'route', path: '/dashboard/new' },
  },
  {
    words:
      /\b(kubernetes|k8s|pods?|nodes?|clusters?|namespaces?|containers?|volumes?|pvcs?|control plane|api server|coredns)\b/,
    title: 'Kubernetes dashboards',
    why: 'Clusters, workloads, pods, nodes, volumes and the control plane.',
    to: { kind: 'dashboards', tag: 'kubernetes' },
  },
  {
    words: /\b(uptime|is .* down|status page|availability|sites?|websites? (down|up)|ssl|certificate)\b/,
    title: 'Uptime',
    why: 'Whether your sites answer, how fast, and when their certificates expire.',
    to: { kind: 'dashboards', query: 'Uptime' },
  },
  {
    words: /\b(machines?|hosts?|servers?|vms?|node exporter)\b/,
    title: 'Machines',
    why: 'CPU, memory, disks and network of each machine.',
    to: { kind: 'dashboards', query: 'Machines' },
  },
  {
    words: /\b(rum|real user|web vitals|visitors?|frontend|browser|page loads?|faro)\b/,
    title: 'Real User Monitoring',
    why: 'How real visitors experience your web apps.',
    to: { kind: 'app', page: 'rum' },
  },
  {
    words: /\b(alerts?|alerting|alert rules?|notifications?|contact points?|on-?call|paged?)\b/,
    title: 'Alerting',
    why: 'Your alert rules, what is firing, and where notifications go.',
    to: { kind: 'route', path: '/alerting/list' },
  },
  {
    words: /\b(bill(ing)?|invoices?|pay(ment)?|plan|subscription|pricing|price|upgrade|downgrade|trial)\b/,
    title: 'Billing in the Telopi panel',
    why: 'Your plan, subscription and invoices are managed in the Telopi panel.',
    to: { kind: 'panel', section: 'billing' },
  },
  {
    words: /\b(api keys?|tokens?|credentials?|passwords? for (ingest|alloy)|ingest (key|login))\b/,
    title: 'Keys in the Telopi panel',
    why: 'Ingest logins and API keys are managed in the Telopi panel.',
    to: { kind: 'panel', section: 'keys' },
  },
  {
    words: /\b(members?|invite|team ?mates?|(?<!real )users?|roles?|permissions?|sso|security|2fa|mfa)\b/,
    title: 'People and security in the Telopi panel',
    why: 'Who can sign in, and how, is managed in the Telopi panel.',
    to: { kind: 'panel', section: 'security' },
  },
  {
    words: /\b(connect|install|agent|alloy|send (data|metrics|logs)|onboard(ing)?|integrations?|snippet)\b/,
    title: 'Connect a source in the Telopi panel',
    why: 'The install commands for Alloy, Kubernetes and your website.',
    to: { kind: 'panel', section: 'connect' },
  },
  {
    words: /\b(drop rules?|ingest polic(y|ies)|retention|limits?|quota)\b/,
    title: 'Data policy in the Telopi panel',
    why: 'Drop rules, limits and retention are set in the Telopi panel.',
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

export const EXAMPLES = [
  'Which metrics cost the most?',
  'Show me error logs',
  'Are my pods restarting?',
  'Is my website up?',
  'Change my plan',
];
