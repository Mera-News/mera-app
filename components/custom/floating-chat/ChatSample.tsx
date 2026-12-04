// The faint example on an empty page (owner design; it left the chat): what a
// reader could tell Mera (Profile, the Feed with no facts) or follow (Stories).
// A label and a few lines that change every few seconds, each new line fading in. It takes no
// touch itself: the host wraps it in the tap that opens the chat.

import { usePageActive } from '@/components/custom/nav/page-active';
import { useAnimationsActive } from '@/lib/hooks/use-is-focused-safe';
import { useAppLanguageStore } from '@/lib/stores/app-language-store';
import { useColors } from '@/lib/theme/tokens';
import { translateText } from '@/lib/translation-service';
import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, Text, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { sampleLines, type ChatSampleKind } from './chat-samples';
import { appearIn, appearOut } from '@/components/ui/appear/presets';

const HOLD_MS = 4500;

/** English lines as-is; otherwise every line translated, or null when any failed. */
async function inAppLanguage(lines: string[], lang: string): Promise<string[] | null> {
  if (lang === 'en') return lines;
  const out = await Promise.all(lines.map((l) => translateText(l, lang, { priority: 50 })));
  return out.every((l): l is string => !!l) ? out : null;
}

export default function ChatSample({ kind }: { kind: ChatSampleKind }) {
  const { t } = useTranslation();
  const colors = useColors();
  const lang = useAppLanguageStore((s) => s.appLanguage);
  const [shown, setShown] = useState<{ cur: string[]; gen: number } | null>(null);
  const seed = useRef(0);
  // Tabs and warm pages stay mounted: unseen, the cycle (and its translator calls) stops.
  // Both hooks run every render: `a() && b()` would skip one and change the hook order.
  const focused = useAnimationsActive();
  const pageActive = usePageActive();
  const looking = focused && pageActive;

  // Ready the next set, then swap it in. A set waits until EVERY line is in the
  // app language (owner): the current one stays up meanwhile, and a set whose
  // translation fails is skipped for the next seed.
  useEffect(() => {
    if (!looking) return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    // A different first sample each open.
    if (seed.current === 0) seed.current = Date.now() % 100000;
    const next = async (delay: number) => {
      timer = setTimeout(async () => {
        seed.current += 97;
        const lines = await inAppLanguage(sampleLines(kind, seed.current), lang);
        if (!alive) return;
        if (lines) setShown((s) => ({ cur: lines, gen: (s?.gen ?? 0) + 1 }));
        next(lines ? HOLD_MS : 0);
      }, delay);
    };
    next(0);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [kind, lang, looking]);

  if (!shown) return null;
  const label = t(kind === 'profile' ? 'chatSample.profileLabel' : 'chatSample.storiesLabel');
  return (
    // The fade is on a wrapper: `wrap` holds the sample's own 0.8 opacity.
    <Animated.View pointerEvents="none" entering={appearIn()} exiting={appearOut()}>
    <View
      pointerEvents="none"
      accessible
      accessibilityLabel={`${label}. ${shown.cur.join('. ')}`}
      style={styles.wrap}
      testID="chat-sample"
    >
      <Text style={[styles.label, { color: colors.ink3 }]}>{label}</Text>
      {shown.cur.map((line, i) => (
        <Animated.Text
          key={`${shown.gen}-${i}`}
          entering={appearIn()}
          style={[styles.line, { color: colors.ink2 }]}
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.8}
        >
          {line}
        </Animated.Text>
      ))}
    </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'center', gap: 4, paddingHorizontal: 24, opacity: 0.8 },
  label: { fontSize: 13, lineHeight: 18, fontWeight: '700', marginBottom: 8 },
  line: { fontSize: 18, lineHeight: 27, fontWeight: '500', textAlign: 'center' },
});
