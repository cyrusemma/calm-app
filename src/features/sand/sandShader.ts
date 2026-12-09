/**
 * SkSL fragment shader that renders the height field as lit sand.
 *
 * Lighting is a low, raking light from the top-left (like late-afternoon sun
 * across a zen garden), so grooves throw shadows and ridges catch highlights.
 * Per-pixel noise gives the fine-grain texture, a few grains sparkle, and the
 * edges darken like the walls of a tray.
 */
export const SAND_SKSL = `
uniform shader heightMap;
uniform float2 size;
uniform float cell;
uniform float density;
uniform float3 sand;
uniform float3 shade;
uniform float3 glint;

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

half4 main(float2 xy) {
  float h = H(xy);
  float gx = (H(xy + float2(cell, 0.0)) - H(xy - float2(cell, 0.0))) * 0.5;
  float gy = (H(xy + float2(0.0, cell)) - H(xy - float2(0.0, cell))) * 0.5;
  float3 n = normalize(float3(-gx * 12.0, -gy * 12.0, 1.0));
  float3 L = normalize(float3(-0.55, -0.75, 0.8));

  // 1.0 on level sand, darker on slopes facing away, brighter facing the light.
  float light = (0.4 + max(dot(n, L), 0.0)) / (0.4 + L.z);
  // Deeper sand gets less ambient light.
  light *= 1.0 - clamp((0.5 - h) * 1.8, 0.0, 0.3);

  float3 col = light < 1.0
    ? mix(shade, sand, clamp(light, 0.0, 1.0))
    : mix(sand, glint, clamp((light - 1.0) * 1.4, 0.0, 1.0));

  // Fine grains at device-pixel scale, plus slightly larger clumps.
  float2 px = floor(xy * density);
  float grain = (hash(px) - 0.5) * 0.11 + (hash(floor(px * 0.5) + 17.0) - 0.5) * 0.07;
  col *= 1.0 + grain;

  // Soft mottling, like sand from slightly different batches.
  col *= 0.97 + 0.06 * (vnoise(xy * 0.018) * 0.65 + vnoise(xy * 0.05 + 7.0) * 0.35);

  // A few grains catch the light on lit slopes.
  if (hash(px + 91.0) > 0.993) {
    col += glint * 0.28 * smoothstep(0.95, 1.25, light);
  }

  // Tray walls.
  float edge = min(min(xy.x, xy.y), min(size.x - xy.x, size.y - xy.y));
  col *= mix(0.7, 1.0, smoothstep(0.0, 20.0, edge));

  return half4(half3(col), 1.0);
}
`;
