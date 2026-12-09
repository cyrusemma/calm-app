import { WATER_SCALE } from './engine/SandField';

/**
 * SkSL fragment shader that renders the sand tray.
 *
 * - Terrain: a low, raking light from the top-left (late-afternoon sun across
 *   a zen garden), so grooves throw shadows and ridges catch highlights.
 * - Grains: the surface is tiled with individual round grains (a jittered
 *   Voronoi pattern) at the sand's real grain size. Each grain is lit as a
 *   tiny bump, has its own tint, the gaps between grains are darker, a few are
 *   flecks of another mineral and a few sparkle.
 * - Wet sand turns darker and richer, its grains clump together and catch
 *   glossy highlights.
 * - Standing water is tinted, reflects the sky, ripples gently and glints.
 */
export const SAND_SKSL = `
uniform shader heightMap;
uniform shader wetMap;
uniform float2 size;
uniform float cell;
uniform float density;
uniform float time;
uniform float3 sand;
uniform float3 shade;
uniform float3 glint;
uniform float3 fleck;
uniform float grainSize;
uniform float grainContrast;
uniform float fleckAmount;
uniform float sparkle;

const float WATER_SCALE = ${WATER_SCALE.toFixed(4)};

float H(float2 p) {
  half4 c = heightMap.eval(p);
  return float(c.r) + float(c.g) / 255.0;
}

float hash(float2 p) {
  p = mod(p, 1024.0);
  return fract(sin(dot(p, float2(12.9898, 78.233))) * 43758.5453);
}

// Smooth value noise for soft, large-scale colour variation.
float vnoise(float2 p) {
  float2 i = floor(p);
  float2 f = fract(p);
  float2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + float2(1.0, 0.0)), u.x),
             mix(hash(i + float2(0.0, 1.0)), hash(i + float2(1.0, 1.0)), u.x), u.y);
}

// Nearest grain: xy = vector from this pixel to the grain centre (in grain
// units), z = the grain's random id, w = distance to the gap between grains.
float4 grains(float2 p) {
  float2 g = floor(p);
  float2 f = fract(p);
  float d1 = 8.0;
  float d2 = 8.0;
  float2 best = float2(0.0);
  float id = 0.0;
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      float2 o = float2(float(i), float(j));
      float2 c = g + o;
      float2 r = o + float2(hash(c), hash(c + 31.7)) * 0.8 + 0.1 - f;
      float d = dot(r, r);
      if (d < d1) {
        d2 = d1;
        d1 = d;
        best = r;
        id = hash(c + 5.3);
      } else if (d < d2) {
        d2 = d;
      }
    }
  }
  return float4(best, id, sqrt(d2) - sqrt(d1));
}

half4 main(float2 xy) {
  float h = H(xy);
  float gx = (H(xy + float2(cell, 0.0)) - H(xy - float2(cell, 0.0))) * 0.5;
  float gy = (H(xy + float2(0.0, cell)) - H(xy - float2(0.0, cell))) * 0.5;
  float3 n = normalize(float3(-gx * 12.0, -gy * 12.0, 1.0));
  float3 L = normalize(float3(-0.55, -0.75, 0.8));
  float3 Hv = normalize(L + float3(0.0, 0.0, 1.0));

  half4 wm = wetMap.eval(xy);
  float wet = float(wm.r);
  float depth = float(wm.g) * WATER_SCALE;

  // 1.0 on level sand, darker on slopes facing away, brighter facing the light.
  float light = (0.4 + max(dot(n, L), 0.0)) / (0.4 + L.z);
  // Deeper sand gets less ambient light.
  light *= 1.0 - clamp((0.5 - h) * 1.8, 0.0, 0.3);

  float3 col = light < 1.0
    ? mix(shade, sand, clamp(light, 0.0, 1.0))
    : mix(sand, glint, clamp((light - 1.0) * 1.4, 0.0, 1.0));

  // Individual grains. Water bridges pull damp grains together, softening them.
  float4 g = grains(xy * density / grainSize);
  float contrast = grainContrast * (1.0 - 0.55 * smoothstep(0.1, 0.7, wet));
  float3 gn = normalize(float3(-g.xy * 1.5, 0.9));
  float bump = dot(gn, L) / L.z;
  col *= 1.0 + (bump - 1.0) * contrast * 1.6;
  col *= 1.0 - (1.0 - smoothstep(0.0, 0.14, g.w)) * contrast * 1.3;
  col *= 1.0 + (g.z - 0.5) * contrast * 0.9;
  if (fract(g.z * 7.13) < fleckAmount) {
    col = mix(col, fleck * clamp(light, 0.45, 1.25) * (0.85 + 0.15 * bump), 0.8);
  }
  if (fract(g.z * 13.7) < sparkle) {
    col += glint * 0.55 * smoothstep(0.95, 1.25, light) * smoothstep(0.35, 0.05, length(g.xy));
  }

  // Soft mottling, like sand from slightly different batches.
  col *= 0.97 + 0.06 * (vnoise(xy * 0.018) * 0.65 + vnoise(xy * 0.05 + 7.0) * 0.35);

  // Damp sand: darker, richer, with glossy grain highlights.
  float damp = smoothstep(0.02, 0.5, wet);
  col = mix(col, col * float3(0.56, 0.53, 0.5), damp);
  float3 sn = normalize(float3(n.xy - g.xy * 0.5, n.z));
  col += glint * pow(max(dot(sn, Hv), 0.0), 40.0) * smoothstep(0.35, 0.95, wet) * 0.45;

  // Standing water.
  if (depth > 0.0004) {
    float sx = (H(xy + float2(cell, 0.0)) + float(wetMap.eval(xy + float2(cell, 0.0)).g) * WATER_SCALE
              - H(xy - float2(cell, 0.0)) - float(wetMap.eval(xy - float2(cell, 0.0)).g) * WATER_SCALE) * 0.5;
    float sy = (H(xy + float2(0.0, cell)) + float(wetMap.eval(xy + float2(0.0, cell)).g) * WATER_SCALE
              - H(xy - float2(0.0, cell)) - float(wetMap.eval(xy - float2(0.0, cell)).g) * WATER_SCALE) * 0.5;
    float2 rp = xy * 0.07;
    float rx = sin(rp.x * 2.3 + time * 1.6 + sin(rp.y * 1.7 + time * 0.7)) + sin(rp.y * 3.1 - time * 1.1);
    float ry = cos(rp.y * 2.6 + time * 1.3 + sin(rp.x * 1.9 - time * 0.5)) + cos(rp.x * 2.9 + time * 0.9);
    float3 wn = normalize(float3(-sx * 10.0 + rx * 0.06, -sy * 10.0 + ry * 0.06, 1.0));

    float cover = smoothstep(0.0004, 0.006, depth);
    float k = 1.0 - exp(-depth * 35.0);
    float3 under = col * (1.0 - 0.3 * k);
    col = mix(col, mix(under, float3(0.15, 0.25, 0.3), k * 0.55), cover);
    // Sky reflection, stronger where the surface tilts (ripples, meniscus).
    float sky = 0.06 + 0.5 * (1.0 - wn.z) * 6.0;
    col += float3(0.6, 0.72, 0.82) * sky * 0.35 * cover;
    col += float3(1.0, 0.98, 0.94) * pow(max(dot(wn, Hv), 0.0), 28.0) * 0.55 * cover;
    // Wet, dark line at the water's edge.
    col *= 1.0 - 0.15 * cover * (1.0 - smoothstep(0.004, 0.02, depth));
  }

  // Tray walls.
  float edge = min(min(xy.x, xy.y), min(size.x - xy.x, size.y - xy.y));
  col *= mix(0.7, 1.0, smoothstep(0.0, 20.0, edge));

  return half4(half3(col), 1.0);
}
`;
