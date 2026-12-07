import { memo, useRef, useState } from 'react';
import { GestureResponderEvent, StyleSheet, View } from 'react-native';

import { colors, radii } from '@/theme';

export type Point = { x: number; y: number };
export type Stroke = { id: number; color: string; width: number; points: Point[] };

/** Skip points closer than this to keep the number of rendered segments low. */
const MIN_DISTANCE = 3;

type SandCanvasProps = {
  strokes: Stroke[];
  color: string;
  width: number;
  onStrokeEnd: (stroke: Stroke) => void;
  onStrokeStart?: () => void;
};

export function SandCanvas({ strokes, color, width, onStrokeEnd, onStrokeStart }: SandCanvasProps) {
  const [active, setActive] = useState<Stroke | null>(null);
  const activeRef = useRef<Stroke | null>(null);
  const frame = useRef<number | null>(null);
  const nextId = useRef(0);

  const point = (e: GestureResponderEvent): Point => ({ x: e.nativeEvent.locationX, y: e.nativeEvent.locationY });

  const flush = () => {
    frame.current = null;
    const s = activeRef.current;
    if (s) setActive({ ...s, points: [...s.points] });
  };

  const handleGrant = (e: GestureResponderEvent) => {
    nextId.current += 1;
    activeRef.current = { id: nextId.current, color, width, points: [point(e)] };
    setActive(activeRef.current);
    onStrokeStart?.();
  };

  const handleMove = (e: GestureResponderEvent) => {
    const s = activeRef.current;
    if (!s) return;
    const p = point(e);
    const last = s.points[s.points.length - 1];
    if (Math.hypot(p.x - last.x, p.y - last.y) < MIN_DISTANCE) return;
    s.points.push(p);
    // Re-render at most once per frame.
    if (frame.current == null) frame.current = requestAnimationFrame(flush);
  };

  const handleEnd = () => {
    const s = activeRef.current;
    activeRef.current = null;
    if (frame.current != null) cancelAnimationFrame(frame.current);
    frame.current = null;
    setActive(null);
    if (s) onStrokeEnd(s);
  };

  return (
    <View
      style={styles.canvas}
      accessibilityLabel="Sand drawing area"
      accessibilityHint="Drag your finger to draw in the sand"
      onStartShouldSetResponder={() => true}
      onMoveShouldSetResponder={() => true}
      onResponderTerminationRequest={() => false}
      onResponderGrant={handleGrant}
      onResponderMove={handleMove}
      onResponderRelease={handleEnd}
      onResponderTerminate={handleEnd}>
      {/* pointerEvents none keeps touch coordinates relative to the canvas, not to a stroke. */}
      <View style={StyleSheet.absoluteFill} pointerEvents="none">
        {strokes.map((s) => (
          <StrokeView key={s.id} stroke={s} />
        ))}
        {active ? <StrokeView stroke={active} /> : null}
      </View>
    </View>
  );
}

/** Finished strokes never change, so memo keeps them from re-rendering while you draw. */
const StrokeView = memo(function StrokeView({ stroke }: { stroke: Stroke }) {
  const { points, color, width } = stroke;
  const half = width / 2;
  if (points.length === 1) {
    const p = points[0];
    return (
      <View
        style={[
          styles.segment,
          { left: p.x - half, top: p.y - half, width, height: width, borderRadius: half, backgroundColor: color },
        ]}
      />
    );
  }
  return (
    <>
      {points.slice(1).map((p, i) => {
        const prev = points[i];
        const length = Math.hypot(p.x - prev.x, p.y - prev.y);
        const angle = Math.atan2(p.y - prev.y, p.x - prev.x);
        return (
          <View
            key={i}
            style={[
              styles.segment,
              {
                backgroundColor: color,
                borderRadius: half,
                height: width,
                left: prev.x - half,
                top: prev.y - half,
                // Overlap by one stroke width so joints look continuous.
                width: length + width,
                transformOrigin: [half, half, 0],
                transform: [{ rotate: `${angle}rad` }],
              },
            ]}
          />
        );
      })}
    </>
  );
});

const styles = StyleSheet.create({
  canvas: {
    backgroundColor: 'rgba(227, 201, 154, 0.08)',
    borderColor: colors.border,
    borderRadius: radii.lg,
    borderWidth: StyleSheet.hairlineWidth,
    flex: 1,
    overflow: 'hidden',
  },
  segment: { position: 'absolute' },
});
