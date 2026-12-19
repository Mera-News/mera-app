// The Mera chat half of the loop (canvas c-0 to c-6): a typing bubble, four short exchanges (one
// turns a setting on, one explains an article, one follows a story, one adds a fact), a thinking
// bubble and the logo. Bars stand in for text, so the scene needs no copy and no translation.
import React from 'react';
import { View, type ViewStyle } from 'react-native';
import type { SharedValue } from 'react-native-reanimated';
import Svg, { Circle, Path } from 'react-native-svg';

import MeraLogo from '@/components/custom/MeraLogo';
import type { ThemeColors } from '@/lib/theme/tokens';

import { Bar, Fx } from './Fx';
import type { TrackId } from './locked-timeline';

const fill: ViewStyle = { position: 'absolute', left: 0, top: 0, right: 0, bottom: 0 };

function Dots({ clock, c, gap = 6 }: { clock: SharedValue<number>; c: ThemeColors; gap?: number }) {
  return (
    <View style={{ flexDirection: 'row', gap }}>
      {[0, 180, 360].map((delay) => (
        <Fx key={delay} clock={clock} track="cdots" delayMs={delay} style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: c.ink2 }} />
      ))}
    </View>
  );
}

function UserBubble({ c, width }: { c: ThemeColors; width: number }) {
  return (
    <View
      style={{
        position: 'absolute',
        right: 30,
        top: 70,
        width,
        borderTopLeftRadius: 18,
        borderTopRightRadius: 18,
        borderBottomLeftRadius: 18,
        borderBottomRightRadius: 4,
        backgroundColor: c.ink,
        paddingHorizontal: 14,
        paddingVertical: 12,
        gap: 6,
      }}
    >
      <Bar w={90} color={c.base} />
      <Bar w={60} color={c.line} />
    </View>
  );
}

function Reply({ c, children }: { c: ThemeColors; children: React.ReactNode }) {
  return (
    <View style={{ position: 'absolute', left: 30, top: 150, flexDirection: 'row', alignItems: 'flex-end', gap: 8 }}>
      <View style={{ width: 30, height: 30, borderRadius: 15, backgroundColor: c.surface, borderWidth: 1, borderColor: c.line, alignItems: 'center', justifyContent: 'center' }}>
        <MeraLogo size={20} />
      </View>
      <View
        style={{
          width: 250,
          borderTopLeftRadius: 18,
          borderTopRightRadius: 18,
          borderBottomRightRadius: 18,
          borderBottomLeftRadius: 4,
          backgroundColor: c.surface,
          borderWidth: 1,
          borderColor: c.line,
          paddingHorizontal: 14,
          paddingVertical: 12,
          gap: 8,
        }}
      >
        {children}
      </View>
    </View>
  );
}

function Chip({ c, children }: { c: ThemeColors; children: React.ReactNode }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 10, backgroundColor: c.surfaceRaised, paddingHorizontal: 10, paddingVertical: 8 }}>
      {children}
    </View>
  );
}

const icon = (c: ThemeColors) => ({ width: 16, height: 16, viewBox: '0 0 24 24', fill: 'none', stroke: c.ink, strokeWidth: 2 }) as const;

export function LockedChat({ clock, c }: { clock: SharedValue<number>; c: ThemeColors }) {
  return (
    <>
      <Fx clock={clock} track="chat0" style={fill}>
        <View style={{ position: 'absolute', left: 155, top: 80, width: 80, height: 80, borderRadius: 40, backgroundColor: c.surface, borderWidth: 1.5, borderColor: c.ink, alignItems: 'center', justifyContent: 'center' }}>
          <MeraLogo size={46} />
        </View>
        <View style={{ position: 'absolute', left: 30, top: 190, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <View style={{ width: 30, height: 30, borderRadius: 15, backgroundColor: c.surface, borderWidth: 1, borderColor: c.line }} />
          <View style={{ borderTopLeftRadius: 18, borderTopRightRadius: 18, borderBottomRightRadius: 18, borderBottomLeftRadius: 4, backgroundColor: c.surface, borderWidth: 1, borderColor: c.line, paddingHorizontal: 16, paddingVertical: 12 }}>
            <Dots clock={clock} c={c} />
          </View>
        </View>
      </Fx>

      {/* set the app up by talking */}
      <Fx clock={clock} track="chat1" style={fill}>
        <UserBubble c={c} width={200} />
        <Reply c={c}>
          <Bar w={80} color={c.ink2} />
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <Svg {...icon(c)} width={18} height={18}>
              <Circle cx={12} cy={12} r={3} />
              <Path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1" />
            </Svg>
            <View style={{ flex: 1 }}>
              <Bar w={70} color={c.ink2} />
            </View>
            <View style={{ width: 40, height: 22, borderRadius: 11, backgroundColor: c.line }}>
              <Fx clock={clock} track="knobOn" style={{ position: 'absolute', left: 0, top: 0, width: 40, height: 22, borderRadius: 11, backgroundColor: c.positive }} />
              <Fx clock={clock} track="knob" style={{ position: 'absolute', left: 2, top: 2, width: 18, height: 18, borderRadius: 9, backgroundColor: c.ink }} />
            </View>
          </View>
        </Reply>
      </Fx>

      {/* explain what you read */}
      <Fx clock={clock} track="chat2" style={fill}>
        <UserBubble c={c} width={170} />
        <Reply c={c}>
          <Chip c={c}>
            <View style={{ width: 34, height: 34, borderRadius: 6, backgroundColor: c.line }} />
            <View style={{ flex: 1, gap: 5 }}>
              <Bar w={90} color={c.ink2} />
              <Bar w={60} color={c.line} />
            </View>
          </Chip>
          <Bar w={95} color={c.ink2} />
          <Bar w={85} color={c.ink2} />
          <Bar w={55} color={c.ink2} />
        </Reply>
      </Fx>

      {/* follow a story */}
      <Fx clock={clock} track="chat3" style={fill}>
        <UserBubble c={c} width={190} />
        <Reply c={c}>
          <Bar w={75} color={c.ink2} />
          <Chip c={c}>
            <Svg {...icon(c)}>
              <Path d="M4 6h16M4 12h10M4 18h7" />
            </Svg>
            <View style={{ flex: 1 }}>
              <Bar w={80} color={c.ink2} />
            </View>
            <Svg width={14} height={14} viewBox="0 0 24 24" fill="none">
              <Path d="M5 12l5 5 9-10" stroke={c.positive} strokeWidth={2.6} />
            </Svg>
          </Chip>
        </Reply>
      </Fx>

      {/* manage the profile */}
      <Fx clock={clock} track="chat4" style={fill}>
        <UserBubble c={c} width={210} />
        <Reply c={c}>
          <Bar w={85} color={c.ink2} />
          <Chip c={c}>
            <Svg {...icon(c)}>
              <Circle cx={12} cy={8} r={4} />
              <Path d="M4 21a8 8 0 0 1 16 0" />
            </Svg>
            <View style={{ flex: 1 }}>
              <Bar w={70} color={c.ink2} />
            </View>
            <Svg width={14} height={14} viewBox="0 0 24 24" fill="none">
              <Path d="M12 5v14M5 12h14" stroke={c.ink} strokeWidth={2.6} />
            </Svg>
          </Chip>
        </Reply>
      </Fx>

      <Fx clock={clock} track="chat5" style={{ ...fill, alignItems: 'center', justifyContent: 'center' }}>
        <View style={{ width: 200, height: 120, borderTopLeftRadius: 30, borderTopRightRadius: 30, borderBottomRightRadius: 30, borderBottomLeftRadius: 8, backgroundColor: c.surface, borderWidth: 1.5, borderColor: c.ink, alignItems: 'center', justifyContent: 'center' }}>
          <Dots clock={clock} c={c} gap={10} />
        </View>
      </Fx>

      <Fx clock={clock} track="chat6" style={{ position: 'absolute', left: 149.5, top: 134, width: 91, height: 91 }}>
        <MeraLogo size={91} />
      </Fx>
    </>
  );
}
