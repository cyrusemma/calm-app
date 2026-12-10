import { useEffect, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { colors, radii } from '@/theme';
import { makeCamera } from './engine/camera';
import { Objects } from './engine/Objects';
import { SandField } from './engine/SandField';
import { makeTrayImage, SandScene } from './SandScene';
import type { SavedTray } from './savedTray';
import { buildLayers } from './sceneLayers';
import { SAND_TYPES } from './sandTypes';

export type SandPreviewProps = {
  tray: SavedTray;
  width: number;
  /** Show it tilted in 3D, slowly turning, instead of a flat top-down thumbnail. */
  turning?: boolean;
};

const PITCH = 0.8;
/** Radians per second. */
const TURN_SPEED = 0.12;

/** A kept sand tray, drawn read-only: a thumbnail, or a slowly turning 3D view. */
export default function SandPreviewImpl({ tray, width, turning = false }: SandPreviewProps) {
  const { cols, rows } = tray.field;
  const height = (width * (rows - 1)) / (cols - 1);
  const cell = width / (cols - 1);
  const material = SAND_TYPES[tray.sandType] ?? SAND_TYPES.desert;

  const scene = useMemo(() => {
    const field = new SandField(cols, rows);
    field.import(tray.field);
    const objects = new Objects();
    objects.restore(tray.objects);
    return {
      field,
      objects,
      image: makeTrayImage(cols, rows, field.encode()),
      wetImage: makeTrayImage(cols, rows, field.encodeWet()),
    };
  }, [tray, cols, rows]);

  const [clock, setClock] = useState(0);
  useEffect(() => {
    if (!turning) return;
    let raf = 0;
    const start = performance.now();
    const tick = () => {
      setClock((performance.now() - start) / 1000);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [turning]);

  if (!scene.image || !scene.wetImage) return <View style={[styles.box, { width, height }]} />;

  const yaw = turning ? Math.sin(clock * TURN_SPEED) * 0.9 : 0;
  const pitch = turning ? PITCH : 0;
  const camera = turning ? makeCamera({ pitch, yaw }, width, height, cell) : null;
  const layers = buildLayers(scene.field, scene.objects, null, [], cell, camera, pitch, yaw);

  return (
    <View style={[styles.box, turning && styles.clear, { width, height }]}>
      <SandScene
        width={width}
        height={height}
        cell={cell}
        material={material}
        image={scene.image}
        wetImage={scene.wetImage}
        time={clock}
        camera={camera}
        layers={layers}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  box: { backgroundColor: colors.surface, borderRadius: radii.md, overflow: 'hidden' },
  clear: { backgroundColor: 'transparent' },
});
