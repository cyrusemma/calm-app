import {
  AlphaType,
  BlurMask,
  Canvas,
  ColorType,
  FilterMode,
  Fill,
  ImageShader,
  MipmapMode,
  Oval,
  Points,
  rect,
  Shader,
  Skia,
  SkImage,
  SkPoint,
} from '@shopify/react-native-skia';
import { PixelRatio, StyleSheet } from 'react-native';

import type { Camera } from './engine/camera';
import { ObjectSprite, ObjectSprites } from './ObjectSprites';
import { SAND_2D_SKSL, SAND_3D_SKSL } from './sandShader';
import { hexToRgb, SandType } from './sandTypes';

const effect2d = Skia.RuntimeEffect.Make(SAND_2D_SKSL);
const effect3d = Skia.RuntimeEffect.Make(SAND_3D_SKSL);

/** The colour behind the tray in the 3D view (matches the app background). */
const BACKDROP = [0.05, 0.11, 0.15];

/** An expanding ring on water, in screen points. */
export type RippleSprite = { x: number; y: number; rx: number; ry: number; alpha: number };

export type SceneLayers = {
  grainsLight: SkPoint[];
  grainsDark: SkPoint[];
  shadows: SkPoint[];
  drops: SkPoint[];
  sprites: ObjectSprite[];
  ripples: RippleSprite[];
};

export const EMPTY_LAYERS: SceneLayers = {
  grainsLight: [],
  grainsDark: [],
  shadows: [],
  drops: [],
  sprites: [],
  ripples: [],
};

type SandSceneProps = {
  width: number;
  height: number;
  /** Grid cell size in points. */
  cell: number;
  material: SandType;
  image: SkImage;
  wetImage: SkImage;
  /** Seconds, for animated water. */
  time: number;
  /** The 3D camera, or null for the flat top-down view. */
  camera: Camera | null;
  layers: SceneLayers;
};

/** Draws a sand tray: the lit sand surface, then objects, flying grains, drops and ripples on top. */
export function SandScene({ width, height, cell, material, image, wetImage, time, camera, layers }: SandSceneProps) {
  const effect = camera ? effect3d : effect2d;
  if (!effect) return null;

  const base = {
    size: [width, height],
    cell,
    density: PixelRatio.get(),
    time,
    sand: hexToRgb(material.sand),
    shade: hexToRgb(material.shade),
    glint: hexToRgb(material.glint),
    fleck: hexToRgb(material.fleck),
    grainSize: material.grainSize,
    grainContrast: material.grainContrast,
    fleckAmount: material.fleckAmount,
    sparkle: material.sparkle,
  };
  const uniforms = camera
    ? {
        ...base,
        camPos: camera.pos,
        camForward: camera.forward,
        camRight: camera.right,
        camUp: camera.up,
        focal: camera.focal,
        relief: camera.relief,
        backdrop: BACKDROP,
      }
    : base;

  const tray = { x: 0, y: 0, width, height };
  const sampling = { filter: FilterMode.Linear, mipmap: MipmapMode.None };

  return (
    <Canvas style={StyleSheet.absoluteFill} pointerEvents="none">
      <Fill>
        <Shader source={effect} uniforms={uniforms}>
          <ImageShader image={image} fit="fill" rect={tray} sampling={sampling} tx="clamp" ty="clamp" />
          <ImageShader image={wetImage} fit="fill" rect={tray} sampling={sampling} tx="clamp" ty="clamp" />
        </Shader>
      </Fill>
      {layers.ripples.map((r, i) => (
        <Oval
          key={i}
          rect={rect(r.x - r.rx, r.y - r.ry, r.rx * 2, r.ry * 2)}
          style="stroke"
          strokeWidth={1.6}
          color={`rgba(235,246,250,${r.alpha.toFixed(3)})`}>
          <BlurMask blur={0.8} style="normal" />
        </Oval>
      ))}
      <ObjectSprites sprites={layers.sprites} />
      <Points points={layers.shadows} mode="points" color="rgba(0,0,0,0.2)" strokeWidth={material.particleSize + 0.4} strokeCap="round" />
      <Points points={layers.grainsDark} mode="points" color={material.shade} strokeWidth={material.particleSize} strokeCap="round" />
      <Points points={layers.grainsLight} mode="points" color={material.glint} strokeWidth={material.particleSize * 0.9} strokeCap="round" />
      <Points points={layers.drops} mode="points" color="rgba(214,236,245,0.8)" strokeWidth={2.2} strokeCap="round" />
    </Canvas>
  );
}

/** Upload a tray's encoded bytes to the GPU as an image. */
export function makeTrayImage(cols: number, rows: number, bytes: Uint8Array) {
  return Skia.Image.MakeImage(
    { width: cols, height: rows, colorType: ColorType.RGBA_8888, alphaType: AlphaType.Opaque },
    Skia.Data.fromBytes(bytes),
    cols * 4,
  );
}
