import { HERO_OVERLAYS, overlayOpacity, overlayBackground, backdropColor } from './splat-overlay-core.mjs?v=7';
import { GRAIN_TILE, createGrainLoop, grainOffsets, grainPixelRatio, grainTileSvg } from './film-grain-core.mjs?v=5';

const portfolioDiagnostics = window.__portfolioDiagnostics;

const year = document.querySelector("#year");

if (year) {
  year.textContent = new Date().getFullYear();
}

// Hairline glow: the page's own divider lines (section rules, fact and skill
// rows, the experience timeline) catch a soft highlight where the cursor is
// closest to them. Lines declare themselves with data-glow-line="top|bottom" or,
// for the timeline rail, "rail". Each one gets two custom properties:
//   --glow-pos  where along the line the highlight sits (px from its start)
//   --glow-a    how strong it is, fading with perpendicular distance
// CSS draws the highlight, so this only reads rects and writes numbers.
const LINE_GLOW_REACH = 140;

const lineGlowAlpha = (distance, reach = LINE_GLOW_REACH) => {
  const t = Math.max(0, 1 - Math.abs(distance) / reach);
  return t * t;
};

const initLineGlow = () => {
  if (!window.matchMedia("(hover: hover) and (pointer: fine)").matches) {
    return;
  }

  const lines = [...document.querySelectorAll("[data-glow-line]")];

  if (!lines.length) {
    return;
  }

  const applied = new Map();
  let pointerX = 0;
  let pointerY = 0;
  let hasPointer = false;
  let frame = null;

  const write = (line, pos, alpha) => {
    const roundedAlpha = Math.round(alpha * 1000) / 1000;
    const roundedPos = Math.round(pos);
    const previous = applied.get(line);

    if (previous && previous.alpha === roundedAlpha && (roundedAlpha === 0 || previous.pos === roundedPos)) {
      return;
    }

    applied.set(line, { pos: roundedPos, alpha: roundedAlpha });
    line.style.setProperty("--glow-a", String(roundedAlpha));

    if (roundedAlpha > 0) {
      line.style.setProperty("--glow-pos", `${roundedPos}px`);
    }
  };

  const update = () => {
    frame = null;
    const paused = portfolioDiagnostics?.flags.glowPaused;
    const started = portfolioDiagnostics ? performance.now() : 0;

    // Read every rect first, then write, so the property writes never force a
    // layout between reads.
    const measured = lines.map((line) => {
      if (!hasPointer || paused) {
        return [line, 0, 0];
      }

      const rect = line.getBoundingClientRect();
      const kind = line.dataset.glowLine;

      if (kind === "rail") {
        const railX = rect.left + Number(line.dataset.glowOffset || 0);
        const inside = pointerY >= rect.top - LINE_GLOW_REACH && pointerY <= rect.bottom + LINE_GLOW_REACH;

        return [line, pointerY - rect.top, inside ? lineGlowAlpha(pointerX - railX) : 0];
      }

      const lineY = kind === "bottom" ? rect.bottom : rect.top;
      const inside = pointerX >= rect.left - LINE_GLOW_REACH && pointerX <= rect.right + LINE_GLOW_REACH;

      return [line, pointerX - rect.left, inside ? lineGlowAlpha(pointerY - lineY) : 0];
    });

    measured.forEach(([line, pos, alpha]) => write(line, pos, alpha));
    portfolioDiagnostics?.sample("line.glow", started);
  };

  const request = () => {
    if (frame === null) {
      frame = requestAnimationFrame(update);
    }
  };

  window.addEventListener("pointermove", (event) => {
    pointerX = event.clientX;
    pointerY = event.clientY;
    hasPointer = true;
    request();
  }, { passive: true });

  window.addEventListener("scroll", () => {
    if (hasPointer) request();
  }, { passive: true });

  document.documentElement.addEventListener("pointerleave", () => {
    hasPointer = false;
    request();
  });
};

// The hero splat's scale, render mode and shader effects are baked in at load
// for portrait phones vs everything else, and the renderer's static mode keeps
// scene transforms in GPU data that cannot be rescaled live. So a touch device
// rotated across that breakpoint reloads, saving its reading position; the
// inline script in index.html skips the intro on that load and the position is
// restored below. Desktop windows resized across 700px are left alone.
const ROTATE_RESTORE_KEY = "portfolioRotateRestore";
const rotateRestore = window.__portfolioRotateRestore || null;

const rotateAnchors = () => [
  document.querySelector("#hero-scroll-track"),
  ...document.querySelectorAll("main section[id], #contact"),
].filter(Boolean);

// Layout position, ignoring transforms: the content below the hero slides up
// with a scroll-linked transform, so its on-screen offset depends on where the
// page is scrolled when measured (at the top, right after a reload).
const layoutTop = (element) => {
  let top = 0;
  for (let node = element; node; node = node.offsetParent) top += node.offsetTop;
  return top;
};

const captureRotatePosition = () => {
  const y = window.scrollY;
  let anchor = null;
  for (const element of rotateAnchors()) {
    const top = layoutTop(element);
    if (top <= y + 1) anchor = { element, top };
  }
  if (!anchor) return { id: null, fraction: 0 };
  const height = Math.max(1, anchor.element.offsetHeight);
  return {
    id: anchor.element.id,
    fraction: Math.min(1, Math.max(0, (y - anchor.top) / height)),
  };
};

const restoreRotatePosition = () => {
  if (!rotateRestore?.id) return;
  const element = document.getElementById(rotateRestore.id);
  if (!element) return;
  const top = layoutTop(element);
  // `instant`: html has scroll-behavior: smooth, and a smooth jump this long is
  // cut short by the layout still settling.
  window.scrollTo({
    top: top + rotateRestore.fraction * element.offsetHeight,
    behavior: "instant",
  });
};

if (rotateRestore) {
  // The reload can start while the rotation is still resizing the viewport, and
  // the hero's height is in viewport units, so offsets keep moving for a moment
  // (as do images and fonts). Re-apply on load and on resizes for a short while,
  // and stop as soon as the visitor scrolls themselves.
  let restoring = true;
  const stopRestoring = () => {
    restoring = false;
    window.removeEventListener("resize", reapply);
  };
  const reapply = () => {
    if (restoring) restoreRotatePosition();
  };
  restoreRotatePosition();
  window.addEventListener("resize", reapply, { passive: true });
  if (document.readyState === "complete") reapply();
  else window.addEventListener("load", reapply, { once: true });
  for (const type of ["touchstart", "wheel", "keydown", "pointerdown"]) {
    window.addEventListener(type, stopRestoring, { once: true, passive: true });
  }
  setTimeout(() => {
    reapply();
    stopRestoring();
  }, 2000);
}

if (window.matchMedia("(pointer: coarse)").matches) {
  const orientationBreakpoint = window.matchMedia("(max-width: 700px)");
  let reloading = false;
  // By the time the breakpoint reports a change the page may already have been
  // laid out (and its scroll clamped) for the new orientation, so the latest
  // position is kept per layout and the one from the layout being left is used.
  const isPortraitWidth = () => window.innerWidth <= 700;
  const snapshots = { [isPortraitWidth()]: captureRotatePosition() };
  window.addEventListener(
    "scroll",
    () => {
      snapshots[isPortraitWidth()] = captureRotatePosition();
    },
    { passive: true },
  );
  orientationBreakpoint.addEventListener?.("change", () => {
    if (reloading) return;
    reloading = true;
    try {
      const previous = snapshots[!orientationBreakpoint.matches];
      if (previous) sessionStorage.setItem(ROTATE_RESTORE_KEY, JSON.stringify(previous));
    } catch (error) {}
    // Otherwise the browser restores this layout's scroll offset after the
    // reload, on top of the position restored above.
    if ("scrollRestoration" in history) history.scrollRestoration = "manual";
    window.scrollTo({ top: 0, behavior: "instant" });
    window.location.reload();
  });
}

const DEBUG_SPLAT = new URLSearchParams(window.location.search).has("debugSplat");
const DEBUG_SPLAT_PERF = new URLSearchParams(window.location.search).has("perfSplat");
const DEBUG_VIEWPORT = new URLSearchParams(window.location.search).has(
  "debugViewport",
);
const DEBUG_SPLAT_LOAD = new URLSearchParams(window.location.search).has(
  "debugSplatLoad",
);
// ?splatPixelRatio=1.25 renders the hero at a different resolution for one page
// load, so the mobile ceiling can be compared on a real handset without a deploy.
const DEBUG_SPLAT_PIXEL_RATIO = Number(
  new URLSearchParams(window.location.search).get("splatPixelRatio"),
);
const DEBUG_STEPNOTE_SPLAT = new URLSearchParams(window.location.search).has(
  "debugStepNoteSplat",
);
const DEBUG_STEPNOTE_SPLAT_ASSET = new URLSearchParams(window.location.search).get(
  "stepNoteSplat",
);
const DEBUG_HERO_TRANSITION = new URLSearchParams(window.location.search).has(
  "debugHeroTransition",
);
const DEBUG_HERO_PARALLAX = new URLSearchParams(window.location.search).has(
  "debugHeroParallax",
);
const DEBUG_WATONOMOUS_VIDEO = new URLSearchParams(window.location.search).has(
  "debugWatonomousVideo",
);
const DEBUG_PROJECT_VIDEO_PARAM = new URLSearchParams(window.location.search).get(
  "debugProjectVideo",
);
const DEBUG_PROJECT_VIDEO =
  DEBUG_PROJECT_VIDEO_PARAM !== null && DEBUG_PROJECT_VIDEO_PARAM !== "false";
const DEBUG_PROJECT_VIDEO_ID =
  DEBUG_PROJECT_VIDEO && DEBUG_PROJECT_VIDEO_PARAM ? DEBUG_PROJECT_VIDEO_PARAM : null;

const splatLoadDebug = {
  startedAt: performance.now(),
  viewer: null,
  manualRendering: null,
  treeReady: false,
  postTreeSortComplete: false,
  effectivePixelRatio: null,
  updateCalls: 0,
  renderChecks: 0,
  renders: 0,
  lastShouldRender: null,
  events: [],
  refreshPanel: () => {},
};

const recordSplatLoadDebug = (name, details = "", refresh = true) => {
  if (!DEBUG_SPLAT_LOAD) {
    return;
  }

  splatLoadDebug.events.push({
    name,
    details,
    time: performance.now() - splatLoadDebug.startedAt,
  });

  if (splatLoadDebug.events.length > 28) {
    splatLoadDebug.events.shift();
  }

  if (refresh) {
    splatLoadDebug.refreshPanel();
  }
};

const initIOSChromeStableMobileUI = () => {
  const isIOSChrome =
    /CriOS\//.test(navigator.userAgent) &&
    /iPhone|iPod/.test(navigator.userAgent);
  const isAndroidChrome =
    /Android/.test(navigator.userAgent) &&
    /Chrome\//.test(navigator.userAgent) &&
    /Mobile/.test(navigator.userAgent) &&
    !/EdgA|OPR\//.test(navigator.userAgent);

  if (isIOSChrome) {
    document.documentElement.classList.add("is-ios-chrome");
  }

  if (isIOSChrome || isAndroidChrome) {
    document.documentElement.classList.add("is-mobile-chrome");
  }
};

const initViewportDebug = () => {
  if (!DEBUG_VIEWPORT) {
    return;
  }

  const viewport = window.visualViewport;
  const dock = document.querySelector(".site-header");
  const loader = document.querySelector(".splat-loader");
  const panel = document.createElement("pre");
  const chromeVersion = navigator.userAgent.match(/CriOS\/([\d.]+)/)?.[1] || "not CriOS";
  let minimumVisualHeight = Number.POSITIVE_INFINITY;
  let maximumVisualHeight = 0;
  let pendingFrame = 0;
  let latestEvent = "init";

  panel.setAttribute("aria-hidden", "true");
  panel.style.cssText = [
    "position:fixed",
    "top:max(8px, env(safe-area-inset-top))",
    "left:8px",
    "z-index:2147483647",
    "width:224px",
    "margin:0",
    "padding:8px 10px",
    "pointer-events:none",
    "border:1px solid rgba(255,255,255,.34)",
    "border-radius:10px",
    "background:rgba(0,0,0,.82)",
    "box-shadow:0 8px 28px rgba(0,0,0,.4)",
    "color:#fff",
    "font:600 10px/1.35 ui-monospace,SFMono-Regular,Menlo,monospace",
    "letter-spacing:0",
    "white-space:pre-wrap",
  ].join(";");
  document.body.append(panel);

  const round = (value) => Math.round(value * 10) / 10;
  const rectFor = (element) => {
    if (!element) {
      return null;
    }

    const rect = element.getBoundingClientRect();
    return {
      top: round(rect.top),
      bottom: round(rect.bottom),
      height: round(rect.height),
    };
  };

  const render = () => {
    pendingFrame = 0;
    const visualHeight = viewport?.height ?? window.innerHeight;
    const visualTop = viewport?.offsetTop ?? 0;
    const visualBottom = visualTop + visualHeight;
    const bottomOcclusion = Math.max(
      0,
      window.innerHeight - visualBottom,
    );
    const dockRect = rectFor(dock);
    const loaderRect = rectFor(loader);
    minimumVisualHeight = Math.min(minimumVisualHeight, visualHeight);
    maximumVisualHeight = Math.max(maximumVisualHeight, visualHeight);

    const dockGap = dockRect ? visualBottom - dockRect.bottom : null;
    const loaderGap = loaderRect ? visualBottom - loaderRect.bottom : null;
    const loaderState = document.querySelector(".splat-stage")?.dataset.loadState;

    panel.textContent = [
      `VIEWPORT DEBUG · ${latestEvent}`,
      `iOS ${navigator.userAgent.match(/OS ([\d_]+)/)?.[1]?.replaceAll("_", ".") || "?"}`,
      `CriOS ${chromeVersion}`,
      `innerHeight     ${round(window.innerHeight)}`,
      `visual height   ${round(visualHeight)}`,
      `visual top      ${round(visualTop)}`,
      `visual bottom   ${round(visualBottom)}`,
      `bottom blocked  ${round(bottomOcclusion)}`,
      `visual range    ${round(minimumVisualHeight)}–${round(maximumVisualHeight)}`,
      `scrollY         ${round(window.scrollY)}`,
      dockRect
        ? `dock t/b/h     ${dockRect.top}/${dockRect.bottom}/${dockRect.height}`
        : "dock           missing",
      `dock→visible    ${dockGap === null ? "?" : round(dockGap)}`,
      loaderRect
        ? `loader t/b     ${loaderRect.top}/${loaderRect.bottom}`
        : "loader         missing",
      `loader→visible  ${loaderGap === null ? "?" : round(loaderGap)}`,
      `loader state    ${loaderState || "?"}`,
    ].join("\n");
  };

  const requestRender = (event) => {
    latestEvent = event?.type || "manual";
    if (!pendingFrame) {
      pendingFrame = requestAnimationFrame(render);
    }
  };

  viewport?.addEventListener("resize", requestRender, { passive: true });
  viewport?.addEventListener("scroll", requestRender, { passive: true });
  window.addEventListener("resize", requestRender, { passive: true });
  window.addEventListener("scroll", requestRender, { passive: true });
  window.addEventListener("orientationchange", requestRender, { passive: true });
  window.addEventListener("pageshow", requestRender);
  requestRender();
};

const SPLAT_RENDERER_URL =
  "https://cdn.jsdelivr.net/npm/@mkkellogg/gaussian-splats-3d@0.4.7/build/gaussian-splats-3d.module.js";

const SPLAT_DEBUG_STORAGE_KEY = "splatDebugConfig";
// /splats/* is served immutable (see _headers), so this is the only cache-bust
// handle those files have. Bump it, and the matching ?v= on the index.html
// preloads, whenever a file in /splats is replaced.
const SPLAT_ASSET_VERSION = 3;
const MOBILE_SPLAT_PIXEL_RATIO = 1.5;

const SPLAT_CONFIG = {
  cameraStart: {
    position: [-1.66, 0.3, -1.91],
    lookAt: [-1.82, 0.58, -1.27],
  },
  cameraEnd: {
    position: [-2.26, 0.75, -0.8],
    lookAt: [8.01, 2.05, -5.34],
  },
  splatPosition: [-1.65, 0.87, -0.71],
  splatScale: 0.75,
  alphaThreshold: 5,
  lookAtTiming: 0.1,
  scrollEndAt: 0.18,
};

const HERO_POINTER_PARALLAX_CONFIG = {
  horizontalTravel: 0.055,
  verticalTravel: 0.04,
  translationStrength: 0.3,
  yawDegrees: 2.6,
  pitchDegrees: 2,
  pivot: [...SPLAT_CONFIG.cameraStart.lookAt],
  smoothingMs: 110,
  epsilon: 0.0005,
};

// The depth transition is evaluated inside the existing splat shader. This keeps
// the effect to one draw pass: no depth render target, second scene, or CPU readback.
const HERO_DEPTH_CONFIG = {
  revealStart: 0.08,
  revealEnd: 0.3,
  collapseStart: 0.3,
  collapseEnd: 0.96,
  near: 0.28,
  far: 1.4,
  recedeDistance: 1.3,
};

const HERO_ABOUT_TRANSITION_CONFIG = {
  start: 0.509,
  speed: 1,
  vignetteFadeEnd: 0.8,
};

let heroVignetteFadeEnd = HERO_ABOUT_TRANSITION_CONFIG.vignetteFadeEnd;
let heroCopyVisible = true;
let syncHeroDepthTheme = () => {};
let onHeroCopyVisibilityChange = () => {};

const isLightTheme = () => document.documentElement.dataset.theme === "light";

// Production values captured with ?debugStepNoteSplat.
const STEPNOTE_SPLAT_CONFIG = {
  cameraPosition: [0.15, -0.3, -0.32],
  cameraLookAt: [-0.6400000000000001, 2.3500000000000014, 2.560000000000001],
  splatPosition: [0, 0, 0],
  splatScale: 1,
  alphaThreshold: 1,
  loopKeyframe: [-3, -2.45, 0],
  spinAxis: [0, 1, 0.26],
  rotationOrigin: [0.12, 0, 0],
  orbitStartPercent: -14.2,
  orbitEndPercent: 27.5,
  pingPong: true,
  loopSeconds: 14,
};

const STEPNOTE_SPLAT_DEBUG_STORAGE_KEY = "stepNoteSplatDebugConfig";
// The product orbit is slow enough that 30 draws/s read as smooth; halving the
// draw rate halves the GPU time this offscreen-until-scrolled scene costs.
const STEPNOTE_ORBIT_FPS = 30;

// Production values captured with ?debugWatonomousVideo.
const WATONOMOUS_VIDEO_CONFIG = {
  src: "/assets/watonomous-video.mp4?v=20261206",
  aspectRatio: 1.7582, // the clip's own 1920x1092, uncropped
  cropX: 50,
  cropY: 50,
  zoom: 1,
  shiftX: 0,
  shiftY: 0,
  trimStart: 0,
  trimEnd: null, // play to the end
};

const WATONOMOUS_VIDEO_DEBUG_STORAGE_KEY = "watonomousVideoDebugConfig";

// StepNote's lightbox shows these screenshots instead of the 3D splat.
const STEPNOTE_GALLERY = {
  intervalMs: 4500,
  aspect: 2816 / 1940,
  slides: [
    { src: "/assets/StepNote/stepnote-feedback.jpg", alt: "StepNote flagging an incorrect factorization step in a handwritten quadratic" },
    { src: "/assets/StepNote/stepnote-library.jpg", alt: "StepNote home screen with usage stats, the current plan and a library of folders and practice sessions" },
    { src: "/assets/StepNote/stepnote-modes.jpg", alt: "Choosing a StepNote study mode: note taking, learn, practice or exam" },
    { src: "/assets/StepNote/stepnote-write-check.jpg", alt: "Handwritten Math 137 notes on the StepNote canvas" },
  ],
};

// Production values captured with ?debugProjectVideo=<id>.
const PROJECT_VIDEO_CONFIGS = {
  behaviourly: {
    src: "/assets/behaviourly-video.mp4",
    aspectRatio: 1.7778,
    cropX: 50,
    cropY: 50,
    zoom: 1,
    shiftX: 0,
    shiftY: 0,
    trimStart: 0,
    trimEnd: 16.56,
  },
  "job-dashboard": {
    src: "/assets/job-dashboard-video.mp4?v=20261206",
    aspectRatio: 1.8375, // the clip's own 2940x1600, uncropped
    cropX: 50,
    cropY: 50,
    zoom: 1,
    shiftX: 0,
    shiftY: 0,
    trimStart: 0,
    trimEnd: null, // play to the end
  },
};

const PROJECT_VIDEO_DEBUG_STORAGE_PREFIX = "projectVideoDebugConfig:";

let videoDebugPanelStackIndex = 0;

const lerpVec3 = (a, b, t) => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];

const cubicBezierVec3 = (p0, p1, p2, p3, t) => {
  const u = 1 - t;
  const tt = t * t;
  const uu = u * u;
  const uuu = uu * u;
  const ttt = tt * t;

  return [
    uuu * p0[0] + 3 * uu * t * p1[0] + 3 * u * tt * p2[0] + ttt * p3[0],
    uuu * p0[1] + 3 * uu * t * p1[1] + 3 * u * tt * p2[1] + ttt * p3[1],
    uuu * p0[2] + 3 * uu * t * p1[2] + 3 * u * tt * p2[2] + ttt * p3[2],
  ];
};

// Equivalent to cubic-bezier(0.333, 0, 0.667, 1): zero velocity at both ends.
const easeOrbitPingPong = (progress) => {
  const t = Math.min(1, Math.max(0, progress));
  return t * t * (3 - 2 * t);
};

const inverseOrbitEase = (progress) => {
  const target = Math.min(1, Math.max(0, progress));
  let low = 0;
  let high = 1;

  for (let index = 0; index < 14; index += 1) {
    const midpoint = (low + high) / 2;
    if (easeOrbitPingPong(midpoint) < target) {
      low = midpoint;
    } else {
      high = midpoint;
    }
  }

  return (low + high) / 2;
};

const easeInLookAt = (progress) => {
  const t = Math.min(1, Math.max(0, progress));
  const ease = t * t * t;

  return t * 0.3 + ease * 0.7;
};

const computeScrollPosition = (
  progress,
  cameraStart,
  cameraEnd,
  lookAtTiming = 1,
) => {
  const p0 = cameraStart.position;
  const p3 = cameraEnd.position;
  const p1 = lerpVec3(p0, p3, 0.33);
  const p2 = lerpVec3(p0, p3, 0.67);
  const position = cubicBezierVec3(p0, p1, p2, p3, progress);
  const rawLookAt = Math.min(1, Math.max(0, progress * lookAtTiming));
  const lookAtProgress = easeInLookAt(rawLookAt);
  const lookAt = lerpVec3(cameraStart.lookAt, cameraEnd.lookAt, lookAtProgress);

  return { position, lookAt, lookAtProgress };
};

// Phones crop the wide hero frame to a narrow column, which leaves the subject
// right of centre. Yaw the resting look-at about the vertical axis so the given
// point lands on the screen's vertical centre line. Camera position, height and
// pitch are unchanged, so only the final framing moves.
const centerPoseOnPoint = (pose, point) => {
  const [px, , pz] = pose.position;
  const dx = pose.lookAt[0] - px;
  const dz = pose.lookAt[2] - pz;
  const angle = Math.atan2(point[2] - pz, point[0] - px) - Math.atan2(dz, dx);
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);

  return {
    position: [...pose.position],
    lookAt: [px + dx * cos - dz * sin, pose.lookAt[1], pz + dx * sin + dz * cos],
  };
};

const cloneKeyframe = (keyframe) => ({
  position: [...keyframe.position],
  lookAt: [...keyframe.lookAt],
});

const cloneKeyframes = (keyframes) => ({
  start: cloneKeyframe(keyframes.start),
  end: cloneKeyframe(keyframes.end),
});

const splatContainer = document.querySelector("#splat-viewer");
const splatStage = document.querySelector("#splat-stage");
const splatError = document.querySelector("#splat-error");
const heroScrollTrack = document.querySelector("#hero-scroll-track");

const isHeroScrollLocked = () => {
  const root = document.documentElement;
  return (
    root.classList.contains("splat-reveal-pending") &&
    !root.classList.contains("splat-load-slow")
  );
};

const restoreHeroScroll = () => {
  if (location.hash) {
    document.querySelector(location.hash)?.scrollIntoView({ block: "start" });
    return;
  }
  window.scrollTo(0, 0);
};

// Set while the scroll-to-speed-up listeners are attached.
let heroIntroBoostAbort = null;

// The page stays locked during the intro (index.html), so downward scroll input
// only winds the intro clock forward. Upward input does nothing.
const installHeroIntroBoost = ({ config, clock, isPlaying, requestFrame }) => {
  heroIntroBoostAbort = new AbortController();
  const options = { passive: true, signal: heroIntroBoostAbort.signal };
  const boost = (ms) => {
    if (!(ms > 0) || !isPlaying()) return;
    clock.boost(ms);
    requestFrame();
  };
  let lastTouchY = null;
  const singleTouchY = (event) =>
    event.touches.length === 1 ? event.touches[0].clientY : null;

  window.addEventListener("wheel", (event) => {
    if (event.ctrlKey) return; // pinch-zoom
    const unit = [1, config.lineHeightPx, window.innerHeight][event.deltaMode] ?? 1;
    boost(event.deltaY * unit * config.wheelMsPerPx);
  }, options);

  window.addEventListener("touchstart", (event) => {
    lastTouchY = singleTouchY(event);
  }, options);

  window.addEventListener("touchmove", (event) => {
    const y = singleTouchY(event);
    // A finger moving up scrolls the page down.
    if (y !== null && lastTouchY !== null) boost((lastTouchY - y) * config.touchMsPerPx);
    lastTouchY = y;
  }, options);

  window.addEventListener("keydown", (event) => {
    if (event.target?.closest?.("input, textarea, select, [contenteditable]")) return;
    if (event.key === "ArrowDown") {
      boost(config.arrowPx * config.wheelMsPerPx);
    } else if (event.key === "PageDown" || (event.key === " " && !event.shiftKey)) {
      boost(window.innerHeight * 0.8 * config.wheelMsPerPx);
    } else if (event.key === "End" && isPlaying()) {
      clock.finish();
      requestFrame();
    }
  }, options);
};

// splat-reveal-pending is cleared only once the colour reveal and the camera
// descent have both finished, so dropping it is what releases the scroll lock.
const releaseHeroIntroLock = () => {
  heroIntroBoostAbort?.abort();
  heroIntroBoostAbort = null;
  const root = document.documentElement;
  if (!root.classList.contains("splat-reveal-pending")) return;
  root.classList.remove("splat-reveal-pending");
  if (location.hash) {
    document.querySelector(location.hash)?.scrollIntoView({ block: "start" });
  }
};

const splatLoader = document.querySelector("#splat-loader");
const splatLoaderPct = document.querySelector("#splat-loader-pct");
// The download owns the first 90% of the loader line. The sort and shader
// warm-up after it report no percentage, so the line holds there (with the
// number stepped out) and only completes when the scene is ready.
const SPLAT_LOAD_DOWNLOAD_SHARE = 0.9;
// GaussianSplats3D's LoaderStatus enum is not exported from the build.
const SPLAT_LOADER_STATUS_DOWNLOADING = 0;
let splatLoadProgress = 0;

const setSplatLoadProgress = (fraction, { settling = false } = {}) => {
  if (!splatLoader) return;
  const next = Math.min(1, Math.max(splatLoadProgress, fraction));

  if (next !== splatLoadProgress) {
    splatLoadProgress = next;
    splatLoader.style.setProperty("--splat-load-progress", next.toFixed(4));
    if (splatLoaderPct) {
      splatLoaderPct.textContent = String(Math.round(next * 100));
    }
  }

  splatLoader.classList.toggle("is-settling", settling);
};

const onSplatDownloadProgress = (percent, _label, status) => {
  const downloading = status === SPLAT_LOADER_STATUS_DOWNLOADING;
  const share = Math.min(100, Math.max(0, Number(percent) || 0)) / 100;

  setSplatLoadProgress(
    downloading ? share * SPLAT_LOAD_DOWNLOAD_SHARE : SPLAT_LOAD_DOWNLOAD_SHARE,
    { settling: !downloading || share >= 1 },
  );
};

const setStatus = (state, message = "") => {
  if (state === "ready" && isHeroScrollLocked()) {
    window.scrollTo(0, 0);
  } else if (state !== "loading" && isHeroScrollLocked()) {
    restoreHeroScroll();
  }
  if (state === "ready") {
    setSplatLoadProgress(1);
  }
  if (splatStage) {
    splatStage.dataset.loadState = state;
    splatStage.setAttribute("aria-busy", String(state === "loading"));
  }
  // The loader lives at body level (above the header), so it reads the state here.
  document.documentElement.dataset.splatLoadState = state;

  if (splatError) {
    splatError.hidden = state !== "error";
    if (message) {
      splatError.textContent = message;
    }
  }

  // The copy normally enters once the colour reveal is 60% grown (see
  // installHeroReveal's onProgress). An error releases it immediately so a
  // scene that never resolves cannot strand the copy behind the loader.
  if (state === "error") {
    playHeroIntro();
    document.documentElement.classList.remove("splat-reveal-pending");
    if (splatStage) delete splatStage.dataset.revealState;
  }
};

const playHeroIntro = () => {
  document.documentElement.classList.add("hero-intro-play");
};

// If the download is still running after this long, drop the full-screen
// loader back to its corner indicator and let the copy enter, so a slow
// connection sees the page rather than a blank screen. Only visible time
// counts: the GPU warm-up waits on animation frames, which a background tab
// never gets, and that should not read as a slow connection.
const SLOW_SPLAT_LOAD_MS = 20000;

const armSlowLoadWatchdog = () => {
  let remainingMs = SLOW_SPLAT_LOAD_MS;
  let startedAt = null;
  let timer = null;

  const markSlow = () => {
    timer = null;
    document.removeEventListener("visibilitychange", onVisibility);
    if (splatStage?.dataset.loadState !== "loading") return;
    restoreHeroScroll();
    document.documentElement.classList.add("splat-load-slow");
    playHeroIntro();
  };
  const resume = () => {
    if (timer !== null || document.hidden) return;
    startedAt = performance.now();
    timer = setTimeout(markSlow, remainingMs);
  };
  const pause = () => {
    if (timer === null) return;
    clearTimeout(timer);
    timer = null;
    remainingMs = Math.max(0, remainingMs - (performance.now() - startedAt));
  };
  const onVisibility = () => (document.hidden ? pause() : resume());

  document.addEventListener("visibilitychange", onVisibility);
  resume();
};

const appendSplatVersion = (url) => {
  if (!url) {
    return url;
  }

  const separator = url.includes("?") ? "&" : "?";

  return `${url}${separator}v=${SPLAT_ASSET_VERSION}`;
};

const getSplatUrl = () => {
  const productionUrl = splatContainer?.dataset.splatSrc;
  const localUrl = splatContainer?.dataset.localSplatSrc;
  const isLocalhost = ["localhost", "127.0.0.1"].includes(
    window.location.hostname,
  );

  const url = isLocalhost && localUrl ? localUrl : productionUrl;

  return appendSplatVersion(url);
};

// sw.js keeps the splat files in Cache Storage, which outlives the HTTP cache's
// eviction of multi-megabyte entries. Registered after load so it never competes
// with the first paint.
const registerSplatCacheWorker = () => {
  if (!("serviceWorker" in navigator)) {
    return;
  }

  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").catch((error) => {
      console.warn("[SPLAT CACHE] Service worker registration failed:", error);
    });
  });
};

const warmSplatCache = (url) => {
  if (!url || !("serviceWorker" in navigator)) {
    return;
  }

  navigator.serviceWorker.ready
    .then((registration) => {
      registration.active?.postMessage({ type: "warm-splat", url });
    })
    .catch(() => {});
};

// The track is sized in lvh units, so its geometry only changes when the viewport
// does. Measuring once per resize keeps the per-frame scroll math free of layout
// reads, which would otherwise force a synchronous layout mid-frame.
let heroMetrics = null;

const invalidateHeroMetrics = () => {
  heroMetrics = null;
};

const getHeroMetrics = () => {
  if (!heroMetrics) {
    const viewportHeight =
      heroScrollTrack?.querySelector(".hero")?.offsetHeight || window.innerHeight;
    const trackHeight = heroScrollTrack?.offsetHeight || 0;
    const trackTop = heroScrollTrack
      ? heroScrollTrack.getBoundingClientRect().top + window.scrollY
      : 0;

    heroMetrics = {
      viewportHeight,
      trackHeight,
      trackTop,
      scrollRange: trackHeight - viewportHeight,
    };
  }

  return heroMetrics;
};

const getHeroViewportHeight = () => getHeroMetrics().viewportHeight;

const getScrollProgress = () => {
  if (!heroScrollTrack) {
    return 0;
  }

  const { trackTop, scrollRange } = getHeroMetrics();

  if (scrollRange <= 0) {
    return 1;
  }

  return Math.min(Math.max((window.scrollY - trackTop) / scrollRange, 0), 1);
};

const initSplatLoadDebug = () => {
  if (!DEBUG_SPLAT_LOAD) {
    return;
  }

  const panel = document.createElement("aside");
  const readout = document.createElement("pre");
  const actions = document.createElement("div");
  const refreshButton = document.createElement("button");
  const copyButton = document.createElement("button");
  const feedback = document.createElement("span");
  let pendingPanelFrame = null;

  panel.id = "splat-load-debug-panel";
  panel.setAttribute("aria-label", "Splat loading diagnostics");
  panel.style.cssText = [
    "position:fixed",
    "top:50%",
    "right:max(8px, env(safe-area-inset-right))",
    "z-index:2147483647",
    "width:min(292px, calc(100vw - 16px))",
    "max-height:min(80dvh, 660px)",
    "box-sizing:border-box",
    "padding:10px",
    "overflow:auto",
    "transform:translateY(-50%)",
    "border:1px solid rgba(255,255,255,.34)",
    "border-radius:12px",
    "background:rgba(0,0,0,.88)",
    "box-shadow:0 10px 34px rgba(0,0,0,.48)",
    "color:#fff",
    "font:600 10px/1.35 ui-monospace,SFMono-Regular,Menlo,monospace",
  ].join(";");
  readout.style.cssText = "margin:0;white-space:pre-wrap;word-break:break-word;font:inherit";
  actions.style.cssText = "display:flex;align-items:center;gap:6px;margin-top:9px";

  [refreshButton, copyButton].forEach((button) => {
    button.type = "button";
    button.style.cssText = [
      "min-height:30px",
      "padding:5px 8px",
      "border:1px solid rgba(255,255,255,.3)",
      "border-radius:7px",
      "color:#fff",
      "background:rgba(255,255,255,.1)",
      "font:700 10px/1 ui-monospace,SFMono-Regular,Menlo,monospace",
    ].join(";");
  });

  refreshButton.textContent = "Refresh";
  copyButton.textContent = "Copy";
  feedback.style.cssText = "min-width:0;color:#a7f3d0;font-size:9px";
  actions.append(refreshButton, copyButton, feedback);
  panel.append(readout, actions);
  document.body.append(panel);

  const round = (value, digits = 1) =>
    Number.isFinite(value) ? Number(value.toFixed(digits)) : null;
  const formatVector = (value, includeW = false) => {
    if (!value) {
      return "?";
    }

    const entries = includeW
      ? [value.x, value.y, value.z, value.w]
      : [value.x, value.y, value.z];

    return entries.map((entry) => round(entry, 3)).join(",");
  };

  const buildSnapshot = () => {
    const viewer = splatLoadDebug.viewer;
    const splatMesh = viewer?.getSplatMesh?.();
    const canvas = splatContainer?.querySelector("canvas");
    const canvasRect = canvas?.getBoundingClientRect();
    const stageRect = splatStage?.getBoundingClientRect();
    const viewport = window.visualViewport;

    return Object.freeze({
      capturedAtMs: round(performance.now() - splatLoadDebug.startedAt),
      userAgent: navigator.userAgent,
      platform: navigator.platform,
      navigationType:
        performance.getEntriesByType?.("navigation")?.[0]?.type || "unknown",
      visibility: document.visibilityState,
      scrollY: round(window.scrollY),
      heroProgress: round(getScrollProgress(), 4),
      viewport: {
        inner: [window.innerWidth, window.innerHeight],
        visual: [
          round(viewport?.width ?? window.innerWidth),
          round(viewport?.height ?? window.innerHeight),
        ],
        visualOffset: [round(viewport?.offsetLeft ?? 0), round(viewport?.offsetTop ?? 0)],
        scale: round(viewport?.scale ?? 1, 3),
        devicePixelRatio: window.devicePixelRatio || 1,
      },
      stage: splatStage ? {
        loadState: splatStage.dataset.loadState,
        ariaBusy: splatStage.getAttribute("aria-busy"),
        rect: stageRect
          ? [round(stageRect.width), round(stageRect.height), round(stageRect.top)]
          : null,
      } : null,
      mode: splatLoadDebug.manualRendering ? "manual" : "self-driven",
      effectivePixelRatio: splatLoadDebug.effectivePixelRatio,
      viewer: viewer ? {
        initialized: viewer.initialized,
        running: viewer.selfDrivenModeRunning,
        splatRenderReady: viewer.splatRenderReady,
        treeReady: splatLoadDebug.treeReady,
        postTreeSortComplete: splatLoadDebug.postTreeSortComplete,
        sortRunning: viewer.sortRunning,
        hasSortPromise: Boolean(viewer.sortPromise),
        renderNextFrame: viewer.renderNextFrame,
        renderedSplats: viewer.splatRenderCount ?? 0,
        totalSplats: splatMesh?.getSplatCount?.() ?? 0,
        instanceCount: splatMesh?.geometry?.instanceCount ?? 0,
        lastSortMs: round(viewer.lastSortTime ?? 0),
        cameraPosition: formatVector(viewer.camera?.position),
        cameraQuaternion: formatVector(viewer.camera?.quaternion, true),
        cameraMatrixWorld: viewer.camera?.matrixWorld?.elements
          ?.map((entry) => round(entry, 3)) ?? null,
      } : null,
      canvas: canvas ? {
        css: [round(canvasRect?.width ?? 0), round(canvasRect?.height ?? 0)],
        buffer: [canvas.width, canvas.height],
        ratios: [
          round(canvas.width / Math.max(1, canvasRect?.width ?? 1), 2),
          round(canvas.height / Math.max(1, canvasRect?.height ?? 1), 2),
        ],
      } : null,
      calls: {
        update: splatLoadDebug.updateCalls,
        renderCheck: splatLoadDebug.renderChecks,
        render: splatLoadDebug.renders,
        lastShouldRender: splatLoadDebug.lastShouldRender,
      },
      events: splatLoadDebug.events.map((event) => ({
        ...event,
        time: round(event.time),
      })),
    });
  };

  const formatSnapshot = (snapshot) => {
    const viewer = snapshot.viewer;
    const canvas = snapshot.canvas;
    const recentEvents = snapshot.events.slice(-14)
      .map((event) => `${event.time} ${event.name}${event.details ? ` ${event.details}` : ""}`)
      .join("\n");

    return [
      `SPLAT DEBUG · ${snapshot.capturedAtMs}ms`,
      `nav/vis      ${snapshot.navigationType} / ${snapshot.visibility}`,
      `platform     ${snapshot.platform}`,
      `viewport     ${snapshot.viewport.inner.join("x")}`,
      `visual       ${snapshot.viewport.visual.join("x")} @${snapshot.viewport.visualOffset.join(",")}`,
      `scale/dpr    ${snapshot.viewport.scale} / ${snapshot.viewport.devicePixelRatio} → ${snapshot.effectivePixelRatio ?? "?"}`,
      `scroll/prog  ${snapshot.scrollY} / ${snapshot.heroProgress}`,
      `stage        ${snapshot.stage?.loadState ?? "?"} busy:${snapshot.stage?.ariaBusy ?? "?"}`,
      `stage rect   ${snapshot.stage?.rect?.join("x") ?? "?"}`,
      `mode         ${snapshot.mode}`,
      viewer
        ? `viewer       init:${viewer.initialized} run:${viewer.running} ready:${viewer.splatRenderReady}`
        : "viewer       pending",
      viewer
        ? `tree/final   ${viewer.treeReady} / ${viewer.postTreeSortComplete}`
        : "tree/final   pending",
      viewer
        ? `sort         run:${viewer.sortRunning} promise:${viewer.hasSortPromise} last:${viewer.lastSortMs}ms`
        : "sort         pending",
      viewer
        ? `splats       ${viewer.renderedSplats}/${viewer.totalSplats} instances:${viewer.instanceCount}`
        : "splats       pending",
      viewer
        ? `next/render  ${viewer.renderNextFrame} / ${snapshot.calls.render} (check:${snapshot.calls.renderCheck}=${snapshot.calls.lastShouldRender})`
        : "next/render  pending",
      canvas
        ? `canvas css   ${canvas.css.join("x")}`
        : "canvas css   pending",
      canvas
        ? `canvas buf   ${canvas.buffer.join("x")} ratio:${canvas.ratios.join("x")}`
        : "canvas buf   pending",
      viewer ? `camera p     ${viewer.cameraPosition}` : "camera p     pending",
      viewer ? `camera q     ${viewer.cameraQuaternion}` : "camera q     pending",
      "events",
      recentEvents || "none",
      `ua ${snapshot.userAgent}`,
    ].join("\n");
  };

  const renderPanel = () => {
    pendingPanelFrame = null;
    readout.textContent = formatSnapshot(buildSnapshot());
  };

  splatLoadDebug.refreshPanel = () => {
    if (pendingPanelFrame === null) {
      pendingPanelFrame = requestAnimationFrame(renderPanel);
    }
  };

  Object.defineProperty(window, "__splatLoadDebug", {
    configurable: true,
    enumerable: false,
    get: buildSnapshot,
  });

  refreshButton.addEventListener("click", () => {
    recordSplatLoadDebug("manual-snapshot");
    feedback.textContent = "Updated";
  });

  copyButton.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(formatSnapshot(buildSnapshot()));
      feedback.textContent = "Copied";
    } catch (error) {
      console.warn("[SPLAT DEBUG] Clipboard unavailable:", error);
      feedback.textContent = "Copy failed";
    }
  });

  const recordBrowserEvent = (event) => recordSplatLoadDebug(event.type);

  window.visualViewport?.addEventListener("resize", recordBrowserEvent, { passive: true });
  window.visualViewport?.addEventListener("scroll", recordBrowserEvent, { passive: true });
  window.addEventListener("resize", recordBrowserEvent, { passive: true });
  window.addEventListener("scroll", recordBrowserEvent, { passive: true });
  window.addEventListener("orientationchange", recordBrowserEvent, { passive: true });
  window.addEventListener("pageshow", recordBrowserEvent);
  document.addEventListener("visibilitychange", recordBrowserEvent);

  recordSplatLoadDebug("debug-panel-ready");
};

const HERO_SCROLL_ANIM_MS = 1900;

const getHeroTrackEndScrollY = () => {
  if (!heroScrollTrack) {
    return window.scrollY;
  }

  const { trackTop, scrollRange } = getHeroMetrics();

  if (scrollRange <= 0) {
    return window.scrollY;
  }

  return trackTop + scrollRange;
};

const HERO_FRAME_SMOOTHING_MS = 90;
const HERO_FRAME_IDLE_HOLD_MS = 250;
// How long the hero must be motionless before it is redrawn at full resolution.
const HERO_ADAPTIVE_RESOLUTION_SETTLE_MS = 300;
// Slack past the configured intro/reveal before idle-stop is allowed regardless
// of whether the animations and sorter have reported completion.
const HERO_IDLE_STOP_SAFETY_MS = 1500;
const HERO_FRAME_EPSILON = 0.00005;

// Every hero effect shares one animation loop. Scroll events only wake the loop;
// they never do work themselves, so the number of listeners firing during a flick
// no longer decides how much work a frame costs.
const heroFrameDriver = (() => {
  const subscribers = [];
  const idleListeners = [];
  let frameId = null;
  let lastFrameTime = 0;
  let smoothedProgress = null;
  let lastRawProgress = null;
  let activeUntil = 0;
  let forceNextFrame = false;

  const runFrame = (now) => {
    frameId = null;

    const delta = lastFrameTime ? Math.min(64, now - lastFrameTime) : 16.7;
    lastFrameTime = now;

    const raw = getScrollProgress();

    if (smoothedProgress === null) {
      smoothedProgress = raw;
    }

    // Exponential follow written against elapsed time, so the motion is identical
    // at 60Hz or 120Hz and a dropped frame costs no distance.
    smoothedProgress +=
      (raw - smoothedProgress) * (1 - Math.exp(-delta / HERO_FRAME_SMOOTHING_MS));

    const drift = Math.abs(raw - smoothedProgress);

    if (drift < HERO_FRAME_EPSILON) {
      smoothedProgress = raw;
    }

    const force = forceNextFrame;
    forceNextFrame = false;

    const moved = raw !== lastRawProgress || drift >= HERO_FRAME_EPSILON;
    lastRawProgress = raw;

    if (moved || force) {
      activeUntil = now + HERO_FRAME_IDLE_HOLD_MS;
    }

    const state = {
      raw,
      smoothed: smoothedProgress,
      delta,
      force,
      requestNextFrame: () => {
        activeUntil = Math.max(activeUntil, now + 34);
      },
    };

    // Subscribers run in priority order: style writes first, splat render last, so
    // the renderer's layout reads flush an already-clean tree once per frame.
    for (let index = 0; index < subscribers.length; index += 1) {
      const subscriber = subscribers[index];
      const started = portfolioDiagnostics ? performance.now() : 0;
      subscriber.callback(state);
      portfolioDiagnostics?.sample(`hero.${subscriber.callback.name || subscriber.priority || index}`, started);
    }

    if (now < activeUntil) {
      frameId = requestAnimationFrame(runFrame);
      return;
    }

    lastFrameTime = 0;
    idleListeners.forEach((listener) => listener());
  };

  const request = ({ force = false } = {}) => {
    if (force) {
      forceNextFrame = true;
    }

    activeUntil = Math.max(
      activeUntil,
      performance.now() + HERO_FRAME_IDLE_HOLD_MS,
    );

    if (frameId === null) {
      frameId = requestAnimationFrame(runFrame);
    }
  };

  // Used after programmatic jumps, where easing toward the new position would read
  // as the hero sliding on its own.
  const snapToScroll = () => {
    smoothedProgress = null;
    lastRawProgress = null;
  };

  window.addEventListener("scroll", () => request(), { passive: true });
  window.addEventListener(
    "resize",
    () => {
      invalidateHeroMetrics();
      request({ force: true });
    },
    { passive: true },
  );
  window.addEventListener("orientationchange", () => {
    invalidateHeroMetrics();
    snapToScroll();
    request({ force: true });
  });
  window.addEventListener("load", () => {
    invalidateHeroMetrics();
    request({ force: true });
  });
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) {
      snapToScroll();
      request({ force: true });
    }
  });

  return {
    request,
    snapToScroll,
    subscribe: (callback, priority = 0) => {
      subscribers.push({ callback, priority });
      subscribers.sort((a, b) => a.priority - b.priority);
    },
    onIdle: (listener) => {
      idleListeners.push(listener);
    },
  };
})();

const getElementScrollY = (element) =>
  element.getBoundingClientRect().top + window.scrollY;

const smoothScrollTo = (targetY, duration) => {
  document.documentElement.style.scrollBehavior = "auto";

  return new Promise((resolve) => {
    if (
      duration <= 0 ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      window.scrollTo(0, targetY);
      resolve();
      return;
    }

    const startY = window.scrollY;
    const distance = targetY - startY;

    if (Math.abs(distance) < 1) {
      resolve();
      return;
    }

    const startTime = performance.now();
    const easeInOut = (t) => t * t * (3 - 2 * t);

    const step = (now) => {
      const elapsed = now - startTime;
      const t = Math.min(elapsed / duration, 1);

      window.scrollTo(0, startY + distance * easeInOut(t));

      if (t < 1) {
        requestAnimationFrame(step);
      } else {
        resolve();
      }
    };

    requestAnimationFrame(step);
  }).finally(() => {
    document.documentElement.style.scrollBehavior = "";
  });
};

const initHeroActionLinks = () => {
  const links = document.querySelectorAll(".hero-actions .button[href^=\"#\"]");

  if (!links.length) {
    return;
  }

  let isAnimating = false;

  links.forEach((link) => {
    link.addEventListener("click", async (event) => {
      const selector = link.getAttribute("href");

      if (!selector || selector === "#") {
        return;
      }

      const target = document.querySelector(selector);

      if (!target) {
        return;
      }

      event.preventDefault();

      if (isAnimating) {
        return;
      }

      isAnimating = true;

      try {
        const reducedMotion = window.matchMedia(
          "(prefers-reduced-motion: reduce)",
        ).matches;

        if (!reducedMotion && getScrollProgress() < 0.995) {
          const heroEnd = getHeroTrackEndScrollY();
          const remaining = 1 - getScrollProgress();

          await smoothScrollTo(heroEnd, remaining * HERO_SCROLL_ANIM_MS);
        }

        const targetY = getElementScrollY(target);
        const phaseTwoDistance = Math.abs(targetY - window.scrollY);
        const phaseTwoDuration = reducedMotion
          ? 0
          : Math.min(Math.max(phaseTwoDistance * 0.45, 500), 1400);

        await smoothScrollTo(targetY, phaseTwoDuration);
        history.replaceState(null, "", selector);
      } finally {
        isAnimating = false;
      }
    });
  });
};

const mapScrollProgress = (rawProgress, scrollEndAt = 1) => {
  const endAt = Math.max(0.05, Math.min(1, scrollEndAt));

  return Math.min(1, Math.max(0, rawProgress / endAt));
};

const easeScrollProgress = (progress) => {
  const t = Math.min(1, Math.max(0, progress));
  const smooth = t * t * (3 - 2 * t);

  return t * 0.6 + smooth * 0.4;
};

const smoothstepRange = (value, start, end) => {
  const range = Math.max(0.0001, end - start);
  const t = Math.min(1, Math.max(0, (value - start) / range));

  return t * t * (3 - 2 * t);
};

const easeOutPowerRange = (value, start, end, exponent = 0.65) => {
  const range = Math.max(0.0001, end - start);
  const t = Math.min(1, Math.max(0, (value - start) / range));

  return t ** exponent;
};

// Both splat viewers resolve through this so a later adaptive-resolution pass
// can change the ratio at runtime from one place. The renderer, the viewer's
// focal-length math, the splat mesh viewport uniform and the screen-space effect
// footprints must all agree or splats render at the wrong size.
const applySplatPixelRatio = (viewer, pixelRatio) => {
  const ratio = Math.max(0.5, Number(pixelRatio) || 1);
  const mesh = viewer.getSplatMesh?.();
  const uniforms = mesh?.material?.uniforms;

  viewer.devicePixelRatio = ratio;
  if (mesh) mesh.devicePixelRatio = ratio;
  viewer.renderer?.setPixelRatio(ratio);
  if (uniforms?.studioFogPixelRatio) uniforms.studioFogPixelRatio.value = ratio;
  if (uniforms?.heroRevealPixelRatio) uniforms.heroRevealPixelRatio.value = ratio;

  return ratio;
};

const installHeroDepthShader = (splatMesh) => {
  const material = splatMesh?.material;

  if (
    !material?.isShaderMaterial ||
    !material.vertexShader?.includes("gl_Position = quadPos;") ||
    !material.fragmentShader?.includes("vec3 color = vColor.rgb;")
  ) {
    console.warn("[SPLAT DEPTH] Compatible splat shader was not found.");
    return null;
  }

  material.uniforms.heroDepthMix = { value: 0 };
  material.uniforms.heroDepthCollapse = { value: 0 };
  material.uniforms.heroDepthInvert = { value: isLightTheme() ? 1 : 0 };
  material.uniforms.heroDepthNear = { value: HERO_DEPTH_CONFIG.near };
  material.uniforms.heroDepthFar = { value: HERO_DEPTH_CONFIG.far };
  material.uniforms.heroDepthRecedeDistance = {
    value: HERO_DEPTH_CONFIG.recedeDistance,
  };

  material.vertexShader = material.vertexShader
    .replace(
      "varying vec4 vColor;",
      "varying vec4 vColor; varying float vHeroCameraDepth;",
    )
    .replace(
      "gl_Position = quadPos;",
      "vHeroCameraDepth = max(0.0, -viewCenter.z); gl_Position = quadPos;",
    );

  material.fragmentShader = material.fragmentShader
    .replace(
      "varying vec4 vColor;",
      `varying vec4 vColor;
       varying float vHeroCameraDepth;
       uniform float heroDepthMix;
       uniform float heroDepthCollapse;
       uniform float heroDepthInvert;
       uniform float heroDepthNear;
       uniform float heroDepthFar;
       uniform float heroDepthRecedeDistance;`,
    )
    .replace(
      "vec3 color = vColor.rgb;",
      `float depthRange = max(0.0001, heroDepthFar - heroDepthNear);
       float recededCameraDepth = vHeroCameraDepth + heroDepthCollapse * heroDepthRecedeDistance;
       float depthValue = clamp((recededCameraDepth - heroDepthNear) / depthRange, 0.0, 1.0);
       depthValue = pow(depthValue, 0.55);
       vec3 depthColor = vec3(mix(1.0 - depthValue, depthValue, heroDepthInvert));
       vec3 color = mix(vColor.rgb, depthColor, heroDepthMix);`,
    );

  material.needsUpdate = true;
  splatContainer?.setAttribute("data-depth-effect", "ready");

  let appliedTint = null;

  return (rawProgress) => {
    const depthMix = smoothstepRange(
      rawProgress,
      HERO_DEPTH_CONFIG.revealStart,
      HERO_DEPTH_CONFIG.revealEnd,
    );
    const depthCollapse = easeOutPowerRange(
      rawProgress,
      HERO_DEPTH_CONFIG.collapseStart,
      HERO_DEPTH_CONFIG.collapseEnd,
    );

    material.uniforms.heroDepthMix.value = depthMix;
    material.uniforms.heroDepthCollapse.value = depthCollapse;
    material.uniforms.heroDepthInvert.value = isLightTheme() ? 1 : 0;

    const tint = (depthMix * 0.72 + depthCollapse * 0.28).toFixed(4);

    if (tint !== appliedTint) {
      appliedTint = tint;
      splatContainer?.style.setProperty("--hero-depth-tint", tint);
    }
  };
};

const getAnimationProgress = (rawScrollProgress, scrollEndAt = 1) =>
  easeScrollProgress(mapScrollProgress(rawScrollProgress, scrollEndAt));

// Reachable with ?perfSplat. Reports the numbers that decide whether the hero
// scroll is smooth: frame cadence during motion, and how often the renderer is
// re-sorting the scene.
const createSplatPerfProbe = (viewer) => {
  if (!DEBUG_SPLAT_PERF) {
    return null;
  }

  const readout = document.createElement("aside");
  readout.style.cssText = [
    "position:fixed",
    "top:max(12px, env(safe-area-inset-top))",
    "left:12px",
    "z-index:10002",
    "padding:8px 12px",
    "border-radius:12px",
    "color:#e9f6ff",
    "background:rgba(6, 10, 20, 0.82)",
    "font:600 11px/1.55 'JetBrains Mono', ui-monospace, monospace",
    "white-space:pre",
    "pointer-events:none",
  ].join(";");
  document.body.appendChild(readout);

  const REPORT_INTERVAL_MS = 500;
  const GAP_MS = 200;
  const frameDurations = [];
  let lastFrameAt = 0;
  let lastReportAt = performance.now();
  let sortsInWindow = 0;
  let lastSortPromise = null;
  let lastSortSize = 0;

  const percentile = (values, fraction) => {
    const sorted = [...values].sort((a, b) => a - b);
    const index = Math.min(
      sorted.length - 1,
      Math.floor(sorted.length * fraction),
    );

    return sorted[index] ?? 0;
  };

  return () => {
    const now = performance.now();

    // A gap means the loop parked, which is not a slow frame.
    if (lastFrameAt && now - lastFrameAt < GAP_MS) {
      frameDurations.push(now - lastFrameAt);
    }

    lastFrameAt = now;

    if (viewer.sortPromise && viewer.sortPromise !== lastSortPromise) {
      lastSortPromise = viewer.sortPromise;
      lastSortSize = viewer.splatSortCount || 0;
      sortsInWindow += 1;
    }

    const sinceReport = now - lastReportAt;

    if (sinceReport < REPORT_INTERVAL_MS || frameDurations.length === 0) {
      return;
    }

    const median = percentile(frameDurations, 0.5);
    const p95 = percentile(frameDurations, 0.95);
    const worst = Math.max(...frameDurations);
    const sortsPerSecond = (sortsInWindow / sinceReport) * 1000;
    const splatCount = viewer.getSplatMesh?.()?.getSplatCount?.() ?? 0;

    readout.textContent = [
      `frame  med ${median.toFixed(1)}ms  p95 ${p95.toFixed(1)}ms  max ${worst.toFixed(1)}ms`,
      `fps    ${median > 0 ? (1000 / median).toFixed(0) : "--"}  frames ${frameDurations.length}`,
      `sorts  ${sortsPerSecond.toFixed(1)}/s  last ${lastSortSize.toLocaleString()} of ${splatCount.toLocaleString()}`,
      `dpr    ${(viewer.devicePixelRatio || 1).toFixed(2)}`,
    ].join("\n");

    frameDurations.length = 0;
    sortsInWindow = 0;
    lastReportAt = now;
  };
};

const initHeroParallaxDebug = (requestRender) => {
  if (!DEBUG_HERO_PARALLAX) {
    return;
  }

  const style = document.createElement("style");
  style.textContent = `
    .hero-parallax-debug {
      position: fixed;
      top: 16px;
      right: 16px;
      z-index: 10003;
      width: min(340px, calc(100vw - 32px));
      padding: 16px;
      border: 1px solid rgba(255, 255, 255, 0.18);
      border-radius: 16px;
      color: #f8fafc;
      background: rgba(5, 9, 18, 0.9);
      box-shadow: 0 18px 50px rgba(0, 0, 0, 0.42);
      backdrop-filter: blur(16px);
      font: 600 12px/1.4 Inter, system-ui, sans-serif;
    }
    .hero-parallax-debug h2 { margin: 0 0 4px; font-size: 15px; }
    .hero-parallax-debug p { margin: 0 0 14px; color: #94a3b8; font-size: 11px; }
    .hero-parallax-debug-row {
      display: grid;
      grid-template-columns: 18px 1fr 72px;
      gap: 8px;
      align-items: center;
      margin: 9px 0;
    }
    .hero-parallax-debug-row input[type="range"] { width: 100%; accent-color: #8dd8ff; }
    .hero-parallax-debug-row input[type="number"] {
      width: 100%;
      box-sizing: border-box;
      padding: 6px;
      border: 1px solid rgba(255, 255, 255, 0.16);
      border-radius: 8px;
      color: #fff;
      background: rgba(255, 255, 255, 0.08);
      font: 600 11px/1.2 ui-monospace, SFMono-Regular, Menlo, monospace;
    }
    .hero-parallax-debug-actions { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-top: 14px; }
    .hero-parallax-debug button {
      padding: 8px 10px;
      border: 1px solid rgba(141, 216, 255, 0.32);
      border-radius: 10px;
      color: #e9f6ff;
      background: rgba(141, 216, 255, 0.12);
      font: inherit;
      cursor: pointer;
    }
    .hero-parallax-debug-status { min-height: 1.4em; margin: 10px 0 0 !important; color: #8dd8ff !important; }
  `;
  document.head.appendChild(style);

  const panel = document.createElement("aside");
  panel.className = "hero-parallax-debug";
  panel.setAttribute("aria-label", "Hero parallax target controls");
  panel.innerHTML = `
    <h2>Hero parallax pivot</h2>
    <p>Move the cursor normally while tuning the world-space target.</p>
    ${["X", "Y", "Z"].map((axis, index) => `
      <label class="hero-parallax-debug-row">
        <span>${axis}</span>
        <input type="range" min="-6" max="6" step="0.01" data-pivot-range="${index}">
        <input type="number" min="-20" max="20" step="0.01" data-pivot-number="${index}">
      </label>
    `).join("")}
    <div class="hero-parallax-debug-actions">
      <button type="button" data-parallax-action="copy">Copy config</button>
      <button type="button" data-parallax-action="reset">Reset target</button>
    </div>
    <p class="hero-parallax-debug-status" data-parallax-status aria-live="polite"></p>
  `;
  document.body.appendChild(panel);

  const defaultPivot = [...HERO_POINTER_PARALLAX_CONFIG.pivot];
  const status = panel.querySelector("[data-parallax-status]");
  const refreshInputs = () => {
    HERO_POINTER_PARALLAX_CONFIG.pivot.forEach((value, index) => {
      panel.querySelector(`[data-pivot-range="${index}"]`).value = String(value);
      panel.querySelector(`[data-pivot-number="${index}"]`).value = value.toFixed(2);
    });
  };
  const setPivotValue = (index, value, syncNumber = true) => {
    if (!Number.isFinite(value)) {
      return;
    }

    HERO_POINTER_PARALLAX_CONFIG.pivot[index] = value;
    panel.querySelector(`[data-pivot-range="${index}"]`).value = String(value);

    if (syncNumber) {
      panel.querySelector(`[data-pivot-number="${index}"]`).value = value.toFixed(2);
    }

    requestRender();
  };
  const formatConfig = () => `const HERO_POINTER_PARALLAX_CONFIG = {
  horizontalTravel: ${HERO_POINTER_PARALLAX_CONFIG.horizontalTravel},
  verticalTravel: ${HERO_POINTER_PARALLAX_CONFIG.verticalTravel},
  translationStrength: ${HERO_POINTER_PARALLAX_CONFIG.translationStrength},
  yawDegrees: ${HERO_POINTER_PARALLAX_CONFIG.yawDegrees},
  pitchDegrees: ${HERO_POINTER_PARALLAX_CONFIG.pitchDegrees},
  pivot: [${HERO_POINTER_PARALLAX_CONFIG.pivot.join(", ")}],
  smoothingMs: ${HERO_POINTER_PARALLAX_CONFIG.smoothingMs},
  epsilon: ${HERO_POINTER_PARALLAX_CONFIG.epsilon},
};`;

  panel.querySelectorAll("[data-pivot-range]").forEach((input) => {
    input.addEventListener("input", () => {
      setPivotValue(Number(input.dataset.pivotRange), Number(input.value));
    });
  });
  panel.querySelectorAll("[data-pivot-number]").forEach((input) => {
    input.addEventListener("input", () => {
      if (input.value === "") {
        return;
      }

      setPivotValue(Number(input.dataset.pivotNumber), Number(input.value), false);
    });
    input.addEventListener("blur", refreshInputs);
  });
  panel.querySelector('[data-parallax-action="copy"]').addEventListener("click", async () => {
    const config = formatConfig();

    try {
      await navigator.clipboard.writeText(config);
      status.textContent = "Config copied — paste it back into the chat.";
    } catch (error) {
      console.warn("[HERO PARALLAX] Clipboard unavailable:", error);
      console.log("[HERO PARALLAX] Config:", config);
      status.textContent = "Copy failed; the config is in the console.";
    }
  });
  panel.querySelector('[data-parallax-action="reset"]').addEventListener("click", () => {
    HERO_POINTER_PARALLAX_CONFIG.pivot.splice(0, 3, ...defaultPivot);
    refreshInputs();
    requestRender();
    status.textContent = "Target reset.";
  });

  refreshInputs();
};

const initSplat = async () => {
  if (!splatContainer) {
    return;
  }

  recordSplatLoadDebug("init-splat");

  const splatUrl = getSplatUrl();

  if (!splatUrl) {
    recordSplatLoadDebug("missing-splat-url");
    setStatus("error", "Missing splat URL.");
    return;
  }

  setStatus("loading");
  armSlowLoadWatchdog();
  const reducedRevealMotion =
    window.matchMedia("(prefers-reduced-motion: reduce)").matches || DEBUG_SPLAT || Boolean(rotateRestore);
  if (!reducedRevealMotion) {
    document.documentElement.classList.add("splat-reveal-pending");
    splatStage.dataset.revealState = "pending";
  } else {
    document.documentElement.classList.remove("splat-reveal-pending");
  }

  try {
    console.log("[SPLAT] Loading from:", splatUrl);

    recordSplatLoadDebug("module-import-start");
    const [GaussianSplats3D, { installSplatColorGrade }, { HERO_REVEAL, installHeroReveal, prepareHeroReveal }, { HERO_CAMERA_INTRO, HERO_INTRO_BOOST, createHeroCameraIntro, createIntroClock }, { defaultCutoff, installDistanceCutoff }, { defaultFog, installDistanceFog }, { defaultCameraClip, installCameraClip }, { createAdaptiveResolution }] = await Promise.all([
      import(SPLAT_RENDERER_URL),
      import('./splat-color-renderer.mjs?v=1'),
      import('./splat-reveal.mjs?v=12'),
      import('./splat-camera-intro.mjs?v=6'),
      import('./splat-cutoff-core.mjs?v=2'),
      import('./splat-fog-core.mjs?v=4'),
      import('./splat-camera-clip-core.mjs?v=2'),
      import('./splat-render-pacing.mjs?v=1'),
    ]);
    recordSplatLoadDebug("module-import-done");

    console.log("[SPLAT] Renderer loaded:", GaussianSplats3D);

    const isMobile = window.matchMedia("(max-width: 700px)").matches;
    const manualRendering = isMobile;

    splatLoadDebug.manualRendering = manualRendering;

    const splatScale = isMobile ? SPLAT_CONFIG.splatScale * 0.73 : SPLAT_CONFIG.splatScale;
    // Desktop keeps the authored resting pose (subject right, copy left). Phones
    // centre the subject: the intro lands on, and scrolling starts from, a pose
    // turned toward the body.
    const heroBodyCenter = HERO_REVEAL.bodyOrigin.map(
      (value, index) => value * splatScale + SPLAT_CONFIG.splatPosition[index],
    );
    // The pose follows the live viewport so rotating the phone after load picks
    // the right one: centred in portrait, the desktop pose in landscape.
    const portraitQuery = window.matchMedia("(max-width: 700px)");
    const heroPoseForViewport = () =>
      portraitQuery.matches
        ? centerPoseOnPoint(SPLAT_CONFIG.cameraStart, heroBodyCenter)
        : SPLAT_CONFIG.cameraStart;
    let heroCameraStart = heroPoseForViewport();
    let heroCameraViewportKey = `${window.innerWidth}x${window.innerHeight}`;
    const refreshHeroCameraStart = () => {
      const key = `${window.innerWidth}x${window.innerHeight}`;
      if (key === heroCameraViewportKey) return;
      heroCameraViewportKey = key;
      heroCameraStart = heroPoseForViewport();
    };
    // Both modules clamp to 10s; mirror that so the idle-stop ceiling stays bounded.
    const heroCameraIntroDurationMs = Math.min(
      10000,
      Number(document.documentElement.dataset.heroCameraDuration || 3.2) * 1000 || 3200,
    );
    const heroRevealDurationMs = Math.min(
      10000,
      Number(document.documentElement.dataset.heroRevealDuration || 3) * 1000 || 3000,
    );
    const heroCameraIntro = createHeroCameraIntro({
      bodyOrigin: HERO_REVEAL.bodyOrigin,
      position: SPLAT_CONFIG.splatPosition,
      scale: splatScale,
      finalPose: heroCameraStart,
      durationMs: heroCameraIntroDurationMs,
      enabled: !reducedRevealMotion,
    });
    const initialCameraPosition = [...heroCameraIntro.initialPose.position];
    const initialCameraLookAt = [...heroCameraIntro.initialPose.lookAt];

    const viewer = new GaussianSplats3D.Viewer({
      rootElement: splatContainer,
      cameraUp: [0, -1, 0],
      initialCameraPosition,
      initialCameraLookAt,
      useBuiltInControls: false,
      selfDrivenMode: !manualRendering,
      sharedMemoryForWorkers: false,
      gpuAcceleratedSort: false,
      // Only the camera moves, so the splat mesh stays static. Static mode lets the
      // renderer skip sorts when the view barely changed and use its progressive
      // partial sorts instead of re-sorting all ~318k splats every frame.
      dynamicScene: false,
      halfPrecisionCovariancesOnGPU: false,
      freeIntermediateSplatData: true,
      ignoreDevicePixelRatio: false,
      sphericalHarmonicsDegree: 0,
      renderMode: GaussianSplats3D.RenderMode.OnChange,
      sceneRevealMode: GaussianSplats3D.SceneRevealMode.Instant,
      webXRMode: GaussianSplats3D.WebXRMode.None,
    });

    portfolioDiagnostics?.registerViewer('hero', viewer);
    splatLoadDebug.viewer = viewer;
    recordSplatLoadDebug("viewer-created", manualRendering ? "manual" : "self-driven");

    if (DEBUG_SPLAT_LOAD) {
      viewer.renderer?.domElement?.addEventListener("webglcontextlost", () => {
        recordSplatLoadDebug("webgl-context-lost");
      });
      viewer.renderer?.domElement?.addEventListener("webglcontextrestored", () => {
        recordSplatLoadDebug("webgl-context-restored");
      });
    }

    // Mobile used to render at 1 device pixel per CSS pixel to buy frame time.
    // Removing the per-frame full-scene sort freed that budget, so the splat can
    // be resolved closer to the panel. Lower MOBILE_SPLAT_PIXEL_RATIO if ?perfSplat
    // shows the p95 frame time drifting past 16.7ms on a real handset.
    const pixelRatioCeiling =
      DEBUG_SPLAT_PIXEL_RATIO > 0
        ? Math.min(3, DEBUG_SPLAT_PIXEL_RATIO)
        : isMobile
          ? MOBILE_SPLAT_PIXEL_RATIO
          : 1.5;
    const splatPixelRatio = Math.min(
      window.devicePixelRatio || 1,
      pixelRatioCeiling,
    );

    applySplatPixelRatio(viewer, splatPixelRatio);
    splatLoadDebug.effectivePixelRatio = splatPixelRatio;
    recordSplatLoadDebug("pixel-ratio", String(splatPixelRatio));

    // Motion is drawn at 1x and the ceiling returns ~300ms after input settles.
    // A ?splatPixelRatio override pins the resolution so comparisons stay honest.
    // Resizing the drawing buffer clears it, so the ratio is only recorded here
    // and applied inside the frame that redraws (see renderSplatFrame); applying
    // it from the pointer event or the settle timer presented a blank frame.
    let pendingPixelRatio = null;
    const heroResolution = createAdaptiveResolution({
      ceiling: splatPixelRatio,
      motionRatio: DEBUG_SPLAT_PIXEL_RATIO > 0 ? splatPixelRatio : 1,
      settleMs: HERO_ADAPTIVE_RESOLUTION_SETTLE_MS,
      apply(ratio) {
        pendingPixelRatio = ratio;
      },
    });
    const applyPendingPixelRatio = () => {
      if (pendingPixelRatio === null) return false;
      const ratio = pendingPixelRatio;
      pendingPixelRatio = null;
      applySplatPixelRatio(viewer, ratio);
      splatLoadDebug.effectivePixelRatio = ratio;
      recordSplatLoadDebug("pixel-ratio", String(ratio), false);
      return true;
    };
    window.__heroSplatResolution = heroResolution;

    const splatMesh = viewer.getSplatMesh();
    let resolveSplatTreeReady;
    const splatTreeReady = new Promise((resolve) => {
      resolveSplatTreeReady = resolve;
    });

    // GaussianSplats3D builds its visibility tree asynchronously and performs the
    // scene's first sort before that tree necessarily exists. In static mode, an
    // unchanged camera will not request another sort, leaving the unculled initial
    // ordering visible until a large enough scroll movement wakes it. Wait for the
    // tree explicitly on both devices before starting the reveal.
    splatMesh.onSplatTreeReady((tree) => {
      splatLoadDebug.treeReady = Boolean(tree);
      recordSplatLoadDebug(
        "splat-tree-ready",
        `nodes:${tree?.subTrees?.reduce(
          (count, subTree) => count + (subTree?.nodesWithIndexes?.length ?? 0),
          0,
        ) ?? 0}`,
      );
      resolveSplatTreeReady(tree);
    });

    const sceneOptions = {
      progressiveLoad: false,
      showLoadingUI: false,
      splatAlphaRemovalThreshold: SPLAT_CONFIG.alphaThreshold,
      scale: [splatScale, splatScale, splatScale],
      position: [...SPLAT_CONFIG.splatPosition],
      rotation: [0, 0, 0, 1],
      onProgress: onSplatDownloadProgress,
    };

    if (splatUrl.toLowerCase().includes(".ksplat")) {
      sceneOptions.format = GaussianSplats3D.SceneFormat.KSplat;
    } else if (splatUrl.toLowerCase().includes(".ply")) {
      sceneOptions.format = GaussianSplats3D.SceneFormat.Ply;
    }

    recordSplatLoadDebug("scene-load-start");
    await viewer.addSplatScene(splatUrl, sceneOptions);
    recordSplatLoadDebug(
      "scene-load-done",
      `sort:${viewer.lastSortTime ?? 0}ms splats:${viewer.getSplatMesh().getSplatCount()}`,
    );

    console.log("[SPLAT] Scene added successfully.");

    warmSplatCache(splatUrl);

    const updateHeroDepthShader = installHeroDepthShader(splatMesh);
    const heroReveal = installHeroReveal(viewer, {
      position: SPLAT_CONFIG.splatPosition,
      scale: splatScale,
      durationMs: heroRevealDurationMs,
      lightTheme: isLightTheme(),
      reducedMotion: reducedRevealMotion,
      onState(state) {
        splatStage.dataset.revealState = state;
        // Covers reduced motion (complete at start) and a scroll that cuts the reveal short.
        if (state === "complete") playHeroIntro();
        if (state === "complete" && !heroCameraIntro.active) releaseHeroIntroLock();
      },
      onProgress(progress) {
        if (progress >= HERO_REVEAL.copyRevealAt) playHeroIntro();
      },
    });
    if (window.__splatColorDebug) window.__splatColorDebug.attach(viewer);
    else installSplatColorGrade(viewer);
    const distanceContext = { position: SPLAT_CONFIG.splatPosition, scale: splatScale };
    if (window.__splatCutoffDebug) window.__splatCutoffDebug.attach(viewer, distanceContext);
    else installDistanceCutoff(viewer, defaultCutoff(), distanceContext);
    if (window.__splatFogDebug) window.__splatFogDebug.attach(viewer, distanceContext);
    else installDistanceFog(viewer, defaultFog(), distanceContext);
    if (window.__splatCameraClipDebug) window.__splatCameraClipDebug.attach(viewer);
    else installCameraClip(viewer, defaultCameraClip());

    {
      const existingTree = splatMesh.getSplatTree?.();

      if (existingTree && !splatLoadDebug.treeReady) {
        splatLoadDebug.treeReady = true;
        resolveSplatTreeReady(existingTree);
      }

      await splatTreeReady;
      // Drain any earlier ordering before requesting the final tree-aware sort.
      if (viewer.sortRunning && viewer.sortPromise) await viewer.sortPromise;
      recordSplatLoadDebug("post-tree-sort-start");

      // lookAt updates the quaternion, while the sorter reads matrixWorld directly.
      // Refresh it immediately before forcing the definitive post-tree sort.
      viewer.camera?.updateMatrixWorld(true);
      const sortStarted = await viewer.runSplatSort(true, true);
      const postTreeSort = sortStarted ? viewer.sortPromise : null;

      if (postTreeSort) {
        await postTreeSort;
      }

      splatLoadDebug.postTreeSortComplete = true;
      recordSplatLoadDebug(
        "post-tree-sort-done",
        `sort:${viewer.lastSortTime ?? 0}ms splats:${viewer.splatRenderCount}`,
      );

      viewer.forceRenderNextFrame?.();
      viewer.render();
      viewer.renderNextFrame = false;

      if (DEBUG_SPLAT_LOAD) {
        splatLoadDebug.renders += 1;
      }

      recordSplatLoadDebug(
        "post-tree-frame-rendered",
        `instances:${splatMesh.geometry.instanceCount}`,
      );
    }

    // Compile and upload the exact graded/reveal shader, then wait for the GPU
    // while the canvas is still hidden. Start the animation clock afterwards.
    recordSplatLoadDebug("reveal-warmup-start");
    await prepareHeroReveal(viewer);
    recordSplatLoadDebug("reveal-warmup-done");

    if (!manualRendering) {
      viewer.start();
      recordSplatLoadDebug("viewer-started");
    }
    let viewerRunning = true;

    const introStartedAt = performance.now();
    // Both animations read this clock, so a scroll speed-up keeps them in step.
    const heroIntroClock = createIntroClock();
    heroIntroClock.start(introStartedAt);
    heroCameraIntro.start(introStartedAt);
    heroReveal.start(introStartedAt + (reducedRevealMotion ? 0 : HERO_CAMERA_INTRO.revealLeadMs));
    setStatus("ready");
    recordSplatLoadDebug("status-ready");

    let renderStopTimer = null;
    let idleStopEligibilityTimer = null;
    let resolutionSettleTimer = null;
    let allowIdleStop = false;
    let splatInView = false;
    let pendingManualSort = null;
    let lastRenderedProgress = null;
    const pointerParallaxEnabled =
      window.matchMedia("(hover: hover) and (pointer: fine)").matches &&
      !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const pointerTarget = { x: 0, y: 0 };
    const pointerPosition = { x: 0, y: 0 };

    // Restores the sharp ceiling once motion has settled, then draws one frame
    // so the sharp image is what remains on screen. One timer per motion burst:
    // it re-arms for the remainder rather than resetting on every pointer event.
    const scheduleResolutionSettle = () => {
      if (resolutionSettleTimer !== null || !heroResolution.inMotion) {
        return;
      }

      resolutionSettleTimer = setTimeout(() => {
        resolutionSettleTimer = null;

        if (heroResolution.settle(performance.now())) {
          if (splatInView && !document.hidden) {
            heroFrameDriver.request({ force: true });
          }
        } else if (heroResolution.inMotion) {
          scheduleResolutionSettle();
        }
      }, Math.max(16, heroResolution.remainingMs(performance.now())));
    };

    const noteHeroMotion = () => {
      heroResolution.noteMotion(performance.now());
      scheduleResolutionSettle();
    };

    const setPointerTarget = (x, y) => {
      const nextX = Math.min(1, Math.max(-1, x));
      const nextY = Math.min(1, Math.max(-1, y));
      const changed = nextX !== pointerTarget.x || nextY !== pointerTarget.y;

      pointerTarget.x = nextX;
      pointerTarget.y = nextY;

      if (changed && splatInView && !document.hidden) {
        noteHeroMotion();
        heroFrameDriver.request();
      }
    };

    const updatePointerParallax = (delta, requestNextFrame) => {
      if (!pointerParallaxEnabled) {
        return false;
      }

      const previousX = pointerPosition.x;
      const previousY = pointerPosition.y;
      const follow = 1 - Math.exp(
        -delta / HERO_POINTER_PARALLAX_CONFIG.smoothingMs,
      );

      pointerPosition.x += (pointerTarget.x - pointerPosition.x) * follow;
      pointerPosition.y += (pointerTarget.y - pointerPosition.y) * follow;

      const driftX = Math.abs(pointerTarget.x - pointerPosition.x);
      const driftY = Math.abs(pointerTarget.y - pointerPosition.y);

      if (driftX < HERO_POINTER_PARALLAX_CONFIG.epsilon) {
        pointerPosition.x = pointerTarget.x;
      }

      if (driftY < HERO_POINTER_PARALLAX_CONFIG.epsilon) {
        pointerPosition.y = pointerTarget.y;
      }

      if (
        pointerPosition.x !== pointerTarget.x ||
        pointerPosition.y !== pointerTarget.y
      ) {
        requestNextFrame();
      }

      return pointerPosition.x !== previousX || pointerPosition.y !== previousY;
    };

    const applyPointerParallax = (position, lookAt) => {
      const forward = lookAt.map((value, index) => value - position[index]);
      const forwardLength = Math.hypot(...forward) || 1;
      const normalizedForward = forward.map((value) => value / forwardLength);
      const cameraUp = [0, -1, 0];
      const right = [
        normalizedForward[1] * cameraUp[2] - normalizedForward[2] * cameraUp[1],
        normalizedForward[2] * cameraUp[0] - normalizedForward[0] * cameraUp[2],
        normalizedForward[0] * cameraUp[1] - normalizedForward[1] * cameraUp[0],
      ];
      const rightLength = Math.hypot(...right) || 1;
      const normalizedRight = right.map((value) => value / rightLength);
      const screenUp = [
        normalizedRight[1] * normalizedForward[2] -
          normalizedRight[2] * normalizedForward[1],
        normalizedRight[2] * normalizedForward[0] -
          normalizedRight[0] * normalizedForward[2],
        normalizedRight[0] * normalizedForward[1] -
          normalizedRight[1] * normalizedForward[0],
      ];
      const horizontal =
        pointerPosition.x *
        HERO_POINTER_PARALLAX_CONFIG.horizontalTravel *
        HERO_POINTER_PARALLAX_CONFIG.translationStrength;
      const vertical =
        -pointerPosition.y *
        HERO_POINTER_PARALLAX_CONFIG.verticalTravel *
        HERO_POINTER_PARALLAX_CONFIG.translationStrength;
      const offset = normalizedRight.map(
        (value, index) => value * horizontal + screenUp[index] * vertical,
      );
      const pivot = HERO_POINTER_PARALLAX_CONFIG.pivot.map(
        (value, index) =>
          value + lookAt[index] - SPLAT_CONFIG.cameraStart.lookAt[index],
      );
      const rotateAroundAxis = (point, origin, axis, angle) => {
        const axisLength = Math.hypot(...axis) || 1;
        const [axisX, axisY, axisZ] = axis.map((value) => value / axisLength);
        const relative = point.map((value, index) => value - origin[index]);
        const cosine = Math.cos(angle);
        const sine = Math.sin(angle);
        const dot =
          relative[0] * axisX + relative[1] * axisY + relative[2] * axisZ;
        const cross = [
          axisY * relative[2] - axisZ * relative[1],
          axisZ * relative[0] - axisX * relative[2],
          axisX * relative[1] - axisY * relative[0],
        ];

        return origin.map(
          (value, index) =>
            value +
            relative[index] * cosine +
            cross[index] * sine +
            axis[index] / axisLength * dot * (1 - cosine),
        );
      };
      const yaw =
        pointerPosition.x * HERO_POINTER_PARALLAX_CONFIG.yawDegrees * Math.PI / 180;
      const pitch =
        -pointerPosition.y * HERO_POINTER_PARALLAX_CONFIG.pitchDegrees * Math.PI / 180;
      const yawedPosition = rotateAroundAxis(position, pivot, cameraUp, yaw);
      const yawedForward = pivot.map((value, index) => value - yawedPosition[index]);
      const pitchAxis = [
        yawedForward[1] * cameraUp[2] - yawedForward[2] * cameraUp[1],
        yawedForward[2] * cameraUp[0] - yawedForward[0] * cameraUp[2],
        yawedForward[0] * cameraUp[1] - yawedForward[1] * cameraUp[0],
      ];
      const orbitedPosition = rotateAroundAxis(yawedPosition, pivot, pitchAxis, pitch);

      // Orbiting supplies the head-turning rotation, while adding the existing
      // camera-plane offset preserves the original translational parallax.
      return {
        position: orbitedPosition.map((value, index) => value + offset[index]),
        lookAt: pivot.map((value, index) => value + offset[index]),
      };
    };

    const clearRenderStopTimer = () => {
      if (renderStopTimer) {
        clearTimeout(renderStopTimer);
        renderStopTimer = null;
      }
    };

    const stopViewer = () => {
      clearRenderStopTimer();

      if (!manualRendering && viewerRunning) {
        viewer.stop();
      }

      viewerRunning = false;
    };

    const ensureViewerRunning = () => {
      clearRenderStopTimer();

      if (!viewerRunning) {
        if (!manualRendering) {
          viewer.start();
        }
        viewerRunning = true;
      }
    };

    const stopViewerAfterIdle = (delay = 280) => {
      if (!allowIdleStop || !viewerRunning) {
        return;
      }

      clearRenderStopTimer();

      renderStopTimer = setTimeout(() => {
        renderStopTimer = null;

        if (!document.hidden) {
          if (!manualRendering) {
            viewer.stop();
          }

          viewerRunning = false;
        }
      }, delay);
    };

    // The load pipeline already awaited the tree, the post-tree sort and the GPU
    // warm-up, so the only work left after "ready" is the intro, the reveal and
    // any sort they trigger. Hold the viewer awake until those report complete,
    // with a ceiling just past the configured animations as the fallback.
    const idleStopDeadline =
      introStartedAt +
      (reducedRevealMotion
        ? 0
        : Math.max(
            heroCameraIntroDurationMs,
            HERO_CAMERA_INTRO.revealLeadMs + heroRevealDurationMs,
          )) +
      HERO_IDLE_STOP_SAFETY_MS;

    const checkIdleStopEligibility = () => {
      idleStopEligibilityTimer = null;

      if (allowIdleStop) {
        return;
      }

      const now = performance.now();
      const settled =
        !heroReveal.active && !heroCameraIntro.active && !viewer.sortRunning;

      if (!settled && now < idleStopDeadline) {
        idleStopEligibilityTimer = setTimeout(checkIdleStopEligibility, 120);
        return;
      }

      allowIdleStop = true;
      recordSplatLoadDebug(
        "idle-stop-allowed",
        settled ? "settled" : "safety-ceiling",
      );
      stopViewerAfterIdle(600);
    };

    const renderManualViewerFrame = () => {
      if (
        !manualRendering ||
        !viewerRunning ||
        document.hidden ||
        !splatInView
      ) {
        return;
      }

      viewer.update();

      if (DEBUG_SPLAT_LOAD) {
        splatLoadDebug.updateCalls += 1;
        recordSplatLoadDebug(
          "viewer-update",
          `sort:${Boolean(viewer.sortRunning)} next:${Boolean(viewer.renderNextFrame)}`,
          false,
        );
      }

      const shouldRender = viewer.shouldRender();

      if (DEBUG_SPLAT_LOAD) {
        splatLoadDebug.renderChecks += 1;
        splatLoadDebug.lastShouldRender = shouldRender;
      }

      if (shouldRender) {
        viewer.render();

        if (DEBUG_SPLAT_LOAD) {
          splatLoadDebug.renders += 1;
          recordSplatLoadDebug(
            "viewer-render",
            `instances:${viewer.getSplatMesh().geometry.instanceCount}`,
            false,
          );
        }
      }

      viewer.renderNextFrame = false;

      // A sort that lands after the loop parks would leave the last frame showing
      // the previous ordering, so wake the loop once when it resolves. Static scene
      // mode makes that safe: an unchanged camera starts no further sorts, so this
      // no longer feeds itself an endless chain of full-scene sorts.
      const activeSort = viewer.sortRunning ? viewer.sortPromise : null;

      if (DEBUG_SPLAT_LOAD && viewer.sortRunning) {
        recordSplatLoadDebug(
          "sort-observed",
          `promise:${Boolean(viewer.sortPromise)}`,
          false,
        );
      }

      if (activeSort && activeSort !== pendingManualSort) {
        pendingManualSort = activeSort;
        activeSort.finally(() => {
          if (pendingManualSort === activeSort) {
            pendingManualSort = null;
          }

          if (viewerRunning && splatInView && !document.hidden) {
            heroFrameDriver.request({ force: true });
          }
        });
      }
    };

    const renderSplatFrame = ({ smoothed, delta, force, requestNextFrame }) => {
      // Read once per frame: each read drains part of any pending boost.
      const introNow = heroIntroClock.now(performance.now());

      if (document.hidden || !splatInView) {
        return;
      }

      const pointerMoved = updatePointerParallax(delta, requestNextFrame);
      const revealChanged = heroReveal.update(introNow, smoothed);
      const introCameraChanged = heroCameraIntro.active;
      if (heroReveal.active) requestNextFrame();

      const scrollMoved = smoothed !== lastRenderedProgress;

      if (!force && !scrollMoved && !pointerMoved && !revealChanged && !introCameraChanged) {
        return;
      }

      // Forced redraws (theme, resize, the post-settle sharp frame) are not
      // motion; only a changing picture drops the hero to its motion resolution.
      if (scrollMoved || pointerMoved || revealChanged || introCameraChanged) {
        noteHeroMotion();
      }

      lastRenderedProgress = smoothed;
      refreshHeroCameraStart();

      const progress = easeScrollProgress(smoothed);
      const scrollPose = computeScrollPosition(
        progress,
        heroCameraStart,
        SPLAT_CONFIG.cameraEnd,
        SPLAT_CONFIG.lookAtTiming ?? 1,
      );
      const introPose = heroCameraIntro.update(introNow, scrollPose, smoothed);
      if (heroCameraIntro.active) requestNextFrame();
      else if (!heroReveal.active) releaseHeroIntroLock();
      const { position, lookAt } = applyPointerParallax(
        introPose.position,
        introPose.lookAt,
      );

      if (viewer.camera) {
        viewer.camera.position.set(
          position[0],
          position[1],
          position[2],
        );
        viewer.camera.lookAt(lookAt[0], lookAt[1], lookAt[2]);
      }

      updateHeroDepthShader?.(smoothed);

      ensureViewerRunning();
      viewer.forceRenderNextFrame?.();

      // A resized buffer must be redrawn before this frame is presented. The
      // self-driven loop would only draw on its next tick (and a parked viewer
      // has no tick yet), so draw synchronously whenever the ratio changed.
      if (applyPendingPixelRatio() && !manualRendering) {
        viewer.update();
        if (viewer.shouldRender()) viewer.render();
        viewer.renderNextFrame = false;
      }

      renderManualViewerFrame();
    };

    syncHeroDepthTheme = () => {
      heroReveal.setLightTheme(isLightTheme());
      heroFrameDriver.request({ force: true });
    };

    if (DEBUG_SPLAT) {
      initDebugMode(viewer, isMobile);
    } else {
      const observer = new IntersectionObserver(
        ([entry]) => {
          splatInView = entry.isIntersecting;

          if (splatInView) {
            ensureViewerRunning();
            heroFrameDriver.request({ force: true });
          } else {
            stopViewer();
          }
        },
        { threshold: 0 },
      );

      observer.observe(splatContainer);

      if (pointerParallaxEnabled) {
        window.addEventListener("pointermove", (event) => {
          setPointerTarget(
            (event.clientX / Math.max(1, window.innerWidth)) * 2 - 1,
            (event.clientY / Math.max(1, window.innerHeight)) * 2 - 1,
          );
        }, { passive: true });

        document.documentElement.addEventListener("pointerleave", () => {
          setPointerTarget(0, 0);
        });
      }

      initHeroParallaxDebug(() => heroFrameDriver.request({ force: true }));

      // Priority 100 keeps the render after every style write of the frame.
      heroFrameDriver.subscribe(renderSplatFrame, 100);
      heroFrameDriver.onIdle(() => stopViewerAfterIdle());

      // A slow load has already unlocked the page, so scrolling scrolls there.
      if (!reducedRevealMotion && isHeroScrollLocked()) {
        installHeroIntroBoost({
          config: HERO_INTRO_BOOST,
          clock: heroIntroClock,
          isPlaying: () => heroCameraIntro.active || heroReveal.active,
          requestFrame: () => heroFrameDriver.request(),
        });
      }

      const samplePerf = createSplatPerfProbe(viewer);

      if (samplePerf) {
        window.__heroSplatViewer = viewer;
        heroFrameDriver.subscribe(samplePerf, 200);
      }

      document.addEventListener("visibilitychange", () => {
        if (document.hidden) {
          stopViewer();
        } else if (splatInView) {
          // The frame driver already queued a forced frame; make sure the viewer
          // is awake to draw it. Its idle callback parks the viewer afterwards.
          ensureViewerRunning();
          heroFrameDriver.request({ force: true });
        }
      });

      splatInView = true;
      ensureViewerRunning();
      checkIdleStopEligibility();
      heroFrameDriver.request({ force: true });
    }
  } catch (error) {
    const message = error?.stack || error?.message || String(error);

    window.__splatDebugError = message;
    console.error("[SPLAT] Failed:", error);

    recordSplatLoadDebug("splat-error", error?.message || String(error));
    setStatus("error", "The splat could not be loaded. Check console.");
  }
};

const showToast = (message) => {
  const existing = document.querySelector(".splat-debug-toast");
  existing?.remove();

  const toast = document.createElement("div");
  toast.className = "splat-debug-toast";
  toast.textContent = message;
  toast.style.cssText = [
    "position:fixed",
    "bottom:24px",
    "left:50%",
    "transform:translateX(-50%)",
    "z-index:10001",
    "padding:10px 18px",
    "border-radius:999px",
    "font:600 13px/1.4 Inter,system-ui,sans-serif",
    "color:#07101f",
    "background:linear-gradient(135deg,#8dd8ff,#f0f9ff)",
    "box-shadow:0 12px 32px rgba(0,0,0,0.35)",
    "pointer-events:none",
    "opacity:1",
    "transition:opacity 0.35s ease",
  ].join(";");
  document.body.appendChild(toast);

  setTimeout(() => {
    toast.style.opacity = "0";
    setTimeout(() => toast.remove(), 350);
  }, 2000);
};

const formatSplatConfigSnippet = (keyframes, splatConfig) =>
  `const SPLAT_CONFIG = {
  cameraStart: {
    position: [${keyframes.start.position.join(", ")}],
    lookAt:    [${keyframes.start.lookAt.join(", ")}],
  },
  cameraEnd: {
    position: [${keyframes.end.position.join(", ")}],
    lookAt:    [${keyframes.end.lookAt.join(", ")}],
  },
  splatPosition: [${splatConfig.splatPosition.join(", ")}],
  splatScale: ${splatConfig.splatScale},
  alphaThreshold: ${splatConfig.alphaThreshold},
  lookAtTiming: ${splatConfig.lookAtTiming ?? 1},
  scrollEndAt: ${splatConfig.scrollEndAt ?? 1},
};`;

const copyConfig = async (keyframes, splatConfig) => {
  const snippet = formatSplatConfigSnippet(keyframes, splatConfig);

  try {
    await navigator.clipboard.writeText(snippet);
    showToast("Config copied!");
  } catch {
    showToast("Copy failed — see console.");
    console.log("[SPLAT] Config:\n", snippet);
  }

  console.log("[SPLAT] Current keyframes:", keyframes);
  console.log("[SPLAT] Current splat config:", splatConfig);
  window.__splatConfig = { keyframes, ...splatConfig };
};

const injectDebugPanelStyles = () => {
  if (document.getElementById("splat-debug-styles")) {
    return;
  }

  const style = document.createElement("style");
  style.id = "splat-debug-styles";
  style.textContent = `
    #splat-debug-panel {
      position: fixed;
      top: 16px;
      right: 16px;
      z-index: 10000;
      width: min(92vw, 320px);
      max-height: calc(100vh - 32px);
      overflow: auto;
      padding: 14px;
      border: 1px solid rgba(141, 216, 255, 0.35);
      border-radius: 16px;
      background: rgba(4, 8, 20, 0.92);
      backdrop-filter: blur(14px);
      box-shadow: 0 20px 60px rgba(0, 0, 0, 0.45);
      color: #e2e8f0;
      font: 500 12px/1.4 Inter, system-ui, sans-serif;
    }
    #splat-debug-panel h2 {
      margin: 0 0 10px;
      font-size: 14px;
      font-weight: 800;
      letter-spacing: 0.04em;
    }
    #splat-debug-panel .splat-debug-section {
      margin-bottom: 12px;
      padding-bottom: 10px;
      border-bottom: 1px solid rgba(255, 255, 255, 0.1);
    }
    #splat-debug-panel .splat-debug-section-title {
      margin: 0 0 8px;
      color: #8dd8ff;
      font-size: 10px;
      font-weight: 800;
      letter-spacing: 0.14em;
      text-transform: uppercase;
    }
    #splat-debug-panel .splat-debug-row {
      display: grid;
      grid-template-columns: 42px 1fr 58px;
      gap: 6px;
      align-items: center;
      margin-bottom: 6px;
    }
    #splat-debug-panel .splat-debug-row label {
      color: #94a3b8;
      font-size: 10px;
      font-weight: 700;
    }
    #splat-debug-panel input[type="range"] {
      width: 100%;
      accent-color: #8dd8ff;
    }
    #splat-debug-panel input[type="number"] {
      width: 100%;
      padding: 4px 6px;
      border: 1px solid rgba(255, 255, 255, 0.14);
      border-radius: 8px;
      background: rgba(255, 255, 255, 0.06);
      color: #f8fafc;
      font: 600 11px/1.2 ui-monospace, SFMono-Regular, Menlo, monospace;
    }
    #splat-debug-panel .splat-debug-actions {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 8px;
      margin-top: 10px;
    }
    #splat-debug-panel button {
      padding: 8px 10px;
      border: 1px solid rgba(141, 216, 255, 0.35);
      border-radius: 10px;
      background: rgba(141, 216, 255, 0.12);
      color: #e2e8f0;
      font: 700 11px/1 Inter, system-ui, sans-serif;
      cursor: pointer;
    }
    #splat-debug-panel button:hover {
      background: rgba(141, 216, 255, 0.22);
    }
    #splat-debug-panel .splat-debug-caption {
      margin: 0 0 8px;
      color: #64748b;
      font-size: 10px;
      line-height: 1.4;
    }
    #splat-debug-panel .splat-debug-readout {
      margin: 6px 0 0;
      padding: 8px;
      border-radius: 8px;
      background: rgba(255, 255, 255, 0.05);
      color: #94a3b8;
      font: 600 10px/1.5 ui-monospace, SFMono-Regular, Menlo, monospace;
      white-space: pre-wrap;
      word-break: break-all;
    }
    #splat-debug-panel .splat-debug-keyframe-actions {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 8px;
      margin: 8px 0;
    }
    #splat-debug-panel .splat-debug-keyframe-status {
      margin: 0 0 6px;
      color: #94a3b8;
      font: 600 10px/1.5 ui-monospace, SFMono-Regular, Menlo, monospace;
    }
    #splat-debug-panel button.is-active {
      background: rgba(141, 216, 255, 0.35);
      border-color: rgba(141, 216, 255, 0.7);
    }
    #splat-debug-panel .splat-debug-hint {
      margin: 8px 0 0;
      color: #64748b;
      font-size: 10px;
      line-height: 1.5;
    }
  `;
  document.head.appendChild(style);
};

const formatVec3 = (values) =>
  `[${values.map((value) => value.toFixed(3)).join(", ")}]`;

const buildDebugPanel = ({
  config,
  keyframes,
  onApplyPosition,
  onApplyLookAt,
  onSetStart,
  onSetEnd,
  onApplyLookAtTiming,
  onApplyScrollEndAt,
  onCopy,
  onReset,
  onSave,
  onClear,
  onPreviewChange,
}) => {
  injectDebugPanelStyles();

  const existing = document.getElementById("splat-debug-panel");
  existing?.remove();

  const panel = document.createElement("div");
  panel.id = "splat-debug-panel";
  panel.innerHTML = `
    <h2>Splat Debug</h2>
    <div class="splat-debug-section" data-section="camera"></div>
    <div class="splat-debug-section" data-section="keyframes"></div>
    <div class="splat-debug-actions">
      <button type="button" data-action="copy">Copy Config (C)</button>
      <button type="button" data-action="reset">Reset (R)</button>
      <button type="button" data-action="save">Save to Local Storage</button>
      <button type="button" data-action="clear">Clear Saved Config</button>
    </div>
    <p class="splat-debug-hint">Position the camera, press Set Start / Set End, then scrub scroll % to preview the bezier path. Press C to copy, R to reset.</p>
  `;
  document.body.appendChild(panel);

  const fields = {};
  const cameraSection = panel.querySelector('[data-section="camera"]');
  const keyframesSection = panel.querySelector('[data-section="keyframes"]');

  cameraSection.innerHTML =
    '<p class="splat-debug-section-title">Camera</p><p class="splat-debug-caption">px/py/pz pan the camera without changing aim. lx/ly/lz adjust where it looks.</p>';
  keyframesSection.innerHTML =
    '<p class="splat-debug-section-title">Keyframes</p><p class="splat-debug-caption">Capture scroll start and end poses, then preview the path between them. Lower look speed slows aim shift vs movement. Lower end-at finishes the path sooner while scrolling.</p>';

  const addField = (
    section,
    key,
    label,
    min,
    max,
    step,
    getValue,
    setValue,
    onApply,
  ) => {
    const row = document.createElement("div");
    row.className = "splat-debug-row";

    const labelEl = document.createElement("label");
    labelEl.textContent = label;
    labelEl.setAttribute("for", `splat-debug-${key}`);

    const slider = document.createElement("input");
    slider.type = "range";
    slider.id = `splat-debug-${key}`;
    slider.min = String(min);
    slider.max = String(max);
    slider.step = String(step);
    slider.value = String(getValue());

    const number = document.createElement("input");
    number.type = "number";
    number.min = String(min);
    number.max = String(max);
    number.step = String(step);
    number.value = String(getValue());

    const syncFromSlider = () => {
      const value = Number(slider.value);
      number.value = String(value);
      setValue(value);
      onApply();
    };

    const syncFromNumber = () => {
      const value = Number(number.value);
      slider.value = String(value);
      setValue(value);
      onApply();
    };

    slider.addEventListener("input", syncFromSlider);
    number.addEventListener("change", syncFromNumber);

    row.append(labelEl, slider, number);
    section.appendChild(row);

    fields[key] = { slider, number, getValue, setValue };
  };

  const addVectorFields = (
    section,
    prefix,
    labels,
    targetKey,
    min,
    max,
    step,
    onApply,
  ) => {
    labels.forEach((label, index) => {
      addField(
        section,
        `${prefix}${index}`,
        label,
        min,
        max,
        step,
        () => config[targetKey][index],
        (value) => {
          config[targetKey][index] = value;
        },
        onApply,
      );
    });
  };

  addVectorFields(
    cameraSection,
    "camPos",
    ["px", "py", "pz"],
    "cameraPosition",
    -20,
    20,
    0.01,
    onApplyPosition,
  );
  addVectorFields(
    cameraSection,
    "camLook",
    ["lx", "ly", "lz"],
    "cameraLookAt",
    -10,
    10,
    0.01,
    onApplyLookAt,
  );

  const keyframeActions = document.createElement("div");
  keyframeActions.className = "splat-debug-keyframe-actions";

  const setStartButton = document.createElement("button");
  setStartButton.type = "button";
  setStartButton.textContent = "Set Start";
  setStartButton.dataset.keyframe = "start";

  const setEndButton = document.createElement("button");
  setEndButton.type = "button";
  setEndButton.textContent = "Set End";
  setEndButton.dataset.keyframe = "end";

  setStartButton.addEventListener("click", onSetStart);
  setEndButton.addEventListener("click", onSetEnd);

  keyframeActions.append(setStartButton, setEndButton);
  keyframesSection.appendChild(keyframeActions);

  const startStatus = document.createElement("p");
  startStatus.className = "splat-debug-keyframe-status";
  startStatus.dataset.keyframeStatus = "start";

  const endStatus = document.createElement("p");
  endStatus.className = "splat-debug-keyframe-status";
  endStatus.dataset.keyframeStatus = "end";

  keyframesSection.append(startStatus, endStatus);

  addField(
    keyframesSection,
    "lookAtTiming",
    "look",
    0.1,
    3,
    0.05,
    () => config.lookAtTiming ?? 1,
    (value) => {
      config.lookAtTiming = value;
    },
    onApplyLookAtTiming,
  );

  addField(
    keyframesSection,
    "scrollEndAt",
    "end",
    0.1,
    1,
    0.05,
    () => config.scrollEndAt ?? 1,
    (value) => {
      config.scrollEndAt = value;
    },
    onApplyScrollEndAt,
  );

  const previewReadout = document.createElement("pre");
  previewReadout.className = "splat-debug-readout";
  previewReadout.textContent = "scroll 0%";

  const previewRow = document.createElement("div");
  previewRow.className = "splat-debug-row";
  previewRow.style.marginTop = "8px";

  const previewLabel = document.createElement("label");
  previewLabel.textContent = "scroll";
  previewLabel.setAttribute("for", "splat-debug-preview");

  const previewSlider = document.createElement("input");
  previewSlider.type = "range";
  previewSlider.id = "splat-debug-preview";
  previewSlider.min = "0";
  previewSlider.max = "100";
  previewSlider.step = "1";
  previewSlider.value = "0";

  const previewNumber = document.createElement("input");
  previewNumber.type = "number";
  previewNumber.min = "0";
  previewNumber.max = "100";
  previewNumber.step = "1";
  previewNumber.value = "0";

  const handlePreviewInput = () => {
    const percent = Number(previewSlider.value);
    previewNumber.value = String(percent);
    onPreviewChange(percent);
  };

  previewSlider.addEventListener("input", handlePreviewInput);
  previewNumber.addEventListener("change", () => {
    previewSlider.value = String(previewNumber.value);
    handlePreviewInput();
  });

  previewRow.append(previewLabel, previewSlider, previewNumber);
  keyframesSection.append(previewRow, previewReadout);

  panel.querySelector('[data-action="copy"]').addEventListener("click", onCopy);
  panel.querySelector('[data-action="reset"]').addEventListener("click", onReset);
  panel.querySelector('[data-action="save"]').addEventListener("click", onSave);
  panel.querySelector('[data-action="clear"]').addEventListener("click", onClear);

  const refreshInputs = () => {
    Object.values(fields).forEach(({ slider, number, getValue }) => {
      const value = getValue();
      slider.value = String(value);
      number.value = String(value);
    });
  };

  const refreshLookAtInputs = () => {
    ["camLook0", "camLook1", "camLook2"].forEach((key) => {
      const field = fields[key];
      if (!field) {
        return;
      }
      const value = field.getValue();
      field.slider.value = String(value);
      field.number.value = String(value);
    });
  };

  const refreshKeyframeReadouts = ({ startSet, endSet }) => {
    startStatus.textContent = startSet
      ? `Start: set\npos ${formatVec3(keyframes.start.position)}\nlook ${formatVec3(keyframes.start.lookAt)}`
      : "Start: not set";
    endStatus.textContent = endSet
      ? `End: set\npos ${formatVec3(keyframes.end.position)}\nlook ${formatVec3(keyframes.end.lookAt)}`
      : "End: not set";
    setStartButton.classList.toggle("is-active", startSet);
    setEndButton.classList.toggle("is-active", endSet);
  };

  const updatePreviewReadout = ({ position, lookAt, lookAtProgress }, progress) => {
    previewReadout.textContent =
      `scroll ${(progress * 100).toFixed(0)}%\n` +
      `aim ${((lookAtProgress ?? progress) * 100).toFixed(0)}%\n` +
      `pos ${formatVec3(position)}\n` +
      `look ${formatVec3(lookAt)}`;
  };

  const resetPreviewControls = () => {
    previewSlider.value = "0";
    previewNumber.value = "0";
  };

  return {
    refreshInputs,
    refreshLookAtInputs,
    refreshKeyframeReadouts,
    updatePreviewReadout,
    resetPreviewControls,
    fields,
  };
};

const cloneDefaultConfig = (defaults) => ({
  cameraPosition: [...defaults.cameraPosition],
  cameraLookAt: [...defaults.cameraLookAt],
  splatPosition: [...defaults.splatPosition],
  splatScale: defaults.splatScale,
  alphaThreshold: defaults.alphaThreshold,
  lookAtTiming: defaults.lookAtTiming ?? 1,
  scrollEndAt: defaults.scrollEndAt ?? 1,
});

const captureCameraPose = (viewer, config) => ({
  position: viewer.camera
    ? [
        viewer.camera.position.x,
        viewer.camera.position.y,
        viewer.camera.position.z,
      ]
    : [...config.cameraPosition],
  lookAt: [...config.cameraLookAt],
});

const initDebugMode = async (viewer, isMobile) => {
  const defaultKeyframes = cloneKeyframes({
    start: SPLAT_CONFIG.cameraStart,
    end: SPLAT_CONFIG.cameraEnd,
  });

  const defaults = {
    cameraPosition: [...SPLAT_CONFIG.cameraStart.position],
    cameraLookAt: [...SPLAT_CONFIG.cameraStart.lookAt],
    splatPosition: [...SPLAT_CONFIG.splatPosition],
    splatScale: isMobile ? SPLAT_CONFIG.splatScale * 0.73 : SPLAT_CONFIG.splatScale,
    alphaThreshold: SPLAT_CONFIG.alphaThreshold,
    lookAtTiming: SPLAT_CONFIG.lookAtTiming ?? 1,
    scrollEndAt: SPLAT_CONFIG.scrollEndAt ?? 1,
  };

  let config = cloneDefaultConfig(defaults);
  let keyframes = cloneKeyframes(defaultKeyframes);
  let previewProgress = 0;
  let startSet = false;
  let endSet = false;
  let viewOffset = [
    config.cameraLookAt[0] - config.cameraPosition[0],
    config.cameraLookAt[1] - config.cameraPosition[1],
    config.cameraLookAt[2] - config.cameraPosition[2],
  ];

  const syncViewOffsetFromConfig = () => {
    viewOffset = [
      config.cameraLookAt[0] - config.cameraPosition[0],
      config.cameraLookAt[1] - config.cameraPosition[1],
      config.cameraLookAt[2] - config.cameraPosition[2],
    ];
  };

  const panLookAtWithCamera = () => {
    config.cameraLookAt[0] = config.cameraPosition[0] + viewOffset[0];
    config.cameraLookAt[1] = config.cameraPosition[1] + viewOffset[1];
    config.cameraLookAt[2] = config.cameraPosition[2] + viewOffset[2];
  };

  const refreshKeyframeUi = () => {
    panelApi?.refreshKeyframeReadouts({ startSet, endSet });
  };

  try {
    const saved = localStorage.getItem(SPLAT_DEBUG_STORAGE_KEY);
    if (saved) {
      const parsed = JSON.parse(saved);

      if (parsed.config) {
        config = {
          ...cloneDefaultConfig(defaults),
          ...parsed.config,
          cameraPosition: parsed.config.cameraPosition
            ? [...parsed.config.cameraPosition]
            : [...defaults.cameraPosition],
          cameraLookAt: parsed.config.cameraLookAt
            ? [...parsed.config.cameraLookAt]
            : [...defaults.cameraLookAt],
          splatPosition: parsed.config.splatPosition
            ? [...parsed.config.splatPosition]
            : [...defaults.splatPosition],
        };
      } else {
        config = {
          ...cloneDefaultConfig(defaults),
          ...parsed,
          cameraPosition: parsed.cameraPosition
            ? [...parsed.cameraPosition]
            : [...defaults.cameraPosition],
          cameraLookAt: parsed.cameraLookAt
            ? [...parsed.cameraLookAt]
            : [...defaults.cameraLookAt],
          splatPosition: parsed.splatPosition
            ? [...parsed.splatPosition]
            : [...defaults.splatPosition],
        };
      }

      if (parsed.keyframes) {
        keyframes = cloneKeyframes(parsed.keyframes);
        startSet = Boolean(parsed.startSet);
        endSet = Boolean(parsed.endSet);
      }
    }
  } catch {
    // Ignore invalid saved config.
  }

  syncViewOffsetFromConfig();

  window.__splatConfig = { keyframes, ...config };
  console.log("[SPLAT] Debug mode enabled. Current config:", config);
  console.log("[SPLAT] Debug keyframes:", keyframes);

  let panelApi = null;

  const applyCameraPose = ({ position, lookAt }) => {
    if (!viewer.camera) {
      return;
    }

    viewer.camera.position.set(position[0], position[1], position[2]);
    viewer.camera.lookAt(lookAt[0], lookAt[1], lookAt[2]);
    viewer.forceRenderNextFrame?.();
  };

  const updateScrollPreview = () => {
    if (previewProgress === 0) {
      applyPlacement();
      return;
    }

    const { position, lookAt, lookAtProgress } = computeScrollPosition(
      easeScrollProgress(previewProgress),
      keyframes.start,
      keyframes.end,
      config.lookAtTiming ?? 1,
    );

    applyCameraPose({ position, lookAt });
    panelApi?.updatePreviewReadout({ position, lookAt, lookAtProgress }, previewProgress);
    window.__splatConfig = { keyframes, ...config };
  };

  const applyPlacement = () => {
    applyCameraPose({
      position: config.cameraPosition,
      lookAt: config.cameraLookAt,
    });
    window.__splatConfig = { keyframes, ...config };

    if (previewProgress === 0) {
      panelApi?.updatePreviewReadout(
        {
          position: config.cameraPosition,
          lookAt: config.cameraLookAt,
        },
        0,
      );
    } else {
      updateScrollPreview();
    }
  };

  const handleApplyPosition = () => {
    panLookAtWithCamera();
    panelApi?.refreshLookAtInputs();
    applyPlacement();
  };

  const handleApplyLookAt = () => {
    syncViewOffsetFromConfig();
    applyPlacement();
  };

  const handleApplyLookAtTiming = () => {
    if (previewProgress > 0) {
      updateScrollPreview();
    }
    window.__splatConfig = { keyframes, ...config };
  };

  const handleApplyScrollEndAt = () => {
    window.__splatConfig = { keyframes, ...config };
  };

  const handleSetStart = () => {
    const pose = captureCameraPose(viewer, config);
    keyframes.start = cloneKeyframe(pose);
    startSet = true;
    refreshKeyframeUi();
    showToast("Start keyframe set.");
    window.__splatConfig = { keyframes, ...config };

    if (previewProgress > 0) {
      updateScrollPreview();
    }
  };

  const handleSetEnd = () => {
    const pose = captureCameraPose(viewer, config);
    keyframes.end = cloneKeyframe(pose);
    endSet = true;
    refreshKeyframeUi();
    showToast("End keyframe set.");
    window.__splatConfig = { keyframes, ...config };

    if (previewProgress > 0) {
      updateScrollPreview();
    }
  };

  const handleCopy = () => {
    copyConfig(keyframes, config);
  };

  const handleReset = () => {
    previewProgress = 0;
    startSet = false;
    endSet = false;
    Object.assign(config, cloneDefaultConfig(defaults));
    keyframes = cloneKeyframes(defaultKeyframes);
    syncViewOffsetFromConfig();
    applyPlacement();
    panelApi?.resetPreviewControls();
    panelApi?.refreshInputs();
    refreshKeyframeUi();
    showToast("Config reset.");
    console.log("[SPLAT] Config reset:", config);
    console.log("[SPLAT] Keyframes reset:", keyframes);
  };

  const handleSave = () => {
    localStorage.setItem(
      SPLAT_DEBUG_STORAGE_KEY,
      JSON.stringify({
        config,
        keyframes,
        startSet,
        endSet,
      }),
    );
    showToast("Saved to localStorage.");
    console.log("[SPLAT] Config saved:", { config, keyframes, startSet, endSet });
  };

  const handleClear = () => {
    localStorage.removeItem(SPLAT_DEBUG_STORAGE_KEY);
    showToast("Saved config cleared.");
    console.log("[SPLAT] Saved config cleared.");
  };

  const handlePreviewChange = (percent) => {
    previewProgress = percent / 100;

    if (previewProgress === 0) {
      applyPlacement();
    } else {
      updateScrollPreview();
    }
  };

  panelApi = buildDebugPanel({
    config,
    keyframes,
    onApplyPosition: handleApplyPosition,
    onApplyLookAt: handleApplyLookAt,
    onSetStart: handleSetStart,
    onSetEnd: handleSetEnd,
    onApplyLookAtTiming: handleApplyLookAtTiming,
    onApplyScrollEndAt: handleApplyScrollEndAt,
    onCopy: handleCopy,
    onReset: handleReset,
    onSave: handleSave,
    onClear: handleClear,
    onPreviewChange: handlePreviewChange,
  });

  panelApi.refreshInputs();
  refreshKeyframeUi();
  applyPlacement();

  document.addEventListener("keydown", (event) => {
    if (event.target.tagName === "INPUT" || event.target.tagName === "TEXTAREA") {
      return;
    }

    if (event.key === "c" || event.key === "C") {
      handleCopy();
    }

    if (event.key === "r" || event.key === "R") {
      handleReset();
    }
  });

  const syncLoop = () => {
    viewer.forceRenderNextFrame?.();
    requestAnimationFrame(syncLoop);
  };

  requestAnimationFrame(syncLoop);
};

const cloneStepNoteSplatConfig = (source = STEPNOTE_SPLAT_CONFIG) => ({
  cameraPosition: [...source.cameraPosition],
  cameraLookAt: [...source.cameraLookAt],
  splatPosition: [...source.splatPosition],
  splatScale: source.splatScale,
  alphaThreshold: source.alphaThreshold,
  loopKeyframe: [...source.loopKeyframe],
  spinAxis: [...source.spinAxis],
  rotationOrigin: [...(source.rotationOrigin || [0, 0, 0])],
  orbitStartPercent: source.orbitStartPercent ?? 0,
  orbitEndPercent: source.orbitEndPercent ?? 100,
  pingPong: source.pingPong ?? false,
  loopSeconds: source.loopSeconds,
});

const degreesToRadians = (degrees) => (degrees * Math.PI) / 180;
const radiansToDegrees = (radians) => (radians * 180) / Math.PI;

const quaternionFromEulerDegrees = ([xDegrees, yDegrees, zDegrees]) => {
  const x = degreesToRadians(xDegrees) / 2;
  const y = degreesToRadians(yDegrees) / 2;
  const z = degreesToRadians(zDegrees) / 2;
  const cx = Math.cos(x);
  const sx = Math.sin(x);
  const cy = Math.cos(y);
  const sy = Math.sin(y);
  const cz = Math.cos(z);
  const sz = Math.sin(z);

  return [
    sx * cy * cz + cx * sy * sz,
    cx * sy * cz - sx * cy * sz,
    cx * cy * sz + sx * sy * cz,
    cx * cy * cz - sx * sy * sz,
  ];
};

const quaternionFromAxisAngle = (axis, angle) => {
  const length = Math.hypot(axis[0], axis[1], axis[2]) || 1;
  const halfAngle = angle / 2;
  const multiplier = Math.sin(halfAngle) / length;

  return [
    axis[0] * multiplier,
    axis[1] * multiplier,
    axis[2] * multiplier,
    Math.cos(halfAngle),
  ];
};

const rotateVectorByQuaternion = ([x, y, z], [qx, qy, qz, qw]) => {
  const tx = 2 * (qy * z - qz * y);
  const ty = 2 * (qz * x - qx * z);
  const tz = 2 * (qx * y - qy * x);

  return [
    x + qw * tx + qy * tz - qz * ty,
    y + qw * ty + qz * tx - qx * tz,
    z + qw * tz + qx * ty - qy * tx,
  ];
};

const rotatePointAroundOrigin = (point, origin, quaternion) => {
  const offset = point.map((value, index) => value - origin[index]);
  const rotatedOffset = rotateVectorByQuaternion(offset, quaternion);

  return origin.map((value, index) => value + rotatedOffset[index]);
};

const eulerDegreesFromQuaternion = ([x, y, z, w]) => {
  const sinXCosY = 2 * (w * x - y * z);
  const cosXCosY = 1 - 2 * (x * x + y * y);
  const sinY = Math.max(-1, Math.min(1, 2 * (w * y + z * x)));
  const sinZCosY = 2 * (w * z - x * y);
  const cosZCosY = 1 - 2 * (y * y + z * z);

  return [
    radiansToDegrees(Math.atan2(sinXCosY, cosXCosY)),
    radiansToDegrees(Math.asin(sinY)),
    radiansToDegrees(Math.atan2(sinZCosY, cosZCosY)),
  ].map((value) => Number(value.toFixed(2)));
};

const formatStepNoteSplatConfig = (config) =>
  `const STEPNOTE_SPLAT_CONFIG = {
  cameraPosition: [${config.cameraPosition.join(", ")}],
  cameraLookAt: [${config.cameraLookAt.join(", ")}],
  splatPosition: [${config.splatPosition.join(", ")}],
  splatScale: ${config.splatScale},
  alphaThreshold: ${config.alphaThreshold},
  loopKeyframe: [${config.loopKeyframe.join(", ")}],
  spinAxis: [${config.spinAxis.join(", ")}],
  rotationOrigin: [${config.rotationOrigin.join(", ")}],
  orbitStartPercent: ${config.orbitStartPercent},
  orbitEndPercent: ${config.orbitEndPercent},
  pingPong: ${config.pingPong},
  loopSeconds: ${config.loopSeconds},
};`;

const injectStepNoteDebugStyles = () => {
  if (document.getElementById("stepnote-splat-debug-styles")) {
    return;
  }

  const style = document.createElement("style");
  style.id = "stepnote-splat-debug-styles";
  style.textContent = `
    #stepnote-splat-debug-panel {
      position: fixed;
      top: 16px;
      left: 16px;
      z-index: 10000;
      width: min(92vw, 340px);
      max-height: calc(100vh - 32px);
      overflow: auto;
      padding: 14px;
      border: 1px solid rgba(141, 216, 255, 0.35);
      border-radius: 16px;
      color: #e2e8f0;
      background: rgba(4, 8, 20, 0.94);
      backdrop-filter: blur(14px);
      box-shadow: 0 20px 60px rgba(0, 0, 0, 0.45);
      font: 500 12px/1.4 Inter, system-ui, sans-serif;
    }
    #stepnote-splat-debug-panel h2,
    #stepnote-splat-debug-panel p { margin-top: 0; }
    #stepnote-splat-debug-panel h2 { margin-bottom: 6px; font-size: 14px; }
    #stepnote-splat-debug-panel .stepnote-debug-caption {
      margin-bottom: 12px;
      color: #64748b;
      font-size: 10px;
      line-height: 1.5;
    }
    #stepnote-splat-debug-panel .stepnote-debug-section {
      margin-bottom: 12px;
      padding-bottom: 10px;
      border-bottom: 1px solid rgba(255, 255, 255, 0.1);
    }
    #stepnote-splat-debug-panel .stepnote-debug-title {
      margin-bottom: 8px;
      color: #8dd8ff;
      font-size: 10px;
      font-weight: 800;
      letter-spacing: 0.14em;
      text-transform: uppercase;
    }
    #stepnote-splat-debug-panel .stepnote-debug-row {
      display: grid;
      grid-template-columns: 44px 1fr 62px;
      gap: 6px;
      align-items: center;
      margin-bottom: 6px;
    }
    #stepnote-splat-debug-panel label {
      color: #94a3b8;
      font-size: 10px;
      font-weight: 700;
    }
    #stepnote-splat-debug-panel input[type="range"] {
      width: 100%;
      accent-color: #8dd8ff;
    }
    #stepnote-splat-debug-panel input[type="number"] {
      width: 100%;
      padding: 4px 6px;
      border: 1px solid rgba(255, 255, 255, 0.14);
      border-radius: 8px;
      color: #f8fafc;
      background: rgba(255, 255, 255, 0.06);
      font: 600 11px/1.2 ui-monospace, SFMono-Regular, Menlo, monospace;
    }
    #stepnote-splat-debug-panel .stepnote-debug-actions {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 8px;
    }
    #stepnote-splat-debug-panel button {
      padding: 8px 10px;
      border: 1px solid rgba(141, 216, 255, 0.35);
      border-radius: 10px;
      color: #e2e8f0;
      background: rgba(141, 216, 255, 0.12);
      font: 700 11px/1.2 Inter, system-ui, sans-serif;
      cursor: pointer;
    }
    #stepnote-splat-debug-panel button:hover { background: rgba(141, 216, 255, 0.22); }
    #stepnote-splat-debug-panel .stepnote-debug-wide { grid-column: 1 / -1; }
    #stepnote-splat-debug-panel .stepnote-debug-output {
      margin: 10px 0 0;
      color: #94a3b8;
      font: 600 10px/1.5 ui-monospace, SFMono-Regular, Menlo, monospace;
      white-space: pre-line;
    }
  `;
  document.head.appendChild(style);
};

const buildStepNoteDebugPanel = ({
  config,
  onChange,
  onSetKeyframe,
  onPause,
  onProgressChange,
}) => {
  injectStepNoteDebugStyles();

  const panel = document.createElement("aside");
  panel.id = "stepnote-splat-debug-panel";
  panel.setAttribute("aria-label", "StepNote splat debug controls");
  panel.innerHTML = `
    <h2>StepNote Splat Debug</h2>
    <p class="stepnote-debug-caption">The keyframe sets the splat pose while the camera follows the configured orbit. Tune the live preview, save it in this browser, then copy the config into script.js to make it permanent.</p>
    <div class="stepnote-debug-section" data-debug-section="camera"><p class="stepnote-debug-title">Camera</p><p class="stepnote-debug-caption">px / py / pz pan the camera and aim together. lx / ly / lz change only where the camera looks.</p></div>
    <div class="stepnote-debug-section" data-debug-section="placement"><p class="stepnote-debug-title">Splat placement</p></div>
    <div class="stepnote-debug-section" data-debug-section="rotation"><p class="stepnote-debug-title">Camera orbit</p><p class="stepnote-debug-caption">x° / y° / z° set the splat pose. ax / ay / az set the camera-orbit axis. ox / oy / oz set the world-space orbit origin. Time travels from ${config.orbitStartPercent}% (${(100 + config.orbitStartPercent).toFixed(1)}%) to ${config.orbitEndPercent}% and then reverses. Press Play to preview it.</p></div>
    <div class="stepnote-debug-actions">
      <button type="button" class="stepnote-debug-wide" data-debug-action="keyframe">Set current splat pose</button>
      <button type="button" data-debug-action="pause">Play orbit</button>
      <button type="button" data-debug-action="copy">Copy config</button>
      <button type="button" data-debug-action="save">Save in browser</button>
      <button type="button" data-debug-action="reset">Reset defaults</button>
      <button type="button" data-debug-action="download">Download JSON</button>
      <button type="button" data-debug-action="clear">Clear saved data</button>
    </div>
    <p class="stepnote-debug-output" data-debug-output>Orbit paused</p>
  `;
  document.body.appendChild(panel);

  const fields = [];
  const addField = (sectionName, label, targetKey, index, min, max, step) => {
    const section = panel.querySelector(`[data-debug-section="${sectionName}"]`);
    const row = document.createElement("div");
    row.className = "stepnote-debug-row";
    const id = `stepnote-debug-${targetKey}-${index ?? "value"}`;
    const readValue = () =>
      index === null ? config[targetKey] : config[targetKey][index];
    const writeValue = (value) => {
      if (index === null) {
        config[targetKey] = value;
      } else {
        config[targetKey][index] = value;
      }
    };

    row.innerHTML = `
      <label for="${id}">${label}</label>
      <input id="${id}" type="range" min="${min}" max="${max}" step="${step}" value="${readValue()}">
      <input type="number" min="${min}" max="${max}" step="${step}" value="${readValue()}">
    `;
    const [slider, number] = row.querySelectorAll("input");
    const apply = (value) => {
      const parsed = Number(value);
      const previousValue = readValue();
      slider.value = String(parsed);
      number.value = String(parsed);
      writeValue(parsed);
      onChange({ targetKey, index, previousValue, value: parsed });
    };
    slider.addEventListener("input", () => apply(slider.value));
    number.addEventListener("change", () => apply(number.value));
    section.appendChild(row);
    fields.push({ slider, number, readValue });
  };

  ["x", "y", "z"].forEach((axis, index) => {
    addField("camera", `p${axis}`, "cameraPosition", index, -10, 10, 0.01);
  });
  ["x", "y", "z"].forEach((axis, index) => {
    addField("camera", `l${axis}`, "cameraLookAt", index, -10, 10, 0.01);
  });
  ["x", "y", "z"].forEach((axis, index) => {
    addField("placement", axis, "splatPosition", index, -10, 10, 0.01);
  });
  addField("placement", "scale", "splatScale", null, 0.05, 5, 0.01);
  addField("placement", "alpha", "alphaThreshold", null, 0, 255, 1);
  ["x°", "y°", "z°"].forEach((axis, index) => {
    addField("rotation", axis, "loopKeyframe", index, -180, 180, 1);
  });
  ["ax", "ay", "az"].forEach((axis, index) => {
    addField("rotation", axis, "spinAxis", index, -1, 1, 0.01);
  });
  ["ox", "oy", "oz"].forEach((axis, index) => {
    addField("rotation", axis, "rotationOrigin", index, -10, 10, 0.01);
  });
  addField("rotation", "secs", "loopSeconds", null, 1, 30, 0.25);

  const rotationSection = panel.querySelector('[data-debug-section="rotation"]');
  const timeMin = config.pingPong ? config.orbitStartPercent : 0;
  const timeMax = config.pingPong ? config.orbitEndPercent : 100;
  const progressRow = document.createElement("div");
  progressRow.className = "stepnote-debug-row";
  progressRow.innerHTML = `
    <label for="stepnote-debug-progress">time</label>
    <input id="stepnote-debug-progress" type="range" min="${timeMin}" max="${timeMax}" step="0.1" value="${timeMin}">
    <input type="number" min="${timeMin}" max="${timeMax}" step="0.1" value="${timeMin}" aria-label="Orbit position percent">
  `;
  rotationSection.appendChild(progressRow);
  const [progressSlider, progressNumber] = progressRow.querySelectorAll("input");
  let isScrubbingProgress = false;

  const applyProgress = (percent) => {
    const safePercent = Math.min(timeMax, Math.max(timeMin, Number(percent)));
    progressSlider.value = String(safePercent);
    progressNumber.value = String(Number(safePercent.toFixed(1)));
    onProgressChange(safePercent / 100);
  };

  progressSlider.addEventListener("pointerdown", () => {
    isScrubbingProgress = true;
  });
  window.addEventListener("pointerup", () => {
    isScrubbingProgress = false;
  });
  progressSlider.addEventListener("input", () => applyProgress(progressSlider.value));
  progressNumber.addEventListener("change", () => applyProgress(progressNumber.value));

  const refresh = () => {
    fields.forEach(({ slider, number, readValue }) => {
      const value = readValue();
      slider.value = String(value);
      number.value = String(value);
    });
  };

  const output = panel.querySelector("[data-debug-output]");
  const pauseButton = panel.querySelector('[data-debug-action="pause"]');
  let paused = true;

  panel.querySelector('[data-debug-action="keyframe"]').addEventListener("click", () => {
    onSetKeyframe();
    refresh();
    showToast("Splat pose captured.");
  });
  pauseButton.addEventListener("click", () => {
    paused = !paused;
    pauseButton.textContent = paused ? "Play orbit" : "Pause orbit";
    onPause(paused);
  });
  panel.querySelector('[data-debug-action="copy"]').addEventListener("click", async () => {
    const snippet = formatStepNoteSplatConfig(config);
    try {
      await navigator.clipboard.writeText(snippet);
      showToast("StepNote config copied.");
    } catch {
      console.log("[STEPNOTE SPLAT] Config:\n", snippet);
      showToast("Copy failed — config is in the console.");
    }
  });
  panel.querySelector('[data-debug-action="save"]').addEventListener("click", () => {
    localStorage.setItem(STEPNOTE_SPLAT_DEBUG_STORAGE_KEY, JSON.stringify(config));
    showToast("StepNote config saved in this browser.");
  });
  panel.querySelector('[data-debug-action="reset"]').addEventListener("click", () => {
    Object.assign(config, cloneStepNoteSplatConfig());
    refresh();
    onChange();
    showToast("StepNote config reset.");
  });
  panel.querySelector('[data-debug-action="download"]').addEventListener("click", () => {
    const blob = new Blob([JSON.stringify(config, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "stepnote-splat-config.json";
    link.click();
    URL.revokeObjectURL(url);
  });
  panel.querySelector('[data-debug-action="clear"]').addEventListener("click", () => {
    localStorage.removeItem(STEPNOTE_SPLAT_DEBUG_STORAGE_KEY);
    showToast("Saved StepNote config cleared.");
  });

  return {
    refresh,
    updateProgress(progress, cameraPose, playback = {}) {
      const percent = progress * 100;
      const normalizedPercent = ((percent % 100) + 100) % 100;
      const span = Math.max(0.0001, config.orbitEndPercent - config.orbitStartPercent);
      const legProgress = playback.legProgress ??
        Math.min(1, Math.max(0, (percent - config.orbitStartPercent) / span));
      const currentSeconds = legProgress * config.loopSeconds;

      if (
        !isScrubbingProgress &&
        document.activeElement !== progressNumber
      ) {
        progressSlider.value = String(percent);
        progressNumber.value = String(Number(percent.toFixed(1)));
      }

      output.textContent =
        `Orbit: ${percent.toFixed(1)}% (${normalizedPercent.toFixed(1)}%) · ` +
        `${currentSeconds.toFixed(2)}s / ${config.loopSeconds.toFixed(2)}s one way` +
        (playback.direction ? ` · ${playback.direction}` : " · paused") +
        (cameraPose
          ? `\ncam ${formatVec3(cameraPose.position)}` +
            `\naim ${formatVec3(cameraPose.lookAt)}`
          : "");
    },
  };
};

const initStepNoteSplat = async () => {
  const stage = document.querySelector("#stepnote-splat-stage");
  const container = document.querySelector("#stepnote-splat-viewer");
  const status = document.querySelector("#stepnote-splat-status");

  if (!stage || !container || stage.dataset.initialized === "true") {
    return;
  }

  stage.dataset.initialized = "true";
  stage.classList.remove("has-error");
  stage.classList.add("is-loading");
  status.hidden = false;
  status.textContent = "Loading StepNote 3D preview…";

  const splatUrl = appendSplatVersion(
    (DEBUG_STEPNOTE_SPLAT && DEBUG_STEPNOTE_SPLAT_ASSET) || stage.dataset.splatSrc,
  );

  try {
    const assetResponse = await fetch(splatUrl, {
      method: "HEAD",
      cache: "no-store",
    });

    if (!assetResponse.ok) {
      throw new Error(`StepNote splat asset returned ${assetResponse.status}.`);
    }
  } catch (error) {
    console.warn("[STEPNOTE SPLAT] Asset preflight skipped:", error);
  }

  try {
    const [GaussianSplats3D, { createFrameCap }] = await Promise.all([
      import(SPLAT_RENDERER_URL),
      import('./splat-render-pacing.mjs?v=1'),
    ]);
    const isMobile = window.matchMedia("(max-width: 700px)").matches;
    let config = cloneStepNoteSplatConfig();

    if (DEBUG_STEPNOTE_SPLAT) {
      try {
        const saved = JSON.parse(
          localStorage.getItem(STEPNOTE_SPLAT_DEBUG_STORAGE_KEY) || "null",
        );
        if (saved) {
          config = cloneStepNoteSplatConfig({ ...STEPNOTE_SPLAT_CONFIG, ...saved });
        }
      } catch {
        // Ignore incomplete or invalid browser-saved calibration data.
      }
    }

    const initialRotation = quaternionFromEulerDegrees(config.loopKeyframe);
    // Public playback only orbits the camera; the mesh itself never moves. A
    // dynamic scene makes the renderer re-sort every splat on every frame, so
    // keep that mode for the private calibration page, where position, scale
    // and keyframe edits must apply live without a rebuild.
    const liveSceneTransform = DEBUG_STEPNOTE_SPLAT;
    const viewer = new GaussianSplats3D.Viewer({
      rootElement: container,
      cameraUp: [0, -1, 0],
      initialCameraPosition: [...config.cameraPosition],
      initialCameraLookAt: [...config.cameraLookAt],
      useBuiltInControls: false,
      sharedMemoryForWorkers: false,
      gpuAcceleratedSort: false,
      dynamicScene: liveSceneTransform,
      // Nothing raycasts this scene, so the CPU copies of its splat data can
      // be released once the GPU textures are built.
      freeIntermediateSplatData: true,
      ignoreDevicePixelRatio: isMobile,
      // Degree 1 keeps the first-order view-dependent tint; the degree-2 terms
      // added per-splat texture fetches with no visible gain on this small orbit.
      sphericalHarmonicsDegree: 1,
      renderMode: GaussianSplats3D.RenderMode.OnChange,
      sceneRevealMode: GaussianSplats3D.SceneRevealMode.Gradual,
      webXRMode: GaussianSplats3D.WebXRMode.None,
    });
    portfolioDiagnostics?.registerViewer('stepnote', viewer);
    // Match the hero's resolution ceiling. The previous `threeRenderer` call
    // never ran (the viewer exposes `renderer`), so a 2x display drew this
    // scene with 1.8x the pixels that 1.5x needs.
    applySplatPixelRatio(
      viewer,
      isMobile ? 1 : Math.min(window.devicePixelRatio || 1, 1.5),
    );
    const sceneOptions = {
      progressiveLoad: true,
      showLoadingUI: false,
      splatAlphaRemovalThreshold: config.alphaThreshold,
      scale: [config.splatScale, config.splatScale, config.splatScale],
      position: [...config.splatPosition],
      rotation: initialRotation,
    };

    if (splatUrl.toLowerCase().includes(".ksplat")) {
      sceneOptions.format = GaussianSplats3D.SceneFormat.KSplat;
    } else if (splatUrl.toLowerCase().includes(".ply")) {
      sceneOptions.format = GaussianSplats3D.SceneFormat.Ply;
    }

    await viewer.addSplatScene(splatUrl, sceneOptions);
    viewer.start();
    let viewerRunning = true;
    const scene = viewer.getSplatScene(0);
    stage.classList.remove("is-loading");
    status.hidden = true;

    let paused = DEBUG_STEPNOTE_SPLAT || stage.dataset.playbackPaused === "true";
    let playbackPhase = 0;
    const orbitStart = () => config.orbitStartPercent / 100;
    const orbitEnd = () => config.orbitEndPercent / 100;
    const progressFromPhase = (phase) => {
      if (!config.pingPong) return phase % 1;
      const legProgress = phase <= 1 ? phase : 2 - phase;
      const easedProgress = easeOrbitPingPong(legProgress);
      return orbitStart() + (orbitEnd() - orbitStart()) * easedProgress;
    };
    let pausedProgress = progressFromPhase(playbackPhase);
    let loopStart = performance.now();
    let currentQuaternion = initialRotation;
    let debugPanel = null;
    let stageInView = false;
    let expanded = true;
    let animationFrameId = null;

    const ensureViewerRunning = () => {
      if (!viewerRunning) {
        viewer.start();
        viewerRunning = true;
      }
    };

    const stopViewer = () => {
      if (viewerRunning) {
        viewer.stop();
        viewerRunning = false;
      }
    };

    const applyLoopTransform = (progress) => {
      const baseRotation = quaternionFromEulerDegrees(config.loopKeyframe);
      const orbitRotation = quaternionFromAxisAngle(
        config.spinAxis,
        progress * Math.PI * 2,
      );
      currentQuaternion = baseRotation;

      // The static public scene bakes its transform at build time, so only the
      // live calibration viewer needs the per-frame scene matrix refresh.
      if (liveSceneTransform) {
        scene.position.set(...config.splatPosition);
        scene.quaternion.set(...currentQuaternion);
        scene.updateMatrixWorld(true);
        viewer.getSplatMesh?.()?.updateTransforms();
      }

      const cameraPosition = rotatePointAroundOrigin(
        config.cameraPosition,
        config.rotationOrigin,
        orbitRotation,
      );
      const cameraLookAt = rotatePointAroundOrigin(
        config.cameraLookAt,
        config.rotationOrigin,
        orbitRotation,
      );
      viewer.camera?.position.set(...cameraPosition);
      viewer.camera?.lookAt(...cameraLookAt);
      viewer.forceRenderNextFrame?.();

      return { position: cameraPosition, lookAt: cameraLookAt };
    };

    const applyConfig = () => {
      scene.scale.set(config.splatScale, config.splatScale, config.splatScale);
      scene.minimumAlpha = config.alphaThreshold;
      pausedProgress = progressFromPhase(playbackPhase);
      loopStart = performance.now() - playbackPhase * config.loopSeconds * 1000;
      const cameraPose = applyLoopTransform(pausedProgress);
      window.__stepNoteSplatConfig = cloneStepNoteSplatConfig(config);
      debugPanel?.updateProgress(pausedProgress, cameraPose, {
        legProgress: playbackPhase <= 1 ? playbackPhase : 2 - playbackPhase,
      });
    };

    const applyDebugChange = (change) => {
      if (change?.targetKey === "cameraPosition" && change.index !== null) {
        config.cameraLookAt[change.index] += change.value - change.previousValue;
        debugPanel?.refresh();
      }

      applyConfig();
    };

    if (DEBUG_STEPNOTE_SPLAT) {
      debugPanel = buildStepNoteDebugPanel({
        config,
        onChange: applyDebugChange,
        onSetKeyframe: () => {
          config.loopKeyframe = eulerDegreesFromQuaternion(currentQuaternion);
          playbackPhase = 0;
          pausedProgress = progressFromPhase(playbackPhase);
          loopStart = performance.now();
          applyConfig();
        },
        onPause: (shouldPause) => {
          paused = shouldPause;
          if (!paused) {
            loopStart = performance.now() - playbackPhase * config.loopSeconds * 1000;
          }
          syncAnimation();
        },
        onProgressChange: (progress) => {
          pausedProgress = Math.min(orbitEnd(), Math.max(orbitStart(), progress));
          const orbitSpan = Math.max(0.0001, orbitEnd() - orbitStart());
          const easedProgress = (pausedProgress - orbitStart()) / orbitSpan;
          playbackPhase = inverseOrbitEase(easedProgress);
          loopStart = performance.now() - playbackPhase * config.loopSeconds * 1000;
          const cameraPose = applyLoopTransform(pausedProgress);
          debugPanel?.updateProgress(pausedProgress, cameraPose, {
            legProgress: playbackPhase,
          });
        },
      });
      window.__stepNoteSplatConfig = cloneStepNoteSplatConfig(config);
      console.log("[STEPNOTE SPLAT] Debug mode enabled:", config);
    }

    const shouldAnimate = () =>
      !paused && expanded && stageInView && !document.hidden;

    const suspendAnimation = () => {
      if (animationFrameId !== null) {
        cancelAnimationFrame(animationFrameId);
        animationFrameId = null;
      }

      stopViewer();
    };

    // The orbit tween keeps real-time pacing from `loopStart`; the cap only
    // decides which animation frames apply it. Skipped frames leave the previous
    // image up without stopping the viewer, so the tween never stutters in time.
    const orbitFrameCap = createFrameCap(STEPNOTE_ORBIT_FPS);

    // The self-driven viewer also forces a draw when each camera step's sort
    // finishes, which lands on the skipped frame and doubles the draw rate. While
    // the orbit runs, admit one draw per applied step; the next step's draw picks
    // up the finished sort. Paused or idle, the library's own logic applies, so
    // calibration slider edits and late sorts still redraw.
    const libraryShouldRender = viewer.shouldRender.bind(viewer);
    let orbitDrawPending = false;
    viewer.shouldRender = () => {
      if (animationFrameId === null) return libraryShouldRender();
      if (!orbitDrawPending || !libraryShouldRender()) return false;
      orbitDrawPending = false;
      return true;
    };

    const animate = (time) => {
      animationFrameId = null;

      if (!shouldAnimate()) {
        suspendAnimation();
        return;
      }

      if (!orbitFrameCap.shouldStep(time)) {
        animationFrameId = requestAnimationFrame(animate);
        return;
      }

      orbitDrawPending = true;
      const transformStart = portfolioDiagnostics ? performance.now() : 0;
      const durationMs = Math.max(1, config.loopSeconds) * 1000;
      const cycleLegs = config.pingPong ? 2 : 1;
      playbackPhase = ((time - loopStart) / durationMs) % cycleLegs;
      const progress = progressFromPhase(playbackPhase);
      pausedProgress = progress;
      stage.dataset.orbitProgress = progress.toFixed(6);
      const cameraPose = applyLoopTransform(progress);
      const legProgress = config.pingPong
        ? (playbackPhase <= 1 ? playbackPhase : 2 - playbackPhase)
        : playbackPhase;
      debugPanel?.updateProgress(progress, cameraPose, {
        legProgress,
        direction: playbackPhase <= 1 ? "forward" : "reverse",
      });

      portfolioDiagnostics?.sample('stepnote.transform', transformStart);
      animationFrameId = requestAnimationFrame(animate);
    };

    function syncAnimation() {
      if (!shouldAnimate()) {
        suspendAnimation();
        return;
      }

      ensureViewerRunning();
      loopStart = performance.now() - playbackPhase * config.loopSeconds * 1000;

      if (animationFrameId === null) {
        animationFrameId = requestAnimationFrame(animate);
      }
    }

    stage.addEventListener("stepnote-playback-change", (event) => {
      paused = Boolean(event.detail?.paused);
      syncAnimation();
    });

    stage.addEventListener("stepnote-visibility-change", (event) => {
      expanded = Boolean(event.detail?.expanded);
      syncAnimation();
    });

    const visibilityObserver = new IntersectionObserver(([entry]) => {
      stageInView = entry.isIntersecting;
      syncAnimation();
    });
    visibilityObserver.observe(stage);

    document.addEventListener("visibilitychange", syncAnimation);

    applyConfig();
    requestAnimationFrame(syncAnimation);
  } catch (error) {
    stage.dataset.initialized = "false";
    stage.classList.remove("is-loading");
    stage.classList.add("has-error");
    status.textContent = "Add /splats/StepNote.ksplat to activate this rotating preview";
    console.info("[STEPNOTE SPLAT] Waiting for StepNote.ksplat:", error);
  }
};

// Builds the detached screenshot gallery that StepNote's lightbox shows. It is
// created once and handed to mediaLightbox as a "gallery" source; the splat
// itself never leaves its card.
const createStepNoteGallery = ({ slides, intervalMs }) => {
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  const chevron = (direction) =>
    `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="${
      direction === "prev" ? "M10 3.5 5.5 8l4.5 4.5" : "M6 3.5 10.5 8 6 12.5"
    }" /></svg>`;
  const count = slides.length;
  const pad = (value) => String(value).padStart(2, "0");

  const root = document.createElement("div");
  root.className = "media-gallery";
  root.setAttribute("role", "region");
  root.setAttribute("aria-roledescription", "carousel");
  root.setAttribute("aria-label", "StepNote screenshots");
  root.innerHTML = `
    <div class="media-gallery-track"></div>
    <button class="media-gallery-nav is-prev" type="button" aria-label="Previous screenshot">${chevron("prev")}</button>
    <button class="media-gallery-nav is-next" type="button" aria-label="Next screenshot">${chevron("next")}</button>
    <div class="media-gallery-footer">
      <span class="media-gallery-count" aria-live="polite"></span>
      <div class="media-gallery-dots"></div>
    </div>
  `;

  const track = root.querySelector(".media-gallery-track");
  const counter = root.querySelector(".media-gallery-count");
  const dotsHost = root.querySelector(".media-gallery-dots");
  const images = [];
  const dots = [];

  slides.forEach((slide, slideIndex) => {
    const item = document.createElement("div");
    item.className = "media-gallery-slide";
    item.setAttribute("role", "group");
    item.setAttribute("aria-roledescription", "slide");
    item.setAttribute("aria-label", `${slideIndex + 1} of ${count}`);
    const image = document.createElement("img");
    image.alt = slide.alt;
    image.decoding = "async";
    image.draggable = false;
    image.addEventListener("load", () => image.classList.add("is-loaded"));
    item.append(image);
    track.append(item);
    images.push(image);

    const dot = document.createElement("button");
    dot.type = "button";
    dot.setAttribute("aria-label", `Show screenshot ${slideIndex + 1}`);
    dot.addEventListener("click", () => goTo(slideIndex));
    dotsHost.append(dot);
    dots.push(dot);
  });

  let index = 0;
  let autoplayOff = false; // reduced motion
  let hovered = false;
  let focused = false;
  let active = false;
  let timer = null;
  let loadTimer = null;
  let dragState = null;
  let suppressClick = false;

  const ensureLoaded = (slideIndex) => {
    const image = images[slideIndex];

    if (image && !image.getAttribute("src")) {
      image.src = slides[slideIndex].src;
    }
  };

  const clearTimer = () => {
    window.clearTimeout(timer);
    timer = null;
  };

  const schedule = () => {
    clearTimer();

    if (!active || autoplayOff || hovered || focused || document.hidden) {
      return;
    }

    timer = window.setTimeout(() => goTo(index + 1), intervalMs);
  };

  const render = () => {
    track.style.transform = `translateX(${-index * 100}%)`;
    counter.textContent = `${pad(index + 1)} / ${pad(count)}`;
    dots.forEach((dot, dotIndex) => {
      if (dotIndex === index) {
        dot.setAttribute("aria-current", "true");
      } else {
        dot.removeAttribute("aria-current");
      }
    });
    slides.forEach((_, slideIndex) => {
      images[slideIndex].closest(".media-gallery-slide").toggleAttribute(
        "inert",
        slideIndex !== index,
      );
    });
  };

  const goTo = (target) => {
    index = ((target % count) + count) % count;
    ensureLoaded(index);
    track.style.transition = "";
    render();
    schedule();
  };

  root.querySelector(".is-prev").addEventListener("click", () => goTo(index - 1));
  root.querySelector(".is-next").addEventListener("click", () => goTo(index + 1));

  root.addEventListener("pointerenter", (event) => {
    if (event.pointerType === "mouse") {
      hovered = true;
      schedule();
    }
  });
  root.addEventListener("pointerleave", () => {
    hovered = false;
    schedule();
  });
  root.addEventListener("focusin", () => {
    focused = true;
    schedule();
  });
  root.addEventListener("focusout", (event) => {
    if (!root.contains(event.relatedTarget)) {
      focused = false;
      schedule();
    }
  });

  // Swipe / drag on the track. Vertical pans still scroll the dialog.
  track.addEventListener("pointerdown", (event) => {
    if (event.pointerType === "mouse" && event.button !== 0) {
      return;
    }

    dragState = { id: event.pointerId, startX: event.clientX, dx: 0, moved: false };
  });
  track.addEventListener("pointermove", (event) => {
    if (!dragState || event.pointerId !== dragState.id) {
      return;
    }

    dragState.dx = event.clientX - dragState.startX;

    if (!dragState.moved) {
      if (Math.abs(dragState.dx) < 6) {
        return;
      }

      dragState.moved = true;
      try {
        track.setPointerCapture(event.pointerId);
      } catch {
        // The pointer already ended; the drag still resolves on pointerup.
      }
      track.style.transition = "none";
    }

    track.style.transform = `translateX(calc(${-index * 100}% + ${dragState.dx}px))`;
  });
  const endDrag = (event) => {
    if (!dragState || event.pointerId !== dragState.id) {
      return;
    }

    const { dx, moved } = dragState;
    dragState = null;

    if (!moved) {
      return;
    }

    suppressClick = true;
    window.setTimeout(() => {
      suppressClick = false;
    }, 0);
    const threshold = Math.max(40, root.clientWidth * 0.12);
    track.style.transition = "";

    if (event.type !== "pointercancel" && Math.abs(dx) > threshold) {
      goTo(index + (dx < 0 ? 1 : -1));
    } else {
      render();
      schedule();
    }
  };
  track.addEventListener("pointerup", endDrag);
  track.addEventListener("pointercancel", endDrag);
  root.addEventListener(
    "click",
    (event) => {
      if (suppressClick) {
        event.stopPropagation();
        event.preventDefault();
      }
    },
    true,
  );

  const onKeydown = (event) => {
    if (event.key === "ArrowRight") {
      event.preventDefault();
      goTo(index + 1);
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      goTo(index - 1);
    }
  };

  const onVisibility = () => schedule();

  // Warm the cache so the first slide is ready when the lightbox opens.
  const warm = () => {
    new Image().src = slides[0].src;
  };

  const setOpen = (open) => {
    active = open;
    window.clearTimeout(loadTimer);

    if (open) {
      hovered = false;
      focused = false;
      index = 0;
      ensureLoaded(0);
      track.style.transition = "none";
      render();
      track.getBoundingClientRect();
      track.style.transition = "";
      autoplayOff = reduced.matches;
      document.addEventListener("keydown", onKeydown);
      document.addEventListener("visibilitychange", onVisibility);
      loadTimer = window.setTimeout(() => slides.forEach((_, i) => ensureLoaded(i)), 600);
      schedule();
    } else {
      document.removeEventListener("keydown", onKeydown);
      document.removeEventListener("visibilitychange", onVisibility);
      clearTimer();
    }
  };

  render();
  clearTimer();

  return { element: root, warm, setOpen };
};

const initStepNoteProject = () => {
  const playbackToggle = document.querySelector(".stepnote-splat-playback-toggle");
  const stage = document.querySelector("#stepnote-splat-stage");

  if (!playbackToggle || !stage) {
    return;
  }

  const setPlaybackPaused = (paused) => {
    stage.dataset.playbackPaused = String(paused);
    playbackToggle.classList.toggle("is-paused", paused);
    playbackToggle.setAttribute("aria-pressed", String(paused));
    playbackToggle.setAttribute(
      "aria-label",
      paused ? "Resume StepNote animation" : "Pause StepNote animation",
    );
    stage.dispatchEvent(new CustomEvent("stepnote-playback-change", {
      detail: { paused },
    }));
  };

  playbackToggle.addEventListener("click", () => {
    setPlaybackPaused(playbackToggle.getAttribute("aria-pressed") !== "true");
  });

  const card = stage.closest(".stepnote-project");

  if (card && !DEBUG_STEPNOTE_SPLAT) {
    const gallery = createStepNoteGallery(STEPNOTE_GALLERY);
    const open = (trigger) => {
      mediaLightbox.open(gallery.element, trigger);
    };

    mediaLightbox.register({
      kind: "gallery",
      frame: card,
      media: gallery.element,
      aspect: STEPNOTE_GALLERY.aspect,
      // The splat stays in the card; pause it while the dialog hides it.
      setOpen: (isOpen) => {
        gallery.setOpen(isOpen);
        stage.dispatchEvent(new CustomEvent("stepnote-visibility-change", {
          detail: { expanded: !isOpen },
        }));
      },
    });

    const warm = () => gallery.warm();
    card.addEventListener("pointerenter", warm, { once: true });
    card.addEventListener("focusin", warm, { once: true });

    card.querySelector(".stepnote-splat-expand-toggle")?.addEventListener("click", (event) => {
      open(event.currentTarget);
    });

    // Only the visual side of the card opens it; text, links and buttons keep
    // their normal behaviour.
    card.addEventListener("click", (event) => {
      if (
        event.target.closest(
          "a, button, .stepnote-project-details, .stepnote-project-header, .stepnote-project-skills",
        )
      ) {
        return;
      }

      open(card);
    });
  }

  const startSplat = () => {
    if (stage.dataset.initialized === "true") {
      return;
    }

    const card = stage.closest(".stepnote-project") || stage;
    const { width, height } = card.getBoundingClientRect();

    if (width < 2 || height < 2) {
      requestAnimationFrame(startSplat);
      return;
    }

    initStepNoteSplat();
  };

  // Keep the offscreen project renderer's downloads, tree build and shader
  // compilation from competing with the hero's load/reveal animation.
  if (DEBUG_STEPNOTE_SPLAT || !("IntersectionObserver" in window)) {
    requestAnimationFrame(startSplat);
  } else {
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      observer.disconnect();
      startSplat();
    }, { rootMargin: "500px" });
    observer.observe(stage);
  }
};

const initHeroScrollTransition = () => {
  const hero = document.querySelector(".hero");
  const heroCopy = document.querySelector(".hero-copy");

  if (!hero || !heroCopy) {
    return;
  }

  hero.style.setProperty("--hero-dark-scroll-gradient", overlayBackground("dark", HERO_OVERLAYS.themes.dark.strength));
  hero.style.setProperty("--hero-light-scroll-gradient", overlayBackground("light", HERO_OVERLAYS.themes.light.strength));

  const COPY_FADE_START = 0.05;
  const COPY_FADE_END = 0.16;
  // Light-theme white wash: starts appearing near the end of the hero scroll
  // and reaches 90% at the very end.
  const LIGHT_WASH_START = 0.36;
  const LIGHT_WASH_END = 0.59;
  const LIGHT_WASH_MAX = 0.9;

  const smoothstep = (value) => {
    const t = Math.min(1, Math.max(0, value));

    return t * t * (3 - 2 * t);
  };

  const fadeBetween = (progress, start, end) =>
    smoothstep((progress - start) / (end - start));

  let lastOverlayProgress = getScrollProgress();
  let appliedCopyOpacity = null;
  let appliedIntroOverlay = null;
  let appliedCollapseOverlay = null;
  let appliedLightWash = null;
  let appliedPointerEvents = null;

  // These layers all sit on top of the splat, so they follow the same smoothed
  // progress as the camera rather than the raw scroll offset.
  const update = ({ smoothed }) => {
    const copyOpacity = 1 - fadeBetween(smoothed, COPY_FADE_START, COPY_FADE_END);
    const introOverlay = 1 - fadeBetween(smoothed, 0.08, heroVignetteFadeEnd);
    lastOverlayProgress = smoothed;
    const activeTheme = isLightTheme() ? "light" : "dark";
    const backdrop = backdropColor(smoothed, HERO_OVERLAYS.themes.light.backdrop);
    if (hero.style.getPropertyValue("--overlay-backdrop") !== backdrop) hero.style.setProperty("--overlay-backdrop", backdrop);
    const defaultCollapseOverlay = overlayOpacity(smoothed, HERO_OVERLAYS.themes[activeTheme].start);
    const collapseOverlay = window.__splatOverlayDebug?.evaluate({ smoothed, collapseOverlay: defaultCollapseOverlay }) ?? defaultCollapseOverlay;
    const pointerEvents = copyOpacity > 0.4 ? "auto" : "none";

    // Each of these vars feeds a full-viewport gradient, so skipping unchanged
    // values keeps a settled hero from repainting the overlay layers.
    if (copyOpacity !== appliedCopyOpacity) {
      appliedCopyOpacity = copyOpacity;
      hero.style.setProperty("--hero-copy-opacity", String(copyOpacity));

      const copyVisible = copyOpacity > 0.01;

      if (copyVisible !== heroCopyVisible) {
        heroCopyVisible = copyVisible;
        onHeroCopyVisibilityChange();
      }
    }

    if (introOverlay !== appliedIntroOverlay) {
      appliedIntroOverlay = introOverlay;
      hero.style.setProperty("--hero-intro-overlay", String(introOverlay));
    }

    if (collapseOverlay !== appliedCollapseOverlay) {
      appliedCollapseOverlay = collapseOverlay;
      hero.style.setProperty("--hero-collapse-overlay", String(collapseOverlay));
    }

    // Both themes show the wash (in their own page colour); writing it
    // unconditionally also keeps the value fresh if the theme flips mid-scroll.
    const defaultLightWash =
      LIGHT_WASH_MAX * fadeBetween(smoothed, LIGHT_WASH_START, LIGHT_WASH_END);
    const lightWash =
      window.__splatWashDebug?.evaluate({ smoothed, lightWash: defaultLightWash }) ??
      defaultLightWash;

    if (lightWash !== appliedLightWash) {
      appliedLightWash = lightWash;
      hero.style.setProperty("--hero-light-wash", String(lightWash));
    }

    if (pointerEvents !== appliedPointerEvents) {
      appliedPointerEvents = pointerEvents;
      heroCopy.style.pointerEvents = pointerEvents;
    }
  };

  window.__splatOverlayDebug?.attach({ refresh: () => update({ smoothed: lastOverlayProgress }) });
  window.__splatWashDebug?.attach({
    refresh: () => update({ smoothed: lastOverlayProgress }),
    defaults: { start: LIGHT_WASH_START, end: LIGHT_WASH_END, max: LIGHT_WASH_MAX },
  });
  heroFrameDriver.subscribe(update, 10);
  update({ smoothed: getScrollProgress() });
};

const initHeroAboutTransition = () => {
  const hero = document.querySelector(".hero");
  const aboutSection = document.querySelector("#about");
  const siteContent = document.querySelector("#site-content-transition");

  if (!heroScrollTrack || !hero || !aboutSection || !siteContent) {
    return;
  }

  const STORAGE_KEY = "heroAboutTransitionStart";
  const SPEED_STORAGE_KEY = "heroAboutTransitionSpeed";
  const VIGNETTE_STORAGE_KEY = "heroVignetteFadeEnd";
  const clamp = (value, min = 0, max = 1) =>
    Math.min(max, Math.max(min, value));
  const smoothstep = (value) => {
    const t = clamp(value);

    return t * t * (3 - 2 * t);
  };
  const readSavedStart = () => {
    try {
      const storedValue = window.localStorage.getItem(STORAGE_KEY);

      if (storedValue === null) {
        return HERO_ABOUT_TRANSITION_CONFIG.start;
      }

      const saved = Number(storedValue);

      return Number.isFinite(saved)
        ? clamp(saved, 0.05, 0.95)
        : HERO_ABOUT_TRANSITION_CONFIG.start;
    } catch (error) {
      console.warn("[HERO TRANSITION DEBUG] Saved value could not be read:", error);
      return HERO_ABOUT_TRANSITION_CONFIG.start;
    }
  };
  const readSavedSpeed = () => {
    try {
      const storedValue = window.localStorage.getItem(SPEED_STORAGE_KEY);

      if (storedValue === null) {
        return HERO_ABOUT_TRANSITION_CONFIG.speed;
      }

      const saved = Number(storedValue);

      return Number.isFinite(saved)
        ? clamp(saved, 1, 10)
        : HERO_ABOUT_TRANSITION_CONFIG.speed;
    } catch (error) {
      console.warn("[HERO TRANSITION DEBUG] Saved speed could not be read:", error);
      return HERO_ABOUT_TRANSITION_CONFIG.speed;
    }
  };
  const readSavedVignetteEnd = () => {
    try {
      const storedValue = window.localStorage.getItem(VIGNETTE_STORAGE_KEY);

      if (storedValue === null) {
        return HERO_ABOUT_TRANSITION_CONFIG.vignetteFadeEnd;
      }

      const saved = Number(storedValue);

      return Number.isFinite(saved)
        ? clamp(saved, 0.12, 0.8)
        : HERO_ABOUT_TRANSITION_CONFIG.vignetteFadeEnd;
    } catch (error) {
      console.warn("[HERO TRANSITION DEBUG] Vignette value could not be read:", error);
      return HERO_ABOUT_TRANSITION_CONFIG.vignetteFadeEnd;
    }
  };
  const speedToDuration = (speed) => 0.26 - clamp(speed, 1, 10) * 0.023;

  let transitionStart = DEBUG_HERO_TRANSITION
    ? readSavedStart()
    : HERO_ABOUT_TRANSITION_CONFIG.start;
  let transitionSpeed = DEBUG_HERO_TRANSITION
    ? readSavedSpeed()
    : HERO_ABOUT_TRANSITION_CONFIG.speed;
  heroVignetteFadeEnd = DEBUG_HERO_TRANSITION
    ? readSavedVignetteEnd()
    : HERO_ABOUT_TRANSITION_CONFIG.vignetteFadeEnd;
  let desktopHeaderVisible = false;
  let appliedHeaderVisibility = null;
  let appliedMarginTop = null;
  let appliedEntryY = null;
  let appliedPointerEvents = null;
  let appliedClipBottom = null;
  const siteHeader = document.querySelector(".site-header");
  const mobileDockQuery = window.matchMedia("(max-width: 700px)");

  document.body.classList.toggle("debug-hero-transition", DEBUG_HERO_TRANSITION);

  const panel = document.createElement("aside");
  panel.className = "hero-transition-debug-panel";
  panel.setAttribute("aria-label", "Hero to About transition controls");
  panel.innerHTML = `
    <div class="hero-transition-debug-heading">
      <div>
        <strong>Hero → About</strong>
        <span>Transition lab</span>
      </div>
      <button type="button" data-debug-close aria-label="Close debug panel">×</button>
    </div>
    <label>
      <span>Hero progress <output data-progress-output>0.0%</output></span>
      <input data-progress type="range" min="0" max="100" step="0.1" value="0" />
    </label>
    <label>
      <span>About starts entering <output data-start-output>${(transitionStart * 100).toFixed(1)}%</output></span>
      <input data-start type="range" min="5" max="95" step="0.1" value="${(transitionStart * 100).toFixed(1)}" />
    </label>
    <label>
      <span>Slide speed <output data-speed-output>${transitionSpeed.toFixed(1)} / 10</output></span>
      <input data-speed type="range" min="1" max="10" step="0.1" value="${transitionSpeed.toFixed(1)}" />
    </label>
    <label>
      <span>Vignette disappears <output data-vignette-output>${(heroVignetteFadeEnd * 100).toFixed(1)}%</output></span>
      <input data-vignette type="range" min="12" max="80" step="0.1" value="${(heroVignetteFadeEnd * 100).toFixed(1)}" />
    </label>
    <p class="hero-transition-debug-range" data-range-output></p>
    <div class="hero-transition-debug-actions">
      <button type="button" data-play>Play preview</button>
      <button type="button" data-reset>Reset</button>
      <button type="button" data-copy>Copy config</button>
    </div>
    <p class="hero-transition-debug-status" data-status aria-live="polite"></p>
  `;
  document.body.appendChild(panel);
  panel.hidden = !DEBUG_HERO_TRANSITION;

  const progressInput = panel.querySelector("[data-progress]");
  const startInput = panel.querySelector("[data-start]");
  const speedInput = panel.querySelector("[data-speed]");
  const vignetteInput = panel.querySelector("[data-vignette]");
  const progressOutput = panel.querySelector("[data-progress-output]");
  const startOutput = panel.querySelector("[data-start-output]");
  const speedOutput = panel.querySelector("[data-speed-output]");
  const vignetteOutput = panel.querySelector("[data-vignette-output]");
  const rangeOutput = panel.querySelector("[data-range-output]");
  const status = panel.querySelector("[data-status]");

  const getScrollRange = () => Math.max(1, getHeroMetrics().scrollRange);
  const scrollToProgress = (progress) => {
    window.scrollTo({
      top: getHeroMetrics().trackTop + clamp(progress) * getScrollRange(),
      behavior: "instant",
    });

    // A jump is not motion, so the camera should arrive with the page rather than
    // easing across the gap.
    heroFrameDriver.snapToScroll();
    heroFrameDriver.request({ force: true });
  };
  const updateRangeText = () => {
    const slideDuration = speedToDuration(transitionSpeed);
    const end = Math.min(1, transitionStart + slideDuration);

    startOutput.value = `${(transitionStart * 100).toFixed(1)}%`;
    speedOutput.value = `${transitionSpeed.toFixed(1)} / 10`;
    vignetteOutput.value = `${(heroVignetteFadeEnd * 100).toFixed(1)}%`;
    rangeOutput.textContent = `Slides from ${(transitionStart * 100).toFixed(1)}% to ${(end * 100).toFixed(1)}% (${(slideDuration * 100).toFixed(1)}% of hero scroll).`;
  };
  const updatePreview = ({ raw } = {}) => {
    const progress = raw ?? getScrollProgress();
    const end = Math.min(1, transitionStart + speedToDuration(transitionSpeed));
    const reveal = smoothstep((progress - transitionStart) / Math.max(0.001, end - transitionStart));
    const { scrollRange, viewportHeight } = getHeroMetrics();
    const overlap = viewportHeight + (1 - end) * scrollRange;
    const preEntryOffset = Math.max(
      0,
      viewportHeight - (end - transitionStart) * scrollRange,
    );
    const entryOffset = preEntryOffset * (1 - reveal);
    const contentTop = clamp(
      (end - progress) * scrollRange + entryOffset,
      0,
      viewportHeight,
    );
    const marginTop = `${-overlap.toFixed(3)}px`;
    const entryY = `${entryOffset.toFixed(3)}px`;
    const clipBottom = `${(viewportHeight - contentTop).toFixed(3)}px`;
    const pointerEvents = reveal > 0.01 ? "auto" : "none";

    // marginTop invalidates layout for everything below the hero and clip-bottom
    // repaints the sticky hero, so both are written only when they actually move.
    if (marginTop !== appliedMarginTop) {
      appliedMarginTop = marginTop;
      siteContent.style.marginTop = marginTop;
    }

    if (entryY !== appliedEntryY) {
      appliedEntryY = entryY;
      siteContent.style.setProperty("--site-content-entry-y", entryY);
    }

    if (pointerEvents !== appliedPointerEvents) {
      appliedPointerEvents = pointerEvents;
      siteContent.style.pointerEvents = pointerEvents;
    }

    if (clipBottom !== appliedClipBottom) {
      appliedClipBottom = clipBottom;
      hero.style.setProperty("--hero-content-clip-bottom", clipBottom);
    }

    if (DEBUG_HERO_TRANSITION) {
      progressInput.value = (progress * 100).toFixed(1);
      progressOutput.value = `${(progress * 100).toFixed(1)}%`;
    }

    if (siteHeader) {
      const mobileDock = mobileDockQuery.matches;

      if (progress >= 1 || reveal > 0.65) {
        desktopHeaderVisible = true;
      } else if (reveal < 0.35) {
        desktopHeaderVisible = false;
      }

      const headerVisible = mobileDock || desktopHeaderVisible;

      if (headerVisible !== appliedHeaderVisibility) {
        appliedHeaderVisibility = headerVisible;
        siteHeader.classList.toggle("is-visible", headerVisible);
        siteHeader.setAttribute("aria-hidden", headerVisible ? "false" : "true");
      }
    }
    document.dispatchEvent(new Event("portfolio:hero-frame"));
  };
  const requestPreviewUpdate = () => {
    heroFrameDriver.request({ force: true });
  };
  const saveStart = () => {
    try {
      window.localStorage.setItem(STORAGE_KEY, String(transitionStart));
    } catch (error) {
      console.warn("[HERO TRANSITION DEBUG] Value could not be saved:", error);
    }
  };
  const saveSpeed = () => {
    try {
      window.localStorage.setItem(SPEED_STORAGE_KEY, String(transitionSpeed));
    } catch (error) {
      console.warn("[HERO TRANSITION DEBUG] Speed could not be saved:", error);
    }
  };
  const saveVignetteEnd = () => {
    try {
      window.localStorage.setItem(VIGNETTE_STORAGE_KEY, String(heroVignetteFadeEnd));
    } catch (error) {
      console.warn("[HERO TRANSITION DEBUG] Vignette value could not be saved:", error);
    }
  };

  progressInput.addEventListener("input", () => {
    scrollToProgress(Number(progressInput.value) / 100);
    requestPreviewUpdate();
  });

  startInput.addEventListener("input", () => {
    transitionStart = clamp(Number(startInput.value) / 100, 0.05, 0.95);
    saveStart();
    updateRangeText();
    requestPreviewUpdate();
  });

  speedInput.addEventListener("input", () => {
    transitionSpeed = clamp(Number(speedInput.value), 1, 10);
    saveSpeed();
    updateRangeText();
    requestPreviewUpdate();
  });

  vignetteInput.addEventListener("input", () => {
    heroVignetteFadeEnd = clamp(Number(vignetteInput.value) / 100, 0.12, 0.8);
    saveVignetteEnd();
    updateRangeText();
    window.dispatchEvent(new Event("scroll"));
  });

  panel.querySelector("[data-play]").addEventListener("click", async () => {
    const previewStart = Math.max(0, transitionStart - 0.06);
    const previewEnd = Math.min(
      1,
      transitionStart + speedToDuration(transitionSpeed) + 0.04,
    );
    const range = getScrollRange();
    const { trackTop } = getHeroMetrics();

    scrollToProgress(previewStart);
    await new Promise((resolve) => requestAnimationFrame(resolve));
    await smoothScrollTo(trackTop + previewEnd * range, 2400);
  });

  panel.querySelector("[data-reset]").addEventListener("click", () => {
    scrollToProgress(Math.max(0, transitionStart - 0.08));
    requestPreviewUpdate();
  });

  panel.querySelector("[data-copy]").addEventListener("click", async () => {
    const value = `start ${(transitionStart * 100).toFixed(1)}%, speed ${transitionSpeed.toFixed(1)}/10, vignette ${(heroVignetteFadeEnd * 100).toFixed(1)}%`;

    try {
      await navigator.clipboard.writeText(value);
      status.textContent = `Copied ${value}`;
    } catch (error) {
      status.textContent = `Use ${value}`;
    }
  });

  panel.querySelector("[data-debug-close]").addEventListener("click", () => {
    panel.hidden = true;
  });

  document.querySelectorAll('a[href="#about"]').forEach((link) => {
    link.addEventListener("click", async (event) => {
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
        return;
      }

      event.preventDefault();
      const transitionEnd = Math.min(
        1,
        transitionStart + speedToDuration(transitionSpeed),
      );
      const { trackTop } = getHeroMetrics();

      await smoothScrollTo(trackTop + transitionEnd * getScrollRange(), 900);
      history.replaceState(null, "", "#about");
    });
  });

  heroFrameDriver.subscribe(updatePreview, 20);
  mobileDockQuery.addEventListener?.("change", requestPreviewUpdate);
  updateRangeText();
  updatePreview();

  if (window.location.hash === "#about") {
    history.replaceState(null, "", `${window.location.pathname}${window.location.search}`);

    const landOnAbout = () => requestAnimationFrame(() => {
      const transitionEnd = Math.min(
        1,
        transitionStart + speedToDuration(transitionSpeed),
      );

      scrollToProgress(transitionEnd);
      requestPreviewUpdate();
      history.replaceState(null, "", "#about");
    });

    if (document.readyState === "complete") {
      landOnAbout();
    } else {
      window.addEventListener("load", landOnAbout, { once: true });
    }
  }
};

const initMobileDockNavigation = () => {
  const mobileQuery = window.matchMedia("(max-width: 700px)");
  const dockLinks = [...document.querySelectorAll(".site-header a[href^=\"#\"]")];
  const targets = dockLinks.flatMap((link) => {
    const selector = link.getAttribute("href");
    const target = selector === "#top"
      ? document.querySelector("#hero-scroll-track")
      : document.querySelector(selector);

    return target ? [{ link, target }] : [];
  });

  if (!targets.length || !("IntersectionObserver" in window)) {
    return;
  }

  const visibleTargets = new Set();
  const setActiveLink = (activeLink) => {
    dockLinks.forEach((link) => {
      if (link === activeLink && mobileQuery.matches) {
        link.setAttribute("aria-current", "page");
      } else {
        link.removeAttribute("aria-current");
      }
    });
  };

  const updateActiveLink = () => {
    if (!mobileQuery.matches) {
      setActiveLink(null);
      return;
    }

    const viewportCenter = window.innerHeight / 2;
    const candidates = targets
      .filter(({ target }) => visibleTargets.has(target))
      .map((item) => ({ ...item, rect: item.target.getBoundingClientRect() }));
    const centered = candidates
      .filter(({ rect }) => rect.top <= viewportCenter && rect.bottom >= viewportCenter)
      .sort((a, b) => b.rect.top - a.rect.top);
    const active = centered[0] || candidates.sort(
      (a, b) =>
        Math.abs(a.rect.top - viewportCenter) -
        Math.abs(b.rect.top - viewportCenter),
    )[0];

    setActiveLink(active?.link || null);
  };

  const observer = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      if (entry.isIntersecting) {
        visibleTargets.add(entry.target);
      } else {
        visibleTargets.delete(entry.target);
      }
    });
    updateActiveLink();
  });

  targets.forEach(({ target }) => observer.observe(target));
  dockLinks.forEach((link) => {
    link.addEventListener("click", () => setActiveLink(link));
  });
  mobileQuery.addEventListener?.("change", updateActiveLink);
};

const initThemeToggle = () => {
  const toggle = document.querySelector("#theme-toggle");
  const toggleLabel = toggle?.querySelector("[data-theme-toggle-label]");
  const storageKey = "site-theme";

  if (!toggle) {
    return;
  }

  const readSavedTheme = () => {
    try {
      return window.localStorage.getItem(storageKey) === "light" ? "light" : "dark";
    } catch (error) {
      return "dark";
    }
  };

  const applyTheme = (theme, { persist = false } = {}) => {
    const isLight = theme === "light";
    const nextAction = isLight ? "dark" : "light";

    document.documentElement.dataset.theme = isLight ? "light" : "dark";
    toggle.setAttribute("aria-label", `Switch to ${nextAction} theme`);
    toggle.title = `${nextAction[0].toUpperCase()}${nextAction.slice(1)} theme`;

    if (toggleLabel) {
      toggleLabel.textContent = `${nextAction[0].toUpperCase()}${nextAction.slice(1)}`;
    }

    syncHeroDepthTheme();

    if (persist) {
      try {
        window.localStorage.setItem(storageKey, isLight ? "light" : "dark");
      } catch (error) {
        console.warn("[THEME] Preference could not be saved:", error);
      }
    }
  };

  const reducedMotionQuery = window.matchMedia?.("(prefers-reduced-motion: reduce)");
  // Keep in sync with the 320ms in html.theme-fading (styles.css).
  const THEME_FADE_MS = 320;
  let fadeTimer = null;

  // Theme switch: the page's colours fade to the new theme in place. Rapid
  // clicks simply retarget the fade.
  const switchThemeWithFade = (nextTheme) => {
    if (reducedMotionQuery?.matches) {
      applyTheme(nextTheme, { persist: true });
      return;
    }

    const root = document.documentElement;
    root.classList.add("theme-fading");
    applyTheme(nextTheme, { persist: true });

    window.clearTimeout(fadeTimer);
    fadeTimer = window.setTimeout(() => {
      root.classList.remove("theme-fading");
    }, THEME_FADE_MS + 60);
  };

  toggle.addEventListener("click", () => {
    const nextTheme =
      document.documentElement.dataset.theme === "light" ? "dark" : "light";
    switchThemeWithFade(nextTheme);
  });

  applyTheme(readSavedTheme());
};


// Live film grain (film-grain-core.mjs). One fixed canvas above the whole page,
// hero and photos included, painted once with the light theme's grain tile and
// dimmed in dark theme by --film-grain-opacity. It shimmers by jumping its
// transform between offsets inside one tile from a GRAIN_FPS interval, which is
// a composite with no layout or repaint. The interval stops while the page is
// hidden, under reduced motion and with data saver on; the canvas then stays as
// still grain. Until the canvas is painted, and without JS, the static grain in
// body's background stands in, and html.grain-live swaps one for the other in a
// single step.
const initFilmGrain = async () => {
  const root = document.documentElement;
  const canvas = document.createElement("canvas");
  const context = canvas.getContext?.("2d");

  if (!context) {
    return;
  }

  const ratio = grainPixelRatio(window.devicePixelRatio);
  const tile = new Image();
  tile.src = grainTileSvg({ scale: ratio });

  try {
    await tile.decode();
  } catch (error) {
    console.warn("[GRAIN] Tile could not be decoded; keeping static grain:", error);
    return;
  }

  canvas.className = "film-grain";
  canvas.setAttribute("aria-hidden", "true");

  // Viewport plus one tile, so every offset still covers the screen. The canvas
  // only ever grows: the mobile URL bar and window resizes then cost at most a
  // few repaints, and a fixed element larger than the viewport never scrolls.
  let width = 0;
  let height = 0;

  const fit = () => {
    const nextWidth = Math.max(width, Math.ceil(window.innerWidth) + GRAIN_TILE);
    const nextHeight = Math.max(
      height,
      Math.ceil(Math.max(window.innerHeight, window.screen?.height || 0)) + GRAIN_TILE,
    );

    if (nextWidth === width && nextHeight === height) {
      return;
    }

    width = nextWidth;
    height = nextHeight;
    canvas.width = Math.ceil(width * ratio);
    canvas.height = Math.ceil(height * ratio);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    context.fillStyle = context.createPattern(tile, "repeat");
    context.fillRect(0, 0, canvas.width, canvas.height);
  };

  const offsets = grainOffsets();
  const apply = ([x, y]) => {
    canvas.style.transform = `translate3d(${-x}px, ${-y}px, 0)`;
  };

  fit();
  apply(offsets[0]);
  document.body.append(canvas);
  root.classList.add("grain-live");

  const reducedMotionQuery = window.matchMedia?.("(prefers-reduced-motion: reduce)");
  const connection = navigator.connection;
  const loop = createGrainLoop({
    offsets,
    apply,
    setTimer: (callback, ms) => window.setInterval(callback, ms),
    clearTimer: (timer) => window.clearInterval(timer),
  });
  // The shimmer is opt-in from admin (grainMotionEnabled, set on <html> by the
  // middleware). Off, or with no setting, the canvas stays as still grain.
  const motionEnabled = root.dataset.grainMotion === "on";
  const sync = () => loop.sync({
    hidden: document.hidden || !motionEnabled,
    reducedMotion: Boolean(reducedMotionQuery?.matches),
    saveData: Boolean(connection?.saveData),
  });

  document.addEventListener("visibilitychange", sync);
  reducedMotionQuery?.addEventListener?.("change", sync);
  connection?.addEventListener?.("change", sync);
  sync();

  let resizeTimer = null;
  window.addEventListener(
    "resize",
    () => {
      window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(fit, 150);
    },
    { passive: true },
  );
};

const initHeroMotion = () => {
  const motionTargets = [
    { element: document.querySelector(".hero-copy"), tilt: 8 },
  ].filter(({ element }) => element);

  if (
    motionTargets.length === 0 ||
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  ) {
    return;
  }

  // Pointer tilt is unreachable without a fine pointer, so those listeners are
  // only worth attaching on devices that have one.
  if (window.matchMedia("(hover: hover) and (pointer: fine)").matches) {
    motionTargets.forEach(({ element, tilt }) => {
      element.addEventListener("pointermove", (event) => {
        const rect = element.getBoundingClientRect();
        const x = (event.clientX - rect.left) / rect.width - 0.5;
        const y = (event.clientY - rect.top) / rect.height - 0.5;

        element.style.setProperty("--tilt-x", `${(-y * tilt).toFixed(2)}deg`);
        element.style.setProperty("--tilt-y", `${(x * tilt).toFixed(2)}deg`);
      });

      element.addEventListener("pointerleave", () => {
        element.style.setProperty("--tilt-x", "0deg");
        element.style.setProperty("--tilt-y", "0deg");
      });
    });
  }

  let heroOnScreen = true;

  // The float itself is a CSS animation on the individual `translate`/`rotate`
  // properties (see `.hero-copy` in styles.css), so no script runs per frame
  // and the browser can keep it on the compositor. This only decides whether
  // the animation should be running: once the copy has faded out during the
  // scroll there is nothing to animate, which is exactly when the splat needs
  // the frame budget most.
  const shouldFloat = () => heroOnScreen && heroCopyVisible && !document.hidden && !portfolioDiagnostics?.flags.floatPaused;

  const syncFloatLoop = () => {
    const paused = !shouldFloat();

    motionTargets.forEach(({ element }) => {
      element.classList.toggle("is-float-paused", paused);
    });
  };

  if (portfolioDiagnostics) document.addEventListener("portfolio:diagnostics-change", syncFloatLoop);
  onHeroCopyVisibilityChange = syncFloatLoop;
  document.addEventListener("visibilitychange", syncFloatLoop);

  const visibilityObserver = new IntersectionObserver(([entry]) => {
    heroOnScreen = entry.isIntersecting;
    syncFloatLoop();
  });

  motionTargets.forEach(({ element }) => visibilityObserver.observe(element));

  syncFloatLoop();
};

// Media lightbox ------------------------------------------------------------
// Clicking a live preview (the three clips) moves that live node into a native
// <dialog>, morphing it from its card into a large centred box. The node is
// moved, never copied, so playback carries on untouched. StepNote opens a
// detached screenshot gallery instead (kind "gallery"); its splat stays in the
// card. A clone of the card's text fades in below the media. A card may carry a
// <template data-lightbox-overview> that replaces its short description there.
const mediaLightbox = (() => {
  const MORPH_EASE = "cubic-bezier(0.22, 1, 0.36, 1)";
  const OPEN_MS = 560;
  const CLOSE_MS = 380;
  const sources = new Map();
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const SVG_CLOSE =
    '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 5l10 10M15 5L5 15" /></svg>';
  const SVG_PLAYBACK =
    '<svg viewBox="0 0 20 20" aria-hidden="true"><path class="media-pause-icon" d="M6 4h3v12H6zm5 0h3v12h-3z" /><path class="media-play-icon" d="M6.5 4.25v11.5L15 10z" /></svg>';
  const SVG_CHEVRON_DOWN =
    '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 6.25 8 10l4-3.75" /></svg>';
  const MORE_THRESHOLD = 24;

  let els = null;
  let state = "closed"; // closed | opening | open | closing
  let current = null; // { source, parent, nextSibling, trigger, observer }
  let animations = [];
  let resizeFrame = null;
  let moreFrame = null;

  const clamp = (value, minimum, maximum) =>
    Math.min(maximum, Math.max(minimum, value));

  const build = () => {
    if (els) {
      return els;
    }

    const dialog = document.createElement("dialog");
    dialog.className = "media-lightbox";
    dialog.setAttribute("aria-labelledby", "media-lightbox-title");
    dialog.innerHTML = `
      <div class="media-lightbox-scrim"></div>
      <div class="media-lightbox-layout">
        <div class="media-lightbox-inner">
          <div class="media-lightbox-slot"></div>
          <div class="media-lightbox-media">
            <button class="media-playback-toggle media-lightbox-playback" type="button" aria-label="Pause preview" aria-pressed="false">${SVG_PLAYBACK}</button>
          </div>
          <div class="media-lightbox-info"></div>
        </div>
      </div>
      <div class="media-lightbox-more">
        <button class="media-lightbox-more-button" type="button" tabindex="-1" aria-hidden="true">Scroll for more ${SVG_CHEVRON_DOWN}</button>
      </div>
      <div class="media-lightbox-chrome">
        <span class="media-lightbox-hint" aria-hidden="true">Esc</span>
        <button class="media-lightbox-close" type="button" aria-label="Close preview">${SVG_CLOSE}</button>
      </div>
    `;
    document.body.append(dialog);

    els = {
      dialog,
      scrim: dialog.querySelector(".media-lightbox-scrim"),
      layout: dialog.querySelector(".media-lightbox-layout"),
      inner: dialog.querySelector(".media-lightbox-inner"),
      slot: dialog.querySelector(".media-lightbox-slot"),
      media: dialog.querySelector(".media-lightbox-media"),
      info: dialog.querySelector(".media-lightbox-info"),
      chrome: dialog.querySelector(".media-lightbox-chrome"),
      more: dialog.querySelector(".media-lightbox-more"),
      moreButton: dialog.querySelector(".media-lightbox-more-button"),
      playback: dialog.querySelector(".media-lightbox-playback"),
      close: dialog.querySelector(".media-lightbox-close"),
    };

    els.close.addEventListener("click", () => close());
    els.dialog.addEventListener("click", (event) => {
      // Clicks on the empty area around the media and text count as backdrop.
      if (
        event.target === els.dialog ||
        event.target === els.scrim ||
        event.target === els.layout ||
        event.target === els.inner
      ) {
        close();
      }
    });
    els.dialog.addEventListener("cancel", (event) => {
      event.preventDefault();
      close();
    });
    // Some browsers let a repeated Escape close the dialog without a
    // cancelable event; put everything back if that happens.
    els.dialog.addEventListener("close", () => {
      if (state !== "closed") {
        finalize();
      }
    });
    els.playback.addEventListener("click", () => {
      current?.source.playbackToggle?.click();
      syncPlayback();
    });
    els.moreButton.addEventListener("click", () => {
      els.layout.scrollBy({
        top: els.layout.clientHeight * 0.7,
        behavior: reducedMotion.matches ? "auto" : "smooth",
      });
    });
    els.layout.addEventListener("scroll", () => scheduleMore(), { passive: true });
    window.addEventListener("resize", () => {
      scheduleMore();

      if (state === "closed" || resizeFrame !== null) {
        return;
      }

      resizeFrame = window.requestAnimationFrame(() => {
        resizeFrame = null;

        if (state === "open") {
          placeMedia(computeTarget(), false);
        }
      });
    });

    if ("ResizeObserver" in window) {
      new ResizeObserver(() => scheduleMore()).observe(els.inner);
    }

    return els;
  };

  // The "Scroll for more" cue: shown only while the open lightbox has content
  // below the fold.
  const updateMore = () => {
    if (!els) {
      return;
    }

    const { layout } = els;
    const hasMore =
      state === "open" &&
      layout.scrollHeight - layout.clientHeight - layout.scrollTop > MORE_THRESHOLD;

    els.dialog.classList.toggle("has-more-below", hasMore);
  };

  const scheduleMore = () => {
    if (moreFrame !== null) {
      return;
    }

    moreFrame = window.requestAnimationFrame(() => {
      moreFrame = null;
      updateMore();
    });
  };

  const hideMore = () => {
    els?.dialog.classList.remove("has-more-below");
  };

  const syncPlayback = () => {
    const toggle = current?.source.playbackToggle;

    if (!toggle || !els) {
      return;
    }

    els.playback.classList.toggle("is-paused", toggle.classList.contains("is-paused"));
    els.playback.setAttribute("aria-pressed", toggle.getAttribute("aria-pressed") || "false");
    els.playback.setAttribute("aria-label", toggle.getAttribute("aria-label") || "Pause preview");
  };

  const rectOf = (element) => {
    const { left, top, width, height } = element.getBoundingClientRect();
    return { left, top, width, height };
  };

  const getAspect = (source) => {
    if (source.kind === "video") {
      const { videoWidth, videoHeight } = source.media;

      if (videoWidth > 0 && videoHeight > 0) {
        return videoWidth / videoHeight;
      }

      const frameRect = source.frame.getBoundingClientRect();
      return frameRect.width / Math.max(1, frameRect.height);
    }

    return source.aspect;
  };

  const computeTarget = () => {
    const viewportWidth = els.layout.clientWidth || window.innerWidth;
    const viewportHeight = window.innerHeight;
    const compact = viewportWidth < 760;
    const gutter = clamp(viewportWidth * 0.04, 16, 48);
    const top = compact
      ? 64
      : clamp(viewportHeight * 0.09, 56, 96);
    const aspect = clamp(current.aspect, 0.4, 4);
    const maxHeight = compact
      ? viewportHeight * 0.52
      : Math.min(viewportHeight * 0.68, 760);
    let width = Math.min(1180, viewportWidth - gutter * 2);
    let height = width / aspect;

    if (height > maxHeight) {
      height = maxHeight;
      width = height * aspect;
    }

    return {
      left: (viewportWidth - width) / 2,
      top,
      width,
      height,
    };
  };

  const applyBox = (box) => {
    Object.assign(els.media.style, {
      left: `${box.left}px`,
      top: `${box.top}px`,
      width: `${box.width}px`,
      height: `${box.height}px`,
    });
  };

  // Keeps the in-flow slot (which positions the text) and the media box in sync.
  const placeMedia = (box) => {
    els.inner.style.paddingTop = `${box.top}px`;
    els.slot.style.width = `${box.width}px`;
    els.slot.style.height = `${box.height}px`;
    els.info.style.width = `${box.width}px`;
    applyBox(box);
  };

  const stripIds = (root) => {
    root.removeAttribute("id");
    root.querySelectorAll("[id]").forEach((node) => node.removeAttribute("id"));
    return root;
  };

  const cloneOf = (root, selector) => {
    const node = root.querySelector(selector);
    return node ? stripIds(node.cloneNode(true)) : null;
  };

  const wrap = (className, children) => {
    const element = document.createElement("div");
    element.className = className;
    children.filter(Boolean).forEach((child) => element.append(child));
    return element;
  };

  const kicker = (text) => {
    if (!text) {
      return null;
    }

    const element = document.createElement("p");
    element.className = "media-lightbox-kicker";
    element.textContent = text;
    return element;
  };

  // A card's optional long overview. The template is inert on the page and is
  // only cloned here.
  const overviewOf = (card) => {
    const template = card.querySelector("template[data-lightbox-overview]");

    if (!template) {
      return null;
    }

    const overview = document.createElement("div");
    overview.className = "media-lightbox-overview";
    overview.append(template.content.cloneNode(true));
    return stripIds(overview);
  };

  const fillInfo = (source) => {
    const card = source.card;
    const overview = overviewOf(card);
    let main = [];
    let side = [];
    let title = null;

    if (card.matches(".experience")) {
      const head = cloneOf(card, ".experience-head");
      title = head?.querySelector(".experience-company") || null;
      main = [head, overview || cloneOf(card, ".experience-points")];
      side = [cloneOf(card, ".tag-list")];
    } else if (card.matches(".stepnote-project")) {
      const header = cloneOf(card, ".stepnote-project-header");
      title = header?.querySelector(".stepnote-project-heading strong") || null;
      const copy = cloneOf(card, ".stepnote-project-copy");

      if (overview && copy) {
        const paragraph = copy.querySelector(":scope > p");

        if (paragraph) {
          paragraph.replaceWith(overview);
        } else {
          copy.prepend(overview);
        }
      }

      main = [header, copy];
      side = [cloneOf(card, ".stepnote-project-skills")];
    } else {
      title = cloneOf(card, ".project-showcase-title");
      main = [
        title,
        overview || cloneOf(card, ".project-showcase-description"),
      ];
      side = [cloneOf(card, ".tag-list")];
    }

    if (title) {
      title.id = "media-lightbox-title";
    }

    els.info.replaceChildren(
      wrap("media-lightbox-info-main", main),
      wrap("media-lightbox-info-side", side),
    );
  };

  const setAnimations = (list) => {
    animations = list.filter(Boolean);
    return Promise.all(animations.map((animation) => animation.finished.catch(() => {})));
  };

  const cancelAnimations = () => {
    animations.forEach((animation) => animation.cancel());
    animations = [];
  };

  const animate = (element, keyframes, options) =>
    element.animate(keyframes, { fill: "both", easing: MORPH_EASE, ...options });

  const cropKeyframe = (crop) => ({
    objectPosition: `${crop.x}% ${crop.y}%`,
    transform: `translate(${crop.shiftX}%, ${crop.shiftY}%) scale(${crop.zoom})`,
  });

  const neutralCrop = {
    objectPosition: "50% 50%",
    transform: "translate(0%, 0%) scale(1)",
  };

  const infoItems = () => [
    ...els.info.querySelectorAll(
      ".media-lightbox-info-main > *, .media-lightbox-info-side > *",
    ),
  ];

  const open = (media, trigger) => {
    const source = sources.get(media);

    if (!source || state !== "closed" || !source.frame.isConnected) {
      return;
    }

    build();

    const first = rectOf(source.frame);
    const frameStyle = getComputedStyle(source.frame);
    const firstRadius = parseFloat(frameStyle.borderTopLeftRadius) || 12;
    const reduce = reducedMotion.matches;

    state = "opening";
    source.card = source.frame.closest(".experience, .project-card") || source.frame;
    current = {
      source,
      parent: media.parentNode,
      nextSibling: media.nextSibling,
      trigger: trigger || null,
      aspect: getAspect(source),
      firstRadius,
      observer: null,
    };

    fillInfo(source);
    hideMore();
    document.documentElement.classList.add("media-lightbox-open");
    els.dialog.showModal();
    els.layout.scrollTop = 0;
    els.layout.style.overflowY = "";

    // Move the live node. Insert before the playback toggle so it sits behind it.
    els.media.insertBefore(media, els.playback);
    source.setOpen?.(true);
    els.playback.hidden = source.kind !== "video";

    if (source.kind === "video" && source.playbackToggle) {
      syncPlayback();
      current.observer = new MutationObserver(syncPlayback);
      current.observer.observe(source.playbackToggle, {
        attributes: true,
        attributeFilter: ["class", "aria-pressed", "aria-label"],
      });
    }

    const target = computeTarget();
    placeMedia(target);

    const isVideo = source.kind === "video";
    const crop = isVideo ? source.getCrop?.() : null;
    const items = infoItems();
    const finish = () => {
      if (state !== "opening") {
        return;
      }

      cancelAnimations();
      state = "open";
      els.close.focus({ preventScroll: true });
      placeMedia(computeTarget());
      scheduleMore();
    };

    if (reduce) {
      const fade = els.dialog.animate(
        { opacity: [0, 1] },
        { duration: 160, fill: "both" },
      );
      animations = [fade];
      fade.finished.then(finish, () => {});
      return;
    }

    const list = [
      animate(els.media, [
        {
          left: `${first.left}px`,
          top: `${first.top}px`,
          width: `${first.width}px`,
          height: `${first.height}px`,
          borderRadius: `${firstRadius}px`,
        },
        {
          left: `${target.left}px`,
          top: `${target.top}px`,
          width: `${target.width}px`,
          height: `${target.height}px`,
          borderRadius: "18px",
        },
      ], { duration: OPEN_MS }),
      animate(els.scrim, [{ opacity: 0 }, { opacity: 1 }], {
        duration: 420,
        easing: "ease-out",
      }),
      animate(els.chrome, [{ opacity: 0 }, { opacity: 1 }], {
        duration: 320,
        delay: 220,
        easing: "ease-out",
      }),
      ...(isVideo ? [animate(els.playback, [{ opacity: 0 }, { opacity: 1 }], {
        duration: 320,
        delay: 260,
        easing: "ease-out",
      })] : []),
      ...items.map((item, index) =>
        animate(
          item,
          [
            { opacity: 0, transform: "translateY(12px)" },
            { opacity: 1, transform: "translateY(0)" },
          ],
          { duration: 460, delay: 220 + index * 60 },
        ),
      ),
    ];

    if (crop) {
      list.push(
        animate(media, [cropKeyframe(crop), neutralCrop], { duration: OPEN_MS }),
      );
    }

    if (source.kind === "gallery") {
      // Fade the screenshots in over the morph so the change from the card to
      // the gallery isn't a hard cut.
      list.push(
        animate(media, [{ opacity: 0 }, { opacity: 1 }], {
          duration: 200,
          easing: "ease-out",
        }),
      );
    }

    setAnimations(list).then(finish);
  };

  const finalize = () => {
    if (!current || !els) {
      return;
    }

    const { source, parent, nextSibling, trigger, observer } = current;
    const media = source.media;

    observer?.disconnect();
    cancelAnimations();
    media.getAnimations?.().forEach((animation) => animation.cancel());

    if (!parent) {
      // Detached sources (the gallery) have no home to return to.
      media.remove();
    } else if (media.parentNode !== parent || media.nextSibling !== nextSibling) {
      parent.insertBefore(media, nextSibling);
    }

    [els.media, els.scrim, els.chrome, els.playback, els.slot, els.inner, els.info].forEach(
      (element) => element.removeAttribute("style"),
    );
    els.layout.style.overflowY = "";
    els.info.replaceChildren();
    hideMore();

    if (els.dialog.open) {
      els.dialog.close();
    }

    document.documentElement.classList.remove("media-lightbox-open");
    state = "closed";
    current = null;
    source.setOpen?.(false);

    if (trigger?.isConnected && typeof trigger.focus === "function") {
      trigger.focus({ preventScroll: true });
    }
  };

  const close = () => {
    if (state === "closed" || state === "closing") {
      return;
    }

    const { source, firstRadius } = current;
    const media = source.media;
    const reduce = reducedMotion.matches;
    const wasOpening = state === "opening";

    state = "closing";
    hideMore();

    // Freeze where the box is right now (it may still be mid-morph), keep the
    // layout from scrolling, and measure the card's current rect.
    const now = rectOf(els.media);
    const scrollTop = els.layout.scrollTop;
    const isVideo = source.kind === "video";
    const crop = isVideo ? source.getCrop?.() : null;
    const currentCropStyle = crop && wasOpening
      ? {
          objectPosition: getComputedStyle(media).objectPosition,
          transform: getComputedStyle(media).transform,
        }
      : null;

    cancelAnimations();
    media.getAnimations?.().forEach((animation) => animation.cancel());
    els.layout.style.overflowY = "hidden";
    els.layout.scrollTop = scrollTop;

    const home = rectOf(source.frame);

    if (reduce) {
      const fade = els.dialog.animate(
        { opacity: [1, 0] },
        { duration: 160, fill: "both" },
      );
      animations = [fade];
      fade.finished.then(finalize, finalize);
      return;
    }

    // The box is absolutely positioned inside the scrolling layout, so convert
    // the viewport rects into layout coordinates.
    const startBox = { left: now.left, top: now.top + scrollTop };
    const endBox = { left: home.left, top: home.top + scrollTop };
    const items = infoItems();

    const list = [
      animate(els.media, [
        {
          left: `${startBox.left}px`,
          top: `${startBox.top}px`,
          width: `${now.width}px`,
          height: `${now.height}px`,
          borderRadius: "18px",
        },
        {
          left: `${endBox.left}px`,
          top: `${endBox.top}px`,
          width: `${home.width}px`,
          height: `${home.height}px`,
          borderRadius: `${firstRadius}px`,
        },
      ], { duration: CLOSE_MS }),
      animate(els.scrim, [{ opacity: 1 }, { opacity: 0 }], {
        duration: CLOSE_MS,
        easing: "ease-in",
      }),
      animate(els.chrome, [{ opacity: 1 }, { opacity: 0 }], {
        duration: 150,
        easing: "ease-in",
      }),
      ...(isVideo ? [animate(els.playback, [{ opacity: 1 }, { opacity: 0 }], {
        duration: 150,
        easing: "ease-in",
      })] : []),
      ...items.map((item) =>
        animate(
          item,
          [
            { opacity: 1, transform: "translateY(0)" },
            { opacity: 0, transform: "translateY(8px)" },
          ],
          { duration: 150, easing: "ease-in" },
        ),
      ),
    ];

    if (crop) {
      list.push(
        animate(media, [currentCropStyle || neutralCrop, cropKeyframe(crop)], {
          duration: CLOSE_MS,
        }),
      );
    }

    if (source.kind === "gallery") {
      list.push(
        animate(media, [{ opacity: 1 }, { opacity: 0 }], {
          duration: 160,
          delay: CLOSE_MS - 160,
          easing: "ease-in",
        }),
      );
    }

    setAnimations(list).then(finalize);
  };

  const register = (source) => {
    const { media, frame, kind } = source;

    if (!media || !frame) {
      return;
    }

    sources.set(media, source);

    if (kind !== "video") {
      return;
    }

    frame.addEventListener("click", (event) => {
      if (event.target.closest(".media-playback-toggle")) {
        return;
      }

      open(media, event.target.closest(".media-expand-toggle"));
    });
  };

  return { register, open, close };
})();

const initConfiguredVideoFrame = ({
  frame,
  video,
  defaults,
  debugEnabled = false,
  storageKey,
  debugTitle,
  formatExportSnippet,
  exportAssetSrc,
  logPrefix = "[Project video]",
  idPrefix = "project-video",
}) => {
  if (!frame || !video) {
    return;
  }

  let config = { ...defaults };
  let duration = 0;
  let loopFrame = null;
  let localVideoUrl = null;
  let panel = null;
  let isInView = false;
  let userPaused = false;
  let lightboxOpen = false;
  const playbackToggle = frame.querySelector(".media-playback-toggle");

  if (debugEnabled && storageKey) {
    try {
      const saved = JSON.parse(window.localStorage.getItem(storageKey) || "null");

      if (saved && typeof saved === "object") {
        config = { ...config, ...saved, src: defaults.src };
      }
    } catch (error) {
      console.warn(`${logPrefix} Saved debug config could not be read:`, error);
    }
  }

  const clamp = (value, minimum, maximum) =>
    Math.min(maximum, Math.max(minimum, Number(value)));

  const normalizeConfig = () => {
    config.aspectRatio = clamp(config.aspectRatio, 0.5, 2.4);
    config.cropX = clamp(config.cropX, 0, 100);
    config.cropY = clamp(config.cropY, 0, 100);
    config.zoom = clamp(config.zoom, 1, 3);
    config.shiftX = clamp(config.shiftX, -100, 100);
    config.shiftY = clamp(config.shiftY, -100, 100);
    config.trimStart = duration > 0
      ? clamp(config.trimStart, 0, duration)
      : Math.max(0, Number(config.trimStart) || 0);

    if (duration > 0) {
      const requestedEnd = config.trimEnd == null ? duration : Number(config.trimEnd);
      config.trimEnd = clamp(requestedEnd, 0, duration);

      if (config.trimEnd <= config.trimStart) {
        config.trimEnd = Math.min(duration, config.trimStart + 0.05);
      }
    }
  };

  const getTrimEnd = () =>
    duration > 0
      ? clamp(config.trimEnd == null ? duration : config.trimEnd, 0, duration)
      : 0;

  const applyCrop = () => {
    normalizeConfig();

    const properties = {
      aspect: String(config.aspectRatio),
      "crop-x": `${config.cropX}%`,
      "crop-y": `${config.cropY}%`,
      zoom: String(config.zoom),
      "shift-x": `${config.shiftX}%`,
      "shift-y": `${config.shiftY}%`,
    };

    Object.entries(properties).forEach(([name, value]) => {
      frame.style.setProperty(`--project-video-${name}`, value);
      frame.style.setProperty(`--watonomous-video-${name}`, value);
    });
  };

  const formatSeconds = (value) => `${Number(value || 0).toFixed(2)}s`;

  const buildExportConfig = () => ({
    src: exportAssetSrc ?? defaults.src ?? "",
    aspectRatio: Number(config.aspectRatio.toFixed(4)),
    cropX: Number(config.cropX.toFixed(1)),
    cropY: Number(config.cropY.toFixed(1)),
    zoom: Number(config.zoom.toFixed(2)),
    shiftX: Number(config.shiftX.toFixed(1)),
    shiftY: Number(config.shiftY.toFixed(1)),
    trimStart: Number(config.trimStart.toFixed(2)),
    trimEnd: Number((getTrimEnd() || 0).toFixed(2)),
  });

  const exportSnippet = () => formatExportSnippet(buildExportConfig);

  const setStatus = (message) => {
    const status = panel?.querySelector("[data-video-debug-status]");

    if (status) {
      status.textContent = message;
    }
  };

  const refreshPanel = () => {
    if (!panel) {
      return;
    }

    const values = {
      aspectRatio: config.aspectRatio,
      cropX: config.cropX,
      cropY: config.cropY,
      zoom: config.zoom,
      shiftX: config.shiftX,
      shiftY: config.shiftY,
      trimStart: config.trimStart,
      trimEnd: getTrimEnd(),
      timeline: video.currentTime || 0,
    };

    Object.entries(values).forEach(([key, value]) => {
      const input = panel.querySelector(`[data-video-control="${key}"]`);
      const output = panel.querySelector(`[data-video-output="${key}"]`);

      if (input) {
        input.value = String(value);
      }

      if (output) {
        if (key === "aspectRatio") {
          output.textContent = `${Number(value).toFixed(2)}:1`;
        } else if (key === "cropX" || key === "cropY" || key === "shiftX" || key === "shiftY") {
          output.textContent = `${Number(value).toFixed(0)}%`;
        } else if (key === "zoom") {
          output.textContent = `${Number(value).toFixed(2)}×`;
        } else {
          output.textContent = formatSeconds(value);
        }
      }
    });

    panel.querySelectorAll("[data-duration-range]").forEach((input) => {
      input.max = String(duration || 0);
      input.disabled = duration <= 0;
    });

    const durationOutput = panel.querySelector("[data-video-duration]");
    const playButton = panel.querySelector('[data-video-action="play"]');

    if (durationOutput) {
      const selectedLength = Math.max(0, getTrimEnd() - config.trimStart);
      durationOutput.textContent = duration > 0
        ? `Source ${formatSeconds(duration)} · loop ${formatSeconds(selectedLength)}`
        : "Choose a local video to begin.";
    }

    if (playButton) {
      playButton.textContent = video.paused ? "Play loop" : "Pause";
    }
  };

  const enforceLoop = () => {
    loopFrame = null;

    if (video.ended && shouldAutoplay()) {
      restartClip();
    }

    if (video.paused || duration <= 0) {
      refreshPanel();
      return;
    }

    const trimEnd = getTrimEnd();

    if (
      video.ended ||
      video.currentTime < config.trimStart ||
      video.currentTime >= trimEnd - 0.05
    ) {
      restartClip();
    }

    if (video.paused) {
      refreshPanel();
      return;
    }

    refreshPanel();
    loopFrame = window.requestAnimationFrame(enforceLoop);
  };

  const startLoopWatcher = () => {
    if (loopFrame === null) {
      loopFrame = window.requestAnimationFrame(enforceLoop);
    }
  };

  const stopLoopWatcher = () => {
    if (loopFrame !== null) {
      window.cancelAnimationFrame(loopFrame);
      loopFrame = null;
    }
  };

  const shouldAutoplay = () =>
    !debugEnabled &&
    isInView &&
    !document.hidden &&
    !userPaused &&
    Boolean(config.src || video.src) &&
    duration > 0;

  const restartClip = () => {
    const trimEnd = getTrimEnd();

    if (duration <= 0 || trimEnd <= config.trimStart) {
      return;
    }

    video.currentTime = config.trimStart;

    if (shouldAutoplay() && video.paused) {
      video.play().catch(() => {});
    }
  };

  const playIfVisible = () => {
    if (!shouldAutoplay()) {
      return;
    }

    if (video.currentTime < config.trimStart || video.currentTime >= getTrimEnd()) {
      video.currentTime = config.trimStart;
    }

    video.play().catch(() => {});
  };

  const pauseForOptimization = () => {
    if (debugEnabled) {
      return;
    }

    stopLoopWatcher();

    if (!video.paused) {
      video.pause();
    }
  };

  const syncPlaybackToggle = () => {
    if (!playbackToggle) {
      return;
    }

    const paused = video.paused;
    playbackToggle.classList.toggle("is-paused", paused);
    playbackToggle.setAttribute("aria-pressed", String(paused));
    playbackToggle.setAttribute(
      "aria-label",
      paused ? "Play preview" : "Pause preview",
    );
  };

  playbackToggle?.addEventListener("click", () => {
    if (video.paused) {
      userPaused = false;
      playIfVisible();

      if (video.paused && duration > 0) {
        video.play().catch(() => {});
      }
    } else {
      userPaused = true;
      video.pause();
      stopLoopWatcher();
    }

    syncPlaybackToggle();
  });

  const loadConfiguredVideo = () => {
    if (!config.src) {
      return;
    }

    video.loop = false;
    video.src = config.src;
    video.hidden = false;
    video.load();
  };

  video.addEventListener("loadedmetadata", () => {
    duration = Number.isFinite(video.duration) ? video.duration : 0;
    normalizeConfig();
    video.currentTime = config.trimStart;
    applyCrop();
    refreshPanel();
    playIfVisible();
  });

  video.addEventListener("ended", () => {
    if (shouldAutoplay()) {
      restartClip();
      return;
    }

    refreshPanel();
  });

  video.addEventListener("play", () => {
    startLoopWatcher();
    syncPlaybackToggle();
  });
  video.addEventListener("pause", () => {
    stopLoopWatcher();
    refreshPanel();
    syncPlaybackToggle();
  });
  video.addEventListener("seeked", refreshPanel);

  if (debugEnabled) {
    isInView = true;
  } else if ("IntersectionObserver" in window) {
    const visibilityObserver = new IntersectionObserver(
      ([entry]) => {
        isInView = Boolean(entry?.isIntersecting);

        // The clip lives in the lightbox while it is open, so the card
        // scrolling in or out of view must not pause it.
        if (lightboxOpen) {
          return;
        }

        if (isInView) {
          playIfVisible();
          return;
        }

        pauseForOptimization();
      },
      { threshold: 0.05 },
    );

    visibilityObserver.observe(frame);
  } else {
    isInView = true;
  }

  document.addEventListener("visibilitychange", () => {
    if (debugEnabled) {
      return;
    }

    if (document.hidden) {
      pauseForOptimization();
      return;
    }

    playIfVisible();
  });

  applyCrop();
  loadConfiguredVideo();

  if (!debugEnabled) {
    mediaLightbox.register({
      kind: "video",
      frame,
      media: video,
      playbackToggle,
      getCrop: () => ({
        x: config.cropX,
        y: config.cropY,
        zoom: config.zoom,
        shiftX: config.shiftX,
        shiftY: config.shiftY,
      }),
      setOpen: (open) => {
        lightboxOpen = open;

        if (!open) {
          if (isInView) {
            playIfVisible();
          } else {
            pauseForOptimization();
          }
        }
      },
    });
    return;
  }

  document.body.classList.add("debug-project-video");
  panel = document.createElement("aside");
  panel.className = "watonomous-video-debug-panel";
  panel.style.setProperty(
    "--video-debug-panel-offset",
    `${videoDebugPanelStackIndex * 440}px`,
  );
  videoDebugPanelStackIndex += 1;
  panel.setAttribute("aria-label", debugTitle);
  panel.innerHTML = `
    <h2>${debugTitle}</h2>
    <p class="watonomous-video-debug-caption">Choose a video from this device. Crop and trim values are non-destructive and will be applied by the production player.</p>
    <label class="watonomous-video-debug-file">
      Local video
      <input type="file" accept="video/*" data-video-file>
    </label>
    <p class="watonomous-video-debug-caption" data-video-duration>Choose a local video to begin.</p>
    <div class="watonomous-video-debug-divider"></div>
    <div class="watonomous-video-debug-control">
      <label for="${idPrefix}-aspect">Aspect</label>
      <input id="${idPrefix}-aspect" type="range" min="0.5" max="2.4" step="0.01" data-video-control="aspectRatio">
      <output data-video-output="aspectRatio"></output>
    </div>
    <div class="watonomous-video-debug-control">
      <label for="${idPrefix}-x">Crop X</label>
      <input id="${idPrefix}-x" type="range" min="0" max="100" step="1" data-video-control="cropX">
      <output data-video-output="cropX"></output>
    </div>
    <div class="watonomous-video-debug-control">
      <label for="${idPrefix}-y">Crop Y</label>
      <input id="${idPrefix}-y" type="range" min="0" max="100" step="1" data-video-control="cropY">
      <output data-video-output="cropY"></output>
    </div>
    <div class="watonomous-video-debug-control">
      <label for="${idPrefix}-zoom">Zoom</label>
      <input id="${idPrefix}-zoom" type="range" min="1" max="3" step="0.01" data-video-control="zoom">
      <output data-video-output="zoom"></output>
    </div>
    <div class="watonomous-video-debug-control">
      <label for="${idPrefix}-shift-x">Shift X</label>
      <input id="${idPrefix}-shift-x" type="range" min="-100" max="100" step="1" data-video-control="shiftX">
      <output data-video-output="shiftX"></output>
    </div>
    <div class="watonomous-video-debug-control">
      <label for="${idPrefix}-shift-y">Shift Y</label>
      <input id="${idPrefix}-shift-y" type="range" min="-100" max="100" step="1" data-video-control="shiftY">
      <output data-video-output="shiftY"></output>
    </div>
    <div class="watonomous-video-debug-divider"></div>
    <div class="watonomous-video-debug-control">
      <label for="${idPrefix}-start">Trim start</label>
      <input id="${idPrefix}-start" type="range" min="0" max="0" step="0.01" data-duration-range data-video-control="trimStart">
      <output data-video-output="trimStart"></output>
    </div>
    <div class="watonomous-video-debug-control">
      <label for="${idPrefix}-end">Trim end</label>
      <input id="${idPrefix}-end" type="range" min="0" max="0" step="0.01" data-duration-range data-video-control="trimEnd">
      <output data-video-output="trimEnd"></output>
    </div>
    <div class="watonomous-video-debug-control">
      <label for="${idPrefix}-time">Timeline</label>
      <input id="${idPrefix}-time" type="range" min="0" max="0" step="0.01" data-duration-range data-video-control="timeline">
      <output data-video-output="timeline"></output>
    </div>
    <div class="watonomous-video-debug-actions">
      <button type="button" data-video-action="play">Play loop</button>
      <button type="button" data-video-action="copy">Copy config</button>
      <button type="button" data-video-action="save">Save settings</button>
      <button type="button" data-video-action="reset">Reset</button>
    </div>
    <p class="watonomous-video-debug-status" data-video-debug-status aria-live="polite"></p>
  `;
  document.body.appendChild(panel);

  panel.querySelector("[data-video-file]").addEventListener("change", (event) => {
    const [file] = event.target.files || [];

    if (!file) {
      return;
    }

    if (localVideoUrl) {
      URL.revokeObjectURL(localVideoUrl);
    }

    localVideoUrl = URL.createObjectURL(file);
    video.src = localVideoUrl;
    video.hidden = false;
    video.load();
    setStatus(`${file.name} loaded locally. The file is not uploaded.`);
  });

  panel.querySelectorAll("[data-video-control]").forEach((input) => {
    input.addEventListener("input", () => {
      const key = input.dataset.videoControl;
      const value = Number(input.value);

      if (key === "timeline") {
        if (duration > 0) {
          video.currentTime = clamp(value, 0, duration);
        }
      } else if (key === "trimStart") {
        config.trimStart = Math.min(value, Math.max(0, getTrimEnd() - 0.05));

        if (video.currentTime < config.trimStart) {
          video.currentTime = config.trimStart;
        }
      } else if (key === "trimEnd") {
        config.trimEnd = Math.max(value, config.trimStart + 0.05);

        if (video.currentTime >= config.trimEnd) {
          video.currentTime = config.trimStart;
        }
      } else {
        config[key] = value;
        applyCrop();
      }

      refreshPanel();
    });
  });

  panel.querySelector('[data-video-action="play"]').addEventListener("click", () => {
    if (duration <= 0) {
      setStatus("Choose a video first.");
      return;
    }

    if (video.paused) {
      if (video.currentTime < config.trimStart || video.currentTime >= getTrimEnd()) {
        video.currentTime = config.trimStart;
      }

      video.play().catch(() => setStatus("Playback could not start."));
    } else {
      video.pause();
    }
  });

  panel.querySelector('[data-video-action="copy"]').addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(exportSnippet());
      setStatus("Config copied. Paste it into script.js when the video is added.");
    } catch (error) {
      console.warn(`${logPrefix} Clipboard unavailable:`, error);
      setStatus("Clipboard unavailable. Use Save settings for now.");
    }
  });

  panel.querySelector('[data-video-action="save"]').addEventListener("click", () => {
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(buildExportConfig()));
      setStatus("Crop and trim settings saved in this browser.");
    } catch (error) {
      console.warn(`${logPrefix} Config could not be saved:`, error);
      setStatus("Settings could not be saved.");
    }
  });

  panel.querySelector('[data-video-action="reset"]').addEventListener("click", () => {
    config = { ...defaults, trimEnd: duration || null };
    applyCrop();

    if (duration > 0) {
      video.currentTime = 0;
    }

    refreshPanel();
    setStatus("Controls reset to defaults.");
  });

  refreshPanel();
};

const initWatonomousVideo = () => {
  initConfiguredVideoFrame({
    frame: document.querySelector("#watonomous-video-frame"),
    video: document.querySelector("#watonomous-video"),
    defaults: WATONOMOUS_VIDEO_CONFIG,
    debugEnabled: DEBUG_WATONOMOUS_VIDEO,
    storageKey: WATONOMOUS_VIDEO_DEBUG_STORAGE_KEY,
    debugTitle: "WATonomous video editor",
    exportAssetSrc: "/assets/watonomous-video.mp4",
    formatExportSnippet: (buildExportConfig) =>
      `const WATONOMOUS_VIDEO_CONFIG = ${JSON.stringify(buildExportConfig(), null, 2)};`,
    logPrefix: "[WATonomous video]",
    idPrefix: "wat-video",
  });
};

const initProjectShowcaseVideos = () => {
  document.querySelectorAll("[data-project-video]").forEach((frame) => {
    const projectId = frame.dataset.projectVideo;
    const defaults = PROJECT_VIDEO_CONFIGS[projectId];
    const video = frame.querySelector("video");

    if (!defaults || !video) {
      return;
    }

    const debugEnabled =
      DEBUG_PROJECT_VIDEO &&
      (!DEBUG_PROJECT_VIDEO_ID || DEBUG_PROJECT_VIDEO_ID === projectId);

    initConfiguredVideoFrame({
      frame,
      video,
      defaults,
      debugEnabled,
      storageKey: `${PROJECT_VIDEO_DEBUG_STORAGE_PREFIX}${projectId}`,
      debugTitle: `${projectId} video editor`,
      exportAssetSrc: `/assets/${projectId}-video.mp4`,
      formatExportSnippet: (buildExportConfig) =>
        `"${projectId}": ${JSON.stringify(buildExportConfig(), null, 2)},`,
      logPrefix: `[${projectId} video]`,
      idPrefix: `${projectId}-video`,
    });
  });
};

registerSplatCacheWorker();
initIOSChromeStableMobileUI();
initViewportDebug();
initSplatLoadDebug();
initHeroScrollTransition();
initHeroAboutTransition();
initThemeToggle();
initFilmGrain();
initMobileDockNavigation();
initHeroActionLinks();
initHeroMotion();
initLineGlow();
initStepNoteProject();
initWatonomousVideo();
initProjectShowcaseVideos();
initSplat();
