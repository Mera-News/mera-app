// Mera's readings of a typed fact and how each lands as a save: the one rule for the Add a fact sheet and
// setup's facts page.
import { useEffect, useMemo, useState } from 'react';

import { sentenceCase } from '@/components/custom/facts/sentence-case';
import type { FactChoiceCommit } from '@/lib/chat-tools/fact-commit';
import { readOwnCountry } from '@/lib/database/services/location-service';

import { MATCH_MIN_CHARS, MATCH_PAUSE_MS } from '../parts/PickList';
import { countryEnglish } from './country-name';
import {
    cleanFact,
    factChoiceFor,
    useOnboardingModelReach,
    useOnboardingSuggest,
    type FactVersion,
    type StoredFact,
} from './deps';

export interface FactReadings {
    loading: boolean;
    readings: FactVersion[];
    /** The reader's words as written. */
    own: string;
    /** Mera says a reading means the same as the words. */
    clear: boolean;
    /** The words held more than one fact. */
    split: boolean;
    /** What is saved without the box, and by Keep mine. */
    saveAs: string;
    options: string[];
    roles: { landing: boolean; skillId: string | null; asTyped: boolean }[];
    landing: { attribute: string | null; replacesFactId: string | null };
    top: FactVersion | undefined;
}

interface Args {
    /** Trimmed. */
    text: string;
    asking: boolean;
    /** The text Mera is asked about at once, without the typing pause. */
    now: string | null;
    country: string | null;
    facts: readonly StoredFact[];
}

export function useFactReadings({ text, asking, now, country, facts }: Args): FactReadings {
    const reach = useOnboardingModelReach();
    // The home country when there is one; else the news country, which says nothing about where they live.
    // Undefined until read.
    const [homeCountry, setHomeCountry] = useState<string | null>();
    useEffect(() => {
        let live = true;
        void readOwnCountry()
            .catch(() => null)
            .then((found) => {
                if (live) setHomeCountry(found);
            });
        return () => {
            live = false;
        };
    }, [facts.length, country]);
    const code = homeCountry === undefined ? '' : (homeCountry ?? country ?? '');
    const newsOnly = !homeCountry;
    const modelCountry = useMemo(
        () => (code ? { code, name: countryEnglish(code), ...(newsOnly ? { newsOnly } : {}) } : null),
        [code, newsOnly],
    );
    // As you type: about 500 ms after the last key, from 3 characters; Return asks at once. A newer ask
    // cancels the one in flight, so only the latest answer shows. Handed in, two characters are enough ("教師").
    const short = now === text && text.length < MATCH_MIN_CHARS;
    const cleanInput = useMemo(
        // `handed` makes it a new question, so it reads as loading at once and nothing is saved ahead of it.
        () => (asking && modelCountry && reach !== 'none' ? { typed: text, country: modelCountry, ...(short ? { handed: true } : {}) } : null),
        [asking, modelCountry, reach, text, short],
    );
    const versions = useOnboardingSuggest(cleanFact, cleanInput, {
        minChars: short ? 2 : MATCH_MIN_CHARS,
        debounceMs: now === text ? 0 : MATCH_PAUSE_MS,
    });

    // Mera's readings, then the words as written, each once. The reader's words are left out when Mera says
    // a reading means the same, unless their text also held a second fact.
    const own = sentenceCase(text);
    const all = asking ? (versions.data ?? []) : [];
    // shortcut: a message Mera split into several facts offers only its first (no `part`) here; the rest are added again.
    const readings = all.filter((v) => !v.part);
    const split = readings.length < all.length;
    const same = !split ? readings.find((v) => v.same) : undefined;
    const options = [...new Set([...readings.map((v) => v.statement), ...(same ? [] : [own])])];
    const top = readings[0];
    const readingFor = (statement: string) => readings.find((v) => v.statement === statement);
    const lands = (statement: string, skillId?: string) =>
        factChoiceFor(statement, facts, { typed: text, skillId }).attribute !== null;
    // Each row lands on its own: only a home reading carries the home key and the replace. The reader's words
    // are a home too when every reading of them is one (their words are not English, so none can be read here).
    const home = !split && readings.length > 0 && readings.every((v) => lands(v.statement, v.skillId));
    const roles = options.map((o) => {
        const reading = readingFor(o);
        if (reading) return { landing: lands(o, reading.skillId), skillId: reading.skillId, asTyped: false };
        if (readings.length === 0) return { landing: lands(o), skillId: null, asTyped: true };
        return { landing: home, skillId: home ? top.skillId : null, asTyped: true };
    });
    const homeRow = roles.findIndex((r) => r.landing);
    const landing =
        homeRow === -1
            ? { attribute: null, replacesFactId: null }
            : factChoiceFor(options[homeRow], facts, { typed: text, skillId: roles[homeRow].skillId ?? undefined });

    return {
        loading: versions.loading || (asking && reach !== 'none' && homeCountry === undefined),
        readings,
        own,
        clear: !!same,
        split,
        saveAs: same?.statement ?? own,
        options,
        roles,
        landing,
        top,
    };
}

/** The save for one of the options, as the fact card writes it. */
export function factCommit(r: FactReadings, statement: string): FactChoiceCommit {
    const role = r.roles[r.options.indexOf(statement)];
    const { attribute, replacesFactId } = role?.landing ? r.landing : { attribute: null, replacesFactId: null };
    return {
        statement,
        ...(role?.skillId ? { skillId: role.skillId } : {}),
        ...(attribute ? { questionnaire: { attribute } } : {}),
        ...(replacesFactId ? { replaces: replacesFactId } : {}),
    };
}

/** The reading to ask "Did you mean" about; null saves without asking. A reading of one of several facts
 *  would drop the others, so those words are kept as written. */
export function suggestionOf(r: FactReadings): string | null {
    return r.clear || r.split ? null : (r.top?.statement ?? null);
}
