// Point material of the «Глубина» flight, shared with the figures lab (concepts/figures.html).
// VERT has a __NG__ placeholder for the number of groups.
export const VERT = /* glsl */`
#define NG __NG__
attribute vec3 aTarget;
attribute vec3 aB;
attribute float aGroup;
attribute float aSeed;
attribute float aTone;
attribute float aMode;
attribute float aSize;
uniform float uTime, uPR, uScale, uSize, uFogNear, uFogFar, uRepel, uFlow;
uniform float uForm[NG];
uniform float uYaw[NG];
uniform float uGScale[NG];
uniform vec3 uCenter[NG];
uniform vec3 uRayO, uRayD;
varying float vA;
varying float vT;
void main() {
  int g = int(aGroup + 0.5);
  float form = uForm[g];
  float yaw = uYaw[g];
  vec3 p = aTarget;
  float tone = aTone;
  if (aMode > 0.5 && aMode < 1.5) {
    p.x = aB.x + mod(p.x - aB.x + uTime * aB.z, aB.y);
    tone = max(tone, 1.0 - smoothstep(0.3, 1.5, abs(p.x - aB.x - 0.5 * aB.y)));
  } else if (aMode > 1.5 && aMode < 2.5) {
    p = mix(aTarget, aB, fract(uTime * 0.22 * (0.6 + aSeed) + aSeed * 7.0));
  } else if (aMode > 2.5 && aMode < 3.5) {
    p.y += aB.x * sin(aB.z * p.x - uTime * 3.0 + aB.y);
  }
  p *= uGScale[g];
  float cy = cos(yaw), sy = sin(yaw);
  p = vec3(cy * p.x + sy * p.z, p.y, -sy * p.x + cy * p.z);
  vec3 target = uCenter[g] + p;
  vec3 dust = position + vec3(sin(uTime * 0.13 + aSeed * 40.0), cos(uTime * 0.11 + aSeed * 31.0), sin(uTime * 0.09 + aSeed * 17.0)) * 1.6;
  float stream = 1.0;
  if (aMode > 3.5) {
    float fr = fract(uTime * (0.05 + aSeed * 0.07) + aSeed * 17.0);
    dust += aB * (fr - 0.5);
    stream = sin(3.14159 * fr) * uFlow;
  }
  float k = smoothstep(aSeed * 0.45, aSeed * 0.45 + 0.55, form);
  vec3 pos = mix(dust, target, k);
  pos += vec3(sin(aSeed * 91.0 + uTime * 0.7), cos(aSeed * 53.0 + uTime * 0.6), sin(aSeed * 27.0 + uTime * 0.5)) * sin(k * 3.14159) * 2.6;
  vec3 v = pos - uRayO;
  float along = dot(v, uRayD);
  if (along > 0.0 && uRepel > 0.001) {
    vec3 d = pos - (uRayO + uRayD * along);
    float dl = length(d) + 1e-4;
    float r = 1.6 + along * 0.045;
    float f = exp(-dl * dl / (r * r)) * uRepel;
    pos += d / dl * f * r * 1.15 + uRayD * f * 0.6;
  }
  vec4 mv = modelViewMatrix * vec4(pos, 1.0);
  float depth = -mv.z;
  gl_Position = projectionMatrix * mv;
  float tw = 0.72 + 0.28 * sin(uTime * (1.2 + aSeed * 3.0) + aSeed * 60.0);
  float sz = uSize * aSize * mix(0.8, 1.0, k);
  gl_PointSize = clamp(sz * uPR * uScale / max(depth, 0.1), 1.0, 56.0 * uPR);
  bool flow = aMode > 3.5;
  vA = smoothstep(uFogFar, uFogNear, depth) * smoothstep(0.6, 6.0, depth) * tw * (flow ? stream : mix(0.32, 1.0, k));
  vT = flow ? tone : mix(min(tone, 0.32), tone, k);
}`;

export const FRAG = /* glsl */`
uniform vec3 uDim, uBase, uAcc;
varying float vA;
varying float vT;
void main() {
  float d = length(gl_PointCoord - 0.5);
  if (d > 0.5) discard;
  float a = 1.0 - smoothstep(0.0, 0.5, d);
  a *= a;
  vec3 col = mix(uDim, uBase, clamp(vT * 2.0, 0.0, 1.0));
  col = mix(col, uAcc, clamp(vT * 2.0 - 1.0, 0.0, 1.0));
  gl_FragColor = vec4(col * a * vA, 1.0);
}`;

export const POINT_COLORS = { dim: 0x5d584f, base: 0xebe5d6, acc: 0xff5b1f };
