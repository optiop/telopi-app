import { answer, searchTerms } from './assistant';

// The keyword rules need no backend; the real @grafana/runtime would load all of Grafana.
jest.mock('@grafana/runtime', () => ({ getBackendSrv: jest.fn() }));

const titles = (q: string) => answer(q).map((s) => s.title);

describe('answer', () => {
  it('sends cost questions to Cardinality first', () => {
    expect(titles('Which metrics cost the most?')[0]).toBe('Cardinality');
  });
  it('sends log questions to Explore logs', () => {
    expect(titles('Show me error logs')).toContain('Explore logs');
  });
  it('sends Kubernetes questions to the Kubernetes dashboards', () => {
    expect(titles('Are my pods restarting?')).toEqual(['Kubernetes dashboards']);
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
    expect(titles('show me errors')).toContain('Explore logs');
  });
  it('sends "real users" to RUM, not to members', () => {
    const t = answer('how do real users see my site').map((s) => s.to.kind);
    expect(t).not.toContainEqual('panel');
  });
  it('sends the website example to Uptime', () => {
    expect(titles('Is my website up?')).toContain('Uptime');
  });
});
