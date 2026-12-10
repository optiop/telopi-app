import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { of, throwError } from 'rxjs';
import { Ask, COOLDOWN_SECONDS, waitText } from './HomeView';
import { OFF_TOPIC_TEXT, answer } from './assistant';

const fetch = jest.fn();
const get = jest.fn();
jest.mock('@grafana/runtime', () => ({
  config: { bootData: { user: { orgRole: 'Viewer', isGrafanaAdmin: false } }, apps: {} },
  getBackendSrv: () => ({ fetch, get }),
  getDataSourceSrv: () => ({
    getList: ({ type }: { type: string }) => [{ uid: `ds-${type}`, type }],
  }),
}));

const input = () => screen.getByLabelText('Ask Telopi') as HTMLInputElement;
const askButton = () => screen.getByRole('button', { name: /^Ask/ });

/** Types a question and submits it, letting the pending promise settle. */
async function submit(q: string) {
  fireEvent.change(input(), { target: { value: q } });
  await act(async () => {
    fireEvent.click(askButton());
  });
  // Let the dashboard search settle too.
  await act(async () => {});
}

let resolveFetch: ((v: unknown) => void) | undefined;

beforeEach(() => {
  jest.useFakeTimers();
  fetch.mockReset();
  get.mockReset().mockResolvedValue([]);
});
afterEach(() => {
  // Unmount while the clock is still fake, so no cooldown timer outlives the test.
  cleanup();
  jest.clearAllTimers();
  jest.useRealTimers();
});

describe('Ask', () => {
  it('disables the input and button while a question is in flight', async () => {
    // A fetch that has not answered yet.
    fetch.mockReturnValue({
      subscribe: (o: { next: (v: unknown) => void; complete: () => void }) => {
        resolveFetch = (v) => {
          o.next(v);
          o.complete();
        };
        return { unsubscribe: () => {} };
      },
    });
    render(<Ask />);
    await submit('Show me error logs');
    expect(input()).toBeDisabled();
    expect(askButton()).toBeDisabled();
    expect(screen.getByText(/Thinking/)).toBeInTheDocument();
    // A second submit while in flight sends nothing.
    fireEvent.click(askButton());
    expect(fetch).toHaveBeenCalledTimes(1);

    await act(async () => resolveFetch?.({ status: 200, data: { text: 'Use Explore logs.', suggestions: [] } }));
    expect(input()).not.toBeDisabled();
    expect(screen.getByText('Use Explore logs.')).toBeInTheDocument();
  });

  it('keeps the button off for five seconds after an answer, counting down', async () => {
    fetch.mockReturnValue(of({ status: 200, data: { text: 'Look at Cardinality.', suggestions: [] } }));
    render(<Ask />);
    await submit('Which metrics cost the most?');
    expect(askButton()).toBeDisabled();
    expect(askButton()).toHaveTextContent(`Ask (${COOLDOWN_SECONDS} s)`);

    await act(async () => {
      jest.advanceTimersByTime(2000);
    });
    expect(askButton()).toHaveTextContent('Ask (3 s)');
    // Examples are off too.
    expect(screen.getByRole('button', { name: 'Show me error logs' })).toBeDisabled();

    await act(async () => {
      jest.advanceTimersByTime(3000);
    });
    expect(askButton()).toHaveTextContent(/^Ask$/);
    expect(askButton()).not.toBeDisabled();
  });

  it('limits the input to 300 characters with a counter', () => {
    render(<Ask />);
    expect(input()).toHaveAttribute('maxLength', '300');
    fireEvent.change(input(), { target: { value: 'x'.repeat(350) } });
    expect(input().value).toHaveLength(300);
    expect(screen.getByLabelText('Characters used')).toHaveTextContent('300/300');
  });

  it('on 429 shows a short note and the keyword suggestions', async () => {
    fetch.mockReturnValue(throwError(() => ({ status: 429, data: { reason: 'rate-limited', retryAfter: 42 } })));
    render(<Ask />);
    await submit('Show me error logs');
    expect(screen.getByRole('status')).toHaveTextContent('Too many questions, try again in 42 s');
    for (const sg of answer('Show me error logs')) {
      expect(screen.getByText(sg.title)).toBeInTheDocument();
    }
    // The wait (up to a minute) keeps the button off.
    expect(askButton()).toHaveTextContent('Ask (42 s)');
  });

  it('on 429 without a wait shows 60 s and keeps the button off as long', async () => {
    fetch.mockReturnValue(throwError(() => ({ status: 429, data: { reason: 'rate-limited' } })));
    render(<Ask />);
    await submit('Show me error logs');
    expect(screen.getByRole('status')).toHaveTextContent('Too many questions, try again in 60 s');
    expect(askButton()).toHaveTextContent('Ask (60 s)');
  });

  it('falls back to keyword suggestions, without model text, on other errors', async () => {
    fetch.mockReturnValue(throwError(() => ({ status: 502, data: { reason: 'assistant-failed' } })));
    render(<Ask />);
    await submit('Show me error logs');
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(screen.queryByText(/Answered by Claude/)).not.toBeInTheDocument();
    expect(screen.getByText('Explore logs')).toBeInTheDocument();
  });

  it('shows the off-topic answer alone, without suggestions or dashboards', async () => {
    get.mockResolvedValue([{ uid: 'b', title: 'Bread dashboard', url: '/d/b' }]);
    fetch.mockReturnValue(
      of({
        status: 200,
        data: {
          text: OFF_TOPIC_TEXT,
          suggestions: [{ title: 'Explore logs', why: 'x', to: { kind: 'explore', signal: 'logs' } }],
        },
      })
    );
    render(<Ask />);
    await submit('banana bread recipe with logs');
    expect(screen.getByText(OFF_TOPIC_TEXT)).toBeInTheDocument();
    expect(screen.queryByText('Explore logs')).not.toBeInTheDocument();
    expect(screen.queryByText('Bread dashboard')).not.toBeInTheDocument();
    expect(screen.queryByText(/Nothing matched/)).not.toBeInTheDocument();
  });

  it('renders the model text as plain text, never as HTML or links', async () => {
    const evil = '<img src=x onerror=alert(1)> [click](https://evil.example) https://evil.example';
    fetch.mockReturnValue(of({ status: 200, data: { text: evil, suggestions: [] } }));
    const { container } = render(<Ask />);
    await submit('Show me error logs');
    expect(screen.getByText(evil)).toBeInTheDocument();
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('a[href*="evil"]')).toBeNull();
  });
});

describe('waitText', () => {
  it('says seconds, minutes or hours', () => {
    expect(waitText(42)).toBe('42 s');
    expect(waitText(600)).toBe('10 min');
    expect(waitText(5 * 3600)).toBe('5 h');
  });
});
