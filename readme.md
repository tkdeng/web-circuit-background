# Web Circuit Background

A lightweight, animated SVG circuit-board background that generates a new random layout on page load, with automatic dark/light theme support and `prefers-reduced-motion` accessibility.

Demo: [https://tkdeng.github.io/web-circuit-background/](https://tkdeng.github.io/web-circuit-background/)

## Quick Setup

Add `<div class="background"></div>` to your HTML and load `style.css` and `script.js`:

```html
<link rel="stylesheet" href="https://cdn.jsdelivr.net/gh/tkdeng/web-circuit-background/style.min.css"/>

<script src="https://cdn.jsdelivr.net/gh/tkdeng/web-circuit-background/script.min.js" defer></script>

<div class="background"></div>
```

## Primary Options

### Accent Color (`--circuit-color`)

By default, animated pulses use a subtle neutral tone. To add color, set `--circuit-color` in your CSS (e.g., on `:root` or `.background`).

```css
:root {
  --circuit-color: cyan;
}
```

### Color Scheme (`--scheme`)

Automatically follows the system theme by default (`dark light`). Set `--scheme` to lock it to dark or light mode:

```css
:root {
  --scheme: dark; /* or light */
}
```

### Loading State (`CircuitBackground.setLoad()`)

Boosts pulse speed and frequency globally to simulate active loading or CPU activity:

* **`1`** — Default idle speed
* **`5`** — Recommended loading speed

```js
// Start loading animation
CircuitBackground.setLoad(5);

// Back to idle
CircuitBackground.setLoad(1);
```

### Shapes (`CircuitBackground.shapes()`)

Controls which built-in lines and external SVG shapes are rendered (`["#lines", "/svg/shapes.svg"]` by default):

* **`"#lines"`** — Includes the built-in line and multi-direction trace system
* **SVG URL** (e.g. `"/svg/shapes.svg"`) — Loads `<path>` outlines from an external SVG file
* **`[]` (empty array)** — Uses only randomized lines (omits preset line shapes and external SVGs)

External SVG files can configure behavior directly on `<path>` or `<g>` elements via attributes (with `<g>` grouping multiple `<path>` elements into a single shape):

* **`rotation="static"`** — Disables random rotation
* **`rotation="flip"`** — Keeps the shape upright and randomly flips it horizontally
* **`fill="true"`** — Fills self-closing paths with the trace color

```xml
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100">
  <path d="..." rotation="flip" />
  <g rotation="static">
    <path d="..." />
    <path d="..." fill="true" />
  </g>
</svg>
```

URL query parameters (`?rotation=static`, `?rotation=flip`, `?fill`) are also supported as fallbacks for any paths or groups that leave those attributes unspecified:

```js
// Use only external shapes (with URL fallbacks for any unspecified SVG attributes)
CircuitBackground.shapes(["/svg/tpf.svg?rotation=flip"]);

// Use randomized lines only
CircuitBackground.shapes([]);
```

### Runtime Config (`CircuitBackground.config()`)

Overrides any `CIRCUIT_CONFIG` options from your own script and regenerates the layout. Any omitted options keep their defaults:

```js
CircuitBackground.config({
  minSpeed: 100,
  maxSpeed: 280,
  frequency: 1.2
});
```

## Fine-Tuning (Optional)

Defaults are pre-tuned to stay subtle behind page content and rarely need changes.

### CSS Variables (`style.css`)

| Variable | Default | Description |
| ----- | ----- | ----- |
| `--circuit-bg` | `light-dark(#f5f7fa, #0a0a0a)` | Background color |
| `--circuit-thread` | `light-dark(#dce1e8, #202428)` | Trace line color |
| `--circuit-electron` | `light-dark(#64748b, #d8dee9)` | Default pulse color |
| `--circuit-electron-opacity` | `0.42` (`0.58` with `--circuit-color`) | Pulse opacity |
| `--circuit-thread-width` | `4.0` | Line thickness |

### JS Config (`CIRCUIT_CONFIG` in `script.js`)

| Option | Default | Description |
| ----- | ----- | ----- |
| `minSpeed` / `maxSpeed` | `120` / `250` | Normal pulse speed range |
| `frequency` | `0.8` | Base pulses per second |
| `fastMinSpeed` / `fastMaxSpeed` | `440` / `560` | Fast-tier pulse speed range |
| `fastThreadChance` / `fastFreqRatio` | `0.18` / `0.35` | Share and firing rate of fast threads |
| `tailSize` / `tailFade` | `55` / `1.8` | Pulse tail length and fade curve |
| `minThreads` / `maxThreads` | `28` / `58` | Generated trace count range |
| `spacingMin` / `spacingMax` | `2` / `5` | Relative spacing between traces |
| `shapePadding` | `1` | Minimum grid-cell padding between shapes/traces |
| `shapePlacementsMin` / `shapePlacementsMax` | `4` / `9` | Multi-direction preset line shape count |
| `svgShapeCountMin` / `svgShapeCountMax` | `4` / `9` | Minimum external SVG shape count |
| `loadMultiplier` | `1` | Initial load multiplier |
