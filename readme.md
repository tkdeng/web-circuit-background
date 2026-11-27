# Web Circuit Background

A lightweight, animated SVG circuit-board background that generates a new random layout on page load, with automatic dark/light theme support and `prefers-reduced-motion` accessibility.

Demo: [https://tkdeng.github.io/web-circuit-background/](https://tkdeng.github.io/web-circuit-background/)

## Quick Setup

Add `<div class="background"></div>` to your HTML and load `style.css` and `script.js`:

```
<link rel="stylesheet" href="https://cdn.jsdelivr.net/gh/tkdeng/web-circuit-background/style.min.css"/>

<script src="https://cdn.jsdelivr.net/gh/tkdeng/web-circuit-background/script.min.js" defer></script>

<div class="background"></div>
```

## Primary Options

### Accent Color (`--circuit-color`)

By default, animated pulses use a subtle neutral tone. To add color, set `--circuit-color` in your CSS (e.g., on `:root` or `.background`).

```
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

```
// Start loading animation
CircuitBackground.setLoad(5);

// Back to idle
CircuitBackground.setLoad(1);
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
| `loadMultiplier` | `1` | Initial load multiplier | 
