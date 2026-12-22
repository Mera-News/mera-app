// Report a bug: a bottom sheet with a message-only form, an optional prefilled draft, and
// anonymous prefilled reports. The SDK is ESM that this jest config does not transform, so
// FeedbackWidget is faked with the SDK's own draft behaviour (a static _savedState read on
// mount and written back on unmount) and a separate spec pins the real source for those names.
// The sheet primitive, auth and app-restart holds are faked at their edges.
import fs from 'fs';
import path from 'path';
import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { initI18nEn } from '@/test/helpers';

jest.mock('@sentry/react-native', () => {
    const R = jest.requireActual('react');
    const { TextInput } = jest.requireActual('react-native');
    const blank = () => ({ description: '' });
    class FeedbackWidget extends R.Component {
        static _savedState = blank();
        static reset() {
            FeedbackWidget._savedState = blank();
        }
        state = { description: FeedbackWidget._savedState.description };
        componentWillUnmount() {
            FeedbackWidget._savedState = { ...this.state };
        }
        render() {
            return R.createElement(TextInput, {
                value: this.state.description,
                onChangeText: (description: string) => this.setState({ description }),
                testID: 'widget-message',
                'data-show-email': String(this.props.showEmail),
                'data-screenshot': String(this.props.enableTakeScreenshot),
            });
        }
    }
    return {
        init: jest.fn(),
        setContext: jest.fn(),
        setTag: jest.fn(),
        setUser: jest.fn(),
        captureException: jest.fn(),
        captureFeedback: (params: unknown) => jest.requireActual('@sentry/core').captureFeedback(params),
        addBreadcrumb: jest.fn(),
        feedbackIntegration: jest.fn(() => ({ name: 'Feedback' })),
        breadcrumbsIntegration: jest.fn(() => ({ name: 'Breadcrumbs' })),
        FeedbackWidget,
    };
});
jest.mock('@/components/ui/bottom-sheet', () => {
    const R = jest.requireActual('react');
    const { View } = jest.requireActual('react-native');
    return {
        BottomSheet: ({ open, onClosed, children }: { open: boolean; onClosed?: () => void; children: React.ReactNode }) => {
            const was = R.useRef(open);
            R.useEffect(() => {
                if (was.current && !open) onClosed?.();
                was.current = open;
            }, [open, onClosed]);
            return R.createElement(View, { testID: 'sheet' }, children);
        },
    };
});
jest.mock('@/lib/app-restart', () => ({ useRestartHold: () => {} }));
jest.mock('@/lib/auth-client', () => ({ authClient: { useSession: () => ({ data: null }) } }));
jest.mock('@/lib/stores/user-store', () => ({ useUserStore: (sel: (s: { userId: string }) => unknown) => sel({ userId: 'user-1' }) }));
jest.mock('@/components/custom/MeraLogo', () => () => null);

type Feedback = typeof import('@/lib/feedback');
type Store = typeof import('@/lib/stores/feedback-store');
let Sentry: { init: jest.Mock };
let FeedbackWidgetModal: React.FC;
let feedback: Feedback;
let store: Store['useFeedbackStore'];

// The app's integration as Sentry.init got it (mock calls are cleared between tests).
let anonymise: { name: string; setup?: (client: unknown) => void };
let beforeBreadcrumb: (crumb: unknown, hint?: unknown) => unknown;

// Sentry is on in this suite: sentry-init reads __DEV__ at import. Loaded once (a module
// reset would give the component a second copy of React).
beforeAll(async () => {
    await initI18nEn();
    (global as unknown as { __DEV__: boolean }).__DEV__ = false;
    Sentry = require('@sentry/react-native');
    require('@/lib/sentry-init');
    FeedbackWidgetModal = require('@/components/custom/FeedbackWidgetModal').default;
    feedback = require('@/lib/feedback');
    store = require('@/lib/stores/feedback-store').useFeedbackStore;
    const integrations = Sentry.init.mock.calls[0][0].integrations as Array<{ name: string }>;
    anonymise = integrations.find((i) => i.name === 'AnonymisePrefilledFeedback')!;
    beforeBreadcrumb = Sentry.init.mock.calls[0][0].beforeBreadcrumb;
});
afterAll(() => {
    (global as unknown as { __DEV__: boolean }).__DEV__ = true;
});

const draft = () => (feedback.feedbackWidgetInternals() as unknown as { _savedState: { description: string } })._savedState.description;

it('pins the Sentry draft internals the prefill relies on (fails loudly on an SDK change)', () => {
    const src = fs.readFileSync(
        path.join(process.cwd(), 'node_modules/@sentry/react-native/dist/js/feedback/FeedbackForm.js'),
        'utf8',
    );
    // Sentry 8 renamed the class FeedbackForm; lib/feedback.ts reaches it through the
    // deprecated FeedbackWidget alias, so the alias is pinned too.
    expect(src).toMatch(/FeedbackForm\._savedState = \{[^}]*description: ''/);
    // reset() drops the attached screenshot too, which opening a prefilled report relies on.
    expect(src).toMatch(/static reset\(\) \{\s*FeedbackForm\._savedState = \{[^}]*attachment: undefined,\s*attachmentUri: undefined/);
    expect(src).toMatch(/description: FeedbackForm\._savedState\.description/);
    const index = fs.readFileSync(path.join(process.cwd(), 'node_modules/@sentry/react-native/dist/js/index.js'), 'utf8');
    expect(index).toMatch(/FeedbackForm as FeedbackWidget/);
});

it('has no email field and seeds the message from a prefill', async () => {
    await render(<FeedbackWidgetModal />);
    await act(() => feedback.showFeedback({ prefill: 'It crashed when I opened a story' }));
    expect(screen.getByDisplayValue('It crashed when I opened a story')).toBeTruthy();
    expect(screen.getByTestId('widget-message').props['data-show-email']).toBe('false');
    expect(screen.getByTestId('feedback-cancel')).toBeTruthy();
});

it('a prefilled draft says the app wrote it and what is left out; an ordinary report does not', async () => {
    await render(<FeedbackWidgetModal />);
    await act(() => feedback.showFeedback({ prefill: 'Mera showed me a story that does not fit.' }));
    expect(screen.getByText('Report a bug')).toBeTruthy();
    expect(screen.getByText('We filled this in for you. Change anything, then tap Send.')).toBeTruthy();
    expect(screen.getByTestId('feedback-not-included').props.children).toBe(
        'Not included: the story itself, your facts, or your account.',
    );
    await act(() => store.getState().hide());

    await act(() => feedback.showFeedback());
    expect(screen.getByText('Report a bug')).toBeTruthy();
    expect(screen.queryByText('We filled this in for you. Change anything, then tap Send.')).toBeNull();
    expect(screen.queryByTestId('feedback-not-included')).toBeNull();
    await act(() => store.getState().hide());
});

it('wipes an unsent prefilled draft once the sheet is gone, and keeps an ordinary draft', async () => {
    await render(<FeedbackWidgetModal />);
    await act(() => feedback.showFeedback({ prefill: 'prefilled text' }));
    await act(() => store.getState().hide());
    expect(store.getState().mounted).toBe(false);
    expect(draft()).toBe('');

    await act(() => feedback.showFeedback());
    await fireEvent.changeText(screen.getByTestId('widget-message'), 'my own words');
    await act(() => store.getState().hide());
    expect(draft()).toBe('my own words');
});

it('offers "take a screenshot" on an ordinary report only: it leads to a form that is not anonymous', async () => {
    await render(<FeedbackWidgetModal />);
    await act(() => feedback.showFeedback({ prefill: 'x' }));
    expect(screen.getByTestId('widget-message').props['data-screenshot']).toBe('false');
    await act(() => store.getState().hide());

    await act(() => feedback.showFeedback());
    expect(screen.getByTestId('widget-message').props['data-screenshot']).toBe('true');
    await act(() => store.getState().hide());
});

it('a prefilled report drops a screenshot left by an unsent draft', async () => {
    const widget = feedback.feedbackWidgetInternals() as unknown as { _savedState: Record<string, unknown> };
    widget._savedState = { description: 'old', filename: 'shot.png', attachment: new Uint8Array([1]) };
    await act(() => feedback.showFeedback({ prefill: 'x' }));
    expect(widget._savedState).toEqual({ description: 'x' });
    await act(() => store.getState().hide());
    feedback.finishPrefilledReport(false);
});

it('Sentry off: nothing opens and nothing renders', () => {
    jest.isolateModules(() => {
        (global as unknown as { __DEV__: boolean }).__DEV__ = true;
        const off = require('@/lib/feedback') as Feedback;
        const offStore = (require('@/lib/stores/feedback-store') as Store).useFeedbackStore;
        const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
        off.showFeedback({ prefill: 'x' });
        warn.mockRestore();
        expect(offStore.getState().mounted).toBe(false);
    });
});

// The real @sentry/core client with the app's own integration and the real breadcrumbs
// one, down to the bytes a transport would send: core adds the trace back after every
// event processor.
describe('the envelope of a report', () => {
    const core = jest.requireActual('@sentry/core');
    const bodies: string[] = [];
    let client: { flush: (ms?: number) => PromiseLike<boolean> };

    beforeAll(() => {
        const { breadcrumbsIntegration } = jest.requireActual('@sentry/browser');
        const c = new core.ServerRuntimeClient({
            dsn: 'https://key@o1.ingest.sentry.io/1',
            release: 'app@1',
            normalizeDepth: 3,
            beforeBreadcrumb,
            integrations: [
                breadcrumbsIntegration({ console: false, dom: false, fetch: false, history: false, xhr: false, sentry: true }),
                // The device's processors are async, so a report is still in flight after capture.
                { name: 'SlowNative', processEvent: (event: unknown) => new Promise((done) => setImmediate(done, event)) },
                anonymise,
            ],
            stackParser: () => [],
            transport: (options: unknown) =>
                core.createTransport(options, async ({ body }: { body: string | Uint8Array }) => {
                    bodies.push(typeof body === 'string' ? body : Buffer.from(body).toString('utf8'));
                    return { statusCode: 200 };
                }),
        });
        core.setCurrentClient(c);
        c.init();
        core.getIsolationScope().setUser({ id: 'user-secret-id', support_id: '87654321' });
        client = c;
    });
    beforeEach(() => {
        core.getIsolationScope().clearBreadcrumbs();
        bodies.length = 0;
    });

    const open = (prefill: boolean) => feedback.showFeedback(prefill ? { prefill: 'the story does not fit' } : undefined);
    // What the widget passes on submit.
    const send = () =>
        core.captureFeedback(
            { message: 'the story does not fit', name: '', email: '', source: 'widget', associatedEventId: core.lastEventId() },
            { includeReplay: true },
        );
    async function sent() {
        await client.flush(1000);
        const all = bodies.splice(0).map((raw) => {
            const [header, , payload] = raw.split('\n').map((line) => JSON.parse(line));
            return { raw, header, payload };
        });
        expect(all).toHaveLength(1);
        return all[0];
    }
    async function errorThenReport(prefill: boolean) {
        const errorId: string = core.captureException(new Error('boom'));
        const traceId: string = core.getCurrentScope().getPropagationContext().traceId;
        await sent();
        open(prefill);
        send();
        return { ...(await sent()), errorId, traceId };
    }
    const expectAnonymous = ({ header, payload }: { header: any; payload: any }) => {
        expect(header.trace).toBeUndefined();
        expect(payload.user).toBeUndefined();
        expect(payload.contexts).toEqual({ feedback: { message: 'the story does not fit' } });
    };

    it('a prefilled report carries no error link, trace id or user', async () => {
        const report = await errorThenReport(true);
        for (const secret of [report.errorId, report.traceId, 'user-secret-id', '87654321']) {
            expect(report.raw).not.toContain(secret);
        }
        expectAnonymous(report);
    });

    it('the next error does not carry the report id', async () => {
        const report = await errorThenReport(true);
        core.captureException(new Error('later'));
        expect((await sent()).raw).not.toContain(report.header.event_id);
    });

    it('an ordinary report keeps its error link, trace and user', async () => {
        const { header, payload, errorId, traceId } = await errorThenReport(false);
        expect(payload.contexts.feedback.associated_event_id).toBe(errorId);
        expect(payload.contexts.trace.trace_id).toBe(traceId);
        expect(header.trace.trace_id).toBe(traceId);
        expect(payload.user.id).toBe('user-secret-id');
    });

    it('a prefilled report stays anonymous when an ordinary sheet opens while it is processing', async () => {
        open(true);
        send();
        open(false);
        expectAnonymous(await sent());
    });

    it('an ordinary report stays whole when a prefilled sheet opens while it is processing', async () => {
        open(false);
        send();
        open(true);
        expect((await sent()).payload.user.id).toBe('user-secret-id');
        open(false);
    });

    it('a prefilled sheet closed without sending leaves the next report whole', async () => {
        open(true);
        feedback.finishPrefilledReport(false);
        send();
        expect((await sent()).payload.user.id).toBe('user-secret-id');
    });

    it('a feature request sent while a prefilled sheet is open leaves the mark for the report', async () => {
        open(true);
        feedback.submitFeatureRequest('a title', 'a summary');
        expect((await sent()).payload.user.id).toBe('user-secret-id');
        send();
        expectAnonymous(await sent());
    });

    it('a failing trace strip still sends the report', () => {
        const hooks: Record<string, (...args: any[]) => void> = {};
        anonymise.setup!({ on: (name: string, cb: (...args: any[]) => void) => (hooks[name] = cb) });
        const frozen = Object.freeze({ contexts: Object.freeze({ trace: {} }) });
        expect(() => hooks.beforeSendEvent(frozen, { anonymous: true })).not.toThrow();
    });
});
