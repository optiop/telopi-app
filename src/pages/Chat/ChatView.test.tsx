import React from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { of, throwError } from 'rxjs';
import { ChatView, COOLDOWN_SECONDS, waitText } from './ChatView';
import { EXAMPLES, OFF_TOPIC_PLAIN, OFF_TOPIC_TEXT, answer } from './assistant';

const fetch = jest.fn();
const get = jest.fn();
jest.mock('@grafana/runtime', () => ({
  config: { bootData: { user: { orgRole: 'Viewer', isGrafanaAdmin: false } }, apps: {} },
  getBackendSrv: () => ({ fetch, get }),
  getDataSourceSrv: () => ({
    getList: ({ type }: { type: string }) => [{ uid: `ds-${type}`, type }],
  }),
}));

const input = () => screen.getByLabelText('Ask Telopi AI') as HTMLTextAreaElement;
const sendButton = () => screen.getByRole('button', { name: 'Send' });
const thread = () => screen.getByRole('log');

/** Lets the pending answer and the dashboard search settle. */
async function settle() {
  await act(async () => {});
  await act(async () => {});
}

/** Types a question and presses Enter. */
async function submit(q: string) {
  fireEvent.change(input(), { target: { value: q } });
  await act(async () => {
    fireEvent.keyDown(input(), { key: 'Enter' });
  });
  await settle();
}

/** Lets the cooldown count down, one second at a time, as the page sees it. */
async function wait(seconds: number) {
  for (let i = 0; i < seconds; i++) {
    await act(async () => {
      jest.advanceTimersByTime(1000);
    });
  }
}

const answered = (text: string, suggestions: unknown[] = []) => of({ status: 200, data: { text, suggestions } });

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

describe('ChatView', () => {
  it('starts with a greeting and example questions', () => {
    render(<ChatView />);
    expect(screen.getByRole('heading', { name: 'How can I help you today?' })).toBeInTheDocument();
    expect(input()).toHaveAttribute('placeholder', 'Ask Telopi AI anything');
    const examples = within(screen.getByRole('group', { name: 'Example questions' }));
    for (const e of EXAMPLES) {
      expect(examples.getByRole('button', { name: e })).toBeInTheDocument();
    }
    expect(screen.getByText(/can make mistakes/)).toBeInTheDocument();
    expect(screen.queryByRole('log')).not.toBeInTheDocument();
  });

  it('asks an example question when its chip is clicked', async () => {
    fetch.mockReturnValue(answered('Look at Usage.'));
    render(<ChatView />);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: EXAMPLES[0] }));
    });
    await settle();
    expect(fetch.mock.calls[0][0].data).toEqual({ question: EXAMPLES[0] });
    expect(within(thread()).getByText(EXAMPLES[0])).toBeInTheDocument();
    expect(within(thread()).getByText('Look at Usage.')).toBeInTheDocument();
  });

  it('sends with Enter and shows the question and the answer in the thread', async () => {
    fetch.mockReturnValue(answered('Search your logs for "error".'));
    render(<ChatView />);
    await submit('Show me recent errors');
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(within(thread()).getByText('Show me recent errors')).toBeInTheDocument();
    expect(within(thread()).getByText('Search your logs for "error".')).toBeInTheDocument();
    // The box is emptied for the next question.
    expect(input().value).toBe('');
  });

  it('does not send with Shift+Enter', async () => {
    render(<ChatView />);
    fireEvent.change(input(), { target: { value: 'first line' } });
    await act(async () => {
      fireEvent.keyDown(input(), { key: 'Enter', shiftKey: true });
    });
    expect(fetch).not.toHaveBeenCalled();
    expect(input().value).toBe('first line');
  });

  it('keeps earlier questions and answers in the thread', async () => {
    fetch.mockReturnValueOnce(answered('First answer.')).mockReturnValueOnce(answered('Second answer.'));
    render(<ChatView />);
    await submit('Is my website up?');
    await wait(COOLDOWN_SECONDS);
    await submit('What costs me the most?');
    const t = within(thread());
    expect(t.getByText('Is my website up?')).toBeInTheDocument();
    expect(t.getByText('First answer.')).toBeInTheDocument();
    expect(t.getByText('What costs me the most?')).toBeInTheDocument();
    expect(t.getByText('Second answer.')).toBeInTheDocument();
  });

  it('shows the answer suggestions as link cards, sending "cardinality" to Usage', async () => {
    fetch.mockReturnValue(
      answered('Usage shows what costs the most.', [
        { title: 'Usage', why: 'Which data costs you the most.', to: { kind: 'app', page: 'cardinality' } },
        { title: 'Billing', why: 'Your plan.', to: { kind: 'panel', section: 'billing' } },
      ])
    );
    render(<ChatView />);
    await submit('What costs me the most?');
    const usage = screen.getByRole('link', { name: /Usage.*Which data costs you the most/ });
    expect(usage).toHaveAttribute('href', '/a/optiop-telopi-app/usage');
    const billing = screen.getByRole('link', { name: /Billing/ });
    expect(billing).toHaveAttribute('target', '_blank');
    expect(billing).toHaveTextContent('Opens the Telopi panel in a new tab.');
  });

  it('shows "Thinking…" while waiting and sends nothing more until the answer', async () => {
    let resolveFetch: ((v: unknown) => void) | undefined;
    fetch.mockReturnValue({
      subscribe: (o: { next: (v: unknown) => void; complete: () => void }) => {
        resolveFetch = (v) => {
          o.next(v);
          o.complete();
        };
        return { unsubscribe: () => {} };
      },
    });
    render(<ChatView />);
    await submit('Show me recent errors');
    expect(screen.getByText('Thinking…')).toBeInTheDocument();
    expect(thread()).toHaveAttribute('aria-busy', 'true');
    fireEvent.change(input(), { target: { value: 'another' } });
    expect(sendButton()).toBeDisabled();
    fireEvent.keyDown(input(), { key: 'Enter' });
    expect(fetch).toHaveBeenCalledTimes(1);

    await act(async () => resolveFetch?.({ status: 200, data: { text: 'Here it is.', suggestions: [] } }));
    expect(screen.queryByText('Thinking…')).not.toBeInTheDocument();
    expect(screen.getByText('Here it is.')).toBeInTheDocument();
  });

  it('keeps the send button off for five seconds after an answer, and says so', async () => {
    fetch.mockReturnValue(answered('Look at Usage.'));
    render(<ChatView />);
    await submit('What costs me the most?');
    fireEvent.change(input(), { target: { value: 'next question' } });
    expect(sendButton()).toBeDisabled();
    expect(screen.getByText(`You can ask again in ${COOLDOWN_SECONDS} seconds.`)).toBeInTheDocument();
    // The standing note stays while the wait shows.
    expect(screen.getByText(/does not remember earlier questions and can make mistakes/)).toBeInTheDocument();
    await wait(COOLDOWN_SECONDS);
    expect(sendButton()).not.toBeDisabled();
  });

  it('falls back to places to go, without model text, when Telopi AI is not available', async () => {
    fetch.mockReturnValue(throwError(() => ({ status: 403, data: { reason: 'ai-not-enabled' } })));
    render(<ChatView />);
    await submit('Show me recent errors');
    expect(screen.getByText('These places may help:')).toBeInTheDocument();
    for (const sg of answer('Show me recent errors')) {
      expect(screen.getByRole('link', { name: new RegExp(sg.title) })).toBeInTheDocument();
    }
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('says plainly when nothing matched', async () => {
    fetch.mockReturnValue(throwError(() => ({ status: 503 })));
    render(<ChatView />);
    await submit('banana bread recipe');
    expect(screen.getByText(/I could not find anything for “banana bread recipe”/)).toBeInTheDocument();
  });

  it('on 429 says how long to wait, in plain words, with the places to go', async () => {
    fetch.mockReturnValue(throwError(() => ({ status: 429, data: { reason: 'rate-limited', retryAfter: 42 } })));
    render(<ChatView />);
    await submit('Show me recent errors');
    expect(screen.getByRole('status')).toHaveTextContent('Please try again in 42 seconds.');
    expect(screen.getByRole('link', { name: /Search your logs/ })).toBeInTheDocument();
  });

  it('on 429 without a wait says a minute', async () => {
    fetch.mockReturnValue(throwError(() => ({ status: 429, data: { reason: 'rate-limited' } })));
    render(<ChatView />);
    await submit('Show me recent errors');
    expect(screen.getByRole('status')).toHaveTextContent('Please try again in 60 seconds.');
  });

  it('shows the off-topic answer in plain words, alone', async () => {
    get.mockResolvedValue([{ uid: 'b', title: 'Bread dashboard', url: '/d/b' }]);
    fetch.mockReturnValue(
      answered(OFF_TOPIC_TEXT, [{ title: 'Search your logs', why: 'x', to: { kind: 'explore', signal: 'logs' } }])
    );
    render(<ChatView />);
    await submit('banana bread recipe with logs');
    expect(screen.getByText(OFF_TOPIC_PLAIN)).toBeInTheDocument();
    expect(screen.queryByText(OFF_TOPIC_TEXT)).not.toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  it('renders the model text as plain text, never as HTML or links', async () => {
    const evil = '<img src=x onerror=alert(1)> [click](https://evil.example) https://evil.example';
    fetch.mockReturnValue(answered(evil));
    const { container } = render(<ChatView />);
    await submit('Show me recent errors');
    expect(screen.getByText(evil)).toBeInTheDocument();
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('a[href*="evil"]')).toBeNull();
  });

  it('limits the question to 300 characters and shows a counter near the end', () => {
    render(<ChatView />);
    expect(input()).toHaveAttribute('maxLength', '300');
    fireEvent.change(input(), { target: { value: 'x'.repeat(350) } });
    expect(input().value).toHaveLength(300);
    expect(screen.getByLabelText('Characters used')).toHaveTextContent('300/300');
  });

  it('starts over with "New chat"', async () => {
    fetch.mockReturnValue(answered('An answer.'));
    render(<ChatView />);
    await submit('Is my website up?');
    fireEvent.click(screen.getByRole('button', { name: 'New chat' }));
    expect(screen.queryByRole('log')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'How can I help you today?' })).toBeInTheDocument();
  });

  it('does not pause a new chat when an answer from the old one arrives late', async () => {
    let resolveFetch: ((v: unknown) => void) | undefined;
    fetch.mockReturnValue({
      subscribe: (o: { next: (v: unknown) => void; complete: () => void }) => {
        resolveFetch = (v) => {
          o.next(v);
          o.complete();
        };
        return { unsubscribe: () => {} };
      },
    });
    render(<ChatView />);
    await submit('Is my website up?');
    fireEvent.click(screen.getByRole('button', { name: 'New chat' }));
    await act(async () => resolveFetch?.({ status: 200, data: { text: 'Late answer.', suggestions: [] } }));
    await settle();
    expect(screen.queryByText('Late answer.')).not.toBeInTheDocument();
    expect(screen.queryByText(/You can ask again/)).not.toBeInTheDocument();
    fireEvent.change(input(), { target: { value: 'next question' } });
    expect(sendButton()).not.toBeDisabled();
    for (const e of EXAMPLES) {
      expect(screen.getByRole('button', { name: e })).not.toBeDisabled();
    }
  });
});

describe('waitText', () => {
  it('says seconds, minutes or hours', () => {
    expect(waitText(1)).toBe('1 second');
    expect(waitText(42)).toBe('42 seconds');
    expect(waitText(600)).toBe('10 minutes');
    expect(waitText(5 * 3600)).toBe('5 hours');
  });
});
