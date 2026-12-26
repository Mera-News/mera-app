// The welcome film's one Skia canvas: the tile, the field, the title's line and the mark, recorded as a
// picture on the UI thread. Only welcome-canvas-loader may import this file: Skia is loaded for this page
// alone, and a binary without it must still show the page.
import { BlendMode, Canvas, ClipOp, FillType, FilterMode, MipmapMode, PaintStyle, Picture, Skia, StrokeCap, StrokeJoin, type SkCanvas, type SkColor, type SkPath, type SkPicture, type SkRect, type SkRSXform } from '@shopify/react-native-skia';
import React, { memo, useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import { useAnimatedReaction, useSharedValue, type SharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { APEX_Y, HEX_D, SPOTLIGHT_D } from '@/components/custom/mera-logo-geometry';

import {
    barAt, cameraAt, during, emptyField, END_MS, FIELD_SHAPES, fieldAt, FPS, GREY, GRID, IN_OUT, LIT_HOP, LIT_LENGTH, LIT_PATH, LOOK_DEG, lookAt, LOOP_MS, mix,
    OPEN_AT, OUT, penAt, penWidth, placed, pointAt, REST_MS, squircle, TILE, tileHalf, WARM_UP, WHITE, writtenAt, type Field, type Route, type Scene,
} from './welcome-film';

/** The sprites: each field shape once, white, this many pixels to a unit. */
const SPRITE = 96, CELL = 120;

function sprites() {
    const surface = Skia.Surface.Make(CELL * FIELD_SHAPES.length, CELL);
    if (!surface) throw new Error('no surface for the field sprites');
    const paint = Skia.Paint();
    paint.setAntiAlias(true);
    paint.setColor(Skia.Color(WHITE));
    FIELD_SHAPES.forEach((_, kind) => {
        const shape = Skia.Path.MakeFromSVGString(placed(kind, CELL * (kind + 0.5), CELL / 2, SPRITE));
        // Even-odd, for the holes in the card and the hexagon.
        if (shape) surface.getCanvas().drawPath(Skia.PathBuilder.MakeFromPath(shape).setFillType(FillType.EvenOdd).build(), paint);
    });
    surface.flush();
    return surface.makeImageSnapshot();
}

const svgPath = (d: string): SkPath => {
    const path = Skia.Path.MakeFromSVGString(d);
    if (!path) throw new Error('unreadable path');
    return path;
};

/** Everything the frames need, made once per layout. */
export function kitOf(scene: Scene, route: Route, ink: string, pill: string) {
    const fill = Skia.Paint(), stroke = Skia.Paint(), plain = Skia.Paint();
    fill.setAntiAlias(true);
    stroke.setAntiAlias(true);
    stroke.setStyle(PaintStyle.Stroke);
    stroke.setStrokeJoin(StrokeJoin.Round);
    const order: Record<Route['segments'][number]['kind'], number> = { card: 0, link: 1, stub: 1, under: 1, trail: 2, hex: 3 };
    // The line under the title is the bar, drawn on the page; the hexagon keeps clean corners.
    const segments = route.segments
        .map((s) => ({ ...s, layer: order[s.kind], sk: svgPath(s.kind === 'hex' ? hexFrom(scene.rtl) : s.path) }))
        .filter((s) => s.kind !== 'under')
        .sort((a, b) => a.layer - b.layer);
    return {
        fill, stroke, plain, segments,
        recorder: Skia.PictureRecorder(),
        bounds: Skia.XYWHRect(0, 0, scene.width * scene.u, scene.height * scene.u),
        atlas: sprites(),
        beam: svgPath(SPOTLIGHT_D),
        lit: svgPath(LIT_PATH),
        ink: Skia.Color(ink), pill: Skia.Color(pill), white: Skia.Color(WHITE), tile: Skia.Color(TILE), grey: Skia.Color(GREY),
        under: { times: route.times.slice(route.under[0], route.under[1] + 1), xs: route.xs.slice(route.under[0], route.under[1] + 1) },
    };
}
/** MeraLogo's hexagon, begun where the pen begins it. */
function hexFrom(rtl: boolean): string {
    const p = [...HEX_D.matchAll(/(\d+) (\d+)/g)].map((m) => [Number(m[1]), m[2]] as const);
    const at = [2, 1, 0, 5, 4, 3, 2].map((i) => p[i]);
    return 'M' + at.map(([x, y]) => `${rtl ? 1024 - x : x} ${y}`).join('L');
}
type Kit = ReturnType<typeof kitOf>;

/** Buffers kept on the UI thread, so a frame allocates no sprites. */
export interface Buffers { field: Field; rects: SkRect[]; forms: SkRSXform[]; colors: number[][] }
export function newBuffers(): Buffers {
    'worklet';
    return {
        field: emptyField(),
        rects: GRID.kind.map((kind) => Skia.XYWHRect(kind * CELL, 0, CELL, CELL)),
        forms: GRID.kind.map(() => Skia.RSXform(0, 0, 0, 0)),
        colors: GRID.kind.map(() => [1, 1, 1, 0]),
    };
}

function blend(a: SkColor, b: SkColor, t: number, alpha = 1): SkColor {
    'worklet';
    return Float32Array.of(mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t), alpha);
}

/** Strokes the stretch [a, b] of a path of this length. */
function stretch(canvas: SkCanvas, kit: Kit, path: SkPath, a: number, b: number, length: number): void {
    'worklet';
    if (b - a < 0.01) return;
    kit.stroke.setPathEffect(a <= 0 && b >= length ? null : Skia.PathEffect.MakeDash([b - a, 2 * length + 99], -a));
    canvas.drawPath(path, kit.stroke);
}

export function drawFilm(canvas: SkCanvas, scene: Scene, route: Route, kit: Kit, buffers: Buffers, clock: number): void {
    'worklet';
    const t = clock >= END_MS ? END_MS + ((clock - END_MS) % LOOP_MS) : Math.max(0, clock);
    const c = cameraAt(scene, t), s = penAt(route, t), { fill, stroke } = kit;
    canvas.save();
    canvas.scale(scene.u, scene.u);

    const p = squircle(c.x, c.y, tileHalf(scene, c)), corner = Skia.PathBuilder.Make();
    for (let i = 0; i < p.length; i += 20) {
        if (i === 0) corner.moveTo(p[0], p[1]);
        else corner.lineTo(p[i], p[i + 1]);
        for (let j = i + 2; j < i + 20; j += 6) corner.cubicTo(p[j], p[j + 1], p[j + 2], p[j + 3], p[j + 4], p[j + 5]);
    }
    const tile = corner.close().build();

    // The title's line, which sinks and opens into the button. The real button stands over it from OPEN_AT's end.
    const written = writtenAt(scene, kit.under, t), line = clock < END_MS && written > 0 ? barAt(scene, c, t, written) : null;
    const opened = during(t, OPEN_AT[0], OPEN_AT[1], OUT), thick = line ? mix(line.height, scene.button.height, opened) : 0;
    const lineRect = line ? Skia.RRectXY(Skia.XYWHRect(line.x, line.y - thick / 2, line.width, thick), thick / 2, thick / 2) : null;
    if (lineRect) {
        fill.setColor(blend(kit.ink, kit.pill, opened));
        canvas.drawRRect(lineRect, fill);
    }
    fill.setColor(kit.tile);
    canvas.drawPath(tile, fill);

    fieldAt(scene, route, t, c, buffers.field);
    const f = buffers.field;
    for (let n = 0; n < f.size.length; n++) {
        const size = f.size[n] / SPRITE, cos = size * Math.cos(f.turn[n]), sin = size * Math.sin(f.turn[n]);
        const col = buffers.colors[n], ink = f.onTile[n] ? kit.white : kit.ink;
        buffers.forms[n].set(cos, sin, f.x[n] - (cos - sin) * (CELL / 2), f.y[n] - (sin + cos) * (CELL / 2));
        col[0] = ink[0];
        col[1] = ink[1];
        col[2] = ink[2];
        col[3] = size > 0 ? f.alpha[n] : 0;
    }
    canvas.drawAtlas(kit.atlas, buffers.rects, buffers.forms, kit.plain, BlendMode.Modulate, buffers.colors as unknown as SkColor[], { filter: FilterMode.Linear, mipmap: MipmapMode.Linear });

    if (lineRect && c.b < 1) {
        canvas.save();
        canvas.clipPath(tile, ClipOp.Intersect, true);
        fill.setColor(kit.white);
        canvas.drawRRect(lineRect, fill);
        canvas.restore();
    }

    canvas.translate(c.x, c.y);
    canvas.scale(c.k, c.k);
    canvas.translate(-512, -512);
    const icon = penWidth(c) / c.k;
    const go = lookAt(t), up = during(t, REST_MS - 10, REST_MS + 260, OUT), fan = during(t, REST_MS + 110, REST_MS + 620, OUT), on = during(t, REST_MS + 230, REST_MS + 520, OUT);
    let lightDrawn = false;
    for (let n = 0; n <= kit.segments.length; n++) {
        const g = kit.segments[n];
        // The beam and the light lie over the wall and under the hexagon.
        if (!lightDrawn && (!g || g.layer > 1)) {
            lightDrawn = true;
            if (up > 0) {
                canvas.save();
                canvas.rotate(LOOK_DEG * go, 512, APEX_Y);
                canvas.translate(512, APEX_Y);
                canvas.scale(mix(0.05, 1, fan), Math.max(0.001, up));
                canvas.translate(-512, -APEX_Y);
                fill.setColor(blend(kit.white, kit.white, 0, mix(1, 0.3, fan)));
                canvas.drawPath(kit.beam, fill);
                canvas.restore();
            }
            if (on > 0) {
                stroke.setStrokeCap(StrokeCap.Butt);
                stroke.setStrokeWidth(mix(10, 16, on));
                stroke.setColor(blend(kit.grey, kit.white, on));
                const from = (LIT_LENGTH + LIT_HOP) * go;
                stretch(canvas, kit, kit.lit, from, LIT_LENGTH + from, 2 * LIT_LENGTH + LIT_HOP);
            }
        }
        if (!g || s <= g.from) continue;
        const head = Math.min(s - g.from, g.length), wiped = g.gone ? during(t, g.gone[0], g.gone[1], IN_OUT) : 0;
        if (wiped >= 1) continue;
        stroke.setStrokeCap(StrokeCap.Round);
        stroke.setStrokeWidth(g.kind === 'hex' || g.group > 5 ? icon : 10);
        stroke.setColor(blend(kit.white, kit.grey, during(t, g.greyAt, g.greyAt + 460)));
        if (g.kind === 'stub' && !scene.rtl && wiped > 0) {
            // Both ends hold on to the hexagon.
            const end = (g.length / 2) * (1 - wiped);
            stroke.setPathEffect(Skia.PathEffect.MakeDash([end, g.length - 2 * end, end, 999], 0));
            canvas.drawPath(g.sk, stroke);
        } else if (g.cutAtEnd) stretch(canvas, kit, g.sk, 0, head * (1 - wiped), g.length);
        else stretch(canvas, kit, g.sk, g.length * wiped, head, g.length);
    }
    stroke.setPathEffect(null);
    const dot = pointAt(route, s);
    fill.setColor(kit.white);
    canvas.drawCircle(dot[0], dot[1], 16 * mix(0.3, 1, during(t, 0, 300, OUT)), fill);
    canvas.restore();
}

export interface WelcomeCanvasProps {
    clock: SharedValue<number>;
    /** Set once the first frame is recorded. */
    drawn: SharedValue<boolean>;
    scene: Scene;
    route: Route;
    ink: string;
    /** The button's colour, which the line takes as it opens. */
    pill: string;
    onFail: () => void;
}

/** One frame with nothing in it, until the UI thread has recorded the first. */
function nothing(): SkPicture {
    const recorder = Skia.PictureRecorder();
    recorder.beginRecording(Skia.XYWHRect(0, 0, 1, 1));
    return recorder.finishRecordingAsPicture();
}

export default memo(function WelcomeCanvas({ clock, drawn, scene, route, ink, pill, onFail }: WelcomeCanvasProps) {
    // React Compiler rebuilds the kit on every render of the page (it sees the worklet use it), and a new
    // kit stops the film for as long as the UI thread takes to receive it.
    'use no memo';
    const kit = useMemo(() => kitOf(scene, route, ink, pill), [scene, route, ink, pill]);
    const buffers = useSharedValue<Buffers | null>(null);
    const first = useMemo(nothing, []);
    const picture = useSharedValue(first);
    // A reaction, not a derived value: that one records its first frame on the JS thread and then copies
    // the buffers over. A 120 Hz screen draws every other frame: nothing here is fast enough to need more.
    useAnimatedReaction(
        () => Math.floor((clock.get() * FPS) / 1000 + 1e-6),
        (frame) => {
            const canvas = kit.recorder.beginRecording(kit.bounds);
            try {
                let b = buffers.get();
                if (!b) {
                    b = newBuffers();
                    buffers.set(b);
                }
                if (frame < 0) drawFilm(canvas, scene, route, kit, b, WARM_UP[WARM_UP.length + frame] ?? 0);
                drawFilm(canvas, scene, route, kit, b, (frame * 1000) / FPS);
                drawn.set(true);
            } catch {
                scheduleOnRN(onFail);
            }
            picture.set(kit.recorder.finishRecordingAsPicture());
        },
        [kit, scene, route, clock, drawn, onFail],
    );
    return (
        <View testID="welcome-canvas" pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.layer}>
            <Canvas style={{ width: scene.width * scene.u, height: scene.height * scene.u }}>
                <Picture picture={picture} />
            </Canvas>
        </View>
    );
});

const styles = StyleSheet.create({ layer: { position: 'absolute', left: 0, top: 0 } });
