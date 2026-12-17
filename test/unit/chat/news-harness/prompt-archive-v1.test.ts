// The v1 control arms must be the OLD text, exactly.
//
// A control that has silently drifted toward the treatment is worse than no
// control: every interleaved comparison in the run is then measuring a smaller
// difference than it reports, and nothing in the run would say so. The token
// sizes below are the measured sizes at 68189e7 and are the tripwire.

import { estimateTokens } from '@/lib/algorithms/estimate-tokens';
import {
  PROMPT_ARCHIVE_V1,
  PERSONA_V1,
  TOPICGEN_V1,
  registerV1ControlArms,
} from '@/lib/news-harness/prompts/prompt-archive-v1';
import {
  buildPersonaUpdateStaticPrompt,
  buildTopicGenSystemPrompt,
  CLOUD_TOPIC_GENERATION_SYSTEM_PROMPT,
  CLOUD_FACT_COMBO_TOPIC_GENERATION_SYSTEM_PROMPT,
} from '@/lib/news-harness/prompts/persona-prompts';
import { resetPromptVariantsForTest } from '@/lib/news-harness/prompts/prompt-variants';

afterEach(() => resetPromptVariantsForTest());

describe('the archived v1 texts are the 68189e7 sizes', () => {
  it.each([
    ['topicGenFactOnly', 3167],
    ['topicGenCombo', 3113],
    ['personaStaticConfigCloud', 2438],
    ['personaStaticConfigCloudWithToolFormat', 2960],
  ])('%s is %i tokens', (key, tokens) => {
    expect(estimateTokens((PROMPT_ARCHIVE_V1 as Record<string, string>)[key])).toBe(tokens);
  });
});

describe('v1 is genuinely DIFFERENT from the shipped prompts', () => {
  // The whole point of the arm. If an edit is ever reverted, this goes red and
  // says the control has become a duplicate of the treatment.
  it('the topic-gen texts differ from what ships today', () => {
    expect(PROMPT_ARCHIVE_V1.topicGenFactOnly).not.toBe(CLOUD_TOPIC_GENERATION_SYSTEM_PROMPT);
    expect(PROMPT_ARCHIVE_V1.topicGenFactOnly).not.toContain('## Existing topics');
    expect(PROMPT_ARCHIVE_V1.topicGenFactOnly).toContain('Residence requirement');
  });

  it('the persona text carries no punctuation rule, which today it does', () => {
    expect(PROMPT_ARCHIVE_V1.personaStaticConfigCloud).not.toContain('PUNCTUATION');
    expect(buildPersonaUpdateStaticPrompt({ surface: 'CONFIG', mode: 'CLOUD' })).toContain(
      'PUNCTUATION',
    );
  });

  it('the combo prompt differs only in its worked examples since the client reworded them', () => {
    // The archive is a frozen record of what shipped at v1; the client's topic rules later
    // swapped the example places and fields, so the two no longer match byte for byte.
    expect(PROMPT_ARCHIVE_V1.topicGenCombo).not.toBe(CLOUD_FACT_COMBO_TOPIC_GENERATION_SYSTEM_PROMPT);
    expect(PROMPT_ARCHIVE_V1.topicGenCombo).toContain('## Combo rule (hard requirement)');
    expect(CLOUD_FACT_COMBO_TOPIC_GENERATION_SYSTEM_PROMPT).toContain('## Combo rule (hard requirement)');
  });
});

describe('registration', () => {
  it('routes each arm to its own slots and leaves baseline alone', () => {
    const shippedFactOnly = buildTopicGenSystemPrompt('factOnly');
    registerV1ControlArms();

    expect(buildTopicGenSystemPrompt('factOnly', TOPICGEN_V1)).toBe(
      PROMPT_ARCHIVE_V1.topicGenFactOnly,
    );
    expect(buildPersonaUpdateStaticPrompt({ surface: 'CONFIG', mode: 'CLOUD', promptVariant: PERSONA_V1 })).toBe(
      PROMPT_ARCHIVE_V1.personaStaticConfigCloud,
    );
    // baseline still returns the shipped text, by reference.
    expect(buildTopicGenSystemPrompt('factOnly')).toBe(shippedFactOnly);
  });

  it('the persona arm does NOT change topic generation, and vice versa', () => {
    registerV1ControlArms();
    expect(buildTopicGenSystemPrompt('factOnly', PERSONA_V1)).toBe(
      CLOUD_TOPIC_GENERATION_SYSTEM_PROMPT,
    );
    expect(
      buildPersonaUpdateStaticPrompt({ surface: 'CONFIG', mode: 'CLOUD', promptVariant: TOPICGEN_V1 }),
    ).toBe(buildPersonaUpdateStaticPrompt({ surface: 'CONFIG', mode: 'CLOUD' }));
  });

  it('refuses a double registration rather than quietly redefining a control', () => {
    registerV1ControlArms();
    expect(() => registerV1ControlArms()).toThrow(/already registered/);
  });

  it('includeToolFormat picks the matching capture', () => {
    registerV1ControlArms({ includeToolFormat: true });
    expect(
      buildPersonaUpdateStaticPrompt({ surface: 'CONFIG', mode: 'CLOUD', promptVariant: PERSONA_V1 }),
    ).toBe(PROMPT_ARCHIVE_V1.personaStaticConfigCloudWithToolFormat);
  });
});
