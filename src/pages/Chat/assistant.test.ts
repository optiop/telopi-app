import { EXAMPLES, answer, searchTerms } from './assistant';

// The keyword rules need no backend; the real @grafana/runtime would load all of Grafana.
jest.mock('@grafana/runtime', () => ({ getBackendSrv: jest.fn() }));

const titles = (q: string) => answer(q).map((s) => s.title);

describe('answer', () => {
  it('sends cost questions to Usage first', () => {
    expect(titles('Which metrics cost the most?')[0]).toBe('Usage');
    expect(titles('What costs me the most?')[0]).toBe('Usage');
  });
  it('sends log questions to the logs', () => {
    expect(titles('Show me error logs')).toContain('Search your logs');
  });
  it('sends Kubernetes questions to the Kubernetes dashboards', () => {
    expect(titles('Are my pods restarting?')).toEqual(['Your apps and servers']);
  });
  it('sends creating a dashboard to a new dashboard', () => {
    expect(titles('Create a dashboard')).toEqual(['New dashboard']);
  });
  it('keeps billing, plan and keys in the Telopi panel', () => {
    expect(answer('Change my plan')[0].to).toEqual({ kind: 'panel', section: 'billing' });
    expect(answer('rotate my api key')[0].to).toEqual({ kind: 'panel', section: 'keys' });
  });
  it('answers nothing for an empty or unknown question', () => {
    expect(answer('   ')).toEqual([]);
    expect(answer('banana bread recipe')).toEqual([]);
  });
  it('gives at most four suggestions', () => {
    expect(answer('logs traces metrics cardinality alerts billing').length).toBeLessThanOrEqual(4);
  });
});

describe('searchTerms', () => {
  it('drops common words', () => {
    expect(searchTerms('Show me the uptime of my sites')).toEqual(['uptime', 'sites']);
  });
});

describe('review fixes', () => {
  it('sends a bare "errors" question to logs', () => {
    expect(titles('show me errors')).toContain('Search your logs');
  });
  it('sends "real users" to RUM, not to members', () => {
    const t = answer('how do real users see my site').map((s) => s.to.kind);
    expect(t).not.toContainEqual('panel');
  });
  it('has a keyword answer for every example question', () => {
    for (const e of EXAMPLES) {
      expect(answer(e).length).toBeGreaterThan(0);
    }
  });
  it('sends the website example to Uptime', () => {
    expect(titles('Is my website up?')).toContain('Uptime');
  });
});
