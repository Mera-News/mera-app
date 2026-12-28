import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useTranslation } from 'react-i18next';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import MultiStepProgressBar from '@/components/custom/MultiStepProgressBar';
import StateGlyph from '@/components/custom/state-glyph/StateGlyph';
import { Text } from '@/components/ui/text';
import { useColors } from '@/lib/theme/tokens';

import { FETCHING_SUBLINE_KEY, STAGE_GLYPH, stageDef } from './processing-stages';
import {
    PROCESSING_HEADLINE_CYCLE_MS,
    PROCESSING_METRICS as M,
    PROCESSING_SCENE_SIZE,
    PROCESSING_TOTAL_STAGES,
    type ProcessingSnapshot,
} from './types';

/** Half of the headline crossfade. */
const FADE_MS = 220;

interface ProcessingAreaProps {
    readonly snapshot: ProcessingSnapshot;
    /** True when on-device scoring is driving the analysing stage, which says it reads on this phone. */
    readonly onDevice?: boolean;
}

/**
 * The processing area: scene, stage label, rotating headline, six-stage bar,
 * progress line. ONE bar, never two: see the note where the chunk strip used
 * to sit.
 *
 * Presentational. Every value arrives in `snapshot`, produced by
 * `use-processing-snapshot.ts` and by nothing else, so this component holds no
 * store subscription and no decision.
 *
 * ## The headline crossfade uses ONE shared opacity
 *
 * Not a keyed `Animated.View` with `entering`/`exiting`:
 * Reanimated keeps the exiting copy on screen, outside the layout flow, while the new one
 * mounts, which drew two captions on top of each other inside a fixed-height
 * row. Fade out, swap the text at the trough, fade back in. Exactly one
 * headline is mounted at any instant.
 *
 * ## The bar gets no stage NAMES
 *
 * `MultiStepProgressBar` can render a label under each segment, and at this
 * card's width six of them are about 70pt each. "Grouping duplicate stories" is
 * not a 70pt string in English and is worse in German, so the active stage's
 * label is its own full-width line above the bar instead and the bar stays a
 * bar. The step position is still announced, through `stageA11y`.
 */
const ProcessingArea: React.FC<ProcessingAreaProps> = ({ snapshot, onDevice = false }) => {
    const { t } = useTranslation();
    const colors = useColors();
    const tAny = t as unknown as (key: string, opts?: object) => string | string[];

    const stage = snapshot.stage;
    const def = stage ? stageDef(stage) : null;
    const headlinesKey = def?.headlinesKey ?? null;

    const raw = headlinesKey
        ? tAny(headlinesKey, { returnObjects: true })
        : undefined;
    // Analysing and summarising have no pool: the headline is the one honest count (cloud) or the on-device
    // line, so the progress line below never repeats it. Summarising shows a no-number writing line, never "Reading"; its count stays in the progress line.
    const liveHeadline =
        stage === 'analysing'
            ? onDevice
                ? t('feed.processing.onDeviceReading')
                : snapshot.analysedTotal > 0
                    ? t('feed.processing.readingProgress', { done: snapshot.analysedDone, total: snapshot.analysedTotal })
                    : ''
            : stage === 'summarising'
              ? t('feed.processing.writingReasons')
              : '';
    const headlines = headlinesKey ? (Array.isArray(raw) ? raw : raw ? [raw] : []) : [liveHeadline];

    const [index, setIndex] = useState(0);
    const opacity = useSharedValue(1);
    const playing = snapshot.animationsActive && !snapshot.isStatic;

    // Reset on a stage change so a new pool never starts mid-rotation on an
    // index that belongs to the pool before it.
    useEffect(() => {
        setIndex(0);
    }, [headlinesKey]);

    useEffect(() => {
        if (!playing || headlines.length < 2) return;
        let swap: ReturnType<typeof setTimeout> | undefined;
        const timer = setInterval(() => {
            opacity.value = withTiming(0, { duration: FADE_MS });
            swap = setTimeout(() => {
                setIndex((i) => (i + 1) % headlines.length);
                opacity.value = withTiming(1, { duration: FADE_MS });
            }, FADE_MS);
        }, PROCESSING_HEADLINE_CYCLE_MS);
        return () => {
            clearInterval(timer);
            if (swap) clearTimeout(swap);
            // Stopped mid-fade: without this the headline stays invisible.
            opacity.value = 1;
        };
    }, [playing, headlines.length, opacity]);

    const headlineStyle = useAnimatedStyle(() => ({ opacity: opacity.value }));

    if (!stage || !def) return null;

    // One honest line, chosen by what the CURRENT stage actually knows.
    //
    // Article counts and batch counts are never mixed:
    // `derivePipelineBatchProgress` is a set UNION over articles and
    // `derivePipelineChunkStates` counts batches, so "40 of 220 articles" and
    // "1 of 8 batches" are both true at the same instant and neither is the
    // other's percentage. Whichever the stage is really measuring wins, and
    // when it measures nothing the line is EMPTY rather than a fabricated
    // number. Written inline rather than as a helper taking `t`: i18next's
    // TFunction does not survive being passed through a narrower signature
    // without losing the key checking this file exists to keep.
    let progressLine = '';
    if (stage === 'downloading' && snapshot.hydrationTotal > 0) {
        progressLine = t('feed.processing.downloadProgress', {
            done: snapshot.hydrationCompleted,
            total: snapshot.hydrationTotal,
        });
    } else if (
        // Analysing on the cloud lane carries its count in the headline: one count on screen.
        (stage === 'summarising' || (stage === 'analysing' && onDevice)) &&
        snapshot.analysedTotal > 0
    ) {
        progressLine = t('feed.analysingProgress', {
            done: snapshot.analysedDone,
            total: snapshot.analysedTotal,
        });
    } else if (snapshot.chunksTotal > 0 && !(stage === 'analysing' && snapshot.analysedTotal > 0)) {
        progressLine = t('feed.processing.chunks.ready', {
            ready: snapshot.chunksReady,
            total: snapshot.chunksTotal,
        });
    } else if (stage === 'fetching') {
        progressLine = t(FETCHING_SUBLINE_KEY);
    }

    return (
        <View testID="processing-area" style={{ width: '100%', alignItems: 'center' }}>
            <View style={{ width: PROCESSING_SCENE_SIZE, height: PROCESSING_SCENE_SIZE, alignItems: 'center', justifyContent: 'center' }}>
                <StateGlyph testID={`processing-glyph-${stage}`} kind={STAGE_GLYPH[stage]} size={56} color={colors.ink2} moving />
            </View>

            <Text
                testID="processing-stage-label"
                size="md"
                numberOfLines={1}
                className="text-ink text-center"
                style={{ fontSize: 16, lineHeight: M.labelLineHeight, marginTop: M.labelGap }}
            >
                {t(def.labelKey)}
            </Text>

            {/* Fixed two-line box. A one-line locale must not shrink the card
                and a three-line one must not grow it. */}
            <View
                style={{
                    height: M.headlineLineHeight * M.headlineLines,
                    marginTop: M.headlineGap,
                    justifyContent: 'center',
                }}
            >
                <Animated.View style={headlineStyle}>
                    <Text
                        testID="processing-headline"
                        size="sm"
                        numberOfLines={2}
                        className="text-ink-2 text-center"
                        style={{ fontSize: 13, lineHeight: M.headlineLineHeight }}
                    >
                        {headlines[index] ?? ''}
                    </Text>
                </Animated.View>
            </View>

            <View
                accessibilityRole="progressbar"
                accessibilityLabel={t('feed.processing.stageA11y', {
                    index: snapshot.stageIndex + 1,
                    total: PROCESSING_TOTAL_STAGES,
                    name: t(def.labelKey),
                })}
                style={{ width: '100%', marginTop: M.barGap }}
            >
                <MultiStepProgressBar
                    totalStages={PROCESSING_TOTAL_STAGES}
                    currentStage={snapshot.stageIndex}
                    stageValue={snapshot.stageValue}
                    progressFilledClassName="bg-primary-400"
                />
            </View>

            {/* The chunk strip used to sit here, under the six-stage bar. Two
                progress bars stacked on one card is not something a reader
                parses as two different things; it reads as one control drawn
                twice. The strip lost the argument rather than the bar because
                the bar is the only element that says how far through the whole
                run you are, while the strip's counts are already stated in
                words on the progress line directly below it ("Analysing 8 of 51
                articles"). The strip still exists and still renders in
                FeedStatusPanel, where it is the only progress element and where
                its one unique signal, a failed batch sitting behind ready ones,
                has room to be read. */}

            <Text
                testID="processing-progress-line"
                size="xs"
                numberOfLines={1}
                className="text-ink-3 text-center"
                style={{ fontSize: 12, lineHeight: M.progressLineHeight }}
            >
                {progressLine}
            </Text>
        </View>
    );
};

export default ProcessingArea;
