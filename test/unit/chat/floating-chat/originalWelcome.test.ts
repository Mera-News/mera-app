import en from '@/lib/locales/en.json';
import { awaitsFactsRead, usesOriginalWelcome } from '@/components/custom/floating-chat/original-welcome';
import { chatContextFor } from '@/components/custom/mera-button/mera-pages';

describe('original welcome entry rule', () => {
  it('Profile gets the welcome with or without facts', () => {
    const ctx = chatContextFor('profile');
    for (const has of [true, false, null]) expect(usesOriginalWelcome(ctx, has)).toBe(true);
  });

  it('Feed gets the welcome with or without facts', () => {
    for (const has of [true, false, null]) expect(usesOriginalWelcome(chatContextFor('feed'), has)).toBe(true);
  });

  it('no page waits for the facts read', () => {
    for (const has of [true, false, null]) {
      expect(awaitsFactsRead(chatContextFor('feed'), has)).toBe(false);
      expect(awaitsFactsRead(chatContextFor('world'), has)).toBe(false);
    }
  });

  it('other entries keep the page opener whatever the facts', () => {
    for (const page of ['world', 'facts', 'sources', 'settings'] as const) {
      for (const has of [true, false]) {
        expect(usesOriginalWelcome(chatContextFor(page), has)).toBe(false);
      }
    }
    expect(usesOriginalWelcome({ kind: 'persona' }, false)).toBe(false);
  });

  it('the original welcome and its four chips exist in en', () => {
    expect(en.personaChat.introMessage.startsWith("Hi, I'm Mera.")).toBe(true);
    expect([
      en.floatingChat.chipAddLocation,
      en.floatingChat.chipShowFacts,
      en.floatingChat.chipHelpSetup,
      en.floatingChat.chipDataHandling,
    ]).toEqual(['Add where I live', 'Show my facts', 'Help me set up', 'How is my data handled?']);
  });
});
