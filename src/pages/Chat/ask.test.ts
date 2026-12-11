import { of, throwError } from 'rxjs';
import { ASK_URL, OFF_TOPIC_TEXT, OFF_TOPIC_TEXTS, answer, ask, toDestination } from './assistant';

const fetch = jest.fn();
jest.mock('@grafana/runtime', () => ({
  getBackendSrv: () => ({ fetch }),
}));

const reply = (status: number, data: unknown) => of({ status, data });

beforeEach(() => fetch.mockReset());

describe('ask', () => {
  it('returns the model text and allowed suggestions on 200', async () => {
    fetch.mockReturnValue(
      reply(200, {
        text: 'Cardinality ranks your metrics by series.',
        suggestions: [
          { title: 'Cardinality', why: 'Series by metric.', to: { kind: 'app', page: 'cardinality' } },
          { title: 'Admin', why: 'No.', to: { kind: 'route', path: '/admin/users' } },
          { title: 'Link', why: 'No.', to: { kind: 'url', href: 'https://example.com' } },
        ],
      })
    );
    const r = await ask('Which metrics cost the most?');
    expect(r.text).toBe('Cardinality ranks your metrics by series.');
    expect(r.suggestions).toEqual([
      { title: 'Cardinality', why: 'Series by metric.', to: { kind: 'app', page: 'cardinality' } },
    ]);
    expect(fetch).toHaveBeenCalledWith(
      expect.objectContaining({
        url: ASK_URL,
        method: 'POST',
        data: { question: 'Which metrics cost the most?' },
        showErrorAlert: false,
      })
    );
  });

  it('sends at most 300 characters', async () => {
    fetch.mockReturnValue(reply(200, { text: 'ok', suggestions: [] }));
    await ask('x'.repeat(400));
    expect(fetch.mock.calls[0][0].data.question).toHaveLength(300);
  });

  it.each([403, 429, 503, 502])('falls back to keywords on %i, without text', async (status) => {
    fetch.mockReturnValue(throwError(() => ({ status, data: { reason: 'ai-not-enabled' } })));
    const r = await ask('Show me error logs');
    expect(r.text).toBeUndefined();
    expect(r.suggestions).toEqual(answer('Show me error logs'));
  });

  it('falls back when a 200 has nothing usable', async () => {
    fetch.mockReturnValue(
      reply(200, { text: '', suggestions: [{ title: 'x', why: 'y', to: { kind: 'route', path: '/x' } }] })
    );
    const r = await ask('Change my plan');
    expect(r).toEqual({ suggestions: answer('Change my plan') });
  });

  it('falls back on a non-200 success status and on a malformed body', async () => {
    fetch.mockReturnValueOnce(reply(204, undefined)).mockReturnValueOnce(reply(200, 'oops'));
    expect((await ask('Show me error logs')).text).toBeUndefined();
    expect((await ask('Show me error logs')).text).toBeUndefined();
  });

  it('on 429 falls back to keywords and says how long to wait', async () => {
    fetch.mockReturnValue(throwError(() => ({ status: 429, data: { reason: 'rate-limited', retryAfter: 45 } })));
    const r = await ask('Show me error logs');
    expect(r).toEqual({ suggestions: answer('Show me error logs'), retryAfter: 45 });
  });

  it('on 429 without a wait marks it unknown (0)', async () => {
    fetch.mockReturnValue(throwError(() => ({ status: 429, data: { reason: 'rate-limited' } })));
    expect((await ask('Show me error logs')).retryAfter).toBe(0);
  });

  it('marks the fixed off-topic text and drops its suggestions', async () => {
    fetch.mockReturnValue(
      reply(200, {
        text: OFF_TOPIC_TEXT,
        suggestions: [{ title: 'Logs', why: '', to: { kind: 'explore', signal: 'logs' } }],
      })
    );
    expect(await ask('banana bread recipe')).toEqual({ text: OFF_TOPIC_TEXT, suggestions: [], offTopic: true });
  });

  it("marks the API's plain off-topic text (PLT-331) the same way", async () => {
    fetch.mockReturnValue(reply(200, { text: OFF_TOPIC_TEXTS[1], suggestions: [] }));
    expect(await ask('banana bread recipe')).toEqual({ text: OFF_TOPIC_TEXTS[1], suggestions: [], offTopic: true });
  });

  it('does not call the backend for a question without letters', async () => {
    expect(await ask('1234 ?!')).toEqual({ suggestions: [] });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('does not call the backend for an empty question', async () => {
    expect(await ask('   ')).toEqual({ suggestions: [] });
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe('toDestination', () => {
  it('keeps only known kinds and fields', () => {
    expect(toDestination({ kind: 'explore', signal: 'logs', extra: 1 })).toEqual({ kind: 'explore', signal: 'logs' });
    expect(toDestination({ kind: 'panel', section: '' })).toEqual({ kind: 'panel', section: '' });
    expect(toDestination({ kind: 'panel' })).toBeUndefined();
    expect(toDestination({ kind: 'route', path: '/alerting/list' })).toEqual({ kind: 'route', path: '/alerting/list' });
    expect(toDestination({ kind: 'route', path: 'https://evil.example' })).toBeUndefined();
    expect(toDestination({ kind: 'dashboards', tag: 'kubernetes' })).toEqual({ kind: 'dashboards', tag: 'kubernetes' });
    expect(toDestination({ kind: 'dashboards', query: 3 })).toBeUndefined();
    expect(toDestination(null)).toBeUndefined();
  });
});
