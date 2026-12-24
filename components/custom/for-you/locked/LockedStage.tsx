// The picture above the narration: the canvas's 390 x 360 stage, drawn from plain Views and SVG and
// moved only by the shared clock (Fx). It carries no words of its own, only the three priority labels
// the Feed already has. The stage is fixed-size; a narrower phone scales it down.
import React from 'react';
import { useTranslation } from 'react-i18next';
import { View, type ViewStyle } from 'react-native';
import type { SharedValue } from 'react-native-reanimated';
import Svg, { Circle, Ellipse, Path, Rect } from 'react-native-svg';

import { Text } from '@/components/ui/text';
import { useColors, type ThemeColors } from '@/lib/theme/tokens';

import { Bar, Fx } from './Fx';
import { LockedChat } from './LockedChat';

export const STAGE_W = 390;
export const STAGE_H = 360;
const STAGE_SCALE = 0.7;

const abs = (left: number, top: number, width?: number, height?: number): ViewStyle => ({
  position: 'absolute',
  left,
  top,
  ...(width !== undefined ? { width } : null),
  ...(height !== undefined ? { height } : null),
});

interface Clock {
  readonly clock: SharedValue<number>;
}

const NOISE: readonly [number, number][] = [
  [18, 120], [300, 130], [70, 190], [320, 210], [22, 270], [250, 300], [130, 320], [200, 110],
  [110, 150], [290, 170], [40, 230], [170, 260], [320, 320], [10, 330], [230, 230], [90, 290],
];
const DOTS: readonly [number, number][] = [[26, 30], [80, 22], [92, 66], [38, 84], [62, 48], [18, 58]];

interface CardSpec {
  readonly id: 'card0' | 'card1' | 'card2' | 'card3';
  readonly top: number;
  readonly level: 'high' | 'medium' | 'low';
  readonly title: number;
  readonly why: number;
}
const CARDS: readonly CardSpec[] = [
  { id: 'card0', top: 106, level: 'high', title: 86, why: 70 },
  { id: 'card1', top: 168, level: 'high', title: 78, why: 64 },
  { id: 'card2', top: 230, level: 'medium', title: 70, why: 58 },
  { id: 'card3', top: 292, level: 'low', title: 62, why: 52 },
];

function Cards({ clock, c }: Clock & { c: ThemeColors }) {
  const { t } = useTranslation();
  return (
    <>
      {CARDS.map((card) => {
        const high = card.level === 'high';
        return (
          <Fx
            key={card.id}
            clock={clock}
            track={card.id}
            style={{
              ...abs(30, card.top, 330, 54),
              borderRadius: 10,
              backgroundColor: c.surface,
              borderWidth: 1,
              borderColor: c.line,
              flexDirection: 'row',
              alignItems: 'center',
              gap: 10,
              paddingHorizontal: 12,
              paddingVertical: 8,
            }}
          >
            <Fx clock={clock} track="pri" style={{ width: 44, flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: high ? c.accentMark : c.ink3 }} />
              <Text style={{ fontSize: 11, lineHeight: 16, fontWeight: '600', color: high ? c.ink : c.ink2 }}>
                {t(`relevance.${card.level}`)}
              </Text>
            </Fx>
            <View style={{ flex: 1, gap: 6 }}>
              <Bar w={card.title} color={c.ink2} h={6} />
              <Fx
                clock={clock}
                track="why"
                style={{ height: 14, borderRadius: 5, backgroundColor: c.surfaceRaised, paddingHorizontal: 6, justifyContent: 'center', transformOrigin: 'left center' }}
              >
                <Bar w={card.why} color={c.line} h={6} />
              </Fx>
            </View>
          </Fx>
        );
      })}
    </>
  );
}

function ForYouScene({ clock, c }: Clock & { c: ThemeColors }) {
  return (
    <>
      {/* the fact the reader types */}
      <Fx clock={clock} track="fact" style={{ ...abs(105, 30, 180, 44), zIndex: 2, borderRadius: 12, backgroundColor: c.surface, borderWidth: 1, borderColor: c.ink2, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12 }}>
        <Svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke={c.ink} strokeWidth={2}>
          <Circle cx={12} cy={8} r={4} />
          <Path d="M4 21a8 8 0 0 1 16 0" />
        </Svg>
        <View style={{ flex: 1, gap: 6 }}>
          <Fx clock={clock} track="type0" width style={{ height: 6, borderRadius: 3, backgroundColor: c.ink2 }} />
          <Fx clock={clock} track="type1" width style={{ height: 5, borderRadius: 3, backgroundColor: c.line }} />
        </View>
      </Fx>

      {/* kept on the phone */}
      <Fx clock={clock} track="phone" style={{ ...abs(168, 22, 54, 88), borderRadius: 12, borderWidth: 2, borderColor: c.ink2, alignItems: 'center', justifyContent: 'center' }}>
        <View style={{ position: 'absolute', top: 5, width: 16, height: 3, borderRadius: 2, backgroundColor: c.line }} />
        <Svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke={c.ink} strokeWidth={2}>
          <Rect x={5} y={11} width={14} height={10} rx={2} />
          <Path d="M8 11V7a4 4 0 0 1 8 0v4" />
        </Svg>
      </Fx>

      {/* the fetch */}
      <Fx clock={clock} track="globe" style={abs(0, 0, STAGE_W, STAGE_H)}>
        <View style={abs(135, 222, 120, 120)}>
          <Svg width={120} height={120} viewBox="0 0 140 140" fill="none" stroke={c.ink2} strokeWidth={1.6}>
            <Circle cx={70} cy={70} r={66} />
            <Ellipse cx={70} cy={70} rx={28} ry={66} />
            <Path d="M4 70 H136 M14 36 H126 M14 104 H126 M70 4 V136" />
          </Svg>
          {DOTS.map(([left, top], i) => (
            <Fx key={left} clock={clock} track="dot" delayMs={i * 300} style={{ ...abs(left, top, 7, 7), borderRadius: 4, backgroundColor: c.accentMark }} />
          ))}
        </View>
      </Fx>

      {/* the news rains in */}
      {NOISE.map(([left, top], i) => (
        <Fx key={`${left}-${top}`} clock={clock} track="noise" delayMs={i * 40} style={{ ...abs(left, top, 54, 22), borderRadius: 6, backgroundColor: c.surface, borderWidth: 1, borderColor: c.line, justifyContent: 'center', paddingHorizontal: 6 }}>
          <Bar w={100} color={c.line} />
        </Fx>
      ))}

      {/* filtered, sorted, explained */}
      <Cards clock={clock} c={c} />
    </>
  );
}

/** The whole stage, scaled down on a phone narrower than the canvas and held to 70% so the plan rows fit. */
export function LockedStage({ clock, width }: Clock & { width: number }) {
  const c = useColors();
  const k = Math.min(1, width / STAGE_W) * STAGE_SCALE;
  return (
    <View
      testID="feed-locked-stage"
      accessible={false}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ height: STAGE_H * k, width }}
    >
      <View
        style={{
          position: 'absolute',
          left: (width - STAGE_W) / 2,
          top: -(STAGE_H - STAGE_H * k) / 2,
          width: STAGE_W,
          height: STAGE_H,
          transform: [{ scale: k }],
        }}
      >
        <ForYouScene clock={clock} c={c} />
        <LockedChat clock={clock} c={c} />
      </View>
    </View>
  );
}
