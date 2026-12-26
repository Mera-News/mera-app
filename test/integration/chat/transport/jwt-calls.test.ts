// How often the app asks for the gateway's sign-in token during real AI work, and what a 401 from the
// gateway leads to. The client's own gateway code runs against the gateway mock.
import { clearAttestationCache } from '@/lib/e2ee/e2ee-cache';
import { fetchModelPublicKey } from '@/lib/e2ee/e2ee-service';
import { cloudChatStream, cloudComplete } from '@/lib/llm/cloudComplete';
import logger from '@/lib/logger';
import { http, HttpResponse, mockGateway, server } from '@/test/helpers';
import { SCORING_HEAD } from '@/test/helpers/models';
import { errorOf, fakeClock, resetTransport, respond, run, TOKEN_PATH, watchRequests } from './transport-kit';

const MIN = 60_000;
const messages = [{ role: 'user' as const, content: 'hi' }];
const REQUEST = { systemPrompt: 'be brief', prompt: 'hi' };

beforeEach(async () => {
  await resetTransport();
  fakeClock();
});
afterEach(() => {
  server.events.removeAllListeners();
});

const turn = () =>
  run((async () => {
    for await (const event of cloudChatStream({ messages, route: 'topics', enableThinking: false })) void event;
  })());

/** The gateway answers 401 to the first `times` requests to `path`, then works. */
function refuse(path: string, times = Infinity): () => string[] {
  const refused: string[] = [];
  server.use(
    http.all(`*${path}`, ({ request }) => {
      if (refused.length >= times) return undefined;
      refused.push(request.headers.get('authorization') ?? '');
      return HttpResponse.json({ message: 'Invalid or expired token' }, { status: 401 });
    }),
  );
  return () => refused;
}

it('three chat turns a minute apart: one token call', async () => {
  server.use(...mockGateway(respond('ok')));
  const tokens = watchRequests(TOKEN_PATH);
  for (let i = 0; i < 3; i += 1) {
    await turn();
    await jest.advanceTimersByTimeAsync(MIN);
  }
  expect(tokens.count()).toBe(1);
});

it('a chat call refused with 401 gets one new token and is answered', async () => {
  server.use(...mockGateway(respond('ok')));
  await turn();
  await jest.advanceTimersByTimeAsync(5 * MIN);
  const tokens = watchRequests(TOKEN_PATH);
  refuse('/v1/chat/completions', 1);
  expect(await run(cloudComplete(REQUEST))).toBe('ok');
  expect(tokens.count()).toBe(1);
});

it('a gateway that keeps answering 401 ends in an error after one new token, not a loop', async () => {
  server.use(...mockGateway(respond('ok')));
  await turn();
  await jest.advanceTimersByTimeAsync(5 * MIN);
  const tokens = watchRequests(TOKEN_PATH);
  refuse('/v1/chat/completions');
  expect(await run(errorOf(cloudComplete(REQUEST)))).not.toBeNull();
  expect(tokens.count()).toBe(1);
});

// The key report does not renew a refused token itself. Its callers report the error, and the logger
// hands every 401 to the auth breaker, which drops the token.
it('a key report refused with 401: the next try brings a new token', async () => {
  server.use(...mockGateway(respond('ok')));
  await run(fetchModelPublicKey(SCORING_HEAD));
  await jest.advanceTimersByTimeAsync(5 * MIN);
  clearAttestationCache();
  const tokens = watchRequests(TOKEN_PATH);
  refuse('/api/attestation/report', 1);
  const refused = await run(errorOf(fetchModelPublicKey(SCORING_HEAD)));
  logger.captureException(refused!, { tags: { service: 'jwt-calls-test' } });
  await run(fetchModelPublicKey(SCORING_HEAD));
  expect(tokens.count()).toBe(1);
});
