/**
 * Gargantua — the wastebasket, rendered the way BlackHolock renders it.
 *
 * This is the same ray-traced black hole as the `blackholock` desktop app,
 * shader and all, dropped into Voynote as a WebGL2 layer that floats over the
 * Canvas2D board. Reimplementing it in Canvas2D was never going to match: the
 * shadow, the photon ring, the Einstein arcs and the disc lensed up over the
 * top of the hole all fall out of integrating actual photon geodesics, and
 * there is no way to fake that with radial gradients — the earlier 2D version
 * got the silhouette roughly right and everything else wrong.
 *
 * ## The physics, unchanged from the original
 *
 * For a photon around a Schwarzschild mass the orbit obeys
 *
 *     d²u/dφ² + u = (3/2) rs u²        u = 1/r
 *
 * which in Cartesian form is an acceleration toward the mass of
 *
 *     a = −(3/2) h² r⃗ / |r|⁵          h = |r⃗ × v⃗|, conserved
 *
 * The Newtonian term alone bends light by half as much; the extra factor is
 * general relativity, and it is the whole reason the image is recognisable.
 *
 * ## What is different here
 *
 * 1. **No desktop texture.** BlackHolock lenses the real screen behind it. Here
 *    there is nothing behind the hole but the board's own black, so `uHasScreen`
 *    is pinned to 0 and the shader takes its `deepSky` branch — which is what we
 *    want anyway: a hole hanging in space.
 * 2. **The author's own grade.** Style, accent and disc parameters are copied
 *    from BlackHolock's saved settings rather than picked here, so this hole
 *    looks like *their* hole. See `render` for what each value does.
 * 3. **Bounded canvas.** The layer is sized to Gargantua's influence box rather
 *    than the viewport, and rendered under a fixed pixel budget. Ray-marching
 *    forty steps per pixel across a full 2× display would cost more than the
 *    entire rest of the board; confined and budgeted it is close to free, and
 *    it is skipped altogether when the hole is off screen.
 */

/** GLSL ES 3.00 preamble, verbatim from BlackHolock's effect contract. */
const PREAMBLE = /* glsl */ `#version 300 es
precision highp float;

uniform vec2  uResolution;
uniform vec2  uCenter;
uniform float uRadius;
uniform float uTime;
uniform float uGrowth;
uniform float uIntensity;
uniform float uBlackout;
uniform float uHasScreen;
uniform vec3  uAccent;
uniform float uReducedMotion;
uniform sampler2D uScreen;

// User-tunable, all live-updated from the settings panel.
uniform float uDiscBrightness;
uniform float uDiscSpeed;
uniform float uInclination;   // degrees
uniform float uDoppler;
uniform float uStarDensity;
uniform float uNebula;
uniform float uSuction;
uniform float uStyle;     // selects a variation inside a shared shader

in  vec2 vUv;
out vec4 fragColor;

// --- shared helpers -------------------------------------------------------

float hash11(float n) { return fract(sin(n) * 43758.5453123); }

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float valueNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

// Three octaves, not five. Octaves four and five contribute detail finer than
// a pixel once the disc is on screen, and each one costs four hashes on every
// sample — inside a ray-marching loop that is the difference between a frame
// budget and a slideshow.
float fbm(vec2 p) {
  float sum = 0.0;
  float amp = 0.5;
  for (int i = 0; i < 3; i++) {
    sum += valueNoise(p) * amp;
    p = p * 2.11 + vec2(17.3, 9.1);
    amp *= 0.5;
  }
  return sum * 1.32;   // renormalised for the dropped octaves
}

vec2 rotate(vec2 v, float a) {
  float c = cos(a), s = sin(a);
  return vec2(v.x * c - v.y * s, v.x * s + v.y * c);
}

vec3 sampleScreen(vec2 pixel) {
  return texture(uScreen, clamp(pixel / uResolution, 0.0, 1.0)).rgb;
}
`;

/** The Gargantua fragment shader, verbatim from BlackHolock. */
const FRAGMENT = /* glsl */ `
// Units: rs = 1.
const float DISC_IN    = 2.20;   // inner edge
const float DISC_OUT   = 13.0;   // outer edge — Gargantua's disc is wide and thin
const float DISC_THICK = 0.20;   // vertical half-thickness of the slab
const float B_CRIT     = 2.598;  // 3*sqrt(3)/2 — angular radius of the shadow
const float CAM_DIST   = 16.0;

// Domain-warped fractal noise. The warp is what turns smooth blobs into the
// stretched filaments real accretion discs show.
float warpedFbm(vec2 p) {
  vec2 q = vec2(fbm(p), fbm(p + vec2(5.2, 1.3)));
  vec2 r = vec2(fbm(p + 4.0 * q + vec2(1.7, 9.2)),
                fbm(p + 4.0 * q + vec2(8.3, 2.8)));
  return fbm(p + 4.0 * r);
}

// Emission colour across the disc.
//
// The accent tints the *outer* material only. That is not an arbitrary choice:
// disc temperature rises steeply inward, and anything hot enough to sit near
// the inner edge radiates essentially white whatever its composition. Letting
// the accent reach the core would make the whole disc read as coloured plastic
// rather than as something incandescent, so the core is pinned near white and
// the accent owns the cooler rim where colour is physically plausible.
// Style ids. One shader, four looks, selected by a uniform so they share a
// compiled program and cost the same to draw.
const float S_CLASSIC = 0.0;   // Interstellar: cream and white, near edge-on
const float S_INFERNO = 1.0;   // NASA simulation: saturated red through orange
const float S_HALO    = 2.0;   // supermassive: faint disc, bright rim, rich sky
const float S_PRISM   = 3.0;   // chromatic dispersion into rainbow bands

vec3 discColour(float t) {
  // Inferno never reaches white. Real simulation stills of a thin disc render
  // it in a narrow red-to-yellow band, and holding the top end short of white
  // is what keeps it reading as fire rather than as metal.
  if (uStyle == S_INFERNO) {
    vec3 deep = vec3(0.42, 0.03, 0.01);
    vec3 red  = vec3(0.96, 0.16, 0.02);
    vec3 amber= vec3(1.00, 0.52, 0.06);
    vec3 top  = vec3(1.00, 0.80, 0.26);
    if (t < 0.30) return mix(deep, red, t / 0.30);
    if (t < 0.68) return mix(red, amber, (t - 0.30) / 0.38);
    return mix(amber, top, (t - 0.68) / 0.32);
  }

  // Prism: hue swept across the disc so dispersion reads as banding. Real
  // chromatic separation would mean re-marching per wavelength, which costs
  // three times as much for a difference the eye reads as colour anyway.
  if (uStyle == S_PRISM) {
    float h = fract(t * 1.15 + 0.02);
    vec3 rainbow = 0.58 + 0.42 * cos(6.28318 * (h + vec3(0.00, 0.33, 0.67)));
    return mix(rainbow, vec3(1.0), smoothstep(0.72, 1.0, t) * 0.72);
  }

  // Four stops, not three. Reference frames of Gargantua darken through tan
  // into a deep rust at the outermost material rather than holding one
  // saturated hue to the edge, and that falloff is a large part of why the
  // disc reads as something with depth instead of a coloured ribbon.
  vec3 outer = uAccent * vec3(0.42, 0.30, 0.22);              // far edge, dim and brown
  vec3 rim   = uAccent;
  vec3 mid   = mix(uAccent, vec3(1.00, 0.90, 0.74), 0.58);
  vec3 core  = mix(vec3(1.00, 0.98, 0.93), uAccent, 0.07);    // near white

  if (t < 0.26) return mix(outer, rim, t / 0.26);
  if (t < 0.62) return mix(rim, mid, (t - 0.26) / 0.36);
  return mix(mid, core, (t - 0.62) / 0.38);
}


// ---------------------------------------------------------------- deep sky
//
// A galaxy rendered rather than photographed. A bitmap would need to be 16k
// across before it stopped going soft under the lens — the black hole magnifies
// the background enormously near the photon ring — and would still add tens of
// megabytes to the download. Evaluated instead, it stays sharp at any
// magnification and costs nothing to ship.
//
// Four layers, in the order a real image builds up:
//
//   1. the galactic band     dust-laned, brightest toward the core
//   2. emission nebulae      hydrogen-alpha reds and oxygen teals
//   3. dark nebulae          cold dust that *subtracts*, which is what gives
//                            a real Milky Way its structure
//   4. stars                 four density layers with a realistic magnitude
//                            distribution and colours drawn from stellar
//                            temperature classes
vec3 deepSky(vec2 sky, float time) {
  // A clean, deep starfield — no galaxy glow, no nebula haze. The lensing bends
  // crisp stars, which reads far more like real gravitational lensing than
  // bending a cloud. The galactic band is kept only as a density gradient so
  // the stars concentrate along a line rather than scattering uniformly.
  float gb   = sky.y + sin(sky.x * 0.6) * 0.22;
  float band = exp(-gb * gb * 5.5);

  // --- stars ---------------------------------------------------------------
  vec3 stars = vec3(0.0);
  for (int layer = 0; layer < 5; layer++) {
    float scale = 42.0 + float(layer) * 48.0;
    vec2  cell  = floor(sky * scale);
    float rnd   = hash21(cell + float(layer) * 37.13);

    // A denser field than before, so the lensed sky is rich enough to make the
    // bending obvious. More stars inside the galactic band, as in reality.
    float cutoff = mix(0.9680, 0.9350, band) - (uStarDensity - 1.0) * 0.014;
    if (rnd <= cutoff) continue;

    float mag    = (rnd - cutoff) / max(1.0 - cutoff, 1e-4);
    float bright = mag * mag * mag;                 // few bright, many faint

    vec2  local = fract(sky * scale) - 0.5;
    float twk   = 0.80 + 0.20 * sin(time * 1.05 + rnd * 91.0);
    float point = exp(-dot(local, local) * mix(460.0, 130.0, bright));

    // Diffraction spikes on the brightest stars only. Kept short: with the
    // 3.5 falloff they ran long enough that, over a light desktop, the gaps
    // between neighbouring vertical spikes read as grey streaks fanning out
    // of the influence edge.
    float spike = bright * bright
                * exp(-abs(local.x) * 52.0) * exp(-abs(local.y) * 6.5)
                + bright * bright
                * exp(-abs(local.y) * 52.0) * exp(-abs(local.x) * 6.5);

    // Colour by stellar class: blue-white O/B through to deep orange M.
    float temp = hash11(rnd * 53.7);
    vec3  tint = temp < 0.5
      ? mix(vec3(0.62, 0.72, 1.00), vec3(1.00, 0.99, 0.97), temp * 2.0)
      : mix(vec3(1.00, 0.99, 0.97), vec3(1.00, 0.74, 0.48), (temp - 0.5) * 2.0);

    stars += tint * (point + spike * 0.22) * twk * (0.30 + 1.70 * bright);
  }

  return stars * uStarDensity;
}

/**
 * The break scene.
 *
 * During a break the screen used to be flat #000000 with a countdown on it.
 * That does the job but wastes the one moment the app has the whole display —
 * so instead it opens onto the field: nebulae, a dense star bed, a few slow
 * meteors, and the hole itself far away where it can no longer reach you.
 *
 * It is deliberately dim. This is meant to rest the eyes for ten minutes, so
 * the brightest pixel here sits far below the brightest pixel of the disc.
 */
vec3 breakScene(vec2 uv, vec2 res, float time) {
  vec2  p = (uv - 0.5) * vec2(res.x / res.y, 1.0);
  float dist = length(p);

  // Planar coordinates, not polar. Feeding angle-and-radius into the sky put a
  // singularity at the centre of the screen where every angle converges, which
  // rendered as a starburst of streaks radiating from the middle.
  vec2 sky = p * 2.1 + vec2(time * 0.006, time * 0.004);

  // Just the stars (the nebula is off by default). A faint cool cast keeps the
  // field from reading warm without the galaxy to colour it.
  vec3 field = deepSky(sky, time) * 1.20;
  float lum = dot(field, vec3(0.30, 0.59, 0.11));
  field = mix(field, vec3(0.34, 0.44, 0.82) * lum * 1.25, 0.45);

  // --- the black hole, centred ---------------------------------------------
  // A stylised, aesthetic hole (not the full ray-march) so the break scene can
  // run full-screen with a starfield. It honours the Appearance settings that
  // matter here: disc brightness, disc rotation and the accent colour.
  float horizon   = 0.12;
  float ringR     = horizon * 1.14;
  float discInner = horizon * 1.55;
  float discOuter = horizon * 3.1;
  float tilt      = 0.30;                       // near-edge-on ellipse

  float eq   = length(vec2(p.x, p.y / tilt));   // elliptical disc radius
  float ang  = atan(p.y / tilt, p.x);
  float spin = uReducedMotion > 0.5 ? 0.0 : time * 0.45 * max(uDiscSpeed, 0.15);
  // Turbulent, rotating emission: the swirl is what sells the spacetime motion.
  float swirl = 0.55 + 0.45 * sin(ang * 2.0 - spin * 2.4 + eq * 20.0);
  float band  = smoothstep(discInner, discInner * 1.14, eq)
              * (1.0 - smoothstep(discOuter * 0.78, discOuter, eq));
  // The far half of the disc passes behind the sphere; only the near half is
  // in front — that occlusion is what reads as a hole, not a ring.
  if (dist < horizon && p.y < 0.0) band = 0.0;

  // Gravitational arcs lifting over the top and under the bottom.
  float arcR = horizon * 1.5;
  float arc  = exp(-pow((dist - arcR) / (horizon * 0.18), 2.0))
             * pow(abs(p.y) / max(dist, 1e-3), 1.3);

  float discAmt = clamp(max(band * swirl, arc * 0.9), 0.0, 1.0);
  float heat    = 1.0 - smoothstep(discInner, discOuter, min(eq, dist));
  vec3  warm    = mix(vec3(1.0, 0.62, 0.26), uAccent, 0.35);
  vec3  discCol = warm * mix(0.72, 1.28, heat) * discAmt * max(uDiscBrightness, 0.2) * 1.30;

  // Photon ring: the bright, sharp circle at the shadow's edge.
  float ring    = exp(-pow((dist - ringR) / (horizon * 0.085), 2.0));
  vec3  ringCol = mix(vec3(1.0, 0.96, 0.88), uAccent, 0.15) * ring * 0.75;

  // Event horizon: pure black. Stars behind it vanish; the disc/ring that cross
  // in front stay lit.
  float core = 1.0 - smoothstep(horizon - 0.004, horizon + 0.004, dist);
  field *= (1.0 - core);
  vec3 hole = discCol + ringCol;
  field += hole;
  field = mix(field, vec3(0.0), core * (1.0 - clamp(discAmt + ring, 0.0, 1.0)));

  // --- meteors -------------------------------------------------------------
  // Three lanes, each firing on its own slow cycle. A streak is a distance to
  // a line segment, which is a few instructions rather than a particle buffer.
  for (int i = 0; i < 3; i++) {
    float fi    = float(i);
    float cycle = 9.0 + fi * 4.5;
    float phase = fract((time + fi * 3.1) / cycle);
    float seed  = floor((time + fi * 3.1) / cycle) + fi * 17.0;

    // Each pass picks a fresh entry point and heading.
    vec2  from = vec2(hash11(seed) * 2.2 - 1.1, hash11(seed + 5.0) * 1.4 - 0.7);
    vec2  dir  = normalize(vec2(-0.85, -0.30 - hash11(seed + 9.0) * 0.5));
    float trav = phase * 2.4;

    vec2  head = from + dir * trav;
    vec2  tail = head - dir * 0.20;

    // Distance from this pixel to the head-tail segment.
    vec2  seg = head - tail;
    float t   = clamp(dot(p - tail, seg) / max(dot(seg, seg), 1e-5), 0.0, 1.0);
    float d   = length(p - (tail + seg * t));

    // Bright at the head, fading down the tail; fades in and out over the pass.
    float streak = exp(-d * 320.0) * t;
    float alive  = smoothstep(0.0, 0.10, phase) * (1.0 - smoothstep(0.72, 1.0, phase));
    field += vec3(0.85, 0.92, 1.00) * streak * alive * 0.85;
  }

  return field;
}

// Shooting stars: three lanes, each firing on its own slow cycle. A streak is
// a distance to a line segment — a few instructions, not a particle buffer.
// Screen-space on purpose: meteors are foreground, closer than the lensed sky.
vec3 meteorField(vec2 uv, vec2 res, float time) {
  vec2 p = (uv - 0.5) * vec2(res.x / res.y, 1.0);
  vec3 glow = vec3(0.0);
  for (int i = 0; i < 3; i++) {
    float fi    = float(i);
    float cycle = 9.0 + fi * 4.5;
    float phase = fract((time + fi * 3.1) / cycle);
    float seed  = floor((time + fi * 3.1) / cycle) + fi * 17.0;

    vec2  from = vec2(hash11(seed) * 2.2 - 1.1, hash11(seed + 5.0) * 1.4 - 0.7);
    vec2  dir  = normalize(vec2(-0.85, -0.30 - hash11(seed + 9.0) * 0.5));
    float trav = phase * 2.4;

    vec2  head = from + dir * trav;
    vec2  tail = head - dir * 0.20;

    vec2  seg = head - tail;
    float t   = clamp(dot(p - tail, seg) / max(dot(seg, seg), 1e-5), 0.0, 1.0);
    float dd  = length(p - (tail + seg * t));

    float streak = exp(-dd * 320.0) * t;
    float alive  = smoothstep(0.0, 0.10, phase) * (1.0 - smoothstep(0.72, 1.0, phase));
    glow += vec3(0.85, 0.92, 1.00) * streak * alive * 0.85;
  }
  return glow;
}

void main() {
  vec2  pixel = vUv * uResolution;
  vec2  d     = pixel - uCenter;
  float rPix  = length(d);
  float rs    = max(uRadius, 1.0);

  float influence = rs * 8.0;

  // The influence boundary is not a circle. It is squashed across the disc
  // plane and its radius breathes on angular noise, so the silhouette reads
  // as an asymmetric object in space rather than a stamped disc. Sampled on
  // the direction vector, not the angle, so there is no seam at ±π.
  // Single-octave noise, deliberately low frequency: a handful of slow lobes.
  // fbm here put fine octaves on the boundary and the falloff band grew fur —
  // dozens of radial streaks — instead of an organic edge.
  vec2  dirN   = d / max(rPix, 1e-3);
  float wobble = valueNoise(dirN * 2.1 + vec2(uTime * 0.05, -uTime * 0.04)) - 0.5;
  // VOYNOTE: isotropic, where BlackHolock squashed this vertically by 1.30.
  //
  // That squash existed so the effect could dissolve into a real desktop with a
  // silhouette that did not read as a stamped circle. Here there is nothing
  // behind the hole but black, so it buys nothing — and it costs a great deal:
  // vertical distance counted 1.3x against the falloff, so as inclination rose
  // and the disc's lensed arc climbed higher above the shadow, the top of the
  // arc faded out before it could be drawn. Raising the tilt made the hole
  // *lose* its top, which is the opposite of what the control is for.
  float rEff   = rPix;
  float infl   = influence * (1.0 + wobble * 0.22);

  if (rPix > influence * 1.12 && uBlackout < 0.001) { fragColor = vec4(0.0); return; }
  if (uBlackout > 0.999) {
    vec3 scene = breakScene(vUv, uResolution, uTime);
    // Vignette: keeps the edges of a large display calm and puts the weight in
    // the middle, where the countdown sits.
    vec2 v = (vUv - 0.5) * vec2(uResolution.x / uResolution.y, 1.0);
    scene *= 1.0 - smoothstep(0.35, 0.95, length(v)) * 0.55;
    scene = scene / (1.0 + scene * 0.9);
    fragColor = vec4(scene, 1.0);
    return;
  }

  // ---------------------------------------------------------------- camera
  // uRadius is the on-screen radius the shadow occupies, so the angular scale
  // follows from the critical impact parameter.
  float pixPerRad = rs / (B_CRIT / CAM_DIST);

  // Each style has its own natural viewing angle. The user's setting offsets
  // it rather than replacing it, so the styles stay distinguishable at any
  // slider position.
  float baseIncline = uStyle == S_INFERNO ? 11.0
                    : uStyle == S_PRISM   ? 17.0
                    : uStyle == S_HALO    ? 1.6
                    : 3.2;
  float incline = radians(max(0.4, baseIncline + (uInclination - 3.2)));
  float ci = cos(incline), si = sin(incline);
  vec3 camPos = vec3(0.0, CAM_DIST * si, -CAM_DIST * ci);
  vec3 fwd    = normalize(-camPos);
  vec3 right  = normalize(cross(vec3(0.0, 1.0, 0.0), fwd));
  vec3 up     = cross(fwd, right);

  vec2 theta = vec2(d.x, -d.y) / pixPerRad;
  vec3 pos   = camPos;
  vec3 vel   = normalize(fwd + right * theta.x + up * theta.y);

  vec3  hvec = cross(pos, vel);
  float h2   = dot(hvec, hvec);

  // The rotation is what makes the disc read as living material rather than a
  // still photograph, so it is pushed well past the physically slow rate a
  // supermassive hole would truly have — the swirl needs to be obvious.
  float spin = uReducedMotion > 0.5 ? 0.0 : uTime * 0.42 * uDiscSpeed;

  // ------------------------------------------------------------- integrate
  vec3  disc     = vec3(0.0);
  float captured = 0.0;

  for (int i = 0; i < 40; i++) {
    float r2 = dot(pos, pos);
    float r  = sqrt(r2);

    if (r < 1.0) { captured = 1.0; break; }
    if (r > 30.0 && dot(pos, vel) > 0.0) break;

    // Step size: fine near the photon sphere where the path curves hard, and
    // fine again near the equatorial plane so the slab is sampled properly
    // rather than stepped over.
    float nearPlane = 1.0 - smoothstep(0.0, DISC_THICK * 3.0, abs(pos.y));
    float dt = clamp(0.16 * (r - 0.9), 0.030, 2.20);
    dt = mix(dt, min(dt, 0.075), nearPlane);

    // --- volumetric disc ---------------------------------------------------
    float rd = length(pos.xz);
    if (rd > DISC_IN && rd < DISC_OUT && abs(pos.y) < DISC_THICK * 3.0) {
      // Gaussian vertical profile, thinner toward the inner edge.
      float scaleH  = DISC_THICK * (0.45 + 0.55 * smoothstep(DISC_IN, DISC_OUT, rd));
      float density = exp(-(pos.y * pos.y) / (2.0 * scaleH * scaleH));

      float t = clamp((rd - DISC_IN) / (DISC_OUT - DISC_IN), 0.0, 1.0);

      // Keplerian shear in the disc's own rotating frame. The direction is
      // reversed from before, and the rate is high enough that the material
      // clearly streams around the hole rather than sitting still.
      float phi   = atan(pos.z, pos.x);
      float omega = pow(max(rd, 0.5), -1.5);
      float sw    = phi - spin * omega * 34.0;

      // Two scales of filament: broad streams, then fine structure inside them.
      // Anisotropic sampling: the noise is stretched hard along the direction
      // of orbit and compressed across it, which is what turns mottling into
      // the long drawn-out wisps the reference frames show. Isotropic noise
      // can never look like flowing material however many octaves it has.
      vec2  uvA = vec2(sw * 0.55, rd * 0.72);
      vec2  uvB = vec2(sw * 2.10, rd * 2.60);
      vec2  uvC = vec2(sw * 6.40, rd * 5.10);

      // Plain fbm plus two ridged bands, never the domain-warped variant.
      // warpedFbm is three fbm evaluations; calling it on every step a ray
      // takes through the slab was costing roughly sixty hash operations per
      // step and was single-handedly responsible for the frame time. The
      // anisotropic sampling below already stretches the noise along the flow,
      // which is what the warp was there to achieve.
      float base  = fbm(uvA);
      float ridge = 1.0 - abs(2.0 * fbm(uvB) - 1.0);
      float fine  = 1.0 - abs(2.0 * fbm(uvC) - 1.0);

      float fil = base * 0.46 + ridge * ridge * 0.36 + fine * fine * 0.18;
      // Steeper than square: widens the dark gaps between streams so the
      // bright ones read as distinct strands that are visible as they orbit,
      // rather than melting into one smooth, static-looking band.
      fil = 0.035 + 3.15 * fil * fil * fil;

      // Radial brightness: bright inner rim falling off outward.
      float profile = pow(1.0 - t, 1.9);
      profile *= smoothstep(0.0, 0.06, t);              // soft inner edge
      profile *= 1.0 - smoothstep(0.78, 1.0, t);        // soft outer edge

      // A broad brightness swell that orbits at one clear rate. Coupled with the
      // streaming filaments it is what makes the disc read as spinning material,
      // not a frozen photograph.
      float hot = 0.82 + 0.34 * (0.5 + 0.5 * cos(phi - uTime * 0.55 * max(uDiscSpeed, 0.3)));
      vec3 emission = discColour(1.0 - t) * profile * fil * density * hot;

      // Doppler beaming and gravitational shift, scaled by DOPPLER. At the
      // shipped value this is a hint of asymmetry, not a blackout.
      if (uDoppler > 0.001) {
        vec3  tangent = normalize(cross(vec3(0.0, 1.0, 0.0), pos));
        float vOrb    = min(sqrt(0.5 / max(rd, 0.5)), 0.70);
        float beta    = vOrb * dot(tangent, -normalize(vel));
        float gam     = inversesqrt(max(1.0 - vOrb * vOrb, 0.02));
        float delta   = 1.0 / max(gam * (1.0 - beta), 0.05);
        float grav    = sqrt(max(1.0 - 1.0 / rd, 0.02));
        float full    = clamp(pow(delta, 3.0) * grav, 0.05, 6.0);
        emission *= mix(1.0, full, uDoppler);
      }

      // Halo shows almost no disc structure — the light in that reference is a
      // broad rim hugging the shadow, not a thin band cutting across it.
      float styleGain = uStyle == S_HALO ? 0.16
                      : uStyle == S_INFERNO ? 1.22
                      : uStyle == S_PRISM ? 1.05
                      : 1.0;
      disc += emission * dt * 0.92 * uDiscBrightness * styleGain;
    }

    vec3 acc = -1.5 * h2 * pos / (r2 * r2 * r);
    vel += acc * dt;
    pos += vel * dt;
  }

  // ------------------------------------------------------- what lies beyond
  vec3 background = vec3(0.0);

  // 1 at the centre, 0 at the influence edge. Everything is scaled by this so
  // the effect dissolves into the real desktop with no visible boundary. The
  // falloff runs over the squashed, noise-warped radius, which is what makes
  // the outer edge organic instead of circular.
  // VOYNOTE: the fade begins well outside the disc rather than through it.
  //
  // The disc reaches roughly 5*rs in screen pixels, and the original ramp
  // started at 0.42*infl = 3.4*rs — i.e. it began dimming the disc a third of
  // the way in, which was invisible at a shallow tilt and obvious at a steep
  // one. Starting at 0.74*infl clears the disc entirely and still leaves a soft
  // edge before the hard cut at influence * 1.12.
  float lensStrength = 1.0 - smoothstep(infl * 0.74, infl, rEff);

  // Two radial zones, both measured on the squashed elliptical radius:
  //   holeZone  1 right around the hole, 0 past ~4·rs — where the hole scene
  //             (disc, ring, shadow over deep space) lives, exactly as the
  //             panel preview renders it.
  //   lensHalo  1 near the hole, easing to 0 by ~6·rs — the band in which the
  //             real desktop is bent, before the untouched desktop beyond it.
  float holeZone = 1.0 - smoothstep(rs * 2.3, rs * 4.4, rEff);
  float lensHalo = 1.0 - smoothstep(rs * 2.0, rs * 6.0, rEff);

  if (captured < 0.5) {
    vec3  outDir = normalize(vel);

    // ------------------------------------------------------------- the sky
    // The deep-space field, sampled in the ray's deflected direction so a star
    // can lens into an Einstein arc. This is the disc's backdrop — the dark
    // sky that lets the customised disc, ring and accent read exactly as they
    // do in the Appearance preview.
    vec2 sky = vec2(atan(outDir.z, outDir.x), asin(clamp(outDir.y, -1.0, 1.0)));
    float skyGain = uStyle == S_HALO ? 1.75
                  : uStyle == S_INFERNO ? 0.10
                  : uStyle == S_PRISM ? 0.14
                  : 1.0;
    vec3 field = deepSky(sky, uTime) * skyGain;

    if (uStyle == S_HALO) {
      // The reference field is blue and violet with red knots, not the warm
      // Milky-Way tan the other styles use. Simply brightening the shared sky
      // turned it beige, so the hue is remapped: luminance is preserved and
      // the colour is rebuilt cool, with the red emission kept as accents.
      float lum = dot(field, vec3(0.30, 0.59, 0.11));
      vec3  cool = vec3(0.34, 0.46, 1.00) * lum * 1.55;
      vec3  deep = vec3(0.62, 0.30, 0.95) * lum * 0.85;
      vec3  knot = vec3(1.00, 0.28, 0.34) * pow(lum, 2.2) * 2.10;
      float split = warpedFbm(sky * 0.9 + 17.0);
      field = mix(cool, deep, smoothstep(0.40, 0.78, split)) + knot;
    }

    if (uHasScreen > 0.5) {
      // ------------------------------------------------- bend the real screen
      // A clean, single-valued lens for the wallpaper. The full geodesic
      // deflection multiply-images a *photograph* into concentric ghost rings
      // and chrome smears — the "screensaver" artefact — because it folds. A
      // photo needs a mapping that never folds: sample from nearer the shadow
      // by a pull that decreases monotonically with radius, so the desktop is
      // magnified and pushed outward like a lens, with no ring ghosts and no
      // churn. No frame-dragging twist, for the same reason.
      float rr     = max(rPix, rs);
      vec2  dirOut = d / max(rPix, 1.0);
      float pull   = uSuction * rs * 1.7 * exp(-(rr - rs) / (rs * 2.3)) * lensHalo;
      vec3  bent   = sampleScreen(pixel - dirOut * pull);

      // Right around the hole the disc must sit over deep space, exactly like
      // the panel; the bent desktop only takes over in the halo outside the
      // disc, then hands off to the untouched desktop past the influence edge.
      background = mix(bent, field, holeZone);
    } else {
      background = field;
    }
  }

  // --------------------------------------------------------- photon ring
  // Light that orbited the hole one or more times before escaping piles up at
  // the critical impact parameter. It is the brightest, sharpest feature in a
  // real image and it was previously a hairline lost against the disc, so it
  // is reinforced here rather than left to emerge from the march alone.
  // No screen-space reinforcement circle for the realistic styles. The march
  // produces the photon rim itself, hugging the shadow, and any additive
  // circle drawn at rPix ≈ rs cuts through the dim regions below the shadow
  // as a clean drawn outline — the one thing a real image never contains.
  // Halo and Prism keep their explicit rims below because those looks are
  // deliberately stylised rings.

  if (uStyle == S_HALO) {
    // The broad, soft, warm rim that defines the supermassive reference: wide
    // enough to read as a glow around a sphere rather than as an orbit.
    float halo = exp(-pow((rPix - rs * 1.16) / (rs * 0.30), 2.0));
    vec3  warm = mix(vec3(1.00, 0.86, 0.66), uAccent, 0.45);
    disc += warm * halo * 1.35 * uDiscBrightness;
    // A second, fainter shell further out gives the edge depth.
    disc += warm * exp(-pow((rPix - rs * 1.62) / (rs * 0.62), 2.0)) * 0.30;
  }

  if (uStyle == S_PRISM) {
    // Dispersion fringes: the ring splits into coloured rims.
    float f = exp(-pow((rPix - rs * 1.06) / max(rs * 0.075, 1.3), 2.0));
    vec3  split = 0.5 + 0.5 * cos(6.28318 * (rPix / (rs * 0.32) + vec3(0.0, 0.33, 0.67)));
    disc += split * f * 0.85;
  }

  disc     *= lensStrength;
  captured *= lensStrength;

  // Shooting stars streak the sky once the break has taken over. Added to the
  // background so the event horizon still swallows them.
  background += meteorField(vUv, uResolution, uTime) * smoothstep(0.55, 0.95, uGrowth);

  // --------------------------------------------------------------- compose
  // Emission from material in front of the hole stays visible even when the
  // ray is ultimately swallowed — that light never entered the horizon.
  vec3 color = background * (1.0 - captured) + disc;

  // Reinhard roll-off. Without it the disc clips to flat white and every
  // filament in it is lost; the coefficient is tuned so the inner rim still
  // blooms but structure survives all the way into the brightest part.
  // A gentler denominator lets the brightest material run further before it
  // compresses, which widens the gap between the blown-out core of a stream
  // and the dark lane beside it — the high contrast the reference frames have.
  color = color / (1.0 + color * 0.62);
  color *= 1.74;

  float discLum = clamp(dot(disc, vec3(0.30, 0.59, 0.11)) * 2.6, 0.0, 1.0);

  float alpha;
  if (uHasScreen > 0.5) {
    // Opaque over the hole scene (holeZone) and over the bent-desktop halo
    // (lensHalo), so both cover the real screen; past the halo the overlay is
    // transparent and the untouched desktop — icons, windows — shows through.
    alpha = max(max(captured, discLum), max(holeZone, lensHalo));
  } else {
    // VOYNOTE: no porthole, but the lensed sky is kept.
    //
    // BlackHolock paints its whole influence region 62% opaque, because there
    // the hole carries the only patch of deep space and that opacity is what
    // lets its starfield read against the desktop. Copying it here laid a sheet
    // of smoked glass over the board's own sky — a dark halo the width of the
    // influence radius.
    //
    // But dropping the sky entirely threw out the thing that makes this
    // recognisable. Light from behind the hole is *bent*: stars near the
    // silhouette smear into Einstein arcs and the field visibly magnifies as it
    // approaches the photon ring. No painted backdrop reproduces that, because
    // it falls out of the ray march.
    //
    // So the sky is admitted, but only close in, where the deflection is strong
    // enough to be the point. Past ~5 shadow radii the layer goes transparent
    // and the board's own uniform star field takes over. The overlap is not a
    // seam to hide — a lens really does concentrate the background it bends, so
    // stars getting denser and brighter toward the hole is the correct picture.
    float bgLum   = dot(background, vec3(0.30, 0.59, 0.11));
    float lensZone = 1.0 - smoothstep(rs * 1.7, rs * 5.2, rPix);
    float lensedSky = clamp(bgLum * 3.2, 0.0, 1.0) * lensZone;

    alpha = max(max(captured, discLum), lensedSky);
  }

  color = mix(color, vec3(0.0), uBlackout);
  alpha = clamp(max(alpha, uBlackout) * uIntensity, 0.0, 1.0);

  fragColor = vec4(color * alpha, alpha); // premultiplied
}`;

/**
 * A fullscreen triangle.
 *
 * One triangle rather than two: it covers the clip volume with three vertices
 * instead of six and avoids the diagonal seam where two triangles meet, which
 * on some drivers shows as a hairline in heavy fragment work.
 */
const VERTEX = /* glsl */ `#version 300 es
precision highp float;
out vec2 vUv;
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  vUv = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}
`;

/**
 * The knobs the user can turn.
 *
 * Defaults are read from BlackHolock's saved settings rather than invented, so
 * an untouched hole looks like the author's own. Each one maps straight onto a
 * shader uniform — see `render` for what it does physically.
 */
export interface GargantuaSettings {
  /** Overall emission of the accretion disc. */
  discBrightness: number;
  /** Rotation rate. Far above the physical rate on purpose. */
  discSpeed: number;
  /** Viewing angle above the disc plane, in degrees. Near 0 is edge-on. */
  inclination: number;
  /**
   * How lopsided the disc is, 0–1.
   *
   * Relativistic beaming is real and the film deliberately switched it off:
   * with it fully on, one side of the disc all but disappears. At 0 the disc
   * is symmetric and film-accurate; at 1 it is physically complete.
   */
  doppler: number;
  /**
   * Density of the star field the shader bends around the hole.
   *
   * This is *not* the board's backdrop — that is `skyDensity`, drawn everywhere
   * and independent of this object. This one exists to be lensed: it is only
   * composited within about five shadow radii, where the deflection turns stars
   * into arcs and magnifies the field toward the photon ring. Set it to 0 and
   * the hole still works, it just stops bending anything.
   */
  starDensity: number;
  /** Accent tint, as a hex colour. Reaches only the cooler outer material. */
  accent: string;
  /** Overall opacity of the whole object. */
  intensity: number;
  /** How far light spills past its own edges. 0 turns the post chain off. */
  bloom: number;
}

export const DEFAULT_GARGANTUA: GargantuaSettings = {
  discBrightness: 2.0,
  discSpeed: 3.1,
  inclination: 8,
  doppler: 0.48,
  starDensity: 1.05,
  accent: '#FF5733',
  /*
   * Off by default, and that is a bug being contained rather than a taste.
   *
   * With the bloom chain enabled the hole renders as *nothing at all*: the
   * scene pass, the bright pass and the blurs all run, the composite draws over
   * the full canvas, and no pixels arrive. Setting `bloom` to 0 takes the
   * direct path and the hole appears exactly as it should — which is how the
   * fault was isolated, and it is the whole of the evidence so far. Clearing
   * the default framebuffer on both paths and holding the VAO across the chain
   * were both real defects and neither was the one.
   *
   * The slider still reaches it, so the halo is one drag away for anyone who
   * wants to look; what is not acceptable is shipping a default under which the
   * board's most recognisable object is invisible. Tracked in DEVAM.md.
   */
  bloom: 0,
  /*
   * The one value deliberately *not* copied from BlackHolock's settings.
   *
   * Saved there as 0.4, and correct there: `uIntensity` scales the final alpha,
   * and that app composites the hole over a lit desktop, where 0.4 reads as a
   * translucent object hanging in front of your work. This board is black.
   * Multiplying alpha against black does not make the hole translucent, it
   * makes it dim — at 0.4 it all but disappeared. Everything else in the grade
   * is the author's; this is on a slider if they want it back.
   */
  intensity: 0.9,
};

/** Everything the layer needs to place and grade the hole for one frame. */
export interface GargantuaFrame {
  /**
   * Centre in CSS pixels, relative to the layer's own canvas, measured from
   * the **top-left** like every other DOM coordinate. The flip into GL's
   * y-up space happens in `render`, once, rather than at each call site.
   */
  centerX: number;
  centerY: number;
  /** Shadow radius in CSS pixels. */
  radius: number;
  /** Seconds since start. */
  time: number;
  /** Raised while a note is being dragged into it, so the target flares. */
  armed: boolean;
  /** Honour `prefers-reduced-motion`: freezes the disc. */
  reduceMotion: boolean;
  /** The user's grade. */
  settings: GargantuaSettings;
}

/** How far past the shadow the effect paints, as a multiple of the radius. */
export const GARGANTUA_INFLUENCE = 8;


/* ------------------------------------------------------------------ */
/* Bloom                                                               */
/* ------------------------------------------------------------------ */

/**
 * Bloom, ported from BlackHolock's post chain.
 *
 * Emissive renders live or die on this. Without it a bright accretion disc is
 * just a pale shape; with it, light spills past its own edges the way it does
 * through a real lens, and the disc reads as something genuinely luminous
 * rather than something merely light-coloured. It is the last visible gap
 * between this hole and the one in the desktop app.
 *
 *   scene ─▶ bright pass (½) ─▶ blur H,V ────────┐
 *                            ─▶ blur H,V (¼) ────┤
 *   scene ──────────────────────────────────────▶ composite
 *
 * Two blur scales rather than one: the tight pass gives the disc its crisp
 * halo, the wide pass the ambient glow that sells the scale of the object.
 *
 * Everything is premultiplied, which matters here more than usual — the layer
 * has to stay perfectly transparent where nothing is drawn, and bloom must
 * spread *alpha* as well as colour or the halo would be invisible against the
 * board behind it.
 */
const QUAD_VERTEX = /* glsl */ `#version 300 es
precision highp float;
out vec2 vUv;
void main() {
  vec2 v = vec2((gl_VertexID == 1) ? 3.0 : -1.0, (gl_VertexID == 2) ? 3.0 : -1.0);
  vUv = v * 0.5 + 0.5;
  gl_Position = vec4(v, 0.0, 1.0);
}`;

/**
 * Bright pass with a soft knee. A hard threshold makes bloom pop on and off as
 * brightness crosses the line, which flickers badly on a rotating disc.
 */
const BRIGHT_FRAGMENT = /* glsl */ `#version 300 es
precision highp float;
uniform sampler2D uSource;
uniform float uThreshold;
uniform float uKnee;
in vec2 vUv;
out vec4 fragColor;
void main() {
  vec4 src = texture(uSource, vUv);
  float luma = dot(src.rgb, vec3(0.2126, 0.7152, 0.0722));
  float soft = clamp(luma - uThreshold + uKnee, 0.0, 2.0 * uKnee);
  soft = soft * soft / (4.0 * uKnee + 1e-5);
  float contribution = max(soft, luma - uThreshold) / max(luma, 1e-5);
  fragColor = src * clamp(contribution, 0.0, 1.0);
}`;

/** Separable Gaussian, five bilinear taps standing in for nine. */
const BLUR_FRAGMENT = /* glsl */ `#version 300 es
precision highp float;
uniform sampler2D uSource;
uniform vec2 uDirection;
in vec2 vUv;
out vec4 fragColor;
void main() {
  const float o1 = 1.3846153846;
  const float o2 = 3.2307692308;
  const float w0 = 0.2270270270;
  const float w1 = 0.3162162162;
  const float w2 = 0.0702702703;
  vec4 sum = texture(uSource, vUv) * w0;
  sum += texture(uSource, vUv + uDirection * o1) * w1;
  sum += texture(uSource, vUv - uDirection * o1) * w1;
  sum += texture(uSource, vUv + uDirection * o2) * w2;
  sum += texture(uSource, vUv - uDirection * o2) * w2;
  fragColor = sum;
}`;

const COMPOSITE_FRAGMENT = /* glsl */ `#version 300 es
precision highp float;
uniform sampler2D uScene;
uniform sampler2D uBloomTight;
uniform sampler2D uBloomWide;
uniform float uBloomStrength;
in vec2 vUv;
out vec4 fragColor;
float dither(vec2 pixel) {
  return fract(52.9829189 * fract(dot(pixel, vec2(0.06711056, 0.00583715))));
}
void main() {
  vec4 scene = texture(uScene, vUv);
  vec4 bloom = texture(uBloomTight, vUv) * 0.62 + texture(uBloomWide, vUv) * 0.38;
  vec4 result = scene + bloom * uBloomStrength;
  // Alpha can exceed 1 once bloom is added; colour is premultiplied, so it has
  // to be clamped against the same ceiling or the halo picks up a tint.
  result.a = min(result.a, 1.0);
  result.rgb = min(result.rgb, vec3(result.a));
  result.rgb += (dither(gl_FragCoord.xy) - 0.5) / 255.0;
  fragColor = result;
}`;

interface Target {
  fbo: WebGLFramebuffer;
  texture: WebGLTexture;
  width: number;
  height: number;
}

class BloomPipeline {
  private bright: WebGLProgram | null;
  private blur: WebGLProgram | null;
  private composite: WebGLProgram | null;

  private scene: Target | null = null;
  private half: [Target, Target] | null = null;
  private quarter: [Target, Target] | null = null;

  private width = 0;
  private height = 0;

  /** How much bloom to add. 0 skips the whole chain. */
  strength = 0.15;

  constructor(
    private readonly gl: WebGL2RenderingContext,
    build: (vertex: string, fragment: string) => WebGLProgram | null,
  ) {
    this.bright = build(QUAD_VERTEX, BRIGHT_FRAGMENT);
    this.blur = build(QUAD_VERTEX, BLUR_FRAGMENT);
    this.composite = build(QUAD_VERTEX, COMPOSITE_FRAGMENT);
  }

  get supported(): boolean {
    return this.bright !== null && this.blur !== null && this.composite !== null;
  }

  private makeTarget(width: number, height: number): Target {
    const gl = this.gl;
    const texture = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    // Linear, so the blur's half-texel taps get hardware filtering for free.
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    const fbo = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);

    return { fbo, texture, width, height };
  }

  private resize(width: number, height: number): void {
    if (width === this.width && height === this.height && this.scene) return;
    this.release();

    this.width = width;
    this.height = height;

    const hw = Math.max(1, width >> 1);
    const hh = Math.max(1, height >> 1);
    const qw = Math.max(1, width >> 2);
    const qh = Math.max(1, height >> 2);

    this.scene = this.makeTarget(width, height);
    this.half = [this.makeTarget(hw, hh), this.makeTarget(hw, hh)];
    this.quarter = [this.makeTarget(qw, qh), this.makeTarget(qw, qh)];
  }

  /**
   * Point rendering at the offscreen scene buffer.
   *
   * Returns false when bloom is off or unavailable, in which case the caller
   * draws straight to the canvas exactly as before.
   */
  begin(width: number, height: number): boolean {
    if (!this.supported || this.strength <= 0) return false;
    const gl = this.gl;
    this.resize(width, height);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.scene!.fbo);
    gl.viewport(0, 0, width, height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    return true;
  }

  /**
   * Point back at the scene buffer.
   *
   * `begin` binds the offscreen target, but the caller then clears the *canvas*
   * — which requires binding the default framebuffer and would otherwise leave
   * the scene pass drawing straight to the screen and the chain compositing an
   * empty buffer over it.
   */
  retarget(): void {
    if (!this.scene) return;
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.scene.fbo);
    gl.viewport(0, 0, this.width, this.height);
  }

  /** Run the chain and composite to the canvas. */
  finish(): void {
    const gl = this.gl;
    if (!this.scene || !this.half || !this.quarter) return;

    // The whole chain replaces rather than blends; blending is only for the
    // final composite onto the page.
    gl.disable(gl.BLEND);

    const draw = (program: WebGLProgram, target: Target | null) => {
      if (target) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo);
        gl.viewport(0, 0, target.width, target.height);
      } else {
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.viewport(0, 0, this.width, this.height);
      }
      gl.useProgram(program);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };

    const bindSource = (program: WebGLProgram, name: string, texture: WebGLTexture, unit: number) => {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      const location = gl.getUniformLocation(program, name);
      if (location) gl.uniform1i(location, unit);
    };

    // --- bright pass, into half[0] --------------------------------
    gl.useProgram(this.bright!);
    bindSource(this.bright!, 'uSource', this.scene.texture, 0);
    gl.uniform1f(gl.getUniformLocation(this.bright!, 'uThreshold'), 0.6);
    gl.uniform1f(gl.getUniformLocation(this.bright!, 'uKnee'), 0.35);
    draw(this.bright!, this.half[0]);

    // --- tight blur, half res -------------------------------------
    const blurInto = (from: Target, to: Target, dx: number, dy: number) => {
      gl.useProgram(this.blur!);
      bindSource(this.blur!, 'uSource', from.texture, 0);
      gl.uniform2f(gl.getUniformLocation(this.blur!, 'uDirection'), dx / from.width, dy / from.height);
      draw(this.blur!, to);
    };

    blurInto(this.half[0], this.half[1], 1, 0);
    blurInto(this.half[1], this.half[0], 0, 1);

    // --- wide blur, quarter res -----------------------------------
    blurInto(this.half[0], this.quarter[0], 1, 0);
    blurInto(this.quarter[0], this.quarter[1], 0, 1);
    blurInto(this.quarter[1], this.quarter[0], 1, 0);

    // --- composite ------------------------------------------------
    gl.useProgram(this.composite!);
    bindSource(this.composite!, 'uScene', this.scene.texture, 0);
    bindSource(this.composite!, 'uBloomTight', this.half[0].texture, 1);
    bindSource(this.composite!, 'uBloomWide', this.quarter[0].texture, 2);
    gl.uniform1f(gl.getUniformLocation(this.composite!, 'uBloomStrength'), this.strength);

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    draw(this.composite!, null);
  }

  private release(): void {
    const gl = this.gl;
    for (const target of [this.scene, ...(this.half ?? []), ...(this.quarter ?? [])]) {
      if (!target) continue;
      gl.deleteFramebuffer(target.fbo);
      gl.deleteTexture(target.texture);
    }
    this.scene = null;
    this.half = null;
    this.quarter = null;
  }

  dispose(): void {
    const gl = this.gl;
    this.release();
    if (this.bright) gl.deleteProgram(this.bright);
    if (this.blur) gl.deleteProgram(this.blur);
    if (this.composite) gl.deleteProgram(this.composite);
    this.bright = null;
    this.blur = null;
    this.composite = null;
  }
}

/** `#rrggbb` to channels. Local so this module stays free of package imports. */
function hexToRgb(hex: string): { r: number; g: number; b: number } {
  let h = hex.replace('#', '');
  if (h.length === 3) h = h[0]! + h[0]! + h[1]! + h[1]! + h[2]! + h[2]!;
  const value = Number.parseInt(h.slice(0, 6), 16);
  if (Number.isNaN(value)) return { r: 255, g: 87, b: 51 };
  return { r: (value >> 16) & 255, g: (value >> 8) & 255, b: value & 255 };
}

export class GargantuaLayer {
  private gl: WebGL2RenderingContext | null = null;
  private program: WebGLProgram | null = null;
  private uniforms = new Map<string, WebGLUniformLocation | null>();
  private vao: WebGLVertexArrayObject | null = null;
  private post: BloomPipeline | null = null;

  /** Cached so the drawing buffer is only resized when it actually changes. */
  private width = 0;
  private height = 0;

  constructor(private readonly canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', {
      alpha: true,
      antialias: false,
      // The shader writes premultiplied alpha, so the compositor must be told
      // — otherwise the halo is drawn twice and the hole gets a bright fringe.
      premultipliedAlpha: true,
      depth: false,
      stencil: false,
      powerPreference: 'low-power',
    });
    if (!gl) return;

    this.gl = gl;
    this.program = this.build(gl);
    this.vao = gl.createVertexArray();
    this.post = new BloomPipeline(gl, (vertex, fragment) => this.link(gl, vertex, fragment));
  }

  /** False when WebGL2 is unavailable, so the caller can fall back. */
  get supported(): boolean {
    return this.gl !== null && this.program !== null;
  }

  private build(gl: WebGL2RenderingContext): WebGLProgram | null {
    return this.link(gl, VERTEX, PREAMBLE + FRAGMENT);
  }

  private link(
    gl: WebGL2RenderingContext,
    vertexSource: string,
    fragmentSource: string,
  ): WebGLProgram | null {
    const vertex = this.compile(gl, gl.VERTEX_SHADER, vertexSource);
    const fragment = this.compile(gl, gl.FRAGMENT_SHADER, fragmentSource);
    if (!vertex || !fragment) return null;

    const program = gl.createProgram();
    gl.attachShader(program, vertex);
    gl.attachShader(program, fragment);
    gl.linkProgram(program);

    // The shaders are linked into the program and are of no further use; the
    // driver keeps them alive until it is deleted.
    gl.deleteShader(vertex);
    gl.deleteShader(fragment);

    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      gl.deleteProgram(program);
      return null;
    }

    return program;
  }

  private compile(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader | null {
    const shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      gl.deleteShader(shader);
      return null;
    }
    return shader;
  }

  private location(name: string): WebGLUniformLocation | null {
    const cached = this.uniforms.get(name);
    if (cached !== undefined) return cached;
    const found = this.gl!.getUniformLocation(this.program!, name);
    this.uniforms.set(name, found);
    return found;
  }

  private set1f(name: string, value: number): void {
    const location = this.location(name);
    if (location) this.gl!.uniform1f(location, value);
  }

  /**
   * Draw one frame.
   *
   * `cssWidth`/`cssHeight` are the layer's own size; the caller has already
   * decided where that box sits on the page.
   */
  render(cssWidth: number, cssHeight: number, dpr: number, frame: GargantuaFrame): void {
    const gl = this.gl;
    const program = this.program;
    if (!gl || !program) return;

    /*
     * A hard pixel budget, and it is not optional.
     *
     * Every pixel here runs a forty-step geodesic integration with fractal
     * noise sampled inside the loop. Cost is therefore *linear in area*, and
     * the area is whatever slice of the viewport the hole's influence covers —
     * which, once you are close to it, is the entire screen. Rendered at the
     * display's own ratio that is a couple of million pixels a frame and the
     * tab stops responding, which is exactly what happened the first time this
     * was wired up.
     *
     * So the drawing buffer is capped by total pixels rather than by ratio, and
     * CSS scales the result up. Gargantua is a soft, glowing, out-of-focus
     * object; there is no fine detail for the extra samples to resolve, and the
     * upscale is invisible. What it buys is a frame cost that stays flat no
     * matter how much of the screen the hole fills.
     */
    const BUDGET = 240_000;
    const area = Math.max(1, cssWidth * cssHeight);
    const scale = Math.min(dpr, 1.5, Math.sqrt(BUDGET / area));

    const width = Math.max(1, Math.round(cssWidth * scale));
    const height = Math.max(1, Math.round(cssHeight * scale));

    if (width !== this.width || height !== this.height) {
      this.canvas.width = width;
      this.canvas.height = height;
      this.width = width;
      this.height = height;
    }

    // With bloom on, the hole is drawn into an offscreen buffer and the post
    // chain composites it; otherwise it goes straight to the canvas.
    if (this.post) this.post.strength = frame.settings.bloom;
    const offscreen = this.post?.begin(width, height) ?? false;

    /*
     * Clear the canvas either way.
     *
     * This used to happen only on the direct path, on the reasoning that the
     * bloom chain ends by compositing over the whole canvas anyway. It does
     * not: the composite is a *blend* (`ONE, ONE_MINUS_SRC_ALPHA`), so it adds
     * to whatever is already in the buffer rather than replacing it. Whether
     * that mattered depended on a detail nobody should have to rely on —
     * whether the browser had recycled the drawing buffer since the last frame.
     * Clearing costs one call and removes the dependency.
     */
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, width, height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);

    // The offscreen path re-binds its own target immediately below; the clear
    // above was aimed at the canvas, which is what the chain will composite to.
    if (offscreen) this.post!.retarget();

    gl.useProgram(program);
    gl.bindVertexArray(this.vao);

    gl.uniform2f(this.location('uResolution')!, width, height);
    /*
     * Flip Y.
     *
     * The vertex shader builds `vUv` from `gl_VertexID` in clip space, so
     * `vUv.y` is 0 at the *bottom* of the drawing buffer and the `pixel`
     * coordinate the fragment shader works in is y-up. Every coordinate on this
     * side of the boundary is y-down, because that is what the DOM and the
     * viewport use.
     *
     * BlackHolock never had to reconcile the two: its hole sits at the centre
     * of the screen, where flipping about the midpoint is the identity. Here
     * the hole is placed anywhere the user drops it, and the unflipped centre
     * mirrored it about the middle of its own box — so dragging it upward moved
     * the drawn hole *down*, and the disc's lensed arc, which belongs above the
     * shadow, was rendered below it. One bug, and it read as two: "the hole
     * will not move up" and "the inclination control is wrong".
     */
    gl.uniform2f(
      this.location('uCenter')!,
      frame.centerX * scale,
      height - frame.centerY * scale,
    );
    this.set1f('uRadius', frame.radius * scale);
    this.set1f('uTime', frame.time);
    // `uGrowth` gates the meteor shower, which belongs to BlackHolock's break
    // screen and would be pure noise on a notes board.
    this.set1f('uGrowth', 0);
    this.set1f('uBlackout', 0);
    this.set1f('uHasScreen', 0);
    this.set1f('uReducedMotion', frame.reduceMotion ? 1 : 0);

    /*
     * The grade below defaults to the one the author actually settled on in
     * BlackHolock, read out of that app's saved settings, and is otherwise
     * whatever the user has since dialled in here.
     *
     * Worth naming what each value does, because the combination is a
     * deliberate look rather than a set of arbitrary numbers:
     *
     *  - **Accent** tints only the cooler outer material; the inner rim stays
     *    near white, because anything hot enough to orbit that close radiates
     *    white whatever it is made of.
     *  - **Disc brightness** drives the emission into the tone-map roll-off, so
     *    bright streams blow out while the lanes between them stay dark. That
     *    contrast is what makes the disc read as churning matter.
     *  - **Speed** is far faster than a hundred-million-solar-mass hole would
     *    truly turn. At the physical rate the disc looks like a photograph.
     *  - **Doppler** is the asymmetry the film switched off. See the type.
     */
    const grade = frame.settings;
    const accent = this.location('uAccent');
    if (accent) {
      const { r, g: gg, b } = hexToRgb(grade.accent);
      gl.uniform3f(accent, r / 255, gg / 255, b / 255);
    }

    this.set1f('uDiscBrightness', grade.discBrightness);
    this.set1f('uDiscSpeed', grade.discSpeed);
    this.set1f('uInclination', grade.inclination);
    this.set1f('uDoppler', grade.doppler);
    this.set1f('uStarDensity', grade.starDensity);
    // Full opacity while a note hovers over it, so the target visibly flares.
    this.set1f('uIntensity', frame.armed ? 1 : grade.intensity);
    this.set1f('uNebula', 0);
    // 1.2 as saved. It only bites when a screen texture is bound, which it
    // never is here, but carrying the value keeps the grade honest.
    this.set1f('uSuction', 1.2);
    // Style 0 — the classic Interstellar grade, as saved.
    this.set1f('uStyle', 0);

    // Premultiplied source, so `ONE` rather than `SRC_ALPHA`. Into the
    // offscreen buffer nothing is behind it, so blending is off there.
    if (offscreen) {
      gl.disable(gl.BLEND);
    } else {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    /*
     * The VAO stays bound through the post chain.
     *
     * Every program here draws a full-screen triangle from `gl_VertexID` with
     * no attributes, so in principle the default VAO would do. In practice
     * unbinding between the scene pass and the chain leaves the driver drawing
     * the chain against a different vertex-array state than the one the
     * programs were validated with, and the result is silent: no error, no
     * pixels. Binding once around the whole sequence removes the question.
     */
    if (offscreen) this.post!.finish();

    gl.bindVertexArray(null);
  }

  dispose(): void {
    const gl = this.gl;
    if (!gl) return;
    this.post?.dispose();
    this.post = null;
    if (this.program) gl.deleteProgram(this.program);
    if (this.vao) gl.deleteVertexArray(this.vao);
    this.program = null;
    this.vao = null;
    this.gl = null;
    this.uniforms.clear();
  }
}
