// Site chrome: the nav's sliding ink line and the light/dark toggle.
import { prefersReducedMotion } from "./palette.js";

// One hairline under the primary nav. It rests under the current page and glides
// to whichever link is hovered or focused. The leading edge moves first and the
// trailing edge follows, so the line stretches like a pen stroke, then settles.
export function initNav() {
  const nav = document.querySelector(".site-nav nav");
  const ink = nav && nav.querySelector(".nav-ink");
  if (!ink) return;
  const links = [...nav.querySelectorAll("a")];
  let home = nav.querySelector('a[aria-current="page"]') || links[0];
  let at = null;

  function moveTo(link, instant = false) {
    const box = nav.getBoundingClientRect(), r = link.getBoundingClientRect();
    const left = r.left - box.left, right = box.right - r.right;
    if (at && !instant) {
      const goingRight = left > parseFloat(ink.style.left || "0");
      ink.style.setProperty("--lag-l", goingRight ? "90ms" : "0ms");
      ink.style.setProperty("--lag-r", goingRight ? "0ms" : "90ms");
    }
    ink.classList.toggle("is-instant", instant);
    ink.classList.toggle("is-home", link === home);
    ink.style.left = `${left}px`;
    ink.style.right = `${right}px`;
    at = link;
  }

  for (const a of links) {
    a.addEventListener("pointerenter", () => moveTo(a));
    a.addEventListener("focus", () => moveTo(a));
  }
  nav.addEventListener("pointerleave", () => moveTo(home));
  nav.addEventListener("focusout", e => { if (!nav.contains(e.relatedTarget)) moveTo(home); });

  const place = () => moveTo(at || home, true);
  moveTo(home, true);
  // Webfont swap changes word widths; re-measure once fonts are in.
  document.fonts?.ready.then(place);
  addEventListener("resize", place);
  requestAnimationFrame(() => nav.classList.add("ink-ready"));

  // When the page scrolls under a pinned nav, tuck the nav away on the way down and
  // bring it back on the way up (or near the top).
  const header = nav.closest(".site-nav"), root = document.documentElement;
  let lastY = scrollY;
  addEventListener("scroll", () => {
    const y = scrollY, pinned = getComputedStyle(header).position === "fixed";
    if (!pinned || y < 40) root.classList.remove("nav-tucked");
    else if (y > lastY + 4) root.classList.add("nav-tucked");
    else if (y < lastY - 4) root.classList.remove("nav-tucked");
    lastY = y;
  }, { passive: true });
  header.addEventListener("focusin", () => root.classList.remove("nav-tucked"));
  document.addEventListener("astro:after-swap", () => { root.classList.remove("nav-tucked"); lastY = scrollY; });

  // The nav persists across page swaps. Mark the destination the moment a link is
  // clicked: the line is usually already under it (hovered), so it stays put instead
  // of sliding back to the old page while the new one loads (the view transition
  // overlay fires pointerleave on the nav).
  const norm = p => p.replace(/\/+$/, "/");
  function setHome(path) {
    home = links.find(a => norm(new URL(a.href).pathname) === norm(path)) || links[0];
    for (const a of links) a === home ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current");
    if (at !== home) moveTo(home);
    else ink.classList.add("is-home");
  }
  document.addEventListener("astro:before-preparation", e => setHome(e.to.pathname));
  document.addEventListener("astro:after-swap", () => setHome(location.pathname));
}

export function initThemeToggle() {
  const btn = document.querySelector("[data-theme-toggle]");
  if (!btn) return;
  const root = document.documentElement;

  const label = () => btn.setAttribute("aria-label", `Switch to ${root.dataset.theme === "dark" ? "light" : "dark"} theme`);
  const apply = t => {
    root.dataset.theme = t;
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", t === "dark" ? "#111110" : "#ffffff");
    try { localStorage.setItem("theme", t); } catch {}
    label();
  };
  label();

  btn.addEventListener("click", () => {
    const next = root.dataset.theme === "dark" ? "light" : "dark";
    if (!document.startViewTransition || prefersReducedMotion()) { apply(next); return; }
    // New theme spreads out from the button as a growing circle.
    const r = btn.getBoundingClientRect();
    const x = r.left + r.width / 2, y = r.top + r.height / 2;
    const end = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
    root.classList.add("theme-switching");
    const vt = document.startViewTransition(() => apply(next));
    vt.ready.then(() => {
      root.animate(
        { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${end}px at ${x}px ${y}px)`] },
        { duration: 520, easing: "cubic-bezier(.65,0,.35,1)", pseudoElement: "::view-transition-new(root)" },
      );
    });
    vt.finished.finally(() => root.classList.remove("theme-switching"));
  });

  // Follow the OS setting until the visitor picks one.
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", e => {
    let saved = null;
    try { saved = localStorage.getItem("theme"); } catch {}
    if (saved) return;
    const t = e.matches ? "dark" : "light";
    root.dataset.theme = t;
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", t === "dark" ? "#111110" : "#ffffff");
    label();
  });
}
