import { collectContentHitboxes, isPointInContentHitboxes } from './content-hitboxes.js?v=20261024-throw-history-1';

// Coordinates and velocities belong to the document; scrolling only moves the camera.
export function initAsciiPhysics() {
  const diagnostics = window.__portfolioDiagnostics;
  const canvas = document.querySelector('#ascii-curtain');
  const toggle = document.querySelector('#ascii-toggle');
  const content = document.querySelector('#site-content-transition');
  const context = canvas?.getContext('2d');
  if (!context || !content) return;

  const desktop = matchMedia('(min-width: 701px) and (hover: hover) and (pointer: fine)');
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const storageKey = 'ascii-physics-enabled';
  const glyphs = '#@%+=*:.{}[]<>/01';
  let savedConfig = {};
  try { savedConfig = JSON.parse(canvas.dataset.asciiConfig || '{}') || {}; } catch { /* Defaults remain usable. */ }
  const bounded = (key, fallback, min, max) => typeof savedConfig[key] === 'number' &&
    Number.isFinite(savedConfig[key]) && savedConfig[key] >= min && savedConfig[key] <= max ? savedConfig[key] : fallback;
  const rotationMultiplier = bounded('asciiRotationMultiplier', 1, 0, 4);
  const scaleMultiplier = bounded('asciiScaleMultiplier', 1, 0.25, 3);
  const spawnWidth = [20, 40, 60, 80, 100].includes(savedConfig.asciiSpawnWidth) ? savedConfig.asciiSpawnWidth : 100;
  const configuredLimit = bounded('asciiParticleLimit', 240, 0, 500);
  const gravityDimmingEnabled = savedConfig.asciiGravityDimmingEnabled !== false;
  const gravityDimmingMultiplier = bounded('asciiGravityDimmingMultiplier', 0.25, 0, 1);
  const cursorStrength = bounded('asciiCursorStrength', 0, 0, 3000);
  const cursorRadius = bounded('asciiCursorRadius', 300, 0, 2000);
  const cursorFalloff = bounded('asciiCursorFalloff', 2, 0.25, 6);
  const maxVelocity = bounded('asciiMaxVelocity', 600, 0, 600);
  const lightCursorStrength = bounded('asciiLightCursorStrength', cursorStrength, 0, 3000);
  const lightCursorRadius = bounded('asciiLightCursorRadius', cursorRadius, 0, 2000);
  const lightCursorFalloff = bounded('asciiLightCursorFalloff', cursorFalloff, 0.25, 6);
  const lightMaxVelocity = bounded('asciiLightMaxVelocity', maxVelocity, 0, 600);
  const throwCooldown = bounded('asciiThrowCooldown', 1.5, 0, 10);
  const releaseDistance = Math.min(cursorRadius, bounded('asciiCursorReleaseDistance', 40, 0, 500));
  const cursorCooldown = bounded('asciiCursorCooldown', 1, 0, 10);
  const cursorIdleTimeout = bounded('asciiCursorIdleTimeout', 2, 0, 60);
  const escapeNudge = bounded('asciiCursorEscapeNudge', 100, 0, 600);
  const releaseSquared = releaseDistance * releaseDistance;
  const resumeSquared = releaseSquared * 2.25;

  const clampVelocity = (particle) => {
    const limit = document.documentElement.dataset.theme === 'light' ? lightMaxVelocity : maxVelocity;
    const maxSpeedSquared = limit * limit;
    const speedSquared = particle.vx * particle.vx + particle.vy * particle.vy;
    if (speedSquared > maxSpeedSquared) {
      const ratio = limit / Math.sqrt(speedSquared);
      particle.vx *= ratio;
      particle.vy *= ratio;
    }
  };
  const baseHalf = 6;
  // Neighbor cells must cover the largest scaled, rotated collision box.
  const cellSize = Math.max(32, Math.ceil(baseHalf * 2 * 1.8 * scaleMultiplier * Math.SQRT2));
  const grabPadding = 22;
  const fullTurn = Math.PI * 2;
  const hitboxHalf = (particle) => baseHalf * particle.scale *
    (Math.abs(Math.cos(particle.angle)) + Math.abs(Math.sin(particle.angle)));
  const step = 1 / 120;
  const maxParticles = Number.isInteger(configuredLimit) ? configuredLimit : 240;
  if (diagnostics) diagnostics.flags.particleLimit = maxParticles;
  diagnostics?.state('asciiConfig', { rotationMultiplier, scaleMultiplier, spawnWidth, particleLimit: maxParticles, cursorStrength, cursorRadius, cursorFalloff, maxVelocity, releaseDistance, cursorCooldown, escapeNudge, cursorIdleTimeout, gravityDimmingEnabled, gravityDimmingMultiplier, lightCursorStrength, lightCursorRadius, lightCursorFalloff, lightMaxVelocity, throwCooldown });
  const particles = [];
  const cells = new Map();
  const cellPool = [];
  let enabled = diagnostics ? true : !reducedMotion.matches;
  try {
    const saved = toggle ? localStorage.getItem(storageKey) : null;
    if (!diagnostics && saved !== null) enabled = saved === 'true';
  } catch { /* Storage is optional. */ }
  let activated = false;
  let width = 0;
  let height = 0;
  let spawnTop = 0;
  let worldBottom = 0;
  let obstacles = [];
  let frame = null;
  let lastTime = 0;
  let accumulator = 0;
  let spawnTime = 0;
  let geometryDirty = true;
  let drag = null;
  // One fixed ring for the single active drag: 32 samples × 3 doubles = 768 bytes.
  // Reuse it across drags; no sample objects, array shifts or per-frame work.
  const throwSampleCount = 32;
  const throwX = new Float64Array(throwSampleCount);
  const throwY = new Float64Array(throwSampleCount);
  const throwTime = new Float64Array(throwSampleCount);
  let throwHead = 0;
  let throwCount = 0;
  const recordThrowMotion = (x, y, time) => {
    const previous = (throwHead + throwSampleCount - 1) % throwSampleCount;
    if (throwCount && throwX[previous] === x && throwY[previous] === y) return;
    // Multiple events within the same timer tick update the newest position.
    if (throwCount > 1 && throwTime[previous] === time) {
      throwX[previous] = x;
      throwY[previous] = y;
      return;
    }
    throwX[throwHead] = x;
    throwY[throwHead] = y;
    throwTime[throwHead] = time;
    throwHead = (throwHead + 1) % throwSampleCount;
    throwCount = Math.min(throwSampleCount, throwCount + 1);
  };
  const updateThrowVelocity = (time) => {
    const particle = drag.particle;
    particle.vx = particle.vy = 0;
    if (throwCount < 2) return;
    const newest = (throwHead + throwSampleCount - 1) % throwSampleCount;
    const pause = Math.max(0, time - throwTime[newest]);
    // Preserve quick releases, then smoothly settle to a deliberate placement.
    const followThrough = Math.max(0, Math.min(1, (260 - pause) / 180));
    if (!followThrough) return;
    let oldest = newest;
    let next = newest;
    for (let i = 1; i < throwCount; i++) {
      next = oldest;
      oldest = (newest - i + throwSampleCount) % throwSampleCount;
      if (throwTime[newest] - throwTime[oldest] >= 80) break;
    }
    const span = throwTime[newest] - throwTime[oldest];
    let startX = throwX[oldest];
    let startY = throwY[oldest];
    // Interpolate the window boundary so an old held position cannot dilute
    // several recent quick moves. This also handles sparse events consistently.
    if (span > 80) {
      const blend = (span - 80) / (throwTime[next] - throwTime[oldest]);
      startX += (throwX[next] - startX) * blend;
      startY += (throwY[next] - startY) * blend;
    }
    const elapsed = Math.max(8, Math.min(80, span)) / 1000;
    particle.vx = (throwX[newest] - startX) / elapsed * followThrough;
    particle.vy = (throwY[newest] - startY) / elapsed * followThrough;
    clampVelocity(particle);
  };
  const positionDraggedParticle = (clientX, clientY) => {
    const half = hitboxHalf(drag.particle);
    drag.particle.x = Math.max(half, Math.min(width - half, clientX + scrollX + drag.offsetX));
    drag.particle.y = Math.max(spawnTop + half, Math.min(worldBottom - half, clientY + scrollY + drag.offsetY));
  };
  let pointer = null;
  let lastPointerMovement = -Infinity;
  const trackPointer = (event) => {
    // Clicks, scrolling and duplicate same-position events do not restart the idle timer.
    if (!pointer || pointer.clientX !== event.clientX || pointer.clientY !== event.clientY) {
      lastPointerMovement = performance.now();
    }
    pointer = { clientX: event.clientX, clientY: event.clientY, target: event.target || pointer?.target };
  };
  const cursorIsIdle = () => cursorIdleTimeout > 0 &&
    performance.now() - lastPointerMovement >= cursorIdleTimeout * 1000;
  let pointerTargetDirty = false;
  let hovering = false;
  let hoverElement = null;
  let revealFrame = null;
  let color = '#777';
  let geometryRebuilds = 0;
  let pairChecks = 0;
  let overlaps = 0;
  let maxBucket = 0;
  let visible = 0;
  let glyphAtlas = null;
  let atlasColor = '';
  const atlasRatio = Math.max(3, Math.ceil(3 * scaleMultiplier));
  const atlasCell = 32;

  const prepareGlyphAtlas = () => {
    if (glyphAtlas && atlasColor === color) return true;
    const started = diagnostics ? performance.now() : 0;
    glyphAtlas = document.createElement('canvas');
    glyphAtlas.width = glyphs.length * atlasCell * atlasRatio;
    glyphAtlas.height = atlasCell * atlasRatio;
    const atlasContext = glyphAtlas.getContext('2d');
    if (!atlasContext) { glyphAtlas = null; return false; }
    atlasContext.setTransform(atlasRatio, 0, 0, atlasRatio, 0, 0);
    atlasContext.font = '12px "JetBrains Mono", monospace';
    atlasContext.textAlign = 'center';
    atlasContext.textBaseline = 'middle';
    atlasContext.fillStyle = color;
    [...glyphs].forEach((glyph, index) => atlasContext.fillText(glyph, index * atlasCell + atlasCell / 2, atlasCell / 2));
    atlasColor = color;
    diagnostics?.sample('ascii.atlasBuild', started);
    return true;
  };

  const release = (event) => {
    if (!drag || (event?.pointerId !== undefined && event.pointerId !== drag.id)) return;
    const time = performance.now();
    if (event?.type === 'pointercancel' || event?.type === 'lostpointercapture') {
      drag.particle.vx = drag.particle.vy = 0;
    } else {
      if (event?.type === 'pointerup' && Number.isFinite(event.clientX) && Number.isFinite(event.clientY)) {
        recordThrowMotion(event.clientX, event.clientY, time);
        positionDraggedParticle(event.clientX, event.clientY);
      }
      updateThrowVelocity(time);
    }
    diagnostics?.state('asciiThrow', { vx: drag.particle.vx, vy: drag.particle.vy,
      speed: Math.hypot(drag.particle.vx, drag.particle.vy), samples: throwCount });
    // A thrown glyph is immune to all cursor forces in either theme until this deadline.
    drag.particle.forceCooldownUntil = time + throwCooldown * 1000;
    drag.particle.cursorReleased = false;
    drag.particle.cursorCooldownRemaining = 0;
    const pointerId = drag.id;
    drag = null;
    if (document.documentElement.hasPointerCapture(pointerId)) {
      document.documentElement.releasePointerCapture(pointerId);
    }
    document.documentElement.classList.remove('ascii-dragging');
    pointerTargetDirty = true;
    updateHover();
  };

  const measure = () => {
    const measureStart = diagnostics ? performance.now() : 0;
    geometryRebuilds += 1;
    geometryDirty = false;
    width = innerWidth;
    height = innerHeight;
    const ratio = Math.min(devicePixelRatio || 1, 1.5);
    const bitmapWidth = Math.round(width * ratio);
    const bitmapHeight = Math.round(height * ratio);
    if (canvas.width !== bitmapWidth) canvas.width = bitmapWidth;
    if (canvas.height !== bitmapHeight) canvas.height = bitmapHeight;
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.font = '12px "JetBrains Mono", monospace';
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    spawnTop = content.getBoundingClientRect().top + scrollY;
    worldBottom = Math.max(document.documentElement.scrollHeight, document.body.scrollHeight);
    obstacles = collectContentHitboxes(content, spawnTop);
    color = document.documentElement.dataset.theme === 'light' ? '#888' : '#777';
    diagnostics?.sample('ascii.geometry', measureStart);
  };

  const spawn = () => {
    const scale = (1 + Math.random() * 0.8) * scaleMultiplier;
    const angle = Math.random() * fullTurn;
    // Preserve the randomized 5–45 degrees/second base spin, then apply the admin multiplier.
    const angularVelocity = (5 + Math.random() * 40) * Math.PI / 180 *
      (Math.random() < 0.5 ? -1 : 1) * rotationMultiplier;
    const particle = { scale, angle, angularVelocity,
      y: 0, vx: (Math.random() - 0.5) * 90, vy: 65 + Math.random() * 95,
      glyph: glyphs[Math.floor(Math.random() * glyphs.length)] };
    const half = hitboxHalf(particle);
    particle.y = spawnTop + half + 1;
    if (spawnWidth === 100) {
      particle.x = half + Math.random() * Math.max(0, width - half * 2);
    } else {
      // Split the allowed width equally between the two outer edges.
      const edgeWidth = width * spawnWidth / 200;
      const offset = half + Math.random() * Math.max(0, edgeWidth - half * 2);
      particle.x = Math.random() < 0.5 ? offset : width - offset;
    }
    clampVelocity(particle);
    particles.push(particle);
  };

  const simulate = () => {
    // Convert the viewport pointer to document coordinates once per step.
    // With strength/radius zero, skip all cursor distance and falloff work.
    const cursorX = pointer ? pointer.clientX + scrollX : 0;
    const cursorY = pointer ? pointer.clientY + scrollY : 0;
    const forceSign = document.documentElement.dataset.theme === 'light' ? -1 : 1;
    const now = performance.now();
    const activeStrength = forceSign < 0 ? lightCursorStrength : cursorStrength;
    const activeRadius = forceSign < 0 ? lightCursorRadius : cursorRadius;
    const activeFalloff = forceSign < 0 ? lightCursorFalloff : cursorFalloff;
    const activeRadiusSquared = activeRadius * activeRadius;
    const idleAttraction = forceSign > 0 && cursorIsIdle();
    const overContent = Boolean(pointer && isPointInContentHitboxes(obstacles, cursorX, cursorY - spawnTop));
    const gravityMultiplier = gravityDimmingEnabled && overContent ? gravityDimmingMultiplier : 1;
    const effectiveStrength = activeStrength * gravityMultiplier;
    const effectiveNudge = escapeNudge * gravityMultiplier;
    const forceActive = !idleAttraction && effectiveStrength > 0 && activeRadius > 0 && pointer &&
      pointer.clientX >= 0 && pointer.clientX <= width &&
      pointer.clientY >= 0 && pointer.clientY <= height && cursorY >= spawnTop &&
      desktop.matches && enabled && activated && !document.hidden && !canvas.hidden;
    spawnTime += step;
    while (particles.length < (diagnostics?.flags.particleLimit ?? maxParticles) && spawnTime >= 1 / 12) {
      spawnTime -= 1 / 12;
      spawn();
    }
    if (particles.length >= (diagnostics?.flags.particleLimit ?? maxParticles)) spawnTime = 0;
    for (const particle of particles) {
      particle.angle = (particle.angle + particle.angularVelocity * step) % fullTurn;
      if (drag?.particle === particle) continue;
      particle.cursorCooldownRemaining = Math.max(0, (particle.cursorCooldownRemaining || 0) - step);
      if (forceSign < 0) particle.cursorReleased = false;
      if (forceActive && now >= (particle.forceCooldownUntil || 0)) {
        const dx = cursorX - particle.x;
        const dy = cursorY - particle.y;
        const distanceSquared = dx * dx + dy * dy;
        if (forceSign > 0 && releaseDistance > 0) {
          // Per-character hysteresis: time alone cannot recapture a slow glyph at the center.
          if (particle.cursorReleased && particle.cursorCooldownRemaining <= 0 && distanceSquared >= resumeSquared) {
            particle.cursorReleased = false;
          }
          if (!particle.cursorReleased && distanceSquared <= releaseSquared) {
            particle.cursorReleased = true;
            particle.cursorCooldownRemaining = cursorCooldown;
          }
          if (particle.cursorReleased && distanceSquared <= releaseSquared && effectiveNudge > 0 &&
              particle.vx * particle.vx + particle.vy * particle.vy < effectiveNudge * effectiveNudge) {
            const distance = Math.sqrt(distanceSquared);
            // At the exact center, the glyph's randomized angle supplies a finite escape direction.
            particle.vx = distance > 0.001 ? -dx / distance * effectiveNudge : Math.cos(particle.angle) * effectiveNudge;
            particle.vy = distance > 0.001 ? -dy / distance * effectiveNudge : Math.sin(particle.angle) * effectiveNudge;
          }
        }
        if (!(forceSign > 0 && particle.cursorReleased) && distanceSquared < activeRadiusSquared && distanceSquared > 0) {
          const distance = Math.sqrt(distanceSquared);
          // Soft core avoids a singularity or an arbitrary kick at the exact center.
          const impulse = forceSign * effectiveStrength * Math.pow(1 - distance / activeRadius, activeFalloff) *
            step / Math.max(24, distance);
          particle.vx += dx * impulse;
          particle.vy += dy * impulse;
        }
      }
      clampVelocity(particle);
      const half = hitboxHalf(particle);
      particle.x += particle.vx * step;
      particle.y += particle.vy * step;
      if (particle.x < half) { particle.x = half; particle.vx = Math.abs(particle.vx); }
      if (particle.x > width - half) { particle.x = width - half; particle.vx = -Math.abs(particle.vx); }
      if (particle.y < spawnTop + half) { particle.y = spawnTop + half; particle.vy = Math.abs(particle.vy); }
      if (particle.y > worldBottom - half) { particle.y = worldBottom - half; particle.vy = -Math.abs(particle.vy); }
      for (const obstacle of obstacles) {
        const left = obstacle.left - half;
        const right = obstacle.right + half;
        const top = spawnTop + obstacle.top - half;
        const bottom = spawnTop + obstacle.bottom + half;
        if (particle.x <= left || particle.x >= right || particle.y <= top || particle.y >= bottom) continue;
        const distances = [particle.x - left, right - particle.x, particle.y - top, bottom - particle.y];
        const side = distances.indexOf(Math.min(...distances));
        if (side === 0) { particle.x = left; particle.vx = -Math.abs(particle.vx); }
        if (side === 1) { particle.x = right; particle.vx = Math.abs(particle.vx); }
        if (side === 2) { particle.y = top; particle.vy = -Math.abs(particle.vy); }
        if (side === 3) { particle.y = bottom; particle.vy = Math.abs(particle.vy); }
      }
    }
    // A spatial hash keeps glyph-to-glyph collisions local, including off-screen.
    if (diagnostics?.flags.glyphCollisions === false) return;
    cells.clear();
    let usedCells = 0;
    const columns = Math.ceil(width / cellSize) + 2;
    for (const particle of particles) {
      particle.collisionHalf = hitboxHalf(particle);
    }
    for (const particle of particles) {
      const cx = Math.floor(particle.x / cellSize);
      const cy = Math.floor(particle.y / cellSize);
      for (let x = cx - 1; x <= cx + 1; x++) {
        for (let y = cy - 1; y <= cy + 1; y++) {
          const neighbors = cells.get(y * columns + x);
          if (!neighbors) continue;
          for (const other of neighbors) {
            if (diagnostics) pairChecks += 1;
            if (drag?.particle === particle || drag?.particle === other) continue;
            const dx = particle.x - other.x;
            const dy = particle.y - other.y;
            const combinedHalf = particle.collisionHalf + other.collisionHalf;
            const overlapX = combinedHalf - Math.abs(dx);
            const overlapY = combinedHalf - Math.abs(dy);
            if (overlapX <= 0 || overlapY <= 0) continue;
            if (diagnostics) overlaps += 1;
            const axis = overlapX < overlapY ? 'x' : 'y';
            const velocity = axis === 'x' ? 'vx' : 'vy';
            const direction = (axis === 'x' ? dx : dy) >= 0 ? 1 : -1;
            const separation = (axis === 'x' ? overlapX : overlapY) / 2 + 0.01;
            particle[axis] += direction * separation;
            other[axis] -= direction * separation;
            if ((particle[velocity] - other[velocity]) * direction < 0) {
              [particle[velocity], other[velocity]] = [other[velocity], particle[velocity]];
            }
          }
        }
      }
      const key = cy * columns + cx;
      let bucket = cells.get(key);
      if (!bucket) {
        bucket = cellPool[usedCells] || (cellPool[usedCells] = []);
        usedCells += 1;
        bucket.length = 0;
        cells.set(key, bucket);
      }
      bucket.push(particle);
      if (diagnostics) maxBucket = Math.max(maxBucket, bucket.length);
    }
    // Axis exchanges can combine two velocities into a faster diagonal.
    for (const particle of particles) clampVelocity(particle);
  };

  const draw = () => {
    context.clearRect(0, 0, width, height);
    visible = 0;
    if (!activated || diagnostics?.flags.drawingPaused) return;
    context.save();
    context.beginPath();
    context.rect(0, Math.max(0, spawnTop - scrollY), width, height);
    context.clip();
    context.fillStyle = color;
    const useAtlas = (diagnostics?.flags.cachedGlyphs ?? true) && prepareGlyphAtlas();
    for (const particle of particles) {
      const half = hitboxHalf(particle);
      const x = particle.x - scrollX;
      const y = particle.y - scrollY;
      if (x < -half || x > width + half || y < -half || y > height + half) continue;
      visible += 1;
      context.save();
      context.translate(x, y);
      context.rotate(particle.angle);
      context.scale(particle.scale, particle.scale);
      if (useAtlas) {
        const sourceCell = atlasCell * atlasRatio;
        context.drawImage(glyphAtlas, glyphs.indexOf(particle.glyph) * sourceCell, 0, sourceCell, sourceCell,
          -atlasCell / 2, -atlasCell / 2, atlasCell, atlasCell);
      } else {
        context.fillText(particle.glyph, 0, 0);
      }
      context.restore();
    }
    context.restore();
  };

  const tick = (time) => {
    frame = null;
    // Theme-switch reveal shows static snapshots; skip physics and drawing so
    // the animation gets the main thread, and don't bank the skipped time.
    if (document.documentElement.classList.contains('theme-revealing')) {
      lastTime = time;
      frame = requestAnimationFrame(tick);
      return;
    }
    const frameStart = diagnostics ? performance.now() : 0;
    pairChecks = overlaps = maxBucket = 0;
    if (diagnostics && particles.length > diagnostics.flags.particleLimit) particles.length = diagnostics.flags.particleLimit;
    if (geometryDirty) measure();
    const physicsStart = diagnostics ? performance.now() : 0;
    // Fixed small steps prevent fast throws tunneling through thin obstacles.
    // Carry dropped-frame time forward instead of discarding it. Limit work per
    // frame so catching up cannot monopolize the main thread.
    accumulator = Math.min(0.5, accumulator + (time - (lastTime || time)) / 1000);
    lastTime = time;
    let steps = 0;
    if (diagnostics?.flags.physicsPaused) accumulator = 0;
    while (accumulator >= step && steps < 12) {
      simulate();
      accumulator -= step;
      steps += 1;
    }
    diagnostics?.sample('ascii.physics', physicsStart, { steps, pairChecks, overlaps });
    const drawStart = diagnostics ? performance.now() : 0;
    draw();
    updateHover();
    diagnostics?.sample('ascii.draw', drawStart);
    diagnostics?.sample('ascii.frame', frameStart);
    diagnostics?.state('ascii', { particles: particles.length, limit: diagnostics.flags.particleLimit, rotationMultiplier, scaleMultiplier, spawnWidth, visible, steps, pairChecks, overlaps, maxBucket,
      cursorIdle: Boolean(pointer && cursorIsIdle()), backlogMs: Math.round(accumulator * 1000), obstacles: obstacles.length, geometryRebuilds });
    frame = requestAnimationFrame(tick);
  };

  const sync = () => {
    if (toggle) {
      toggle.hidden = !desktop.matches;
      toggle.setAttribute('aria-pressed', String(enabled));
      toggle.title = enabled ? 'Turn off floating ASCII' : 'Turn on floating ASCII';
      toggle.setAttribute('aria-label', toggle.title);
    }
    const shouldRun = desktop.matches && enabled && activated && !document.hidden;
    canvas.hidden = !shouldRun;
    if (shouldRun && frame === null) {
      lastTime = 0;
      accumulator = 0;
      frame = requestAnimationFrame(tick);
      diagnostics?.event('ascii-start', { activated, enabled });
    } else if (!shouldRun) {
      if (frame !== null) {
        cancelAnimationFrame(frame);
        diagnostics?.event('ascii-stop', { enabled, activated, hidden: document.hidden, desktop: desktop.matches });
      }
      frame = null;
      release();
      setHover(false);
      context.clearRect(0, 0, width, height);
    }
  };

  const checkReveal = () => {
    // Begin when the grid covers the lower half of the viewport.
    // Activation is permanent for this visit, including when scrolling back up.
    const contentTop = content.getBoundingClientRect().top;
    spawnTop = contentTop + scrollY;
    if (!activated && contentTop <= innerHeight * 0.5) {
      activated = true;
      geometryDirty = true;
    }
    sync();
  };

  toggle?.addEventListener('click', () => {
    enabled = !enabled;
    try { if (!diagnostics) localStorage.setItem(storageKey, String(enabled)); } catch { /* Optional. */ }
    checkReveal();
  });
  const canGrabTarget = (target) => desktop.matches && enabled && activated && !document.hidden &&
    target && !target.closest('#portfolio-debug-panel, a, button, input, textarea, select, [contenteditable="true"]');
  const pickParticle = (clientX, clientY) => {
    if (clientX < 0 || clientX > width || clientY < 0 || clientY > height || clientY + scrollY < spawnTop) return null;
    const x = clientX + scrollX;
    const y = clientY + scrollY;
    let particle = null;
    let nearestDistance = Infinity;
    for (const candidate of particles) {
      const reach = hitboxHalf(candidate) + grabPadding;
      const distance = (candidate.x - x) ** 2 + (candidate.y - y) ** 2;
      if (distance <= reach * reach && distance < nearestDistance) {
        particle = candidate;
        nearestDistance = distance;
      }
    }
    return particle;
  };
  const setHover = (active) => {
    const nextElement = active ? pointer?.target : null;
    if (hovering === active && hoverElement === nextElement) return;
    hoverElement?.classList?.remove('ascii-grabbable');
    hoverElement = nextElement;
    hoverElement?.classList?.add('ascii-grabbable');
    hovering = active;
    document.documentElement.classList.toggle('ascii-hovering', active);
  };
  const updateHover = () => {
    if (!pointer || drag || !desktop.matches || !enabled || !activated || document.hidden || canvas.hidden) {
      setHover(false);
      return;
    }
    const particle = pickParticle(pointer.clientX, pointer.clientY);
    if (particle && pointerTargetDirty) {
      pointer.target = document.elementFromPoint(pointer.clientX, pointer.clientY);
      pointerTargetDirty = false;
    }
    setHover(Boolean(particle && canGrabTarget(pointer.target)));
  };
  document.addEventListener('pointerdown', (event) => {
    if (event.pointerType === 'touch') { pointer = null; setHover(false); return; }
    trackPointer(event);
    pointerTargetDirty = false;
    updateHover();
    if (event.button !== 0 || !canGrabTarget(event.target)) return;
    const particle = pickParticle(event.clientX, event.clientY);
    if (!particle) return;
    const x = event.clientX + scrollX;
    const y = event.clientY + scrollY;
    setHover(false);
    drag = { particle, id: event.pointerId, offsetX: particle.x - x, offsetY: particle.y - y };
    throwHead = throwCount = 0;
    recordThrowMotion(event.clientX, event.clientY, performance.now());
    particle.vx = particle.vy = 0;
    document.documentElement.setPointerCapture(event.pointerId);
    document.documentElement.classList.add('ascii-dragging');
    event.preventDefault();
    event.stopPropagation();
  }, true);
  document.addEventListener('pointermove', (event) => {
    if (event.pointerType === 'touch') { pointer = null; setHover(false); return; }
    trackPointer(event);
    pointerTargetDirty = false;
    if (!drag) { updateHover(); return; }
    if (drag.id !== event.pointerId) return;
    const time = performance.now();
    // Client-coordinate history excludes scrolling from throw momentum.
    recordThrowMotion(event.clientX, event.clientY, time);
    positionDraggedParticle(event.clientX, event.clientY);
  });
  document.addEventListener('pointerup', release);
  document.addEventListener('pointercancel', release);
  document.documentElement.addEventListener('lostpointercapture', release);
  window.addEventListener('blur', () => { release({ type: 'pointercancel' }); pointer = null; setHover(false); });
  document.documentElement.addEventListener('pointerleave', () => { pointer = null; setHover(false); });
  window.addEventListener('scroll', () => {
    pointerTargetDirty = true;
    if (revealFrame !== null) return;
    revealFrame = requestAnimationFrame(() => {
      revealFrame = null;
      checkReveal();
    });
  }, { passive: true });
  window.addEventListener('resize', () => { pointerTargetDirty = true; geometryDirty = true; checkReveal(); });
  window.addEventListener('load', () => { geometryDirty = true; checkReveal(); });
  document.addEventListener('visibilitychange', sync);
  desktop.addEventListener('change', () => { geometryDirty = true; checkReveal(); });
  reducedMotion.addEventListener('change', () => { if (reducedMotion.matches) enabled = false; sync(); });
  new ResizeObserver(() => { geometryDirty = true; }).observe(content);
  new MutationObserver(() => {
    color = document.documentElement.dataset.theme === 'light' ? '#888' : '#777';
  }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  document.fonts?.ready.then(() => { geometryDirty = true; glyphAtlas = null; });
  document.addEventListener('portfolio:hero-frame', checkReveal);
  checkReveal();
}

initAsciiPhysics();
