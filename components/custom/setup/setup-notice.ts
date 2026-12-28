// Nothing opens in setup: a tap on something locked says when it will.
import i18next from 'i18next';
import { useContext } from 'react';

import { PageTapsOffContext } from '@/components/custom/nav/page-active';
import { useSetupOn } from '@/lib/setup/setup-store';
import { toastManager } from '@/lib/toast-manager';

export function setupNotice(kind: 'article' | 'story' | 'tab' | 'publication'): void {
    // One id: a second tap takes the first line's place instead of waiting behind it.
    toastManager.showInfo(i18next.t(`onboarding.v2.locked.${kind}`), undefined, 'setup-notice');
}

const article = () => setupNotice('article');
const publication = () => setupNotice('publication');

interface CardTaps<Href> {
    readonly onPress?: () => void;
    readonly zoomHref?: Href;
    readonly onLongPress?: () => void;
    readonly onOverflow?: () => void;
    readonly onPublicationPress?: () => void;
}

/** What an article card's touches do: its own, or in setup the line. A touch the card does not take stays that way. */
export function useCardTaps<Href>(own: CardTaps<Href>): CardTaps<Href> & { readonly locked: boolean } {
    const locked = useSetupOn();
    if (!locked) return { ...own, locked };
    return {
        locked,
        onPress: own.onPress || own.zoomHref ? article : undefined,
        onLongPress: own.onLongPress && article,
        onOverflow: own.onOverflow && article,
        onPublicationPress: own.onPublicationPress && publication,
    };
}

/** An article list's `pointerEvents`: `content` for all of it, `around` for its header and footer, which do nothing
 *  in setup while the cards answer. On the content, never on the list or a view round it: that stops the scroll. */
export function useListTaps(rows: number): { readonly content: 'none' | 'auto'; readonly around: 'none' | 'auto' } {
    const off = useContext(PageTapsOffContext);
    const setup = useSetupOn();
    return { content: off || (setup && rows === 0) ? 'none' : 'auto', around: setup ? 'none' : 'auto' };
}
