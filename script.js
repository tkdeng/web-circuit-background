(() => {
  /* =========================================================
     DEVELOPER CONFIGURATION (applied on page load)
     ========================================================= */
  /* Note: Colors, electron opacity, and thread width are configured in circuit-background.css */
  const CIRCUIT_CONFIG = {
    // Normal thread speed & frequency
    minSpeed: 120,            // SVG units per second
    maxSpeed: 250,            // SVG units per second
    frequency: 0.8,           // Base pulses per second across board

    // Secondary fast thread tier (less common, less frequent)
    fastMinSpeed: 440,        // SVG units per second
    fastMaxSpeed: 560,        // SVG units per second
    fastThreadChance: 0.18,   // Share of threads assigned fast tier
    fastFreqRatio: 0.35,      // Fast thread firing rate relative to normal

    // Fading gradient tail
    tailSize: 55,             // Base tail length in SVG units
    tailFade: 1.8,            // Gradient falloff curve (higher = sharper head)

    // Thread count & spacing (grid cells on a 36x36 board)
    minThreads: 28,
    maxThreads: 58,
    spacingMin: 2,
    spacingMax: 5,

    // Live CPU / loading activity multiplier (1 = normal, >1 = faster & more frequent)
    loadMultiplier: 1
  };

  const SVG_NS = "http://www.w3.org/2000/svg";
  const BOARD_SIZE = 1200;
  const GRID_COUNT = 36;
  const CELL = BOARD_SIZE / GRID_COUNT;
  const CORNER_RADIUS = 11;
  const TAIL_LAYERS = 14;
  const MIN_TURN_STEPS = 3;

  // 8 allowed directions: E, SE, S, SW, W, NW, N, NE
  const DIRS = [
    [1, 0],   // 0: E
    [1, 1],   // 1: SE
    [0, 1],   // 2: S
    [-1, 1],  // 3: SW
    [-1, 0],  // 4: W
    [-1, -1], // 5: NW
    [0, -1],  // 6: N
    [1, -1]   // 7: NE
  ];

  const container = document.querySelector(".background");
  if (!container) return;

  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("class", "circuit-svg");
  svg.setAttribute("viewBox", `0 0 ${BOARD_SIZE} ${BOARD_SIZE}`);
  svg.setAttribute("preserveAspectRatio", "xMidYMid slice");
  svg.setAttribute("aria-hidden", "true");

  const threadsLayer = document.createElementNS(SVG_NS, "g");
  threadsLayer.setAttribute("class", "threads-layer");

  const electronsLayer = document.createElementNS(SVG_NS, "g");
  electronsLayer.setAttribute("class", "electrons-layer");

  svg.appendChild(threadsLayer);
  svg.appendChild(electronsLayer);
  container.appendChild(svg);

  let threads = [];
  let pulseTimer = null;
  const activeAnimations = new Set();

  const reducedMotionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
  function isReducedMotion() {
    return reducedMotionQuery.matches;
  }

  function stopAllElectrons() {
    clearTimeout(pulseTimer);
    pulseTimer = null;
    activeAnimations.forEach((a) => {
      try { a.cancel(); } catch (_) {}
    });
    activeAnimations.clear();
    electronsLayer.innerHTML = "";
    threads.forEach((t) => {
      t.active = false;
      t.cooldownUntil = 0;
    });
  }

  if (typeof reducedMotionQuery.addEventListener === "function") {
    reducedMotionQuery.addEventListener("change", () => {
      if (isReducedMotion()) {
        stopAllElectrons();
      } else {
        scheduleNextPulse();
      }
    });
  }

  function randInt(min, max) {
    return Math.floor(Math.random() * (max - min + 1)) + min;
  }

  function shuffle(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = randInt(0, i);
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }

  function keyNode(x, y) {
    return y * (GRID_COUNT + 1) + x;
  }

  function keyDiagCell(x1, y1, x2, y2) {
    const cx = Math.min(x1, x2);
    const cy = Math.min(y1, y2);
    return cy * GRID_COUNT + cx;
  }

  function inBounds(x, y) {
    return x >= 0 && x <= GRID_COUNT && y >= 0 && y <= GRID_COUNT;
  }

  function isEdge(x, y) {
    return x === 0 || x === GRID_COUNT || y === 0 || y === GRID_COUNT;
  }

  function buildRoundedPath(points) {
    if (points.length < 2) return "";
    const coords = points.map(([gx, gy]) => ({ x: gx * CELL, y: gy * CELL }));
    let d = `M ${coords[0].x.toFixed(1)} ${coords[0].y.toFixed(1)}`;

    for (let i = 1; i < coords.length - 1; i++) {
      const prev = coords[i - 1];
      const curr = coords[i];
      const next = coords[i + 1];

      const dx1 = curr.x - prev.x;
      const dy1 = curr.y - prev.y;
      const dx2 = next.x - curr.x;
      const dy2 = next.y - curr.y;

      const len1 = Math.hypot(dx1, dy1);
      const len2 = Math.hypot(dx2, dy2);

      if (Math.abs(dx1 * dy2 - dy1 * dx2) < 1e-3) {
        d += ` L ${curr.x.toFixed(1)} ${curr.y.toFixed(1)}`;
        continue;
      }

      const r = Math.min(CORNER_RADIUS, len1 * 0.42, len2 * 0.42);
      const ax = curr.x - (dx1 / len1) * r;
      const ay = curr.y - (dy1 / len1) * r;
      const bx = curr.x + (dx2 / len2) * r;
      const by = curr.y + (dy2 / len2) * r;

      d += ` L ${ax.toFixed(1)} ${ay.toFixed(1)} Q ${curr.x.toFixed(1)} ${curr.y.toFixed(1)} ${bx.toFixed(1)} ${by.toFixed(1)}`;
    }

    const last = coords[coords.length - 1];
    d += ` L ${last.x.toFixed(1)} ${last.y.toFixed(1)}`;
    return d;
  }

  function generateCircuit() {
    stopAllElectrons();
    threadsLayer.innerHTML = "";
    threads = [];

    const minT = Math.max(1, Math.min(CIRCUIT_CONFIG.minThreads, CIRCUIT_CONFIG.maxThreads));
    const maxT = Math.max(minT, CIRCUIT_CONFIG.maxThreads);
    const targetThreads = randInt(minT, maxT);

    const occupiedNodes = new Set();
    const occupiedDiags = new Set();

    function hasNearbyNode(x, y, radius) {
      for (let dx = -radius; dx <= radius; dx++) {
        for (let dy = -radius; dy <= radius; dy++) {
          const nx = x + dx;
          const ny = y + dy;
          if (inBounds(nx, ny) && occupiedNodes.has(keyNode(nx, ny))) {
            return true;
          }
        }
      }
      return false;
    }

    function canStep(x, y, dir, tempNodes, tempDiags) {
      if (!DIRS[dir]) return null;
      const [dx, dy] = DIRS[dir];
      const nx = x + dx;
      const ny = y + dy;
      if (!inBounds(nx, ny)) return null;

      const nKey = keyNode(nx, ny);
      if (occupiedNodes.has(nKey) || (tempNodes && tempNodes.has(nKey))) return null;

      const isDiag = dx !== 0 && dy !== 0;
      if (isDiag) {
        const dKey = keyDiagCell(x, y, nx, ny);
        if (occupiedDiags.has(dKey) || (tempDiags && tempDiags.has(dKey))) return null;
        return { nx, ny, nKey, dKey, isDiag };
      }
      return { nx, ny, nKey, dKey: null, isDiag: false };
    }

    function commitTrace(points) {
      if (points.length < 3) return false;
      const d = buildRoundedPath(points);
      if (!d) return false;

      const pathEl = document.createElementNS(SVG_NS, "path");
      pathEl.setAttribute("d", d);
      pathEl.setAttribute("class", "thread-line");
      threadsLayer.appendChild(pathEl);

      let length = 0;
      try {
        length = pathEl.getTotalLength();
      } catch (_) {
        pathEl.remove();
        return false;
      }
      if (!Number.isFinite(length) || length < 10) {
        pathEl.remove();
        return false;
      }

      for (let i = 0; i < points.length; i++) {
        const [px, py] = points[i];
        occupiedNodes.add(keyNode(px, py));
        if (i > 0) {
          const [qx, qy] = points[i - 1];
          if (px !== qx && py !== qy) {
            occupiedDiags.add(keyDiagCell(qx, qy, px, py));
          }
        }
      }

      const isFast = Math.random() < CIRCUIT_CONFIG.fastThreadChance;
      const speedJitter = Math.random();
      const freqJitter = 0.8 + Math.random() * 0.4;
      const lengthFactor = Math.min(1.4, Math.max(0.22, length / 460));

      let baseSpeed;
      let weight;
      if (isFast) {
        const fMin = Math.max(20, Math.min(CIRCUIT_CONFIG.fastMinSpeed, CIRCUIT_CONFIG.fastMaxSpeed));
        const fMax = Math.max(fMin, CIRCUIT_CONFIG.fastMaxSpeed);
        baseSpeed = fMin + speedJitter * (fMax - fMin);
        weight = Math.max(0.05, CIRCUIT_CONFIG.fastFreqRatio) * freqJitter * lengthFactor;
      } else {
        const nMin = Math.max(20, Math.min(CIRCUIT_CONFIG.minSpeed, CIRCUIT_CONFIG.maxSpeed));
        const nMax = Math.max(nMin, CIRCUIT_CONFIG.maxSpeed);
        baseSpeed = nMin + speedJitter * (nMax - nMin);
        weight = freqJitter * lengthFactor;
      }

      threads.push({
        d,
        length,
        active: false,
        baseSpeed,
        weight,
        cooldownUntil: 0
      });
      return true;
    }

    function traceStructuredPath(sx, sy, initDir, minPts) {
      if (occupiedNodes.has(keyNode(sx, sy))) return null;

      const points = [[sx, sy]];
      const tempNodes = new Set([keyNode(sx, sy)]);
      const tempDiags = new Set();
      const dirHistory = [];

      let x = sx;
      let y = sy;
      let dir = initDir;
      const numSegments = randInt(3, 6);

      for (let s = 0; s < numSegments; s++) {
        const segSteps = randInt(4, 11);
        let moved = 0;

        for (let step = 0; step < segSteps; step++) {
          const res = canStep(x, y, dir, tempNodes, tempDiags);
          if (!res) break;
          x = res.nx;
          y = res.ny;
          points.push([x, y]);
          tempNodes.add(res.nKey);
          if (res.isDiag) tempDiags.add(res.dKey);
          dirHistory.push(dir);
          moved++;

          if (isEdge(x, y) && (x === GRID_COUNT || y === GRID_COUNT)) {
            return points.length >= minPts ? { points, dirHistory } : null;
          }
        }

        if (moved === 0 && s > 0) break;

        // 90° turns only on orthogonal directions (E/S/W/N); diagonals only turn 45°
        const isOrthogonal = dir % 2 === 0;
        const turnDeltas = isOrthogonal
          ? (Math.random() < 0.80 ? [-1, 1] : [-2, 2])
          : [-1, 1];
        if (Math.random() < 0.5) turnDeltas.reverse();

        let turned = false;
        for (const delta of turnDeltas) {
          const nd = (dir + delta + 8) % 8;
          if (nd === 4 || nd === 5 || nd === 6) continue;

          let cx = x;
          let cy = y;
          let clear = true;
          for (let k = 0; k < MIN_TURN_STEPS; k++) {
            const probe = canStep(cx, cy, nd, tempNodes, tempDiags);
            if (!probe) {
              clear = false;
              break;
            }
            cx = probe.nx;
            cy = probe.ny;
            if (isEdge(cx, cy) && (cx === GRID_COUNT || cy === GRID_COUNT) && k >= 1) {
              break;
            }
          }
          if (!clear) continue;

          dir = nd;
          turned = true;
          break;
        }
        if (!turned) break;
      }

      return points.length >= minPts ? { points, dirHistory } : null;
    }

    const spMin = Math.max(1, Math.round(Math.min(CIRCUIT_CONFIG.spacingMin, CIRCUIT_CONFIG.spacingMax)));
    const spMax = Math.max(spMin, Math.round(CIRCUIT_CONFIG.spacingMax));
    const edgePitch = Math.max(2, Math.round((spMin + spMax) * 0.5));
    const interiorPitch = Math.max(3, spMax);

    const primaryStarts = [];
    for (let i = 2; i < GRID_COUNT - 2; i += edgePitch) {
      const jy = Math.min(GRID_COUNT - 1, Math.max(1, i + randInt(-1, 1)));
      const jx = Math.min(GRID_COUNT - 1, Math.max(1, i + randInt(-1, 1)));
      primaryStarts.push([0, jy, 0]);
      primaryStarts.push([jx, 0, 2]);
    }
    for (let gx = 3; gx < GRID_COUNT - 3; gx += interiorPitch) {
      for (let gy = 3; gy < GRID_COUNT - 3; gy += interiorPitch) {
        const jx = Math.min(GRID_COUNT - 2, Math.max(1, gx + randInt(-1, 1)));
        const jy = Math.min(GRID_COUNT - 2, Math.max(1, gy + randInt(-1, 1)));
        primaryStarts.push([jx, jy, randInt(0, 2)]);
      }
    }
    shuffle(primaryStarts);

    for (const [sx, sy, initDir] of primaryStarts) {
      if (threads.length >= targetThreads) break;
      const clearance = Math.max(1, Math.floor(randInt(spMin, spMax) * 0.55));
      if (hasNearbyNode(sx, sy, clearance)) continue;

      const leader = traceStructuredPath(sx, sy, initDir, 4);
      if (!leader) continue;
      if (!commitTrace(leader.points)) continue;

      if (Math.random() < 0.60 && threads.length < targetThreads) {
        const busCount = randInt(1, 2);
        const perp = initDir === 0 ? [0, 1] : [1, 0];
        const busStep = Math.max(1, Math.min(3, Math.round(randInt(spMin, spMax) * 0.45)));

        for (let b = 1; b <= busCount; b++) {
          if (threads.length >= targetThreads) break;

          const ox = sx + perp[0] * b * busStep;
          const oy = sy + perp[1] * b * busStep;
          if (!inBounds(ox, oy) || occupiedNodes.has(keyNode(ox, oy))) continue;

          const fPoints = [[ox, oy]];
          const fNodes = new Set([keyNode(ox, oy)]);
          const fDiags = new Set();
          let fx = ox;
          let fy = oy;

          const maxFollow = Math.min(
            leader.dirHistory.length,
            Math.max(3, leader.dirHistory.length - randInt(0, Math.floor(leader.dirHistory.length * 0.35)))
          );

          for (let k = 0; k < maxFollow; k++) {
            const d = leader.dirHistory[k];
            const res = canStep(fx, fy, d, fNodes, fDiags);
            if (!res) break;
            fx = res.nx;
            fy = res.ny;
            fPoints.push([fx, fy]);
            fNodes.add(res.nKey);
            if (res.isDiag) fDiags.add(res.dKey);
          }

          commitTrace(fPoints);
        }
      }
    }

    if (threads.length < minT) {
      const fallbackStarts = [];
      for (let gx = 0; gx < GRID_COUNT - 2; gx += 2) {
        for (let gy = 0; gy < GRID_COUNT - 2; gy += 2) {
          if (!occupiedNodes.has(keyNode(gx, gy))) {
            fallbackStarts.push([gx, gy, randInt(0, 2)]);
          }
        }
      }
      shuffle(fallbackStarts);

      for (const [sx, sy, initDir] of fallbackStarts) {
        if (threads.length >= minT) break;
        const trace = traceStructuredPath(sx, sy, initDir, 3);
        if (trace) commitTrace(trace.points);
      }
    }

    scheduleNextPulse();
  }

  function fireElectron(thread) {
    if (isReducedMotion() || !thread || thread.active || !Number.isFinite(thread.length) || thread.length <= 0) return;
    thread.active = true;

    const load = Math.max(0.1, Number(CIRCUIT_CONFIG.loadMultiplier) || 1);
    const pulseSpeed = Math.max(20, thread.baseSpeed * load);
    const speedFactor = Math.max(0.7, Math.min(1.8, 0.75 + 0.25 * (pulseSpeed / 220)));
    const tailLen = Math.max(10, CIRCUIT_CONFIG.tailSize * speedFactor);
    const totalTravel = thread.length + tailLen;
    const durationMs = (totalTravel / pulseSpeed) * 1000;

    if (!Number.isFinite(durationMs) || durationMs <= 0) {
      thread.active = false;
      return;
    }

    const group = document.createElementNS(SVG_NS, "g");
    group.setAttribute("class", "electron-pulse");
    const animations = [];
    const fadeExp = Math.max(1.0, CIRCUIT_CONFIG.tailFade);
    const perLayerOpacity = 1 / TAIL_LAYERS;

    for (let i = 0; i < TAIL_LAYERS; i++) {
      const seg = document.createElementNS(SVG_NS, "path");
      seg.setAttribute("d", thread.d);
      seg.setAttribute("class", "electron-seg");
      seg.style.opacity = perLayerOpacity.toFixed(4);

      const frac = (i + 1) / TAIL_LAYERS;
      const layerLen = Math.max(2, tailLen * Math.pow(frac, fadeExp));
      const gapLen = totalTravel + 40;
      seg.setAttribute("stroke-dasharray", `${layerLen.toFixed(2)} ${gapLen.toFixed(2)}`);

      const startOffset = layerLen;
      const endOffset = -(totalTravel - layerLen);

      group.appendChild(seg);

      try {
        if (typeof seg.animate === "function") {
          const anim = seg.animate(
            [
              { strokeDashoffset: startOffset },
              { strokeDashoffset: endOffset }
            ],
            {
              duration: durationMs,
              easing: "linear",
              fill: "forwards"
            }
          );
          activeAnimations.add(anim);
          animations.push(anim);
        }
      } catch (_) {}
    }

    if (animations.length === 0) {
      group.remove();
      thread.active = false;
      return;
    }

    electronsLayer.appendChild(group);

    const cooldownMs = Math.max(400, (3200 - thread.length * 2.5) / load);
    Promise.all(animations.map((a) => a.finished)).then(() => {
      animations.forEach((a) => activeAnimations.delete(a));
      group.remove();
      thread.active = false;
      thread.cooldownUntil = performance.now() + cooldownMs;
    }).catch(() => {
      animations.forEach((a) => activeAnimations.delete(a));
      group.remove();
      thread.active = false;
      thread.cooldownUntil = performance.now() + cooldownMs;
    });
  }

  function scheduleNextPulse() {
    if (threads.length === 0 || isReducedMotion()) return;

    const load = Math.max(0.1, Number(CIRCUIT_CONFIG.loadMultiplier) || 1);
    const effectiveFreq = Math.max(0.05, CIRCUIT_CONFIG.frequency * load);
    const meanMs = 1000 / effectiveFreq;
    const delayMs = meanMs * (0.45 + Math.random() * 1.1);

    pulseTimer = setTimeout(() => {
      if (isReducedMotion()) return;
      const now = performance.now();
      let idle = threads.filter((t) => !t.active && now >= t.cooldownUntil);
      if (idle.length === 0) {
        idle = threads.filter((t) => !t.active);
      }
      if (idle.length > 0) {
        let totalWeight = 0;
        for (const t of idle) totalWeight += t.weight;
        let r = Math.random() * totalWeight;
        let chosen = idle[idle.length - 1];
        for (const t of idle) {
          r -= t.weight;
          if (r <= 0) {
            chosen = t;
            break;
          }
        }
        fireElectron(chosen);
      }
      scheduleNextPulse();
    }, delayMs);
  }

  // Public API for live loading-state control
  window.CircuitBackground = {
    config: CIRCUIT_CONFIG,
    setLoad(multiplier) {
      const next = Math.max(0.1, Number(multiplier) || 1);
      CIRCUIT_CONFIG.loadMultiplier = next;
      // Reschedule immediately so an increase in load takes effect right away
      clearTimeout(pulseTimer);
      scheduleNextPulse();
    },
    getLoad() {
      return CIRCUIT_CONFIG.loadMultiplier;
    }
  };

  generateCircuit();
})();