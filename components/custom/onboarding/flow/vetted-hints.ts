// The examples in the empty Follow and Facts blanks. A fixed, vetted list per language (owner): a model
// asked for topics from the headlines on screen once offered an extremist crime story as an example,
// and no filter can promise that never happens again. Translations are checked like any other copy.
import type { TFunction } from 'i18next';

export function followHints(t: TFunction): string[] {
    return [
        t('onboarding.v2.hints.follow1'),
        t('onboarding.v2.hints.follow2'),
        t('onboarding.v2.hints.follow3'),
        t('onboarding.v2.hints.follow4'),
        t('onboarding.v2.hints.follow5'),
    ];
}

export function factHints(t: TFunction): string[] {
    return [
        t('onboarding.v2.hints.fact1'),
        t('onboarding.v2.hints.fact2'),
        t('onboarding.v2.hints.fact3'),
        t('onboarding.v2.hints.fact4'),
        t('onboarding.v2.hints.fact5'),
    ];
}
