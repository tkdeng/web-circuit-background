(() => {
  /* =========================================================
     DEVELOPER CONFIGURATION (applied on page load)
     ========================================================= */
  /* Note: Colors, electron opacity, and thread width are configured in circuit-background.css */
  // Active shape sources: "#lines" (inbuilt line system), SVG URLs (e.g. "/svg/shapes.svg"), or [] for random lines only
  let CIRCUIT_SHAPES = ["#lines"];

  const DEFAULT_CIRCUIT_CONFIG = {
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

    // Minimum grid-cell padding between separate buses/traces & shapes
    shapePadding: 1,
    shapePlacementsMin: 4,    // Min number of unique multi-direction line shapes
    shapePlacementsMax: 9,    // Max number of unique multi-direction line shapes
    svgShapeCountMin: 4,      // Min geometric shapes from external SVG URLs
    svgShapeCountMax: 9,      // Max geometric shapes from external SVG URLs

    // Live CPU / loading activity multiplier (1 = normal, >1 = faster & more frequent)
    loadMultiplier: 1
  };

  let CIRCUIT_CONFIG = { ...DEFAULT_CIRCUIT_CONFIG };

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

  /* =========================================================
     UNIQUE MULTI-DIRECTION SHAPES (8-rotation, scalable, cuttable)
     segments: array of [dirIndex (0..7), baseSteps]
     companions: optional parallel traces { offsetDir, offsetDist, segments }
     ========================================================= */
  const UNIQUE_SHAPES = [
    {
      name: "s-curve-sweep",
      segments: [[0, 7], [1, 5], [2, 6], [1, 5], [0, 6]],
      companions: [
        { offsetDir: 2, offsetDist: 2, segments: [[0, 6], [1, 5], [2, 6], [1, 4], [0, 5]] }
      ]
    },
    {
      name: "double-bend-bus",
      segments: [[0, 8], [1, 6], [0, 7], [7, 5]],
      companions: [
        { offsetDir: 2, offsetDist: 1, segments: [[0, 7], [1, 6], [0, 6], [7, 4]] },
        { offsetDir: 2, offsetDist: 2, segments: [[0, 6], [1, 6], [0, 5]] }
      ]
    },
    {
      name: "u-turn-hook",
      segments: [[2, 7], [1, 4], [0, 6], [7, 4], [6, 6]],
      companions: [
        { offsetDir: 0, offsetDist: 2, segments: [[2, 5], [1, 3], [0, 4], [7, 3], [6, 4]] }
      ]
    },
    {
      name: "zig-zag-trunk",
      segments: [[1, 6], [0, 6], [7, 5], [0, 7], [1, 5]],
      companions: [
        { offsetDir: 2, offsetDist: 2, segments: [[1, 6], [0, 5], [7, 5], [0, 6]] }
      ]
    },
    {
      name: "chevron-fan",
      segments: [[0, 6], [1, 6], [2, 7], [3, 5]],
      companions: [
        { offsetDir: 2, offsetDist: 2, segments: [[0, 4], [1, 5], [2, 6], [3, 4]] }
      ]
    },
    {
      name: "stepped-waterfall",
      segments: [[2, 6], [1, 4], [2, 6], [1, 4], [0, 6]],
      companions: [
        { offsetDir: 0, offsetDist: 2, segments: [[2, 5], [1, 4], [2, 5], [1, 4], [0, 5]] }
      ]
    },
    {
      name: "long-switchback",
      segments: [[0, 9], [7, 5], [0, 6], [1, 6], [2, 6]]
    },
    {
      name: "diagonal-arc",
      segments: [[1, 7], [2, 6], [3, 5], [2, 6]]
    }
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

  const externalShapeCache = new Map();

  function parseShapeUrl(rawUrl) {
    let rotationMode = null; // null = defer to SVG attribute (or default "random")
    let fillClosed = null;   // null = defer to SVG attribute (or default false)
    try {
      const parsed = new URL(rawUrl, window.location.href);
      const rot = parsed.searchParams.get("rotation");
      if (rot === "static" || rot === "flip" || rot === "random") rotationMode = rot;
      if (parsed.searchParams.has("fill")) {
        const fv = parsed.searchParams.get("fill");
        fillClosed = fv !== "false" && fv !== "0" && fv !== "none";
      }
    } catch (_) {
      const qIdx = rawUrl.indexOf("?");
      if (qIdx !== -1) {
        const params = new URLSearchParams(rawUrl.slice(qIdx + 1));
        const rot = params.get("rotation");
        if (rot === "static" || rot === "flip" || rot === "random") rotationMode = rot;
        if (params.has("fill")) {
          const fv = params.get("fill");
          fillClosed = fv !== "false" && fv !== "0" && fv !== "none";
        }
      }
    }
    return { fetchUrl: rawUrl, rotationMode, fillClosed };
  }

  function readAttr(el, name) {
    if (!el) return null;
    if (el.hasAttribute(name)) return el.getAttribute(name);
    if (el.hasAttribute(`data-${name}`)) return el.getAttribute(`data-${name}`);
    return null;
  }

  function parseFillAttr(val) {
    if (val === null) return null;
    const v = val.trim().toLowerCase();
    if (v === "false" || v === "0" || v === "none" || v === "no") return false;
    return true; // "true", "1", "fill", "", or color-like truthy attribute
  }

  async function loadSvgShapes(url) {
    if (externalShapeCache.has(url)) return externalShapeCache.get(url);
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const text = await res.text();
      const doc = new DOMParser().parseFromString(text, "image/svg+xml");
      const svgEl = doc.querySelector("svg");
      if (!svgEl) {
        externalShapeCache.set(url, []);
        return [];
      }

      const templates = [];
      const topChildren = Array.from(svgEl.children);

      for (const el of topChildren) {
        const tag = el.tagName ? el.tagName.toLowerCase() : "";
        let rawPaths = [];
        let groupRot = null;
        let groupFill = null;

        if (tag === "path") {
          rawPaths = [el];
        } else if (tag === "g") {
          groupRot = readAttr(el, "rotation");
          groupFill = parseFillAttr(readAttr(el, "fill"));
          rawPaths = Array.from(el.querySelectorAll("path"));
        } else {
          continue;
        }

        const subPaths = [];
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;

        for (const pEl of rawPaths) {
          const d = pEl.getAttribute("d");
          if (!d) continue;
          const probe = document.createElementNS(SVG_NS, "path");
          probe.setAttribute("d", d);
          threadsLayer.appendChild(probe);
          try {
            const box = probe.getBBox();
            if (Number.isFinite(box.width) && box.width >= 0) {
              minX = Math.min(minX, box.x);
              minY = Math.min(minY, box.y);
              maxX = Math.max(maxX, box.x + box.width);
              maxY = Math.max(maxY, box.y + box.height);
            }
          } catch (_) {}
          probe.remove();

          const pRot = readAttr(pEl, "rotation") || groupRot;
          const pFill = parseFillAttr(readAttr(pEl, "fill"));
          subPaths.push({
            d,
            isClosed: /z\s*$/i.test(d.trim()),
            rotationAttr: pRot,
            fillAttr: pFill !== null ? pFill : groupFill
          });
        }

        if (subPaths.length > 0) {
          const cx = Number.isFinite(minX) ? (minX + maxX) / 2 : 50;
          const cy = Number.isFinite(minY) ? (minY + maxY) / 2 : 50;
          templates.push({
            cx,
            cy,
            rotationAttr: groupRot || subPaths[0].rotationAttr,
            subPaths
          });
        }
      }

      externalShapeCache.set(url, templates);
      return templates;
    } catch (_) {
      externalShapeCache.set(url, []);
      return [];
    }
  }

  function pointInPoly(px, py, poly) {
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const xi = poly[i][0], yi = poly[i][1];
      const xj = poly[j][0], yj = poly[j][1];
      const intersect = ((yi > py) !== (yj > py)) &&
        (px < ((xj - xi) * (py - yi)) / ((yj - yi) || 1e-9) + xi);
      if (intersect) inside = !inside;
    }
    return inside;
  }

  // Extend edge points 1 cell outside [0..GRID_COUNT] so off-screen lines cut cleanly at the border
  function extendEdgeEndpoints(points) {
    if (points.length < 2) return points;
    const out = points.map(([x, y]) => [x, y]);

    const [sx, sy] = out[0];
    const [nx, ny] = out[1];
    if (sx === 0 || sy === 0) {
      const dx = Math.sign(sx - nx);
      const dy = Math.sign(sy - ny);
      if ((sx === 0 && dx <= 0) || (sy === 0 && dy <= 0)) {
        out.unshift([sx + (sx === 0 ? -1 : dx), sy + (sy === 0 ? -1 : dy)]);
      }
    }

    const lastIdx = out.length - 1;
    const [ex, ey] = out[lastIdx];
    const [px, py] = out[lastIdx - 1];
    if (ex === GRID_COUNT || ey === GRID_COUNT) {
      const dx = Math.sign(ex - px);
      const dy = Math.sign(ey - py);
      if ((ex === GRID_COUNT && dx >= 0) || (ey === GRID_COUNT && dy >= 0)) {
        out.push([ex + (ex === GRID_COUNT ? 1 : dx), ey + (ey === GRID_COUNT ? 1 : dy)]);
      }
    }

    return out;
  }

  function generateCircuit() {
    stopAllElectrons();
    threadsLayer.innerHTML = "";
    threads = [];

    const activeList = Array.isArray(CIRCUIT_SHAPES) ? CIRCUIT_SHAPES : [];
    const isEmptyMode = activeList.length === 0;
    const useInbuiltLines = isEmptyMode || activeList.includes("#lines");
    const usePresetLineShapes = !isEmptyMode && activeList.includes("#lines");
    const externalUrls = activeList.filter((item) => item && item !== "#lines");

    const minT = Math.max(1, Math.min(CIRCUIT_CONFIG.minThreads, CIRCUIT_CONFIG.maxThreads));
    const maxT = Math.max(minT, CIRCUIT_CONFIG.maxThreads);
    const targetThreads = randInt(minT, maxT);
    const padding = Math.max(1, Math.round(CIRCUIT_CONFIG.shapePadding || 1));

    const occupiedNodes = new Set();
    const occupiedDiags = new Set();
    const externalNodes = new Set();
    const placedClosedPolys = []; // [{ poly, minX, maxX, minY, maxY }]

    function hasExternalNearby(x, y, radius) {
      for (let dx = -radius; dx <= radius; dx++) {
        for (let dy = -radius; dy <= radius; dy++) {
          const nx = x + dx;
          const ny = y + dy;
          if (inBounds(nx, ny) && externalNodes.has(keyNode(nx, ny))) {
            return true;
          }
        }
      }
      return false;
    }

    function canStep(x, y, dir, tempNodes, tempDiags, enforcePadding) {
      if (!DIRS[dir]) return null;
      const [dx, dy] = DIRS[dir];
      const nx = x + dx;
      const ny = y + dy;
      if (!inBounds(nx, ny)) return null;

      const nKey = keyNode(nx, ny);
      if (occupiedNodes.has(nKey) || (tempNodes && tempNodes.has(nKey))) return null;
      if (enforcePadding && hasExternalNearby(nx, ny, padding)) return null;

      const isDiag = dx !== 0 && dy !== 0;
      if (isDiag) {
        const dKey = keyDiagCell(x, y, nx, ny);
        if (occupiedDiags.has(dKey) || (tempDiags && tempDiags.has(dKey))) return null;
        return { nx, ny, nKey, dKey, isDiag };
      }
      return { nx, ny, nKey, dKey: null, isDiag: false };
    }

    function registerThread(d, length, transform = null, scale = 1) {
      const isFast = Math.random() < CIRCUIT_CONFIG.fastThreadChance;
      const speedJitter = Math.random();
      const freqJitter = 0.8 + Math.random() * 0.4;
      const visualLen = length * scale;
      const lengthFactor = Math.min(1.4, Math.max(0.22, visualLen / 460));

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
        transform,
        scale,
        active: false,
        baseSpeed,
        weight,
        cooldownUntil: 0
      });
    }

    function commitTrace(points) {
      if (points.length < 4) return false;
      const renderPoints = extendEdgeEndpoints(points);
      const d = buildRoundedPath(renderPoints);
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

      registerThread(d, length, null, 1);
      return true;
    }

    function sealCurrentBusIntoExternal(busTraces) {
      for (const pts of busTraces) {
        for (const [px, py] of pts) {
          externalNodes.add(keyNode(px, py));
        }
      }
    }

    // Phase 0: Place geometric shapes & <g> groups from external SVG URLs (if any)
    const externalPool = [];
    for (const rawUrl of externalUrls) {
      const opts = parseShapeUrl(rawUrl);
      const list = externalShapeCache.get(opts.fetchUrl) || [];
      for (const tpl of list) {
        externalPool.push({
          ...tpl,
          urlRotationMode: opts.rotationMode,
          urlFillClosed: opts.fillClosed
        });
      }
    }

    if (externalPool.length > 0) {
      const externalShare = useInbuiltLines
        ? Math.min(0.65, 0.22 * externalUrls.length)
        : 1.0;
      const minShapes = useInbuiltLines
        ? Math.max(CIRCUIT_CONFIG.svgShapeCountMin || 4, Math.round(minT * externalShare))
        : minT;
      const maxShapes = useInbuiltLines
        ? Math.max(minShapes, Math.round(maxT * externalShare))
        : maxT;
      const svgTarget = randInt(minShapes, maxShapes);

      for (let sIdx = 0; sIdx < svgTarget; sIdx++) {
        if (threads.length >= targetThreads) break;
        const tpl = externalPool[randInt(0, externalPool.length - 1)];

        // Create temporary probes for all subpaths in this shape/group
        const probes = [];
        for (const sp of tpl.subPaths) {
          const probeEl = document.createElementNS(SVG_NS, "path");
          probeEl.setAttribute("d", sp.d);
          threadsLayer.appendChild(probeEl);
          let localLen = 0;
          try {
            localLen = probeEl.getTotalLength();
          } catch (_) {}
          if (Number.isFinite(localLen) && localLen >= 10) {
            probes.push({ sp, probeEl, localLen });
          } else {
            probeEl.remove();
          }
        }
        if (probes.length === 0) continue;

        // Resolve rotation: SVG attribute -> URL query param -> default "random"
        const rawRot = tpl.rotationAttr || tpl.urlRotationMode || "random";
        const rotationMode = (rawRot === "static" || rawRot === "flip") ? rawRot : "random";

        let placed = false;
        for (let attempt = 0; attempt < 24; attempt++) {
          const scale = 0.65 + Math.random() * 0.7;
          const angleDeg = rotationMode === "random" ? Math.random() * 360 : 0;
          const flipX = rotationMode === "flip" && Math.random() < 0.5 ? -1 : 1;
          const scaleX = scale * flipX;
          const scaleY = scale;
          const rad = (angleDeg * Math.PI) / 180;
          const cosA = Math.cos(rad);
          const sinA = Math.sin(rad);

          const px = randInt(-20, BOARD_SIZE + 20);
          const py = randInt(-20, BOARD_SIZE + 20);

          const allPolys = [];
          let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
          let totalSamples = 0;
          let visibleCount = 0;

          for (const item of probes) {
            const SAMPLES = probes.length > 1 ? 18 : 28;
            const poly = [];
            for (let k = 0; k < SAMPLES; k++) {
              const pt = item.probeEl.getPointAtLength((k / SAMPLES) * item.localLen);
              const dx = (pt.x - tpl.cx) * scaleX;
              const dy = (pt.y - tpl.cy) * scaleY;
              const bx = px + dx * cosA - dy * sinA;
              const by = py + dx * sinA + dy * cosA;
              poly.push([bx, by]);
              if (bx < minX) minX = bx;
              if (bx > maxX) maxX = bx;
              if (by < minY) minY = by;
              if (by > maxY) maxY = by;
              if (bx >= 0 && bx <= BOARD_SIZE && by >= 0 && by <= BOARD_SIZE) visibleCount++;
              totalSamples++;
            }
            allPolys.push({ poly, isClosed: item.sp.isClosed });
          }

          if (visibleCount < totalSamples * 0.55) continue;

          const padPx = padding * CELL;
          let overlaps = false;

          for (const existing of placedClosedPolys) {
            if (maxX + padPx < existing.minX || minX - padPx > existing.maxX ||
                maxY + padPx < existing.minY || minY - padPx > existing.maxY) {
              continue;
            }
            for (const { poly } of allPolys) {
              for (const [bx, by] of poly) {
                if (pointInPoly(bx, by, existing.poly)) {
                  overlaps = true;
                  break;
                }
                for (const [ex, ey] of existing.poly) {
                  if (Math.hypot(bx - ex, by - ey) < padPx) {
                    overlaps = true;
                    break;
                  }
                }
                if (overlaps) break;
              }
              if (overlaps) break;
            }
            if (!overlaps) {
              for (const { poly, isClosed } of allPolys) {
                if (!isClosed) continue;
                for (const [ex, ey] of existing.poly) {
                  if (pointInPoly(ex, ey, poly)) {
                    overlaps = true;
                    break;
                  }
                }
                if (overlaps) break;
              }
            }
            if (overlaps) break;
          }

          if (overlaps) continue;

          for (const { poly } of allPolys) {
            for (const [bx, by] of poly) {
              const gx = Math.round(bx / CELL);
              const gy = Math.round(by / CELL);
              if (inBounds(gx, gy) && (occupiedNodes.has(keyNode(gx, gy)) || hasExternalNearby(gx, gy, padding))) {
                overlaps = true;
                break;
              }
            }
            if (overlaps) break;
          }
          if (overlaps) continue;

          const transform = `translate(${px.toFixed(1)}, ${py.toFixed(1)}) rotate(${angleDeg.toFixed(1)}) scale(${scaleX.toFixed(3)}, ${scaleY.toFixed(3)}) translate(${(-tpl.cx).toFixed(1)}, ${(-tpl.cy).toFixed(1)})`;

          for (const { sp, probeEl, localLen } of probes) {
            probeEl.setAttribute("class", "thread-line");
            probeEl.setAttribute("transform", transform);
            probeEl.style.strokeWidth = `calc(var(--circuit-thread-width, 4.0) / ${scale.toFixed(3)})`;
            const shouldFill = sp.fillAttr !== null ? sp.fillAttr : Boolean(tpl.urlFillClosed);
            if (shouldFill && sp.isClosed) {
              probeEl.style.fill = "var(--circuit-thread)";
            }
            registerThread(sp.d, localLen, transform, scale);
          }

          const gMinX = Math.max(0, Math.floor((minX - padPx) / CELL));
          const gMaxX = Math.min(GRID_COUNT, Math.ceil((maxX + padPx) / CELL));
          const gMinY = Math.max(0, Math.floor((minY - padPx) / CELL));
          const gMaxY = Math.min(GRID_COUNT, Math.ceil((maxY + padPx) / CELL));

          for (let gx = gMinX; gx <= gMaxX; gx++) {
            for (let gy = gMinY; gy <= gMaxY; gy++) {
              const wx = gx * CELL;
              const wy = gy * CELL;
              let block = false;
              for (const { poly, isClosed } of allPolys) {
                if (isClosed && pointInPoly(wx, wy, poly)) {
                  block = true;
                  break;
                }
                for (const [bx, by] of poly) {
                  if (Math.hypot(wx - bx, wy - by) <= CELL * 0.85) {
                    block = true;
                    break;
                  }
                }
                if (block) break;
              }
              if (block) {
                const k = keyNode(gx, gy);
                occupiedNodes.add(k);
                externalNodes.add(k);
              }
            }
          }

          for (const { poly, isClosed } of allPolys) {
            if (isClosed) {
              placedClosedPolys.push({ poly, minX, maxX, minY, maxY });
            }
          }

          placed = true;
          break;
        }

        if (!placed) {
          probes.forEach(({ probeEl }) => probeEl.remove());
        }
      }
    }

    if (!useInbuiltLines) {
      scheduleNextPulse();
      return;
    }

    // Phase 1: Unique multi-direction line shapes (only when "#lines" is in CIRCUIT_SHAPES)
    if (usePresetLineShapes) {
      function walkShapeTrace(sx, sy, segments, rot8, scale, cutoffRatio) {
        if (!inBounds(sx, sy) || occupiedNodes.has(keyNode(sx, sy)) || hasExternalNearby(sx, sy, padding)) {
          return null;
        }

        const scaledSegs = segments.map(([d, steps]) => [
          (d + rot8) % 8,
          Math.max(2, Math.round(steps * scale))
        ]);
        const totalPlanned = scaledSegs.reduce((acc, s) => acc + s[1], 0);
        const maxSteps = Math.max(4, Math.floor(totalPlanned * cutoffRatio));

        const pts = [[sx, sy]];
        const tNodes = new Set([keyNode(sx, sy)]);
        const tDiags = new Set();
        let x = sx;
        let y = sy;
        let taken = 0;

        for (const [dir, steps] of scaledSegs) {
          for (let i = 0; i < steps; i++) {
            if (taken >= maxSteps) break;
            const res = canStep(x, y, dir, tNodes, tDiags, true);
            if (!res) {
              return pts.length >= 4 ? pts : null;
            }
            x = res.nx;
            y = res.ny;
            pts.push([x, y]);
            tNodes.add(res.nKey);
            if (res.isDiag) tDiags.add(res.dKey);
            taken++;

            if (isEdge(x, y) && (x === GRID_COUNT || y === GRID_COUNT)) {
              return pts.length >= 4 ? pts : null;
            }
          }
          if (taken >= maxSteps) break;
        }

        return pts.length >= 4 ? pts : null;
      }

      const shapePlacements = randInt(
        Math.max(0, CIRCUIT_CONFIG.shapePlacementsMin || 4),
        Math.max(CIRCUIT_CONFIG.shapePlacementsMin || 4, CIRCUIT_CONFIG.shapePlacementsMax || 9)
      );

      for (let p = 0; p < shapePlacements; p++) {
        if (threads.length >= targetThreads) break;
        const shape = UNIQUE_SHAPES[randInt(0, UNIQUE_SHAPES.length - 1)];
        const rot8 = randInt(0, 7);
        const scale = 0.72 + Math.random() * 0.68;

        for (let attempt = 0; attempt < 16; attempt++) {
          const ax = randInt(1, GRID_COUNT - 2);
          const ay = randInt(1, GRID_COUNT - 2);
          const cutoff = 0.55 + Math.random() * 0.45;

          const mainPts = walkShapeTrace(ax, ay, shape.segments, rot8, scale, cutoff);
          if (!mainPts) continue;

          const busTraces = [];
          if (commitTrace(mainPts)) {
            busTraces.push(mainPts);
          } else {
            continue;
          }

          if (shape.companions) {
            for (const comp of shape.companions) {
              if (threads.length >= targetThreads) break;
              const oDir = (comp.offsetDir + rot8) % 8;
              const ox = ax + DIRS[oDir][0] * comp.offsetDist;
              const oy = ay + DIRS[oDir][1] * comp.offsetDist;
              const compCutoff = 0.5 + Math.random() * 0.5;
              const compPts = walkShapeTrace(ox, oy, comp.segments, rot8, scale, compCutoff);
              if (compPts && commitTrace(compPts)) {
                busTraces.push(compPts);
              }
            }
          }

          sealCurrentBusIntoExternal(busTraces);
          break;
        }
      }
    }

    // Phase 2: Sweeping randomized custom paths & buses
    function traceSweepingPath(sx, sy, initDir, minPts) {
      if (occupiedNodes.has(keyNode(sx, sy)) || hasExternalNearby(sx, sy, padding)) return null;

      const points = [[sx, sy]];
      const tempNodes = new Set([keyNode(sx, sy)]);
      const tempDiags = new Set();
      const dirHistory = [];

      let x = sx;
      let y = sy;
      let dir = initDir;
      const numSegments = randInt(5, 10);

      for (let s = 0; s < numSegments; s++) {
        const segSteps = randInt(6, 17);
        let moved = 0;

        for (let step = 0; step < segSteps; step++) {
          const res = canStep(x, y, dir, tempNodes, tempDiags, true);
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

        const isOrthogonal = dir % 2 === 0;
        const turnDeltas = isOrthogonal
          ? (Math.random() < 0.82 ? [-1, 1] : [-2, 2])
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
            const probe = canStep(cx, cy, nd, tempNodes, tempDiags, true);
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

    const edgeStarts = [];
    for (let i = 2; i < GRID_COUNT - 3; i += edgePitch) {
      edgeStarts.push([0, Math.min(GRID_COUNT - 2, Math.max(1, i + randInt(-1, 1))), Math.random() < 0.78 ? 0 : 1]);
      edgeStarts.push([Math.min(GRID_COUNT - 2, Math.max(1, i + randInt(-1, 1))), 0, Math.random() < 0.78 ? 2 : 1]);
    }
    shuffle(edgeStarts);

    const interiorStarts = [];
    for (let gx = 3; gx < GRID_COUNT - 4; gx += interiorPitch) {
      for (let gy = 3; gy < GRID_COUNT - 4; gy += interiorPitch) {
        const jx = Math.min(GRID_COUNT - 2, Math.max(1, gx + randInt(-1, 1)));
        const jy = Math.min(GRID_COUNT - 2, Math.max(1, gy + randInt(-1, 1)));
        interiorStarts.push([jx, jy, randInt(0, 2)]);
      }
    }
    shuffle(interiorStarts);

    const allStarts = [...edgeStarts, ...interiorStarts];

    for (const [sx, sy, initDir] of allStarts) {
      if (threads.length >= targetThreads) break;
      const clearance = Math.max(padding, Math.floor(randInt(spMin, spMax) * 0.55));
      if (hasExternalNearby(sx, sy, clearance)) continue;

      const leader = traceSweepingPath(sx, sy, initDir, 5);
      if (!leader) continue;

      const busTraces = [];
      if (commitTrace(leader.points)) {
        busTraces.push(leader.points);
      } else {
        continue;
      }

      if (Math.random() < 0.65 && threads.length < targetThreads) {
        const busCount = randInt(1, 3);
        const perp = initDir === 0 ? [0, 1] : [1, 0];
        const busStep = Math.random() < 0.72 ? 1 : 2;

        for (let b = 1; b <= busCount; b++) {
          if (threads.length >= targetThreads) break;

          const ox = sx + perp[0] * b * busStep;
          const oy = sy + perp[1] * b * busStep;
          if (!inBounds(ox, oy) || occupiedNodes.has(keyNode(ox, oy)) || hasExternalNearby(ox, oy, padding)) {
            continue;
          }

          const fPoints = [[ox, oy]];
          const fNodes = new Set([keyNode(ox, oy)]);
          const fDiags = new Set();
          let fx = ox;
          let fy = oy;

          const fullFollow = Math.random() < 0.5;
          const maxFollow = fullFollow
            ? leader.dirHistory.length
            : Math.min(
                leader.dirHistory.length,
                Math.max(4, leader.dirHistory.length - randInt(2, Math.max(3, Math.floor(leader.dirHistory.length * 0.35))))
              );

          for (let k = 0; k < maxFollow; k++) {
            const d = leader.dirHistory[k];
            const res = canStep(fx, fy, d, fNodes, fDiags, true);
            if (!res) break;
            fx = res.nx;
            fy = res.ny;
            fPoints.push([fx, fy]);
            fNodes.add(res.nKey);
            if (res.isDiag) fDiags.add(res.dKey);

            if (isEdge(fx, fy) && (fx === GRID_COUNT || fy === GRID_COUNT)) {
              break;
            }
          }

          if (commitTrace(fPoints)) {
            busTraces.push(fPoints);
          }
        }
      }

      sealCurrentBusIntoExternal(busTraces);
    }

    if (threads.length < minT) {
      const fallbackStarts = [];
      for (let gx = 1; gx < GRID_COUNT - 2; gx += 2) {
        for (let gy = 1; gy < GRID_COUNT - 2; gy += 2) {
          if (!occupiedNodes.has(keyNode(gx, gy)) && !hasExternalNearby(gx, gy, padding)) {
            fallbackStarts.push([gx, gy, randInt(0, 2)]);
          }
        }
      }
      shuffle(fallbackStarts);

      for (const [sx, sy, initDir] of fallbackStarts) {
        if (threads.length >= minT) break;
        const trace = traceSweepingPath(sx, sy, initDir, 4);
        if (trace && commitTrace(trace.points)) {
          sealCurrentBusIntoExternal([trace.points]);
        }
      }
    }

    scheduleNextPulse();
  }

  function fireElectron(thread) {
    if (isReducedMotion() || !thread || thread.active || !Number.isFinite(thread.length) || thread.length <= 0) return;
    thread.active = true;

    const load = Math.max(0.1, Number(CIRCUIT_CONFIG.loadMultiplier) || 1);
    const invScale = 1 / (thread.scale || 1);
    const pulseSpeed = Math.max(20, thread.baseSpeed * load) * invScale;
    const speedFactor = Math.max(0.7, Math.min(1.8, 0.75 + 0.25 * ((thread.baseSpeed * load) / 220)));
    const tailLen = Math.max(10, CIRCUIT_CONFIG.tailSize * speedFactor) * invScale;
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
      if (thread.transform) {
        seg.setAttribute("transform", thread.transform);
        seg.style.strokeWidth = `calc(var(--circuit-thread-width, 4.0) / ${thread.scale.toFixed(3)})`;
      }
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

    const visualLen = thread.length * (thread.scale || 1);
    const cooldownMs = Math.max(400, (3200 - visualLen * 2.5) / load);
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

  async function initBoard() {
    const activeList = Array.isArray(CIRCUIT_SHAPES) ? CIRCUIT_SHAPES : [];
    const externalUrls = activeList.filter((item) => item && item !== "#lines");
    if (externalUrls.length > 0) {
      await Promise.all(externalUrls.map(loadSvgShapes));
    }
    generateCircuit();
  }

  // Public Developer API
  window.CircuitBackground = {
    config(customConfig) {
      if (customConfig && typeof customConfig === "object") {
        CIRCUIT_CONFIG = { ...DEFAULT_CIRCUIT_CONFIG, ...customConfig };
        generateCircuit();
      }
      return CIRCUIT_CONFIG;
    },
    shapes(newShapes) {
      if (Array.isArray(newShapes)) {
        CIRCUIT_SHAPES = [...newShapes];
        initBoard();
      }
      return CIRCUIT_SHAPES;
    },
    setLoad(multiplier) {
      const next = Math.max(0.1, Number(multiplier) || 1);
      CIRCUIT_CONFIG.loadMultiplier = next;
      clearTimeout(pulseTimer);
      scheduleNextPulse();
    },
    getLoad() {
      return CIRCUIT_CONFIG.loadMultiplier;
    }
  };

  initBoard();
})();