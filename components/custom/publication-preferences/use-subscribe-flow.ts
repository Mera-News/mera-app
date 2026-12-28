import logger from '@/lib/logger';
import { hapticLight } from '@/lib/haptics';
import { onReturnFromBackground, openSubscribePage } from '@/lib/subscriptions/subscribe-flow';
import { toastManager } from '@/lib/toast-manager';
import { displayPublicationName } from '@/lib/stores/publication-display-store';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useSubscriptions, type ChosenPublisher } from './use-subscriptions';

/**
 * The whole "send them to the publisher, ask when they come back" machine,
 * plus the direct Subscribed tag, in ONE copy: the publication page uses it.
 * Hand-rolled copies of open-page / detect-return / confirm / record are the
 * single biggest way this feature rots: the `background` versus `inactive`
 * distinction, the already-answered re-check, and the bad-URI fallback are
 * each one line and each silently wrong if a copy forgets them.
 *
 * It owns the `useSubscriptions()` subscription too, and re-exposes it, so a
 * caller never opens a second WatermelonDB observation for the same table.
 */
export function useSubscribeFlow() {
  const { t } = useTranslation();
  const subscriptions = useSubscriptions();
  const { addSubscription, declineSubscription, hasAnsweredForPublisher } = subscriptions;

  const [confirming, setConfirming] = useState<ChosenPublisher | null>(null);
  /** Who we sent to a subscribe page and are waiting to ask about on return. */
  const awaitingReturnRef = useRef<ChosenPublisher | null>(null);

  const askIfNotAnswered = useCallback(
    async (pending: ChosenPublisher) => {
      // Between opening the page and coming back, the user may have added
      // this publisher another way, or declined it. Asking again would be
      // asking a question already answered.
      if (await hasAnsweredForPublisher(pending.publisherId)) return;
      setConfirming(pending);
    },
    [hasAnsweredForPublisher],
  );

  // Fallback browser only: no close signal there, so a background -> active trip arms the prompt (see subscribe-flow.ts).
  useEffect(() => {
    const unsubscribe = onReturnFromBackground(() => {
      const pending = awaitingReturnRef.current;
      if (!pending) return;
      awaitingReturnRef.current = null;
      void askIfNotAnswered(pending);
    });
    return unsubscribe;
  }, [askIfNotAnswered]);

  /**
   * Start the flow for one publisher.
   *
   * Both fallbacks land on the same confirm dialog rather than a dead end:
   * a publisher with no subscribe page has nothing to come back FROM, and a
   * bad URI is a catalogue fault rather than the user's problem. In both
   * cases the question we actually want answered ("do you pay for this?") is
   * still worth asking directly.
   */
  const begin = useCallback(async (chosen: ChosenPublisher) => {
    void hapticLight();

    if (!chosen.subscriptionUri) {
      setConfirming(chosen);
      return;
    }

    const opened = await openSubscribePage(chosen.subscriptionUri, chosen.publisherName);
    if (!opened) {
      setConfirming(chosen);
      return;
    }
    if (opened.closed) {
      // The in-app browser says when it closed, so no AppState guess.
      void opened.closed
        .then(() => askIfNotAnswered(chosen))
        .catch((err) => logger.captureException(err, { tags: { flow: 'subscribe' } }));
      return;
    }
    awaitingReturnRef.current = chosen;
  }, [askIfNotAnswered]);

  /**
   * Record a subscription WITHOUT the browser trip.
   *
   * The "I subscribe to this" path: the reader is telling us something they
   * already know, so sending them to a pricing page first would be absurd.
   * Same durable write as answering Yes to the dialog.
   */
  const confirmDirectly = useCallback(
    async (chosen: ChosenPublisher) => {
      void hapticLight();
      const ok = await addSubscription(chosen);
      if (ok) {
        toastManager.showInfo(t('subscriptions.added', { publisher: displayPublicationName(chosen.publisherName) }));
      }
      return ok;
    },
    [addSubscription, t],
  );

  const onYes = useCallback(async () => {
    const chosen = confirming;
    setConfirming(null);
    if (!chosen) return;
    const ok = await addSubscription(chosen);
    if (ok) {
      toastManager.showInfo(t('subscriptions.added', { publisher: displayPublicationName(chosen.publisherName) }));
    }
  }, [confirming, addSubscription, t]);

  const onNo = useCallback(async () => {
    const chosen = confirming;
    setConfirming(null);
    if (chosen) await declineSubscription(chosen);
  }, [confirming, declineSubscription]);

  /**
   * A swipe-down or a hardware back. Closes and writes NOTHING.
   *
   * Deliberately not `onNo`. Declining is durable and permanent: it silences
   * the prompt for that publisher for good. Dismissing a dialog is not an
   * answer to the question it asked, and inferring one from it means a reader
   * who swiped a sheet away can never be asked again. The re-prompt this is
   * often feared to cause does not happen either: the prompt is only ever
   * raised on a return from a subscribe page, behind a
   * `hasAnsweredForPublisher` check.
   */
  const onDismiss = useCallback(() => {
    setConfirming(null);
  }, []);

  /**
   * Whether an ACTIVE subscription row already exists for this publisher.
   *
   * Drives hiding the affordance entirely rather than greying it: a reader
   * who has already told us they pay for this has no question left to answer
   * here, and the settings screen is where a subscription is managed.
   */
  const isSubscribed = useCallback(
    (publisherId: string) => subscriptions.items.some((row) => row.publisherId === publisherId),
    [subscriptions.items],
  );

  return {
    subscriptions,
    begin,
    confirmDirectly,
    confirming,
    onYes,
    onNo,
    onDismiss,
    isSubscribed,
  };
}
