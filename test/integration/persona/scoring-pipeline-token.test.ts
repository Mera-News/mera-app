// A whole scoring run on a slow connection asks for the gateway's sign-in token once.
import { server } from '@/test/helpers';
import {
  cleanupWorld,
  currentRun,
  gateway,
  ids,
  jobSubmits,
  letKickPlayOut,
  resetPipelineWorld,
  seedAndEnqueue,
  slowResults,
  tickUntil,
} from './scoring-pipeline-kit';

jest.setTimeout(60_000);

beforeEach(() => resetPipelineWorld());
afterEach(cleanupWorld);

it('40 stories, relevance and notes, over minutes: one token call', async () => {
  let tokens = 0;
  server.events.on('request:start', ({ request }) => {
    if (new URL(request.url).pathname === '/api/auth/token') tokens += 1;
  });
  gateway();
  slowResults(20_000);
  const from = Date.now();
  await seedAndEnqueue(ids(40));
  await tickUntil(async () => !(await currentRun()), 60);

  expect(jobSubmits().length).toBeGreaterThan(4);
  expect(Date.now() - from).toBeGreaterThan(60_000);
  expect(tokens).toBe(1);
  await letKickPlayOut();
});
