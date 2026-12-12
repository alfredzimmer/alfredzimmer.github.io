// Shared colours and small helpers for the canvas figures.

// Warm, slightly muted palette that sits on white paper.
export const PALETTE = ["#d1495b", "#e09f3e", "#2a9d8f", "#3d5a98", "#6a994e", "#8e5572", "#c8553d", "#457b9d"];
export const RGB = PALETTE.map(h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)]);

// Trail colour ramp: weak pheromone is cool grey, strong is terracotta.
export const COOL = [150, 160, 182];
export const WARM = [200, 85, 61];

export const MONO = '"JetBrains Mono", "JetBrains Mono Fallback", ui-monospace, monospace';
export const TAU = Math.PI * 2;

export const rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${a.toFixed(3)})`;
export const lerp = (a, b, t) => a + (b - a) * t;
export const lerpRGB = (a, b, t) => [lerp(a[0], b[0], t) | 0, lerp(a[1], b[1], t) | 0, lerp(a[2], b[2], t) | 0];

export const prefersReducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

export const isDark = () => document.documentElement.dataset.theme === "dark";
