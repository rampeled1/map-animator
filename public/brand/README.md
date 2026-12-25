# Map Animator by Vuqelio — Brand Asset Structure

## Provenance
- **Original source artwork (preserved untouched):**
  - `pre-publishing-resources/images/logo-full.svg` (legacy `BY JUSTDOIT` text)
  - `pre-publishing-resources/images/logo-icon.svg`
  - `pre-publishing-resources/images/favicon.svg`
  - `public/assets/logo-full.svg`, `public/assets/logo-icon.svg`, `public/favicon.svg`
- **Active Vuqelio brand assets (`public/brand/logos/`):**
  - `map-animator-full-vuqelio.svg` — Derived from `logo-full.svg` with only text/metadata updated (`BY JUSTDOIT` → `BY VUQELIO`). All paths, gradients, and filters are unchanged.
  - `map-animator-icon.svg` — Exact copy of `logo-icon.svg` (gold mountain, route ribbon, orange play symbol inside dark teal medallion).

## Provisional Color Palette (Extracted from Approved SVGs)
- **Dark Teal (surfaces):** `#01090d`, `#010d12`, `#03242b`, `#071a20`, `#073b43`, `#0b4650`, `#0a3440`
- **Metallic Gold:** `#fff0a6`, `#ffdf83`, `#ffd36a`, `#ffc94f`, `#f6c45b`, `#f6b43e`, `#ffbf3d`, `#f3b33e`, `#e88b1d`, `#d97812`, `#a75b13`, `#8d4309`
- **Warm Cream:** `#fff9df`, `#fff8dc`, `#fff6d9`, `#f5dba7`, `#f4e5c1`, `#e5d9bd`, `#d9d4c3`, `#c8c4b7`
- **Orange Accents:** `#ffd15b`, `#ff970d`, `#c65305`

Tokens are centralized in `src/styles/tokens.css` under `--brand-*` custom properties and mirrored in `tailwind.config.js`.

## Known Gaps
- No location-pin motif exists in the current SVGs (only mountain peaks, curved filmstrip/ribbon, and orange play symbol).
- No standalone Vuqelio parent-company wordmark or horizontal lockup SVG exists.
- `map-animator-full-vuqelio.svg` uses `Arial, Helvetica, sans-serif` (live SVG `<text>`) rather than outlined vector paths or bundled brand fonts.
- Android (`android/`) target directory is not present in this repository.
