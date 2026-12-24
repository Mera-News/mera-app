// The end of the loop (canvas c-0): the Mera logo and a typing bubble. No copy, no translation.
import React from 'react';
import { View, type ViewStyle } from 'react-native';
import type { SharedValue } from 'react-native-reanimated';

import MeraLogo from '@/components/custom/MeraLogo';
import type { ThemeColors } from '@/lib/theme/tokens';

import { Fx } from './Fx';

const fill: ViewStyle = { position: 'absolute', left: 0, top: 0, right: 0, bottom: 0 };

export function LockedChat({ clock, c }: { clock: SharedValue<number>; c: ThemeColors }) {
  return (
    <Fx clock={clock} track="chat" style={fill}>
      <View style={{ position: 'absolute', left: 155, top: 80, width: 80, height: 80, borderRadius: 40, backgroundColor: c.surface, borderWidth: 1.5, borderColor: c.ink, alignItems: 'center', justifyContent: 'center' }}>
        <MeraLogo size={46} />
      </View>
      <View style={{ position: 'absolute', left: 30, top: 190, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <View style={{ width: 30, height: 30, borderRadius: 15, backgroundColor: c.surface, borderWidth: 1, borderColor: c.line }} />
        <View style={{ borderTopLeftRadius: 18, borderTopRightRadius: 18, borderBottomRightRadius: 18, borderBottomLeftRadius: 4, backgroundColor: c.surface, borderWidth: 1, borderColor: c.line, paddingHorizontal: 16, paddingVertical: 12, flexDirection: 'row', gap: 6 }}>
          {[0, 180, 360].map((delay) => (
            <Fx key={delay} clock={clock} track="cdots" delayMs={delay} style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: c.ink2 }} />
          ))}
        </View>
      </View>
    </Fx>
  );
}
