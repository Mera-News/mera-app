// CardActionBar — the Instagram-style action row under a story card. Borderless
// icons, no pills, no backgrounds: Mera · feedback · bookmark ·
// (optional) track · (optional) share, distributed EVENLY across the row.
//
// THE one action row. Consumers:
//   - ArticleSuggestionCard — the For You feed (FeedScreen) and the fact feed
//     (FactFeedScreen).
//   - ArticleFeedbackPrompt — the article + suggestion DETAIL screens.
//
// A tap on a filled bookmark no longer unsaves: with `archiveItem` it opens
// UnsaveBubble (Archive or Read later, and Remove). The bubble mounts only while
// open, so a row in a list carries no Modal, and its state dies with the row
// (the Feed is a FlatList: a row is unmounted, never reused for another article).
//
// ArticleFeedbackPrompt used to hand-roll its own row of 48pt round,
// primary-orange-outlined buttons. It was converted to this component
// for card parity. A given answer turns the feedback icon the
// app's orange (FinalMotion "Touch"), and it pops once to 118%.
//
// A recorded verdict colours the icon at once, on every surface (owner: one
// behaviour). The tap only opens the sheet; the sheet records the verdict on the
// first answer. D15 is a LEARNING rule, not a display
// one: a bare verdict is stored and shown, but stamped processed at write so
// it never reaches the digest (article-feedback-service).
//
// The Mera glyph is DELIBERATELY here as well as on the rationale block
// ("Mera's voice" — see ArticleSuggestionCard). It was briefly removed from this
// row, which left suggestion cards inconsistent with the other card types.
// View consistency across card
// types won: both entry points call the SAME handler, and this one is the
// canonical affordance carrying `card-action-mera` — the rationale glyph is
// `rationale-mera`.
//
// Icons are larger than the original (ICON_SIZE) and the old "left cluster +
// flex spacer + right cluster" layout is `space-evenly`, so nothing is jammed
// against the card's right edge — where the Feed's scroll-to-top FAB overlaps
// it. `space-evenly` recomputes itself for 4 or 5 buttons, so restoring Mera
// needed no spacing constant to change.

import { Pressable } from '@/components/ui/pressable';
import { HStack } from '@/components/ui/hstack';
import MeraLogo from '@/components/custom/MeraLogo';
import type { Verdict } from '@/lib/stores/feed-order-store';
import { MessageSquareWarning, Bookmark, Crosshair, Share, Share2, SearchCheck, Ellipsis } from 'lucide-react-native';
import { Platform, ToastAndroid, View, type ViewInstance } from 'react-native';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import Animated, { useAnimatedStyle, useSharedValue, withSequence, withSpring } from 'react-native-reanimated';
import { hapticLight } from '@/lib/haptics';
import { SPRING } from '@/lib/motion';
import { COLORS, tint, useColors, type ThemeColors } from '@/lib/theme/tokens';
import { useTranslation } from 'react-i18next';
import UnsaveBubble, { type BubbleAnchor } from './UnsaveBubble';
import type { ArchiveMenuItem } from './use-archive-menu-item';

/** A 44pt target around a 27pt glyph, given back by negative margins so the
 *  row keeps its spacing (never hitSlop: QA measures that as the glyph). */
const FRAME = { width: 44, height: 44, margin: -8, alignItems: 'center', justifyContent: 'center' } as const;

/** The one small bounce: pops to 118% and settles when `on` turns true while
 *  mounted (never on mount). Reduce Motion: the fill only. */
const Pop: React.FC<{ on: boolean; children: React.ReactNode }> = ({ on, children }) => {
  const scale = useSharedValue(1);
  const was = useRef(on);
  useEffect(() => {
    if (on && !was.current) {
      scale.value = withSequence(withSpring(1.18, SPRING.like), withSpring(1, SPRING.like));
    }
    was.current = on;
  }, [on, scale]);
  const style = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  return <Animated.View style={style}>{children}</Animated.View>;
};
const ICON_SIZE = 27;
const STROKE = 1.8;

/** A floating row's circles (the article page's top row): over a hero, the dark base at 70% with light
 *  icons in both themes, so they read over any photo; with no hero, the surface with ink icons. */
export type ActionPlate = 'dark' | 'surface';
export const PLATE_SIZE = 44;
const PLATE_ICON_SIZE = 22;
const PLATE_GAP = 8;

export function plateColors(plate: ActionPlate, colors: ThemeColors): { fill: string; icon: string } {
  return plate === 'dark'
    ? { fill: tint(COLORS.dark.base, 0.7), icon: COLORS.dark.ink }
    : { fill: colors.surface, icon: colors.ink };
}

interface CardActionBarProps {
  verdict: Verdict | null;
  saved: boolean;
  /** Opens the feedback sheet. Never records anything itself. */
  onFeedback: () => void;
  /** Ask Mera. The SAME handler the rationale block's glyph calls. */
  onAskMera: () => void;
  /** Optional — omitted ⇒ no bookmark at all, same contract as `onShare`.
   *  `ArticleFeedbackPrompt`'s `save` prop is optional and a bookmark that
   *  toggles nothing is worse than no bookmark. */
  onToggleSave?: () => void;
  /** Given, a tap on the FILLED bookmark opens the bubble: this item, then
   *  Remove, which runs `onToggleSave`. Absent: the tap unsaves directly. */
  archiveItem?: ArchiveMenuItem;
  /** Optional "track story" toggle — a crosshair right of the bookmark. Hidden
   *  entirely when undefined, which is the FEED's case: a feed card has no
   *  track affordance by design (see TrackedStoriesScreen's empty state), the
   *  detail screens and the standalone card do. Added when those two adopted
   *  this row; without it the conversion would have had to DELETE an existing
   *  affordance, which is not a styling change. */
  onTrack?: () => void;
  tracked?: boolean;
  /** Optional share action — renders a Share2 icon right of the bookmark. Hidden
   *  entirely when undefined (e.g. a story with no article URL). */
  onShare?: () => void;
  /** Optional fact-check toggle — a tick right of the track crosshair. Shows and
   *  hides the fact-check SECTION on the article detail screens.
   *
   *  Hidden entirely when undefined, and that is the FEED card's case, by
   *  design: the section this toggles only exists on the detail screens, so a
   *  tick on a feed card would start a search with nowhere to show the answer.
   *  Same optional-prop contract as `onTrack`, for the same reason. */
  onFactCheck?: () => void;
  /** none = never asked · pending = asked, no answer yet · done = resolved.
   *
   *  A tick that looks identical before and after a check is a bad affordance,
   *  so the states are carried by three signals at once, never colour alone
   *  (the same rule the Crosshair follows): a SINGLE tick for asked-or-unasked
   *  vs a DOUBLE tick for answered, colour, and a changed accessibility label.
   *  The single/double idiom is borrowed from messaging apps, where it already
   *  means exactly "sent" vs "delivered". */
  factCheckState?: 'none' | 'pending' | 'done';
  /** Horizontal padding of the row. Defaults to 16 (the card-root look). Hosts
   *  that already inset the row (e.g. ArticleCardBase's `p-4`) pass 0 to avoid
   *  doubling the horizontal padding. */
  horizontalPadding?: number;
  /** D3: opens the shared ••• menu. When set, the row is the four inline
   *  actions (feedback, save, share) plus •••, and Ask Mera, Follow and
   *  Check for fact checks live in the menu instead of inline. Absent: the row
   *  renders exactly as before, for any host not yet on the menu. */
  onOverflow?: () => void;
  /** Draws each action as a 44pt circle on this plate, in a left-packed row with no padding. */
  plate?: ActionPlate;
}

const CardActionBar: React.FC<CardActionBarProps> = ({
  verdict,
  saved,
  onFeedback,
  onAskMera,
  onToggleSave,
  archiveItem,
  onTrack,
  tracked = false,
  onShare,
  onFactCheck,
  factCheckState = 'none',
  horizontalPadding = 16,
  onOverflow,
  plate,
}) => {
  const { t } = useTranslation();
  const colors = useColors();
  const plated = plate ? plateColors(plate, colors) : null;
  /** Resting icon ink. */
  const WHITE = plated?.icon ?? colors.ink3;
  /** Save, Follow: the picked state is full ink (a filled glyph where it has one). */
  const SAVE_ACCENT = plated?.icon ?? colors.accentText;
  /** Feedback given: crimson, as a mark on the glyph, never text. */
  const GIVEN = colors.accentMark;
  /** Disabled ink for a control that has already done its job. */
  const MUTED = colors.ink3;
  const iconSize = plated ? PLATE_ICON_SIZE : ICON_SIZE;
  const FRAME_STYLE = plated
    ? ({ width: PLATE_SIZE, height: PLATE_SIZE, borderRadius: PLATE_SIZE / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: plated.fill } as const)
    : FRAME;
  const answered = verdict === 'dislike';
  const feedbackLabel = t(answered ? 'feedbackTree.menu.iconGiven' : 'feedbackTree.menu.iconLabel');

  const bookmarkRef = useRef<ViewInstance>(null);
  const [anchor, setAnchor] = useState<BubbleAnchor | null>(null);
  const closeBubble = useCallback(() => setAnchor(null), []);
  const bubbleItem = saved ? archiveItem : undefined;
  const tapBookmark = () => {
    if (!bubbleItem) {
      onToggleSave?.();
      return;
    }
    hapticLight();
    bookmarkRef.current?.measureInWindow((x, y, width, height) => setAnchor({ x, y, width, height }));
  };

  return (
    <>
    <HStack
      className="items-center"
      style={
        plated
          ? { gap: PLATE_GAP }
          : {
              paddingHorizontal: horizontalPadding,
              paddingVertical: 12,
              justifyContent: 'space-evenly',
            }
      }
    >
      {onOverflow ? null : (
        <Pressable
          testID="card-action-mera"
          onPress={onAskMera}
          style={FRAME_STYLE}
          accessibilityRole="button"
          accessibilityLabel={t('swipeFeed.askMera')}
        >
          <MeraLogo size={iconSize} animated={false} />
        </Pressable>
      )}

      <Pressable
        testID="card-action-dislike"
        onPress={onFeedback}
        // Android has no hover: a long press names the icon, like the system's tooltip.
        onLongPress={Platform.OS === 'android' ? () => ToastAndroid.show(feedbackLabel, ToastAndroid.SHORT) : undefined}
        style={FRAME_STYLE}
        accessibilityRole="button"
        accessibilityState={{ selected: answered }}
        accessibilityLabel={feedbackLabel}
      >
        <Pop on={answered}>
          <MessageSquareWarning size={iconSize} strokeWidth={STROKE} color={answered ? GIVEN : WHITE} />
        </Pop>
      </Pressable>

      {onToggleSave ? (
        <Pressable
          testID="card-action-save"
          onPress={tapBookmark}
          style={FRAME_STYLE}
          accessibilityRole="button"
          accessibilityState={{ selected: saved, expanded: bubbleItem ? anchor !== null : undefined }}
          accessibilityLabel={t(
            bubbleItem
              ? 'savedSuggestions.savedToastTitle'
              : saved
                ? 'savedSuggestions.removeAction'
                : 'savedSuggestions.saveAction',
          )}
          accessibilityHint={bubbleItem ? `${bubbleItem.shortLabel}, ${t('savedSuggestions.removeShort')}` : undefined}
        >
          <View ref={bookmarkRef} collapsable={false}>
            <Bookmark
              size={iconSize}
              strokeWidth={STROKE}
              color={saved ? SAVE_ACCENT : WHITE}
              fill={saved ? SAVE_ACCENT : 'none'}
            />
          </View>
        </Pressable>
      ) : null}

      {onTrack && !onOverflow ? (
        <Pressable
          testID="card-action-track"
          onPress={onTrack}
          style={FRAME_STYLE}
          accessibilityRole="button"
          accessibilityState={{ selected: tracked }}
          accessibilityLabel={t(tracked ? 'trackedStories.untrackAction' : 'trackedStories.trackAction')}
        >
          {/* Crosshair has no enclosed area worth filling, so tracked state is
              carried by COLOUR plus `accessibilityState` plus a changed label —
              never by colour alone. */}
          <Crosshair
            size={iconSize}
            strokeWidth={STROKE}
            color={tracked ? SAVE_ACCENT : WHITE}
            fill="none"
          />
        </Pressable>
      ) : null}

      {onFactCheck && !onOverflow ? (
        <Pressable
          testID="card-action-fact-check"
          // DISABLED ONCE A CHECK EXISTS. A check is cached against the article
          // and shared, so asking again cannot produce a different answer — the
          // second tap would be a no-op that looks like an action. Disabling
          // says "this is already done" instead of quietly doing nothing.
          //
          // `pending` stays TAPPABLE: the panel is already showing progress, and
          // a re-tap there is idempotent (the server returns the same row), so
          // it costs nothing and lets a reader who missed the toast confirm
          // their request landed.
          onPress={factCheckState === 'done' ? undefined : onFactCheck}
          disabled={factCheckState === 'done'}
          style={FRAME_STYLE}
          accessibilityRole="button"
          accessibilityState={{
            selected: factCheckState !== 'none',
            disabled: factCheckState === 'done',
          }}
          accessibilityLabel={t(
            factCheckState === 'done'
              ? 'factCheck.actionA11yDone'
              : factCheckState === 'pending'
                ? 'factCheck.actionA11yPending'
                : 'factCheck.actionA11y',
          )}
        >
          {/* ONE SHAPE IN EVERY STATE, colour carries the rest. This used to be
              a single tick that became a double tick once answered; the double
              tick read as "sent/delivered" rather than as "there is a finding
              here", and it changed the affordance's silhouette for something
              that is not a different action. Muted grey is the disabled state,
              and it is the same glyph as the fact-check block it opens. */}
          <SearchCheck
            size={iconSize}
            strokeWidth={STROKE}
            color={
              factCheckState === 'done'
                ? MUTED
                : factCheckState === 'pending'
                  ? SAVE_ACCENT
                  : WHITE
            }
            fill="none"
          />
        </Pressable>
      ) : null}

      {onShare ? (
        <Pressable
          testID="card-action-share"
          onPress={onShare}
          style={FRAME_STYLE}
          accessibilityRole="button"
          accessibilityLabel={t('articleDetail.share')}
        >
          {/* M13: one share glyph per platform, the one the system share
              sheet itself uses: the box-and-arrow on iOS, three nodes on
              Android. */}
          {Platform.OS === 'ios' ? (
            <Share size={iconSize} strokeWidth={STROKE} color={WHITE} fill="none" />
          ) : (
            <Share2 size={iconSize} strokeWidth={STROKE} color={WHITE} fill="none" />
          )}
        </Pressable>
      ) : null}

      {onOverflow ? (
        <Pressable
          testID="card-action-more"
          onPress={onOverflow}
          style={FRAME_STYLE}
          accessibilityRole="button"
          accessibilityLabel={t('articleMenu.openA11y')}
        >
          <Ellipsis size={iconSize} strokeWidth={STROKE} color={WHITE} />
        </Pressable>
      ) : null}
    </HStack>
    {bubbleItem && anchor ? (
      <UnsaveBubble anchor={anchor} item={bubbleItem} onRemove={onToggleSave} onClose={closeBubble} />
    ) : null}
    </>
  );
};

export default CardActionBar;
