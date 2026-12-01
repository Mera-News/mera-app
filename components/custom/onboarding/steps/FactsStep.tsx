// The fact ask page (boards 57, 59): "I ___".
// An empty blank shows the cycling profile examples (ChatSample). Typing shows nothing until the keyboard
// closes; then Mera's versions (cleanFact, asked once per changed text) take that place, "(as I wrote it)"
// last, with a placeholder while they load. A tap fills the blank and turns Continue on; nothing is saved
// until Continue, which saves the fact (starting its topics and the feed sync) and moves to its news page,
// whose loading mark covers the wait. Editing after a tap turns Continue off, so Back has nothing to undo.
// A later visit (the nth fact exists) shows the stored statement through translation, as on Profile, with
// Continue on. A tap edits it; the new one replaces it on the next Continue, and the old fact goes only then.
// Stored statements are English, as matching runs in English; "(as I wrote it)" stores the sentence as shown.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Keyboard, Pressable, StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import ChatSample from '@/components/custom/floating-chat/ChatSample';
import TranslatableDynamic from '@/components/custom/TranslatableDynamic';
import logger from '@/lib/logger';
import { useAppLanguage } from '@/lib/stores/app-language-store';
import { useColors } from '@/lib/theme/tokens';
import { toastManager } from '@/lib/toast-manager';

import { useContinue } from '../flow/continue';
import { countryEnglish } from '../flow/country-name';
import {
  cleanFact,
  deleteFact,
  saveOnboardingFact,
  useOnboardingModelReach,
  usePickSlots,
  useStoredFacts,
  writeSlot,
  type FactVersion,
} from '../flow/deps';
import { useOnboardingDirection } from '../flow/direction';
import type { StepProps } from '../flow/step-props';
import BlankSentence, { BLANK_TOKEN } from '../parts/BlankSentence';
import PickList, { type PickRowItem } from '../parts/PickList';

/** What a tap puts in the blank, and what Continue saves. */
type Choice = { statement: string; skillId?: string; display: string };

/** The sentence with the reader's words in the blank: what "(as I wrote it)" stores. */
export function fillBlank(template: string, typed: string): string {
  return template.includes(BLANK_TOKEN)
    ? template.replace(BLANK_TOKEN, typed.trim())
    : `${template} ${typed.trim()}`;
}

export default function FactsStep({ counts, nth = 1, onDone }: StepProps) {
  const { t } = useTranslation();
  const colors = useColors();
  const dir = useOnboardingDirection();
  const language = useAppLanguage();
  const reach = useOnboardingModelReach();
  const code = counts.country ?? '';
  const modelCountry = useMemo(() => (code ? { code, name: countryEnglish(code) } : null), [code]);
  const stored = useStoredFacts();
  // Decided when the page opens: the live count rises with this page's own save.
  const [later] = useState(() => counts.facts >= nth);
  const slot = nth === 2 ? 'fact2' : 'fact1';
  const held = usePickSlots()[slot];
  // The fact this page saved; save order only when no page recorded one (an older install).
  const answer = later ? (stored.find((f) => f.id === held) ?? (held ? undefined : stored[nth - 1])) : undefined;
  const [editing, setEditing] = useState(!later);
  // The saved statement as the reader sees it (translated), put back in the field when they edit it.
  const [shownAnswer, setShownAnswer] = useState<string | null>(null);
  const [typed, setTyped] = useState('');
  const [choice, setChoice] = useState<Choice | null>(null);
  const [saving, setSaving] = useState(false);

  const factTemplate = t('onboarding.v2.facts.sentence');
  const text = typed.trim();
  const keepSaved = !editing;
  const ready = keepSaved ? !!answer : choice !== null && choice.display === typed;

  // ── Mera's versions, asked once when the keyboard closes on changed text ──
  const [asked, setAsked] = useState<{ text: string; versions: FactVersion[] | null; loading: boolean } | null>(null);
  const lastAsked = useRef('');
  const abort = useRef<AbortController | null>(null);
  const latest = useRef({ typed, choice, editing });
  useEffect(() => {
    latest.current = { typed, choice, editing };
  });
  const askMera = () => {
    const now = latest.current;
    const words = now.typed.trim();
    // A filled-in match is the reader's choice, not a new thing to ask about.
    if (!now.editing || !words || words === lastAsked.current || now.choice?.display === now.typed) return;
    lastAsked.current = words;
    abort.current?.abort();
    if (reach === 'none' || !modelCountry) {
      setAsked({ text: words, versions: null, loading: false });
      return;
    }
    const controller = new AbortController();
    abort.current = controller;
    setAsked({ text: words, versions: null, loading: true });
    cleanFact({ typed: words, country: modelCountry }, { language, signal: controller.signal }).then(
      (versions) => !controller.signal.aborted && setAsked({ text: words, versions, loading: false }),
      () => !controller.signal.aborted && setAsked({ text: words, versions: null, loading: false }),
    );
  };
  useEffect(() => {
    const sub = Keyboard.addListener('keyboardDidHide', askMera);
    return () => sub.remove();
  });
  useEffect(() => () => abort.current?.abort(), []);

  const pick = (next: Choice) => {
    Keyboard.dismiss();
    setTyped(next.display);
    setChoice(next);
  };

  const save = async () => {
    if (keepSaved) return onDone();
    if (!choice || saving) return;
    setSaving(true);
    try {
      const { factId } = await saveOnboardingFact(choice.statement, choice.skillId ? { skillId: choice.skillId } : {});
      await writeSlot(slot, factId);
      // An edited later visit: the old fact goes now that its replacement exists.
      if (answer && answer.id !== factId) {
        await Promise.resolve(deleteFact(answer.id)).catch((error: unknown) =>
          logger.warn('[onboarding] replaced fact not removed', { error: String(error) }),
        );
      }
      onDone();
    } catch (error) {
      logger.warn('[onboarding] fact not saved', { error: String(error) });
      toastManager.showError(t('onboarding.v2.facts.saveFailed'), '');
    } finally {
      setSaving(false);
    }
  };
  useContinue({ enabled: ready && !saving, onPress: () => void save() });

  const versions = !ready && asked && asked.text === text ? asked : null;
  const rows: PickRowItem[] = versions
    ? [
        ...(versions.versions ?? []).map((v, i) => ({
          key: `mera-${i}`,
          label: v.display,
          fromMera: true,
          onPress: () => pick({ statement: v.statement, skillId: v.skillId, display: v.display }),
          testID: `onboarding-fact-pick-${i}`,
        })),
        {
          key: 'own',
          label: t('onboarding.v2.options.asWritten', { text }),
          onPress: () => pick({ statement: fillBlank(factTemplate, text), display: text }),
          testID: 'onboarding-fact-pick-own',
        },
      ]
    : [];

  return (
    <View style={styles.root} testID="onboarding-facts">
      {keepSaved && answer ? (
        // A tap edits it: the field comes back with the words, the old fact stays until Continue.
        <Pressable
          onPress={() => {
            const words = shownAnswer ?? answer.statement;
            const lead = factTemplate.split(BLANK_TOKEN)[0].trim();
            setTyped(lead && words.startsWith(`${lead} `) ? words.slice(lead.length + 1) : words);
            setEditing(true);
          }}
          accessibilityRole="button"
          testID="onboarding-fact-answered"
        >
          <TranslatableDynamic
            text={answer.statement}
            style={{ ...styles.statement, color: colors.ink, ...dir.text }}
            failedGlyph="decorative"
            onDisplayChange={(d) => setShownAnswer(d.displayedText)}
          />
        </Pressable>
      ) : (
        <BlankSentence
          template={factTemplate}
          value={typed}
          onChangeText={(next) => {
            setTyped(next);
            if (choice && next !== choice.display) setChoice(null);
          }}
          fieldLabel={t('onboarding.v2.facts.field')}
          returnKeyType="done"
          onSubmitEditing={() => {
            askMera();
            Keyboard.dismiss();
          }}
          onBlur={askMera}
          testID="onboarding-fact"
        />
      )}
      {/* What people tell Mera, cycling, the same examples as an empty Profile (owner). */}
      {!keepSaved && !text ? <ChatSample kind="profile" /> : null}
      {versions ? (
        <PickList rows={rows} pending={versions.loading ? 3 : 0} testID="onboarding-fact-pick" />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: 18 },
  // The Question size of the blank it stands in for.
  statement: { fontSize: 30, lineHeight: 45, fontWeight: '600' },
});
