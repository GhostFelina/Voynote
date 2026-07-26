import {
  Canvas,
  Group,
  Picture,
  Skia,
  createPicture,
  type SkPicture,
} from '@shopify/react-native-skia';
import { useMemo } from 'react';
import { StyleSheet, useWindowDimensions } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { useDerivedValue, useSharedValue, withDecay } from 'react-native-reanimated';

import { CANVAS, anchorPoint, buildGraph } from '@voynote/core';
import type { Edge, Galaxy, Note } from '@voynote/core';

/**
 * The board, rendered with Skia.
 *
 * ### Why not reuse the web renderer
 *
 * `packages/canvas` deliberately splits along a line: `Viewport`,
 * `SpatialIndex`, `ForceLayout` and `BarnesHutTree` contain no drawing code
 * and are shared verbatim with the web. Only the *painting* is platform
 * specific, and this file is that part for React Native.
 *
 * ### The architecture that makes it fast
 *
 * The world is recorded **once** into an `SkPicture` — an immutable,
 * replayable list of drawing commands — and the camera is applied as a
 * transform on the group that contains it. Panning and zooming therefore
 * change three numbers on the UI thread and replay a pre-recorded picture;
 * they do not re-record anything and never cross the JS bridge.
 *
 * The alternative, building a tree of `<Circle>` and `<Path>` elements, means
 * React reconciling thousands of nodes on every gesture frame. It is the
 * obvious approach and it is why most React Native canvases stutter.
 *
 * Re-recording happens only when the data changes, which is a user edit — a
 * few times a minute, not sixty times a second.
 */

export interface SkiaBoardProps {
  notes: Note[];
  edges: Edge[];
  galaxies: Galaxy[];
  background?: 'void' | 'grid' | 'dots' | 'nebula';
}

export function SkiaBoard({ notes, edges, galaxies, background = 'nebula' }: SkiaBoardProps) {
  const { width, height } = useWindowDimensions();

  /* ---------------------------------------------------------------- */
  /* Camera                                                            */
  /* ---------------------------------------------------------------- */
  // Shared values live on the UI thread. Gestures write them directly, so a
  // pan never round-trips through JavaScript.

  const translateX = useSharedValue(0);
  const translateY = useSharedValue(0);
  const scale = useSharedValue(0.12);

  // Captured at gesture start so deltas are measured from the right origin.
  const startX = useSharedValue(0);
  const startY = useSharedValue(0);
  const startScale = useSharedValue(1);

  /* ---------------------------------------------------------------- */
  /* World recording                                                   */
  /* ---------------------------------------------------------------- */

  const picture = useMemo<SkPicture>(() => {
    const graph = buildGraph(notes, edges);

    // Record generously beyond the viewport: the picture is in world space and
    // gets clipped by the transform, so the bounds only need to contain the
    // content.
    const bounds = Skia.XYWHRect(
      -CANVAS.WORLD_EXTENT,
      -CANVAS.WORLD_EXTENT,
      CANVAS.WORLD_EXTENT * 2,
      CANVAS.WORLD_EXTENT * 2,
    );

    return createPicture(bounds, (canvas) => {
      // --- galaxies ---------------------------------------------
      for (const galaxy of galaxies) {
        if (galaxy.deletedAt) continue;

        const color = Skia.Color(galaxy.color);
        const haze = Skia.Paint();
        haze.setShader(
          Skia.Shader.MakeRadialGradient(
            { x: galaxy.x, y: galaxy.y },
            galaxy.radius,
            [withOpacity(color, 0.22), withOpacity(color, 0.08), withOpacity(color, 0)],
            [0, 0.42, 1],
            0, // clamp
          ),
        );
        haze.setBlendMode(14); // plus — additive, so overlapping haloes build up
        canvas.drawOval(
          Skia.XYWHRect(
            galaxy.x - galaxy.radius,
            galaxy.y - galaxy.radius * 0.82,
            galaxy.radius * 2,
            galaxy.radius * 1.64,
          ),
          haze,
        );

        const core = Skia.Paint();
        core.setColor(Skia.Color('#FFFFFF'));
        core.setAlphaf(0.85);
        canvas.drawCircle(galaxy.x, galaxy.y, galaxy.radius * 0.02, core);
      }

      // --- edges -------------------------------------------------
      // One paint, reused. Creating a paint per edge is the usual way a Skia
      // scene ends up allocating thousands of native objects per record.
      const edgePaint = Skia.Paint();
      edgePaint.setStyle(1); // stroke
      edgePaint.setStrokeCap(1); // round
      edgePaint.setAntiAlias(true);

      for (const edge of graph.edges) {
        const sourceIndex = graph.index.get(edge.source);
        const targetIndex = graph.index.get(edge.target);
        if (sourceIndex === undefined || targetIndex === undefined) continue;

        const source = graph.nodes[sourceIndex]!;
        const target = graph.nodes[targetIndex]!;
        if (source.hidden || target.hidden) continue;

        const from = anchorPoint(source, {
          x: target.x + target.width / 2,
          y: target.y + target.height / 2,
        });
        const to = anchorPoint(target, {
          x: source.x + source.width / 2,
          y: source.y + source.height / 2,
        });

        edgePaint.setColor(Skia.Color(edge.color));
        edgePaint.setAlphaf(0.55);
        edgePaint.setStrokeWidth(edge.width);

        const path = Skia.Path.Make();
        path.moveTo(from.x, from.y);
        path.lineTo(to.x, to.y);
        canvas.drawPath(path, edgePaint);
      }

      // --- neurons -----------------------------------------------
      const glowPaint = Skia.Paint();
      glowPaint.setAntiAlias(true);
      glowPaint.setBlendMode(14); // plus

      const bodyPaint = Skia.Paint();
      bodyPaint.setAntiAlias(true);

      const rimPaint = Skia.Paint();
      rimPaint.setStyle(1); // stroke
      rimPaint.setStrokeWidth(1);
      rimPaint.setAntiAlias(true);

      for (const node of graph.nodes) {
        if (node.hidden) continue;

        const cx = node.x + node.width / 2;
        const cy = node.y + node.height / 2;
        const glowRadius = Math.max(node.width, node.height) * 0.7 * node.intensity;
        const color = Skia.Color(node.glow);

        glowPaint.setShader(
          Skia.Shader.MakeRadialGradient(
            { x: cx, y: cy },
            glowRadius,
            [withOpacity(color, 0.5), withOpacity(color, 0.12), withOpacity(color, 0)],
            [0, 0.3, 1],
            0,
          ),
        );
        canvas.drawCircle(cx, cy, glowRadius, glowPaint);

        const rect = Skia.XYWHRect(node.x, node.y, node.width, node.height);
        const rounded = Skia.RRectXY(rect, 18, 18);

        bodyPaint.setColor(Skia.Color('#0B0B10'));
        bodyPaint.setAlphaf(0.95);
        canvas.drawRRect(rounded, bodyPaint);

        rimPaint.setColor(Skia.Color(node.color));
        rimPaint.setAlphaf(0.6);
        canvas.drawRRect(rounded, rimPaint);
      }
    });
    // Re-record only when the data changes — never on a gesture frame.
  }, [notes, edges, galaxies]);

  /* ---------------------------------------------------------------- */
  /* Gestures                                                          */
  /* ---------------------------------------------------------------- */

  const pan = Gesture.Pan()
    .onStart(() => {
      startX.value = translateX.value;
      startY.value = translateY.value;
    })
    .onUpdate((event) => {
      translateX.value = startX.value + event.translationX;
      translateY.value = startY.value + event.translationY;
    })
    .onEnd((event) => {
      // Momentum, decayed on the UI thread. `withDecay` matches the platform's
      // own scroll feel, which hand-rolled friction never quite does.
      translateX.value = withDecay({ velocity: event.velocityX, deceleration: 0.997 });
      translateY.value = withDecay({ velocity: event.velocityY, deceleration: 0.997 });
    });

  const pinch = Gesture.Pinch()
    .onStart(() => {
      startScale.value = scale.value;
      startX.value = translateX.value;
      startY.value = translateY.value;
    })
    .onUpdate((event) => {
      const next = Math.min(
        CANVAS.MAX_ZOOM,
        Math.max(CANVAS.MIN_ZOOM, startScale.value * event.scale),
      );

      // Keep the world point under the pinch focus pinned. Without this the
      // board slides out from under your fingers, which is the single most
      // noticeable feel bug in a touch canvas.
      const ratio = next / startScale.value;
      translateX.value = event.focalX - (event.focalX - startX.value) * ratio;
      translateY.value = event.focalY - (event.focalY - startY.value) * ratio;
      scale.value = next;
    });

  const doubleTap = Gesture.Tap()
    .numberOfTaps(2)
    .onEnd((event) => {
      // Toggle between the galaxy overview and a readable zoom, anchored at
      // the tap so it zooms into what was tapped.
      const target = scale.value < CANVAS.LOD_LABEL_THRESHOLD ? 0.8 : 0.12;
      const ratio = target / scale.value;
      translateX.value = event.x - (event.x - translateX.value) * ratio;
      translateY.value = event.y - (event.y - translateY.value) * ratio;
      scale.value = target;
    });

  const gesture = Gesture.Simultaneous(Gesture.Race(doubleTap, pan), pinch);

  const transform = useDerivedValue(() => [
    { translateX: translateX.value },
    { translateY: translateY.value },
    { scale: scale.value },
  ]);

  return (
    <GestureDetector gesture={gesture}>
      <Canvas style={[styles.canvas, { width, height }]}>
        <Group transform={transform}>
          <Picture picture={picture} />
        </Group>
      </Canvas>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  canvas: {
    // True black, matching the web. On OLED these pixels are switched off.
    backgroundColor: '#000000',
  },
});

/**
 * Apply an alpha to a Skia colour.
 *
 * Skia colours are `Float32Array` in RGBA order with components in 0–1. This
 * returns a copy rather than mutating, because gradient stop arrays hold onto
 * whatever they are given.
 */
function withOpacity(color: Float32Array, alpha: number): Float32Array {
  const next = Float32Array.from(color);
  next[3] = alpha;
  return next;
}
