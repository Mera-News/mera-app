import { MaterialIcons } from '@expo/vector-icons';
import React from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { plateColors, type ActionPlate } from '@/components/custom/cards/CardActionBar';
import { DETAIL_BACK_SIZE, DETAIL_BACK_TOP_OFFSET } from '@/components/custom/news-detail/detail-top-bar-metrics';
import { inlineSign } from '@/lib/motion';
import { useColors } from '@/lib/theme/tokens';

interface DetailTopBarProps {
    onBack: () => void;
    /** 'home' on a deep-linked screen with no history behind it. */
    backIcon?: 'back' | 'home';
    /** The article's actions (feedback, save, share, •••), drawn at the row's end. Loaded state only. */
    actions?: React.ReactNode;
    /** 'dark' over a hero (default, legible over any photo in both themes); 'surface' with no hero. */
    plate?: ActionPlate;
}

/**
 * The detail screens' floating top row, in ONE place so every state of those
 * screens renders it: loaded, loading, offline, error. The loading branches
 * used to render only a spinner, so on a slow network (the by-id query aborts
 * at 30s) the reader had no visible way back.
 *
 * Back at the start, the article's actions at the end, each on its own 44pt
 * circle; a row direction, so right-to-left mirrors it. Positioned absolutely
 * at the safe-area top, above the status-bar scrim (zIndex 5) and the content.
 * There is deliberately NO bar behind it at any scroll position (owner:
 * "earlier in detail page i never saw this dark header. even when scrolled
 * up."): a solid bar that faded in on scroll covered the meta row, and was
 * removed.
 */
const DetailTopBar: React.FC<DetailTopBarProps> = ({ onBack, backIcon = 'back', actions, plate = 'dark' }) => {
    const { t } = useTranslation();
    const insets = useSafeAreaInsets();
    const { fill, icon } = plateColors(plate, useColors());
    return (
        <View
            pointerEvents="box-none"
            style={{
                position: 'absolute',
                left: 8,
                right: 8,
                top: insets.top + DETAIL_BACK_TOP_OFFSET,
                zIndex: 20,
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
            }}
        >
            <Pressable
                testID="detail-back"
                onPress={onBack}
                accessibilityRole="button"
                accessibilityLabel={t(backIcon === 'home' ? 'common.home' : 'common.back')}
                style={{
                    width: DETAIL_BACK_SIZE,
                    height: DETAIL_BACK_SIZE,
                    borderRadius: DETAIL_BACK_SIZE / 2,
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: fill,
                }}
            >
                {/* The arrow points to the start of the line, so it flips in right-to-left. */}
                <MaterialIcons
                    name={backIcon === 'home' ? 'home' : 'arrow-back'}
                    size={22}
                    color={icon}
                    style={backIcon === 'home' ? undefined : { transform: [{ scaleX: inlineSign() }] }}
                />
            </Pressable>
            {actions ? <View testID="detail-actions">{actions}</View> : null}
        </View>
    );
};

export default DetailTopBar;
