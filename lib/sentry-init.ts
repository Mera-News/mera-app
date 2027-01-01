// Initialise Sentry at module-load time so it's available in background
// contexts. The TaskManager task in lib/background/inference-task.ts is
// defined and run by iOS/Android when a silent push wakes the JS context,
// often without rendering the React tree — so Sentry.init must not live in
// a component body. Both app/_layout.tsx and lib/background/inference-task.ts
// import this module on their first line.
//
// Sentry.init is idempotent (subsequent calls are no-ops), so importing
// from both entry paths is safe.

import type { Client, EventHint } from '@sentry/core';
import * as Sentry from '@sentry/react-native';

import { FAULT_CAPS } from './browser/browser-faults';
import { getStaticAppContext } from './observability/app-context';

// Note: this file intentionally does NOT import from ./config/endpoints.
// sentry-init must initialise Sentry before anything else so that any later
// module-load throw (including endpoints.ts asserting required env vars)
// is captured by Sentry's global handler. Importing endpoints here would
// reverse that order and the bootstrap failure would go unreported.
//
// ./observability/app-context is the ONE exception, and only because it is
// store-free and reads nothing at module scope (every native read happens
// inside getStaticAppContext(), which is called defensively below). The
// runtime half — ./observability/runtime-context.ts — must NEVER be imported
// here: it pulls in five Zustand stores, and those reach apollo-client →
// auth-client, i.e. exactly the cycle this file's ordering rule exists to
// avoid. The runtime tags are pushed onto the scope later by
// ./observability/sentry-scope.ts instead.

// WHAT beforeSend CAN AND CANNOT DO — read before relying on it.
// beforeSend runs in JS, so it only sees events the JS layer sends. NATIVE
// crashes are captured and uploaded by the native SDK directly and never pass
// through here. The real control is therefore always at the SET site: never put
// a value on the scope that must not leave the device. Everything below is
// belt-and-suspenders for the JS path only.

// Blunt cap for free-form string payloads. `extra` blobs and breadcrumb `data`
// across the codebase carry server response bodies, prompts, and other
// model/user-derived content; anything longer than this is replaced with a
// redaction marker so partial plaintext/PII can't ride out on an event.
const MAX_PII_STRING_LEN = 200;

// The length cap alone is not enough: the highest-value leaks are SHORT. A
// userId, an email address, a topic string, or an article title all fit inside
// 200 chars and would sail through untouched. So any key whose NAME suggests
// identity or user-derived content is redacted regardless of its value.
//
// Matching is a case-insensitive SUBSTRING test on the key name, deliberately:
// `userEmail`, `X-Authorization`, `promptTokens` and `topicText` must all hit,
// and for a privacy control over-redaction is the safe direction to err in
// (`keyboard` matching `key` costs us nothing but a diagnostic we didn't need).
// The second line is model- or person-written text that rides under plain names: a guardrail
// warning's reason, a block reason, feedback answers, appeals, queries, claims and questions.
// `message` is left out: it carries error messages, and long ones are already capped above.
const REDACTED_KEY_PATTERN =
  /email|token|statement|topics?|text|title|prompt|content|cookie|key|secret|password|authorization|reason|feedback|answer|appeal|query|claim|question|comment/i;

// The safety net for free text in a string, where the key scrub cannot reach. Our own strings are plain
// English, so a quoted part, a URL, or a word with a letter outside A-Z is somebody's text. Unquoted
// English still passes: a log line carries ids and counts, never words.
const MAX_SCRUBBED_LEN = 1000; // bounds the work on the JS thread: a message can hold a whole server body
const QUOTE_MARKS = /["“”„«»‘「」『』`]/g;
const APOSTROPHE_CLOSE = /'(?![\p{L}\p{N}])/gu;

/** Everything from the first quote to the last goes; an odd count means one never closed, so the rest goes. */
function scrubMessage(message: string): string {
  return (
    message
      .slice(0, MAX_SCRUBBED_LEN)
      // `reading 'title'` is a property name from the engine, the one quoted thing a diagnosis needs.
      .replace(/\b((?:reading|property) )'([\w$]+)'/g, '$1\u0001$2\u0001')
      .replace(/\b([a-z][a-z0-9+.-]*):\/\/\S*/gi, '$1:[redacted]')
      .replace(/["“„«»‘「『`][\s\S]*/, (rest) => {
        const marks = rest.match(QUOTE_MARKS) as string[];
        const after = rest.slice(rest.lastIndexOf(marks[marks.length - 1]) + 1);
        return marks.length % 2 ? '[redacted]' : `[redacted]${after}`;
      })
      .replace(/(^|[^\p{L}\p{N}])('[\s\S]*)/u, (_, before: string, rest: string) => {
        const end = Math.max(-1, ...Array.from(rest.matchAll(APOSTROPHE_CLOSE), (m) => m.index));
        return `${before}[redacted]${end > 0 ? rest.slice(end + 1) : ''}`;
      })
      .replace(/[^\s:()[\]]+/g, (word) => (/(?![A-Za-z])\p{L}/u.test(word) ? '[redacted]' : word))
      .replace(/\u0001/g, "'")
  );
}

/** A parse or GraphQL error quotes its input: only the codes `withoutInputText` leaves get through. */
const QUOTES_INPUT = ['CombinedGraphQLErrors', 'SyntaxError'];
const CODES_ONLY = /^(?:[A-Z_]+|unknown)(?:, (?:[A-Z_]+|unknown))*$/;

/**
 * In-place scrub of a free-form payload: denylisted keys are dropped outright,
 * over-long strings are replaced with a length marker, the rest go through
 * `scrubMessage`, and nested objects AND
 * arrays are walked.
 *
 * Arrays used to be skipped (`!Array.isArray(value)`), which meant a plain
 * `string[]` of prompts or article titles bypassed the cap entirely — the exact
 * shape logger.info/captureException call sites push most often.
 */
function scrubEventValues(
  container: Record<string, unknown> | unknown[] | undefined,
): void {
  if (!container) return;

  if (Array.isArray(container)) {
    // Array elements have no key name, so only the length cap applies here.
    for (let i = 0; i < container.length; i++) {
      const value = container[i];
      if (typeof value === 'string') {
        container[i] = value.length > MAX_PII_STRING_LEN ? `[redacted:${value.length}]` : scrubMessage(value);
      } else if (value !== null && typeof value === 'object') {
        scrubEventValues(value as Record<string, unknown> | unknown[]);
      }
    }
    return;
  }

  for (const key of Object.keys(container)) {
    const value = container[key];
    if (REDACTED_KEY_PATTERN.test(key)) {
      // Null/undefined carry nothing; leave them so "the field was absent"
      // stays distinguishable from "the field was scrubbed".
      if (value !== null && value !== undefined) container[key] = '[redacted:key]';
      continue;
    }
    if (typeof value === 'string') {
      container[key] = value.length > MAX_PII_STRING_LEN ? `[redacted:${value.length}]` : scrubMessage(value);
    } else if (value !== null && typeof value === 'object') {
      scrubEventValues(value as Record<string, unknown> | unknown[]);
    }
  }
}

// ---------------------------------------------------------------------------
// Publication page: which publications a reader opens is reading history, and
// never leaves the device. Three carriers, each stripped by EXACT key or exact
// route, never by a substring of a key name (`name` as a substring would take
// `operationName` with it):
//  - the `PublicationProfile` and `PublicationReadingCriteria` queries' variables (the name, country and id);
//  - the page route's query string (`/logged-in/publication?name=…&country=…`)
//    wherever it appears in a breadcrumb message or data string;
//  - the page's website link (`homepageUrl`, and the `url` of a crumb that
//    names the page route).
// Applied at RECORD time (beforeBreadcrumb, so a crumb later attached to a
// native crash is already clean) and again at SEND time (beforeSend).
// ---------------------------------------------------------------------------

/** Operation-name prefixes whose variables name a publication. */
const PUBLICATION_OPERATIONS = ['PublicationProfile', 'PublicationReadingCriteria'] as const;
const PUBLICATION_ROUTE = /(\/?logged-in\/publication)(?:\?[^\s"'<>]*)/g;
const PUBLICATION_ROUTE_MENTION = /logged-in\/publication(?![-\w])/;
/** Keys dropped from a crumb that concerns the profile query or the page. */
const PUBLICATION_PAGE_KEYS = [
  'variables',
  'params',
  'name',
  'rawName',
  'country',
  'countryCode',
  'publisherId',
  'newsPublisherId',
  'homepageUrl',
  'url',
] as const;

function stripPublicationRoute(value: string): string {
  return value.replace(PUBLICATION_ROUTE, '$1');
}

function mentionsPublicationPage(value: unknown, depth = 0): boolean {
  if (typeof value === 'string') return PUBLICATION_ROUTE_MENTION.test(value);
  if (depth > 4 || value === null || typeof value !== 'object') return false;
  const values = Array.isArray(value) ? value : Object.values(value as Record<string, unknown>);
  return values.some((v) => mentionsPublicationPage(v, depth + 1));
}

function stripRouteStrings(container: Record<string, unknown> | unknown[], depth = 0): void {
  if (depth > 4) return;
  const entries: [string | number, unknown][] = Array.isArray(container)
    ? container.map((v, i) => [i, v])
    : Object.entries(container);
  for (const [k, v] of entries) {
    if (typeof v === 'string') {
      (container as Record<string | number, unknown>)[k] = stripPublicationRoute(v);
    } else if (v !== null && typeof v === 'object') {
      stripRouteStrings(v as Record<string, unknown> | unknown[], depth + 1);
    }
  }
}

/** A breadcrumb-shaped object: the fields this scrub reads and writes. */
export interface ScrubbableCrumb {
  message?: string;
  category?: string;
  data?: Record<string, unknown>;
}

/**
 * Remove every trace of WHICH publication a reader opened from one crumb, in
 * place. Returns the crumb (for beforeBreadcrumb). Exported for tests.
 */
export function scrubPublicationPageCrumb<T extends ScrubbableCrumb>(crumb: T): T {
  if (!crumb) return crumb;
  const data = crumb.data;
  const op = data?.operationName;
  const message = crumb.message;
  const concernsPage =
    PUBLICATION_OPERATIONS.some(
      (name) => (typeof op === 'string' && op.startsWith(name)) || (typeof message === 'string' && message.includes(name)),
    ) ||
    (typeof message === 'string' && PUBLICATION_ROUTE_MENTION.test(message)) ||
    mentionsPublicationPage(data);
  if (typeof crumb.message === 'string') crumb.message = stripPublicationRoute(crumb.message);
  if (!data) return crumb;
  if (concernsPage) {
    for (const key of PUBLICATION_PAGE_KEYS) delete data[key];
  } else if ('homepageUrl' in data) {
    delete data.homepageUrl;
  }
  stripRouteStrings(data);
  return crumb;
}

// ---------------------------------------------------------------------------
// No behavioural instrumentation (hard invariant 9). Sentry is for errors and
// crashes only: no sessions (each would report an app open with the user id),
// no tracing, profiling or replay, and no crumb that records what the reader
// did or opened. Every off switch below is passed to the native SDK at init
// (the JS options reach RNSentry.initNativeSdk), so this file governs native
// too, except Android's own lifecycle/system/network crumbs, which only the
// native manifest can switch off.
// ---------------------------------------------------------------------------

/** Crumb categories that describe what the reader did: taps (Sentry.wrap's
 *  TouchEventBoundary), screens, native UI events, app foreground/background,
 *  and network requests (an image or article URL is reading history). */
const BEHAVIOUR_CRUMB = /^(touch|navigation|ui\.|http|xhr|fetch|app\.lifecycle|device\.)/;

/** Exported for tests. Null drops the crumb. */
export function keepBreadcrumb<T extends ScrubbableCrumb & { type?: string }>(crumb: T): T | null {
  if (!crumb) return crumb;
  if (BEHAVIOUR_CRUMB.test(crumb.category ?? '') || crumb.type === 'navigation' || crumb.type === 'http') return null;
  // A native crash skips beforeSend, so the key and length scrub runs here too. It runs on a copy:
  // `data` is the caller's own object.
  let data: Record<string, unknown> | undefined;
  try {
    data = crumb.data && JSON.parse(JSON.stringify(crumb.data));
  } catch {
    data = undefined;
  }
  const clean = scrubPublicationPageCrumb({ ...crumb, data });
  scrubEventValues(clean.data);
  if (clean.message) clean.message = scrubMessage(clean.message);
  return clean;
}

// Sentry is production-only by default. Set EXPO_PUBLIC_SENTRY_IN_DEV=true in a
// local .env to force-initialise it in a dev build — needed to exercise the
// User Feedback widget (showFeedbackWidget) and other Sentry UI from `expo start`.
// The feedback helper (lib/feedback.ts) reads this same flag so both gates lift
// together.
// Dev builds report user feedback only (beforeSend below drops every error and
// message; feedback events skip beforeSend; native hang/crash capture is off),
// so agent simulators do not file dev noise into the production project.
/** Pure mapping, exported for tests. `__DEV__` is development; otherwise the
 *  expo-updates channel names the environment (a dev-client release build runs
 *  on the `development` channel and must not report as production). An empty
 *  or unknown channel, and app-context's `'embedded'` fallback for a store
 *  binary with no channel, stay `production`. */
export function environmentForChannel(dev: boolean, channel: string | null | undefined): string {
  if (dev) return 'development';
  const c = typeof channel === 'string' ? channel.trim() : '';
  return c && c !== 'embedded' && c !== 'unknown' ? c : 'production';
}

function sentryEnvironment(): string {
  try {
    return environmentForChannel(__DEV__, getStaticAppContext().ota_channel);
  } catch {
    return environmentForChannel(__DEV__, null);
  }
}

export const SENTRY_ENABLED =
  !__DEV__ || process.env.EXPO_PUBLIC_SENTRY_IN_DEV === 'true';

// A report opened with a prefilled draft (lib/feedback.ts showFeedback({ prefill }))
// is sent anonymously: the message only, no user, breadcrumbs, tags, extras,
// app and device contexts, error link or trace id. beforeSend does NOT run for
// feedback events, so the strip is an event processor (an integration's
// processEvent, which the tests' partial Sentry mocks tolerate). Processing is
// async, so the report is marked when it is SENT: its hint reaches every later
// hook and never leaves the device.
let prefilledReportPending = false;
export function setPrefilledReportPending(value: boolean): void {
  prefilledReportPending = value;
}

type ReportHint = EventHint & { anonymous?: boolean };

const anonymisePrefilledFeedback = {
  name: 'AnonymisePrefilledFeedback',
  setupOnce() {},
  // @sentry/core adds contexts.trace and the envelope header's trace AFTER every
  // event processor; beforeSendEvent is the last hook before the envelope.
  setup(client: Client) {
    client.on('beforeSendFeedback', (event, hint) => {
      // Only the sheet ('widget') uses up the mark, never a feature request.
      if (!prefilledReportPending || !hint || event.contexts?.feedback?.source !== 'widget') return;
      prefilledReportPending = false;
      (hint as ReportHint).anonymous = true;
    });
    client.on('beforeSendEvent', (event, hint) => {
      if (!(hint as ReportHint | undefined)?.anonymous) return;
      // A throw here would lose the report.
      try {
        delete event.contexts?.trace;
        delete event.sdkProcessingMetadata?.dynamicSamplingContext;
      } catch {}
    });
  },
  processEvent<T extends { type?: string; user?: unknown; breadcrumbs?: unknown; tags?: unknown; extra?: unknown; contexts?: unknown }>(event: T, hint?: ReportHint): T {
    if (event.type === 'feedback' && hint?.anonymous) {
      delete event.user;
      delete event.breadcrumbs;
      delete event.tags;
      delete event.extra;
      // contexts.feedback IS the report; an allowlist, so a context a later SDK adds is dropped too.
      // Within it, the message only: associated_event_id names the last error, which carries user.id.
      const feedback = (event.contexts as { feedback?: { message?: unknown } } | undefined)?.feedback;
      event.contexts = feedback ? { feedback: { message: feedback.message } } : undefined;
    }
    return event;
  },
};

if (SENTRY_ENABLED) {
  Sentry.init({
    dsn: process.env.EXPO_PUBLIC_SENTRY_DSN,
    // Separates dev-machine events (opted in via EXPO_PUBLIC_SENTRY_IN_DEV) from
    // real production traffic in the Sentry issue stream. Without this, a local
    // dev run with the flag set pollutes prod issues with local file paths.
    environment: sentryEnvironment(),
    // Do NOT auto-attach IP address, request headers, or OS-user identifiers to
    // events. This is a privacy/E2EE product; nothing relies on server-side PII
    // inference.
    //
    // THE USER CONTRACT: `user.id` ONLY, and it is the raw better-auth userId —
    // the same value that is RevenueCat's app_user_id and our UserBilling.userId,
    // which is what makes "this crash, that subscriber" answerable at all. It is
    // set in exactly one place (./observability/sentry-scope.ts) and cleared on
    // logout from both sign-out paths. NEVER email, username, ip_address, phone,
    // push token, or an ad identifier — and nothing derived from persona facts,
    // topics, interests, locations or reading history, in tags or contexts
    // either. See the note above on why beforeSend cannot be the control here.
    // It rides error, crash and user-sent feedback events ONLY: support turns a
    // Support ID into this id to find a reader's crash. With sessions off,
    // nothing reports an app open.
    sendDefaultPii: false,
    // With a stack, Sentry titles a plain message after a function name instead of its text.
    attachStacktrace: false,
    // Behavioural telemetry, all off (see "No behavioural instrumentation"
    // above). tracesSampleRate, profilesSampleRate and the replays*SampleRate
    // keys are deliberately ABSENT: any number at all turns those features on.
    enableAutoSessionTracking: false,
    enableAutoPerformanceTracing: false,
    enableAppStartTracking: false,
    enableNativeFramesTracking: false,
    enableStallTracking: false,
    enableUserInteractionTracing: false,
    ...(__DEV__ ? { enableAppHangTracking: false, enableNativeCrashHandling: false } : {}),
    // iOS-only native keys, absent from the RN option types; the native SDK
    // reads them from the same options dictionary. They stop UI, lifecycle and
    // network crumbs recorded natively, which never pass through JS.
    ...({ enableAutoBreadcrumbTracking: false, enableNetworkBreadcrumbs: false } as object),
    // Android's native lifecycle, system, component and connectivity crumbs, the
    // counterpart of the iOS keys above; Sentry 8 made them switchable.
    enableActivityLifecycleBreadcrumbs: false,
    enableAppLifecycleBreadcrumbs: false,
    enableSystemEventBreadcrumbs: false,
    enableAppComponentBreadcrumbs: false,
    enableNetworkEventBreadcrumbs: false,
    integrations: [
      // Sentry 8 adds these to the defaults: per-native-call counters and slow
      // call crumbs (TurboModuleContext) and OTA lifecycle crumbs
      // (ExpoUpdatesListener). An integration given here replaces the default
      // of the same name, so these inert stand-ins switch both off.
      { name: 'TurboModuleContext' },
      { name: 'ExpoUpdatesListener' },
      // Replaces the default by name: no network crumbs (URLs are reading
      // history) and no console crumbs (console text is not scrubbed). The
      // app's own logger crumbs stay, scrubbed in beforeSend.
      Sentry.breadcrumbsIntegration({ console: false, dom: false, fetch: false, history: false, xhr: false, sentry: true }),
      // We render the feedback form ourselves via the <FeedbackWidget> component
      // (components/custom/FeedbackWidgetModal.tsx) so its labels can be
      // localized — the native showFeedbackWidget() freezes English labels at
      // init, before the user's language is applied. This integration stays
      // registered only to supply the widget's THEME (FeedbackWidget reads
      // colorScheme/themeDark via getTheme()); labels and general config
      // (showName, enableTakeScreenshot, …) live on the component. Dark-mode-only
      // app; the accent colors style the submit button to brand purple
      // (Mera orange, primary-400 = rgb(231,138,83)).
      anonymisePrefilledFeedback,
      Sentry.feedbackIntegration({
        colorScheme: 'dark',
        themeDark: {
          background: '#000000',
          foreground: '#ffffff',
          accentBackground: 'rgb(231,138,83)',
          accentForeground: '#000000',
        },
      }),
    ],
    // Defensive scrubber: strip residual PII and cap free-form payloads
    // regardless of the flag above, so a future regression can't leak content.
    // Record-time scrub: a crumb is clean before it can ride on anything,
    // including a native crash that never passes through beforeSend.
    beforeBreadcrumb(breadcrumb, hint) {
      // The breadcrumbs integration records every sent event's id: a report's
      // would ride on the next error, next to user.id.
      if (hint?.event?.type === 'feedback') return null;
      return keepBreadcrumb(breadcrumb);
    },
    beforeSend(event) {
      // beforeSend only sees error/message events; feedback has type 'feedback'
      // and bypasses it, so dropping all here leaves feedback as the only output.
      if (__DEV__) return null;
      // Keep `user.id` (the join key — see the sendDefaultPii note above) and
      // discard every other user field, whether the SDK attached it or a future
      // contributor set it. Allowlisting rather than deleting known-bad keys
      // means a field Sentry adds in a later SDK version is dropped by default.
      if (event.user) {
        const id = typeof event.user.id === 'string' ? event.user.id : undefined;
        if (id) event.user = { id };
        else delete event.user;
      }
      // A browser fault is counts and durations only: no reader, no crumbs, no languages.
      if (event.message && event.message in FAULT_CAPS) {
        delete event.user;
        delete event.breadcrumbs;
        delete event.tags?.app_language;
        delete event.contexts?.mera_app_state;
        delete event.contexts?.culture;
      }
      // Null out request headers/cookies if present.
      if (event.request) {
        delete event.request.cookies;
        delete event.request.headers;
      }
      // Scrub free-form extra payloads (response bodies, prompt metadata, etc.).
      if (event.extra) scrubPublicationPageCrumb({ data: event.extra });
      scrubEventValues(event.extra);
      // Messages: the event's own, its grouping key, `logger.error`'s copy and each exception's.
      if (event.message) event.message = scrubMessage(event.message);
      if (event.fingerprint) event.fingerprint = event.fingerprint.map((part) => scrubMessage(part));
      for (const exception of event.exception?.values ?? []) {
        if (!exception.value) continue;
        const quotesInput = QUOTES_INPUT.includes(exception.type ?? '') && !CODES_ONLY.test(exception.value);
        exception.value = quotesInput ? '[redacted]' : scrubMessage(exception.value);
      }
      // Scrub breadcrumb data values (logger.info/warn/debug push free-form data).
      if (event.breadcrumbs) {
        for (const crumb of event.breadcrumbs) {
          scrubPublicationPageCrumb(crumb);
          scrubEventValues(crumb.data);
          if (crumb.message) crumb.message = scrubMessage(crumb.message);
        }
      }
      return event;
    },
  });

  // Attach the inlined EXPO_PUBLIC_* values as a global context so every event
  // (watchdog, 404, anything) carries the endpoints the running bundle was
  // actually built against. Critical for diagnosing "why is prod hitting an
  // ngrok URL?" — these values are baked at Metro bundle time and never
  // change at runtime, so they reflect the bundle the user is currently
  // executing, not the current state of .env on the dev machine.
  // Safe to send: EXPO_PUBLIC_* are public by definition and already shipped
  // in the JS bundle.
  Sentry.setContext('runtime_endpoints', {
    auth: process.env.EXPO_PUBLIC_AUTH_ENDPOINT ?? null,
    graphql: process.env.EXPO_PUBLIC_GRAPHQL_SERVER_ENDPOINT ?? null,
    inference: process.env.EXPO_PUBLIC_INFERENCE_ENDPOINT ?? null,
  });

  // Also expose `inference` as a tag so it's filterable/searchable in the
  // Sentry UI without expanding the context blob on every event.
  Sentry.setTag(
    'inference_endpoint',
    process.env.EXPO_PUBLIC_INFERENCE_ENDPOINT ?? 'unset',
  );

  // Build/device facts, set as TAGS (filterable, and — unlike a local scope —
  // bridged to the native layer at set time by enableSyncToNative, so they
  // survive a native crash) plus one context block for readability when you're
  // already looking at an event. `ota_update_id` is the reason this exists:
  // Sentry's `release` only tracks the native build, so without it an
  // OTA-introduced crash cannot be pinned to the JS bundle that caused it.
  //
  // Wrapped because these are native-module reads and this file is the app's
  // FIRST import — a throw here would take down the whole bundle before Sentry
  // has anything useful to report about it.
  try {
    const appContext = getStaticAppContext();
    // Emitted one-by-one rather than via setTags: it keeps the values that
    // reach native identical either way, and setTag is the API every other
    // call site in the app already uses.
    for (const [key, value] of Object.entries(appContext)) {
      Sentry.setTag(key, String(value));
    }
    Sentry.setContext('mera_app_build', { ...appContext });
  } catch {
    // Diagnostics are never worth a boot failure. The event still ships, just
    // without build attribution.
  }
}
