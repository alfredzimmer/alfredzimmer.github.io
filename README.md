# Alfred Portfolio

A minimal Astro portfolio prepared for GitHub Pages. Text is set in EB Garamond
in a left column; figures and captions use JetBrains Mono. Both fonts are
self-hosted in `public/fonts`.

## Animation

- **fig. 1** (`src/components/QueueFigure.astro`, `src/scripts/queue.js`): an
  open Jackson network of M/M/1 queues (Poisson arrivals from two fixed taps on
  the left, exponential service, probabilistic routing, departures into two
  fixed sinks on the right). Its lanes form a planar, left-to-right graph, so
  they never cross. The network is drawn as a halftone dot field
  to the right of the text. Route warmth is the flow from the traffic equations,
  and each new network starts from the product-form stationary distribution.
  Arrivals swell and ebb on a slow cycle. Clicking beside the text splices a
  station with a random load ρ into the nearest lane (hovering previews the
  bend); by Burke's theorem every other flow stays the same, so only that lane
  moves. Clicking a station removes it, straightening its lanes back into one;
  past 12 the oldest removable station makes room. Page switches keep the
  station count, so every station slides to its new spot.
  It keeps its state for the browser session,
  hides below 1080px wide, and shows a still frame when reduced motion is on.
- **Project hover cards** (`src/components/ProjectCard.astro`,
  `src/scripts/project-cards.js`): set `sim` in a project's frontmatter to
  `gto`, `micro`, `bracket` or `parser` to show that simulation in a card that
  follows the cursor. Leave it out for no card.

## Personalize

Edit `src/pages/index.astro` to replace:

- the short biography;
- the current-work sentence;
- `hello@your-domain.com` with your email address.

Global colors, typography, spacing, and responsive behavior are in
`src/styles/global.css`.

## Add a project

Duplicate `src/content/projects/_template.md`, give the copy a short filename
such as `weather-app.md`, and replace its title, description, and URL. Clicking
the project on the site opens that URL directly. Add `sim:` to give it a hover card.

Set `draft: false` when the project is ready to appear on the Projects page.
Use `order` to control its position; lower numbers appear first. Until then,
the Projects page remains empty.

## Local development

```sh
pnpm install
pnpm dev
```

## GitHub Pages

Push the `main` branch to GitHub, then select **GitHub Actions** as the Pages
source in the repository settings. The included workflow handles both project
repositories and repositories named `<username>.github.io`.
