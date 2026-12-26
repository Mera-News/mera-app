import { requireNativeViewManager, requireOptionalNativeModule } from 'expo-modules-core';
import React from 'react';
import { Platform, StyleSheet, type ViewProps } from 'react-native';

// Null on Android and on a binary without the module.
const NativeView: React.ComponentType<ViewProps> | null =
  Platform.OS === 'ios' && requireOptionalNativeModule('MeraScrollEdge') ? requireNativeViewManager('MeraScrollEdge') : null;

/**
 * Goes inside a header's own scroller. While a page has no list yet, iOS takes that scroller for the
 * screen's content and blurs its top edge, and the blur stays. A native child, not a call by tag:
 * an effect can run before iOS has the view, and then the call finds nothing.
 */
export function NoTopEdgeBlur() {
  return NativeView ? <NativeView pointerEvents="none" style={styles.none} testID="no-top-edge-blur" /> : null;
}

const styles = StyleSheet.create({ none: { position: 'absolute', width: 0, height: 0 } });
