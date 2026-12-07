// Start moving through the point cloud immediately after readiness. Give the
// camera a short lead before colored geometry grows in, preserving both poses.
export const HERO_CAMERA_INTRO = { delayMs: 0, durationMs: 3200, revealLeadMs: 250, height: 1.8, setback: 0.16 };
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
// A small starting velocity makes movement visible on the very first frames;
// the quintic ramp still softens acceleration and comes to a gentle full stop.
const smooth = t => .84 * (t * t * t * (t * (6 * t - 15) + 10)) + .16 * (1 - (1 - t) ** 3);
// Scrolling down during the intro plays it faster. Input is measured in scroll
// pixels, converted to milliseconds of animation, and fed in over drainMs.
// maxPendingMs bounds how far one flick can run ahead; keeping on scrolling
// tops it up. finishMs is past the longest configurable intro, for End.
export const HERO_INTRO_BOOST = { wheelMsPerPx: 1, touchMsPerPx: 1.5, lineHeightPx: 16, arrowPx: 120, drainMs: 120, maxPendingMs: 800, finishMs: 60000 };
// The clock both intro animations read. It is real time plus whatever boost has
// drained so far, so it never jumps or runs backwards. Draining happens in
// now(): call it once per frame and share the result.
export function createIntroClock({ drainMs = HERO_INTRO_BOOST.drainMs, maxPendingMs = HERO_INTRO_BOOST.maxPendingMs } = {}) {
  let lastReal = null;
  let extra = 0;
  let pending = 0;
  return {
    start(realNow) { lastReal = realNow; extra = 0; pending = 0; },
    boost(ms) {
      if (lastReal === null || !Number.isFinite(ms) || ms <= 0) return;
      // The cap limits what scrolling adds; it never cuts a finish() short.
      pending = Math.max(pending, Math.min(maxPendingMs, pending + ms));
    },
    finish() {
      if (lastReal !== null) pending = HERO_INTRO_BOOST.finishMs;
    },
    now(realNow) {
      if (lastReal === null) return realNow;
      const dt = Math.max(0, realNow - lastReal);
      const take = pending * (1 - Math.exp(-dt / drainMs));
      pending -= take;
      extra += take;
      lastReal += dt;
      return lastReal + extra;
    },
  };
}
export function createHeroCameraIntro({ bodyOrigin, position, scale, finalPose, durationMs = HERO_CAMERA_INTRO.durationMs, enabled = true }) {
  durationMs = Number.isFinite(durationMs) ? Math.max(1000, Math.min(10000, durationMs)) : HERO_CAMERA_INTRO.durationMs;
  const body = bodyOrigin.map((v, i) => v * scale + position[i]);
  const horizontal = [finalPose.position[0] - body[0], 0, finalPose.position[2] - body[2]];
  const length = Math.hypot(horizontal[0], horizontal[2]) || 1;
  const top = [body[0] + horizontal[0]/length * HERO_CAMERA_INTRO.setback * scale,
    body[1] - HERO_CAMERA_INTRO.height * scale,
    body[2] + horizontal[2]/length * HERO_CAMERA_INTRO.setback * scale];
  // Approach the endpoint without crossing it: the arc retains its height, but
  // no position axis overshoots and reverses direction before landing.
  const control = [finalPose.position[0], body[1] - 1.1*scale, finalPose.position[2]];
  const initialPose = enabled ? { position: top, lookAt: body } : finalPose;
  let startTime = null;
  let finished = !enabled;
  return {
    initialPose,
    start(now) { startTime = now; },
    get active() { return startTime !== null && !finished; },
    update(now, scrollPose = finalPose, scrollProgress = 0) {
      if (finished || startTime === null) return scrollPose;
      const t = Math.max(0, Math.min(1, (now - startTime - HERO_CAMERA_INTRO.delayMs) / durationMs));
      if (t === 1 || scrollProgress >= .015) { finished = true; return scrollPose; }
      const eased = smooth(t);
      return {
        position: mix(mix(top, control, eased), mix(control, finalPose.position, eased), eased),
        lookAt: mix(body, finalPose.lookAt, eased),
      };
    },
  };
}
