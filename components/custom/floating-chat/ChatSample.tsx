// The faint example on an empty page (owner design; it left the chat): what a
// reader could tell Mera (Profile, the Feed with no facts) or follow (Stories).
// A label and a few lines, changing one at a time (canvas C): the old line fades up and out, the new one
// up and in, so one person slowly becomes another. With motion off (Lite, Reduce Motion) the whole set
// fades slowly instead. It takes no touch itself: the host wraps it in the tap that opens the chat.

import { BLANK_TOKEN, SHEET_MAX_SCALE } from '@/components/custom/onboarding/parts/BlankSentence';
import { usePageActive } from '@/components/custom/nav/page-active';
import { useAnimationsActive } from '@/lib/hooks/use-is-focused-safe';
import { useMotionAllowed } from '@/lib/motion-gate';
import { useAppLanguageStore } from '@/lib/stores/app-language-store';
import { useColors } from '@/lib/theme/tokens';
import { translateText } from '@/lib/translation-service';
import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Animated, { Easing, FadeIn, FadeOut, Keyframe, ReduceMotion } from 'react-native-reanimated';
import { sampleProfile, sampleStories, type ChatSampleKind } from './chat-samples';
import { appearIn, appearOut } from '@/components/ui/appear/presets';

/** One fact changes this often; with six, each stays 10.8 s. */
const STEP_MS = 1800;
/** The order the six rows change in, so no two neighbours swap back to back. */
const ORDER = [3, 0, 5, 2, 4, 1];
/** Motion off: the whole set, this often, fading out and then in. */
const STILL_MS = 8000;
const LINE = 27;
/** A translation slower than this leaves the English example up: never an empty space. */
const TRANSLATE_WAIT_MS = 2000;

/** Built at call time, so a test's cut-down Reanimated mock only needs what a render reaches. */
export function lineMotion(motion: boolean) {
  if (!motion) {
    return {
      entering: FadeIn.duration(800).delay(800).reduceMotion(ReduceMotion.Never),
      exiting: FadeOut.duration(800).reduceMotion(ReduceMotion.Never),
    };
  }
  return {
    entering: new Keyframe({
      from: { opacity: 0, transform: [{ translateY: 6 }] },
      to: { opacity: 1, transform: [{ translateY: 0 }], easing: Easing.bezier(0.16, 1, 0.3, 1) },
    }).duration(500).delay(240),
    exiting: new Keyframe({
      from: { opacity: 1, transform: [{ translateY: 0 }] },
      to: { opacity: 0, transform: [{ translateY: -6 }], easing: Easing.bezier(0.32, 0, 0.67, 0) },
    }).duration(240),
  };
}

/** Every line in the app language, or the whole set in English (the phone cannot translate, or is too slow). */
async function inAppLanguage(lines: string[], lang: string): Promise<string[]> {
  if (lang === 'en') return lines;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const translated = Promise.all(lines.map((l) => translateText(l, lang, { priority: 50 }))).then(
    (out) => (out.every((l): l is string => !!l) ? out : lines),
    () => lines,
  );
  const slow = new Promise<string[]>((resolve) => {
    timer = setTimeout(() => resolve(lines), TRANSLATE_WAIT_MS);
  });
  return Promise.race([translated, slow]).finally(() => clearTimeout(timer));
}

export default function ChatSample({ kind }: { kind: ChatSampleKind }) {
  const { t, i18n } = useTranslation();
  const colors = useColors();
  const lang = useAppLanguageStore((s) => s.appLanguage);
  // `gen` counts a row's changes: a new key is what fades the old line out and the new one in.
  const [shown, setShown] = useState<{ lines: { text: string; gen: number }[]; spoken: string; of: string } | null>(null);
  const motion = useMotionAllowed();
  const { fontScale } = useWindowDimensions();
  const seed = useRef(0);
  // The set the rows are turning into, and how many rows have turned. Kept while unseen.
  const queue = useRef<{ lines: string[]; step: number; of: string } | null>(null);
  const shownOf = useRef<string | null>(null);
  // Tabs and warm pages stay mounted: unseen, the cycle (and its translator calls) stops.
  // Both hooks run every render: `a() && b()` would skip one and change the hook order.
  const focused = useAnimationsActive();
  const pageActive = usePageActive();
  const looking = focused && pageActive;

  // A set is one language (owner): the current lines stay up while the next one translates.
  useEffect(() => {
    if (!looking) return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const of = `${kind}:${lang}:${i18n.language}`;
    // A different first sample each open.
    if (seed.current === 0) seed.current = Date.now() % 100000;
    const next = (delay: number) => {
      timer = setTimeout(async () => {
        let set = queue.current?.of === of ? queue.current : null;
        if (!set) {
          seed.current += 97;
          // The profile lines come worded from the dictionary; only story names need the translator.
          const lines =
            kind === 'profile'
              ? sampleProfile(seed.current).map(({ start, end }) =>
                  t(`sheets.starters.${start}`).replace(BLANK_TOKEN, t(`sheets.starterEnds.${start}.${end}` as never) as string),
                )
              : await inAppLanguage(sampleStories(seed.current), lang);
          if (!alive) return;
          set = { lines, step: 0, of };
        }
        // The first set, a new language and the motion-off fade take every row at once.
        const all = !motion || shownOf.current !== of;
        const row = ORDER.filter((i) => i < set.lines.length)[set.step];
        const { lines } = set;
        set.step += 1;
        queue.current = all || set.step >= lines.length ? null : set;
        const first = shownOf.current !== of;
        shownOf.current = of;
        setShown((s) => ({
          lines: lines.map((text, i) => {
            const was = s?.lines[i];
            if (was && !all && i !== row) return was;
            return { text, gen: was ? was.gen + 1 : 0 };
          }),
          // What a screen reader hears stays the first set, so it is not read again at every change.
          spoken: s && !first ? s.spoken : lines.join('. '),
          of,
        }));
        next(motion ? STEP_MS : STILL_MS);
      }, delay);
    };
    next(shownOf.current === of ? (motion ? STEP_MS : STILL_MS) : 0);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [kind, lang, looking, motion, t, i18n.language]);

  // Each row keeps its height, so nothing below ever moves. At large text a row is two lines and wraps,
  // so every line keeps one size and none is cut; at normal size a long line shrinks to its one line.
  const scale = Math.min(fontScale, SHEET_MAX_SCALE);
  const large = scale > 1.2;
  const height = LINE * scale * (large ? 2 : 1);
  // Holds the block's place until the first set is ready.
  if (!shown) return <View style={{ height: 18 * scale + 8 + (kind === 'profile' ? 6 : 5) * (height + 4) }} />;
  const label = t(kind === 'profile' ? 'chatSample.profileLabel' : 'chatSample.storiesLabel');
  const { entering, exiting } = lineMotion(motion);
  return (
    // The fade is on a wrapper: `wrap` holds the sample's own 0.8 opacity.
    <Animated.View pointerEvents="none" entering={appearIn()} exiting={appearOut()}>
    <View
      pointerEvents="none"
      accessible
      accessibilityLabel={`${label}. ${shown.spoken}`}
      style={styles.wrap}
      testID="chat-sample"
    >
      <Text maxFontSizeMultiplier={SHEET_MAX_SCALE} style={[styles.label, { color: colors.ink3 }]}>{label}</Text>
      {shown.lines.map((line, i) => (
        <View key={i} style={[styles.row, { height }]}>
          <Animated.Text
            key={line.gen}
            entering={line.gen > 0 ? entering : undefined}
            exiting={exiting}
            style={[styles.line, { color: colors.ink2 }]}
            numberOfLines={large ? 2 : 1}
            adjustsFontSizeToFit={!large}
            maxFontSizeMultiplier={SHEET_MAX_SCALE}
            minimumFontScale={0.8}
            testID="chat-sample-line"
          >
            {line.text}
          </Animated.Text>
        </View>
      ))}
    </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'center', gap: 4, paddingHorizontal: 24, opacity: 0.8 },
  label: { fontSize: 13, lineHeight: 18, fontWeight: '700', marginBottom: 8 },
  row: { alignSelf: 'stretch', justifyContent: 'center' },
  line: { fontSize: 18, lineHeight: LINE, fontWeight: '500', textAlign: 'center' },
});
