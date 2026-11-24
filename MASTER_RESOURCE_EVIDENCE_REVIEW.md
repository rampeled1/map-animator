# Master Resource Evidence Review: Map Animator

**Document Version:** 1.0.0  
**Project:** Map Animator (`v1.2.0`, commit `e7aa220`, branch `main`)  
**Type:** Evidence-Based Audit & Comparative Investigation  
**Date:** November 23, 2026  
**Status:** Complete Investigation. No code, assets, or configuration modified.

---

## Executive Summary

This document provides a rigorous, evidence-based review of the five key investigation areas requested by product leadership before approving any resource changes or replacements:
1. **Map Themes (`RES-BRD-003`):** In-depth code and parameter comparison against the reference product.
2. **Help Guide (`RES-TXT-003`):** Side-by-side textual analysis comparing Map Animator's 6-step guide with the reference site's Help page.
3. **Theme Preview SVG (`RES-ICO-011`):** Technical inspection of the `ThemeSwatch` vector implementation and reference origin.
4. **Legacy HomePage (`RES-IMG-002` / `RES-TXT-006`):** Full architectural trace of imports, routes, references, and inventory of third-party assets inside `HomePage.tsx`.
5. **Legal and Third-Party Services:** Classification of obligations into confirmed legal mandates, provider usage terms, and commercial/operational recommendations.

---

## 1. Map Themes Investigation (`RES-BRD-003`)

### Finding Summary
Map Animator's `src/utils/mapStyleBuilder.ts` contains:
- **7 Primary Themes** (`PRIMARY_THEMES`)
- **21 Custom Extra Themes** (`EXTRA_THEMES`)

### Detailed Comparison Table

| Category / Field | Map Animator (`mapStyleBuilder.ts`) | Reference Product (`mapanimator.baldinger.se`) | Identical or Different? | Evidence / Code References |
| :--- | :--- | :--- | :--- | :--- |
| **Theme Names** | 21 themes: Old Atlas, Sea Chart, Blueprint, Ink Wash, Neon Night, Synthwave, Pastel, Desert, Arctic, Ranger, Autumn, Swiss Topo, Road Atlas, Field Map, Military, Red Planet, Deep Ocean, Pop Art, Chalkboard, Newsprint, Golden Hour. | Exactly identical list of 21 names. | **Identical** | [mapStyleBuilder.ts:81-621](file:///Users/rampeled/developer/map-animator/src/utils/mapStyleBuilder.ts#L81-L621) |
| **Theme Order** | Defined in exact sequence 1 through 21 (Old Atlas first, Golden Hour 21st). | Exactly identical sequence in modal picker. | **Identical** | [mapStyleBuilder.ts:80-640](file:///Users/rampeled/developer/map-animator/src/utils/mapStyleBuilder.ts#L80-L640) |
| **Descriptive Notes** | E.g., `Old Atlas`: *"Engraved coasts and red roads, like a 19th-century atlas"*; `Military`: *"A 1930s army map: aged paper, olive woods, grey-blue water, inked roads and red-brown relief"*. | Exact same descriptive string for every single one of the 21 themes. | **Identical** | [mapStyleBuilder.ts:82, 457](file:///Users/rampeled/developer/map-animator/src/utils/mapStyleBuilder.ts#L82) |
| **Swatch Colors** | 3-color swatch triples (e.g. `Old Atlas`: `['#f3e9cf', '#bcd3d6', '#b5492f']`). | Exact same 3-color swatch hex codes. | **Identical** | [mapStyleBuilder.ts:83](file:///Users/rampeled/developer/map-animator/src/utils/mapStyleBuilder.ts#L83) |
| **Styling & Paint Rules** | Explicit hex values, line widths, and dash arrays: `land: '#f3e9cf'`, `coast: { color: '#4f7f88', width: 1 }`, `borderDash: [4, 2, 1, 2]`, `font: 'Italic'`, `caps: true`, `makeShade('#5a4630', '#fff8e6', 0.4)`. | Exact same paint rule structure and numerical values. | **Identical** | [mapStyleBuilder.ts:85-104](file:///Users/rampeled/developer/map-animator/src/utils/mapStyleBuilder.ts#L85-L104) |
| **Porting Attribution** | Code comment explicitly states: `/** Exact port of qr() from mapanimator.baldinger.se: ... */`. | Original minified function was named `qr()`. | **Confirmed Port** | [mapStyleBuilder.ts:1460](file:///Users/rampeled/developer/map-animator/src/utils/mapStyleBuilder.ts#L1460) |
| **3D Terrain Mesh** | 3D terrain wireframe/elevation mesh is explicitly disabled (`_deprecatedTerrain`). | Reference renders dynamic 3D terrain elevation mesh. | **Different** | [mapStyleBuilder.ts:1470](file:///Users/rampeled/developer/map-animator/src/utils/mapStyleBuilder.ts#L1470) |
| **Underlying Vector Source** | Base styles are fetched from OpenFreeMap (`tiles.openfreemap.org/styles/liberty` and `positron`). | Base styles fetched from OpenFreeMap / OpenMapTiles. | **Identical Base** (Public open data) | [mapStyleBuilder.ts:766](file:///Users/rampeled/developer/map-animator/src/utils/mapStyleBuilder.ts#L766) |

### Legal & Design Analysis
- **Common Design Concepts vs. Potentially Copied Implementation:**
  - *Generic Concepts:* "Blueprint", "Pastel", "Satellite", "Dark", and "Old Atlas" are standard, widely used design concepts in cartography (found across Mapbox Studio, Carto, Stamen, and ArcGIS). The *idea* of a blueprint or pastel map cannot be copyrighted.
  - *Identical Implementation:* Having all 21 theme names, exact order, identical descriptive sentences, exact color hex triplets, specific dash patterns (`[4, 2, 1, 2]`), and the function comment citing `qr()` from `mapanimator.baldinger.se` confirms the file was created by reverse-engineering / porting the reference product's specific style array.
- **Confidence:** **High** (Confirmed by direct string, array, and comment matches in source code).
- **Recommended Action:** **Rewrite Required** (Do not eliminate themes; rewrite the theme definitions into original thematic groups, rename selected styles, update descriptive notes, and adjust color palettes to establish clean intellectual property independence).

---

## 2. In-Editor Help Guide Investigation (`RES-TXT-003`)

### Finding Summary
A side-by-side textual comparison was conducted between Map Animator's in-editor Help modal ([EditorPage.tsx:3952-4005](file:///Users/rampeled/developer/map-animator/src/components/EditorPage.tsx#L3952-L4005)) and the reference website's live documentation at `https://mapanimator.baldinger.se/help`.

### Side-by-Side Excerpt Comparison

| Step | Reference Site (`mapanimator.baldinger.se/help`) | Map Animator Codebase (`src/components/EditorPage.tsx:3952-4005`) | Assessment |
| :--- | :--- | :--- | :--- |
| **Intro** | *"A video is made in six steps, shown along the top of the editor. You can move between them at any time."* | *"A video is made in six steps, shown along the top of the editor. You can move between them at any time."* (Line 3955) | **100% Identical** |
| **Step 1: Route** | *"The editor opens ready to draw: click on the map to place points, or drop in a GPX, KML, KMZ or IGC file. Drag points to move them, double-click a point to make it a sharp corner, and click on the line to add a point in between. Use the ⋯ menu on the route to Rename, Duplicate as new route, Make it smooth, Reverse route, or Clear route. Click any point to choose Pause here (½ to 20 seconds). Paused points show a small ⏸ mark while editing."* | *"The editor opens ready to draw: click on the map to place points, or drop in a GPX, KML, KMZ or IGC file. Drag points to move them, double-click a point to make it a sharp corner, and click on the line to add a point in between. Use the ⋯ menu on the route to Rename, Duplicate as new route, Make it smooth, Reverse route, or Clear route. **Use the Legs box to switch transport modes mid-route (e.g. from motorcycle to ferry or plane).** Click any point to choose Pause here (½ to 20 seconds). Paused points show a small ⏸ mark while editing."* (Lines 3960-3968) | **Substantially Identical** (Exact text copied with one added sentence about the Legs box) |
| **Step 2: Map** | *"Pick a map theme: the four primary ones in view or More for twenty others (Old Atlas, Swiss Topo, Blueprint, 1930s army map, Neon Night, etc.). Toggle place names in 40 languages and region borders."* | *"Pick a map theme: the primary ones in view or More for twenty others (Old Atlas, Swiss Topo, Blueprint, Military 1930s army map, Neon Night, etc.). Toggle place names in 40 languages and region borders."* (Lines 3973-3975) | **Near-Verbatim** ("four" adjusted to "the", "1930s army map" adjusted to "Military 1930s army map") |
| **Step 3: Signs** | *"Add Map pins, Campsite tents, Start arches, Finish checkered flags, Hotels, or Photos. Photos with GPS metadata are placed automatically where they were taken."* | *"Add Map pins, Campsite tents, Start arches, Finish checkered flags, Hotels, or Photos. Photos with GPS metadata are placed automatically where they were taken. **Concurrent photos display side-by-side on leader strings without overlapping.**"* (Lines 3980-3982) | **Substantially Identical** (Exact text copied with one added sentence about multi-photo collision layout) |
| **Step 4: Overlays** | *"Add a title with subtitle, live distance, altitude, speed, dynamic elevation profile chart, and compass rose."* | *"Add a title with subtitle, live distance, altitude **(including below sea level, like Dead Sea -430m)**, speed, **cumulative Climb & Descent counters (meters climbed and descended)**, dynamic elevation profile chart, and compass rose."* (Lines 3987-3989) | **Substantially Identical** (Exact sentence structure with added parentheticals for Dead Sea and Climb/Descent) |
| **Step 5: Camera** | *"Choose between Follow (tracks moving symbol), Still (fixed panoramic view), Tripod (stands in one spot and turns to watch symbol go by), or Orbit (smoothly circles 360°)."* | *"Choose between Follow (tracks moving symbol), Still (fixed panoramic view), Tripod (stands in one spot and turns to watch symbol go by), or Orbit (smoothly circles 360°). **Tilt up to 80° for sweeping flyovers.**"* (Lines 3994-3996) | **Substantially Identical** (Exact definitions copied with one added sentence regarding 80° tilt) |
| **Step 6: Preview & export** | *"Select resolution (480p to 4K) and frame rate (24, 25, 30, 50, 60 fps). You can leave map credit out of the video as long as you copy the attribution credit snippet to where you publish."* | *"Select resolution (480p to 4K) and frame rate (24, 25, 30, 50, 60 fps). You can leave map credit out of the video as long as you copy the attribution credit snippet to where you publish. **Multi-scene projects can toggle All scenes in one video.**"* (Lines 4001-4003) | **Substantially Identical** (Exact text copied with one added sentence regarding multi-scene export) |

### Legal Analysis
- **Verbatim Expression vs. Functionality:** While the *functional capability* to pause a route, choose camera modes, or add GPS photos is non-proprietary software functionality, the *specific expressive phrasing* ("A video is made in six steps...", "Drag points to move them, double-click a point to make it a sharp corner...", "Paused points show a small ⏸ mark while editing") is protected by literary copyright under Swedish, EU, and US law.
- **Confidence:** **High** (Confirmed side-by-side match).
- **Recommended Action:** **Rewrite Required** (Complete re-authoring of the help guide in original prose).

---

## 3. Theme Preview SVG Investigation (`RES-ICO-011`)

### Finding Summary
`EditorPage.tsx:122-152` implements the `ThemeSwatch` component used to render miniature preview tiles for each map style in the theme picker.

### Code Inspection ([EditorPage.tsx:122-152](file:///Users/rampeled/developer/map-animator/src/components/EditorPage.tsx#L122-L152))
```tsx
/** Exact `k6` SVG theme swatch from mapanimator.baldinger.se */
const ThemeSwatch: React.FC<{ info: MapTheme }> = ({ info }) => {
  const [land, water, road] = info.swatch;
  const isSat = info.id === 'satellite';
  return (
    <svg className="theme-swatch" viewBox="0 0 80 48" aria-hidden="true">
      <rect width="80" height="48" fill={land} />
      {isSat && (
        <>
          <ellipse cx="22" cy="14" rx="18" ry="9" fill={road} opacity="0.55" />
          <ellipse cx="52" cy="36" rx="16" ry="8" fill={road} opacity="0.4" />
        </>
      )}
      <path
        d="M52 0 C58 10 70 12 80 10 V0Z M0 34 C10 30 18 40 26 48 H0Z"
        fill={water}
      />
      {!isSat && (
        <path
          d="M-2 22 C20 16 34 30 54 22 S76 18 82 26"
          fill="none"
          stroke={road}
          strokeWidth="3"
        />
      )}
      <path
        d="M8 40 C24 32 40 12 70 18"
        fill="none"
        stroke="#ff4d2e"
        strokeWidth="2.5"
        strokeLinecap="round"
      />
    </svg>
  );
};
```

### Analysis: Copied Asset vs. Similar Implementation
1. **Source Evidence:** The function header explicitly states: `/** Exact 'k6' SVG theme swatch from mapanimator.baldinger.se */`. In the reference site's minified bundle, `k6` was an internal helper function.
2. **Geometric Path Data:**
   - Water shape: `d="M52 0 C58 10 70 12 80 10 V0Z M0 34 C10 30 18 40 26 48 H0Z"` (exact bezier curves)
   - Road shape: `d="M-2 22 C20 16 34 30 54 22 S76 18 82 26"`
   - Red track shape: `d="M8 40 C24 32 40 12 70 18"` with stroke `#ff4d2e`
3. **Legal Assessment:** The graphic is a tiny 80x48 pixel thumbnail consisting of 3 geometric bezier curves. Legally, such a minimal graphic falls under the *de minimis* doctrine (unlikely to sustain a standalone copyright infringement claim). However, retaining a comment that says *"Exact 'k6' SVG ... from mapanimator.baldinger.se"* is gratuitous and indicates decompiled origin.
4. **Confidence:** **High** (Confirmed origin and copied bezier curves).
5. **Recommended Action:** **Rewrite Required** (Remove the reference comment and generate original vector curves or dynamic canvas swatches).

---

## 4. Legacy HomePage Investigation (`RES-IMG-002` / `RES-TXT-006`)

### Usage and Routing Trace
A comprehensive search was performed across all source files in the project:
- `src/App.tsx`: Does **not** import or reference `HomePage`. `App.tsx` conditionally renders `<MarketingPage />` or `<EditorPage />`.
- `src/main.tsx`: Renders `<App />`. Does **not** reference `HomePage`.
- `index.html`: Mounts `#root`. Does **not** reference `HomePage`.
- `src/marketing/*`: Does **not** import `HomePage`.
- `src/index.css:65`: Contains one stale comment: `/* Prevent horizontal overflow on HomePage at 320px */`.

**Conclusion:** `src/components/HomePage.tsx` is **100% dormant and completely unused at runtime**. It is an unreferenced remnant from early development before `MarketingPage.tsx` was built.

### Inventory of Third-Party Assets & Text in `HomePage.tsx`

| Item Type | Line Location in `HomePage.tsx` | Content / Asset Found | Third-Party Owner |
| :--- | :--- | :--- | :--- |
| **Vector Logo** | Lines 70-78 | `<span className="baldinger" role="img" aria-label="Baldinger"><svg viewBox="2 2.4 133.4 42.3">...` | Robert Baldinger / Baldinger Works AB (Proprietary brand mark) |
| **YouTube Tutorial Link** | Line 90 | `href="https://youtu.be/7UxEJsWk7cc"` | Robert Baldinger YouTube video |
| **PayPal Donation Link #1** | Line 97 | `href="https://www.paypal.com/donate/?hosted_button_id=4Z34EYQP2T548"` | Robert Baldinger personal PayPal account |
| **Video Hotlink** | Line 171 | `src="https://mapanimator.baldinger.se/assets/demo-ComxO6Fi.mp4"` | Baldinger Works AB server asset |
| **Poster Hotlink** | Line 172 | `poster="https://mapanimator.baldinger.se/assets/demo-poster-D6u-3mkb.jpg"` | Baldinger Works AB server asset |
| **Author Bio Passage** | Lines 277-279 | *"Made by Robert Baldinger, who makes long-form adventure motorcycle films from rugged corners of the world. Watch them on YouTube, and get the newsletter for what's next."* | Robert Baldinger personal biographical text |
| **YouTube Channel Link** | Line 282 | `href="https://www.youtube.com/@rbaldinger?sub_confirmation=1"` | Robert Baldinger YouTube channel |
| **Newsletter Link** | Line 290 | `href="https://baldinger.se/#newsletter"` | Baldinger corporate domain |
| **PayPal Donation Link #2** | Line 305 | `href="https://www.paypal.com/donate/?hosted_button_id=4Z34EYQP2T548"` | Robert Baldinger personal PayPal account |
| **Corporate Copyright** | Line 336 | `© 2026 Baldinger Works AB. All rights reserved.` | Baldinger Works AB corporate copyright notice |
| **FAQ Modal Copy** | Lines 360-440 | 12 full questions and answers copied verbatim from `mapanimator.baldinger.se/faq` | Baldinger Works AB |
| **Changelog Modal Copy** | Lines 530-620 | Detailed changelog entries from 2024 to 2026 copied verbatim from reference site | Baldinger Works AB |

### Assessment
- **Confidence:** **High** (Confirmed dormant; confirmed third-party assets and copyright).
- **Recommended Action:** **Remove Only After Usage Verification** (Keep file untouched during investigation as instructed; approve deletion prior to production release build).

---

## 5. Legal and Third-Party Services Investigation

The project's external services, data sources, and library integrations are categorized below into:
1. **Confirmed Legal Obligations** (Mandatory statutory/license requirements)
2. **Provider Terms Needing Verification** (Operational usage policies and rate limits)
3. **Commercial Recommendations** (Best practices for stability and commercial scale)

```mermaid
flowchart TD
    subgraph Obligations
        O1["Confirmed Legal Mandates\n(OSM, EOX, AWS, OFL Fonts, MIT/BSD)"]
        O2["Provider Terms Verification\n(OSRM Demo, FOSSGIS, Nominatim, Photon)"]
        O3["Commercial Recommendations\n(Offline Font Bundling, Dedicated Routing, Local Assets)"]
    end
```

### 5.1 Confirmed Legal Obligations

| Provider / Asset | Official Source & License | Exact Obligation | Commercial Distribution Restrictions | Confidence |
| :--- | :--- | :--- | :--- | :--- |
| **OpenStreetMap (OSM) Data** | [OSM Copyright & License](https://www.openstreetmap.org/copyright)<br>Open Database License (ODbL) 1.0 | Must prominently attribute: `© OpenStreetMap contributors`. If map data is modified or exported, credit must remain visible on the canvas or in video credits. | Commercial use is explicitly permitted. Attribution is mandatory. | **High** |
| **EOxCloudless Satellite Imagery** | [EOxCloudless Terms](https://cloudless.eox.at/)<br>Creative Commons Attribution 4.0 (CC BY 4.0) | Must attribute: `EOxCloudless https://cloudless.eox.at by EOX IT Services GmbH (Contains modified Copernicus Sentinel data)`. | Commercial use is explicitly permitted provided attribution link is given. | **High** |
| **AWS Terrain Tiles (Mapzen Terrarium)** | [AWS Open Data Registry](https://registry.opendata.aws/terrain-tiles/)<br>Creative Commons Attribution 4.0 (CC BY 4.0) | Must attribute: `Terrain: AWS Terrain Tiles` / Mapzen. | Commercial use is explicitly permitted. Attribution is mandatory. | **High** |
| **SIL Open Font License Fonts** (`Plus Jakarta Sans`, `Inter`, `Bebas Neue`, `Playfair Display`, `Caveat`, `JetBrains Mono`) | [SIL Open Font License 1.1](https://scripts.sil.org/OFL) | Font software may be bundled and distributed freely with software. The copyright notices and SIL OFL text must be included in product documentation or `licenses.txt`. | Fonts cannot be sold as a standalone font package. Commercial bundling is 100% permitted. | **High** |
| **Open Source Libraries** (`maplibre-gl`, `lucide-react`, `three`, `mediabunny`) | BSD-3-Clause, ISC, MIT | Must include original copyright notices and license text in an accompanying `licenses.txt` file or About dialog. | Commercial distribution is 100% permitted with notice. | **High** |

### 5.2 Provider Terms That Need Verification

| Provider / Service | Official Usage Policy Source | Known Restriction / Policy | Status in Map Animator | Confidence |
| :--- | :--- | :--- | :--- | :--- |
| **Project-OSRM Demo Server** | `https://router.project-osrm.org/`<br>[OSRM Usage Policy](https://github.com/Project-OSRM/osrm-backend/wiki/API-Usage-Policy) | Endpoint `router.project-osrm.org` is a shared community demo server with no SLA. High concurrency or automated bulk client queries may trigger HTTP 429 rate limits or IP bans. | Used as primary router in `src/utils/roadRouter.ts:147`. Works for prototyping, but needs volume monitoring. | **High** |
| **FOSSGIS OSM Routing Server** | `https://routing.openstreetmap.de/`<br>[FOSSGIS Routing Terms](https://routing.openstreetmap.de/) | Provided by FOSSGIS e.V. for non-commercial community projects and OpenStreetMap contributors. Strict fair-use policy. | Used as secondary router fallback in `src/utils/roadRouter.ts:148`. Commercial volume needs verification. | **Medium** |
| **Komoot Photon Geocoding API** | `https://photon.komoot.io/`<br>Komoot Open Source | Free community search endpoint with no formal SLA. Fair use expected. | Used for place search in `MapViewer.tsx:307` and `roadRouter.ts:307`. Stable for normal user interactive queries. | **Medium** |
| **OSM Nominatim Search API** | [Nominatim Usage Policy](https://operations.osmfoundation.org/policies/nominatim/) | Strictly limits traffic to 1 request/second max. Requires an identifiable `User-Agent` or `email` parameter. Bulk automated querying from distributed client apps is forbidden. | Used as geocoding fallback in `roadRouter.ts:251`. Map Animator must ensure a custom User-Agent is passed. | **High** |

### 5.3 Commercial Recommendations (Not Legal Requirements)

| Item | Recommendation | Rationale |
| :--- | :--- | :--- |
| **Dedicated Routing Instance** | Deploy a containerized OSRM routing server (or partner with a commercial routing provider like Stadia Maps or GraphHopper). | Eliminates dependency on community demo servers (`router.project-osrm.org`) which have no uptime guarantee. |
| **Offline Font Bundling** | Bundle the 6 Google Fonts WOFF2 files directly into the desktop and iOS application packages instead of loading via CDN `@import`. | Guarantees reliable offline video rendering in desktop and mobile environments when no internet connection is present. |
| **Local Demo Video Hosting** | Store `demo.mp4` and `demo-poster.png` in `public/assets/` on your own CDN. | Eliminates reliance on external domain bandwidth and potential 404 breaks if the reference site changes file names. |

---

## 6. Corrected Classification of All Resources

Based on the verified evidence, every audited resource is classified into one of the five required decision categories:

### 1. Confirmed Replacement Required
*Resources with verified external hotlinks, third-party payment routing, or unbranded placeholders that cannot ship commercially.*

| Resource ID | Resource Name | File Location | Reason |
| :--- | :--- | :--- | :--- |
| **RES-VID-001** | Hero Demo Video | `public/config/website.json:22`<br>`src/config/config.defaults.ts:103` | Actively hotlinks video hosted on `mapanimator.baldinger.se`. |
| **RES-IMG-001** | Hero Demo Poster | `public/config/website.json:23`<br>`src/config/config.defaults.ts:104` | Actively hotlinks poster hosted on `mapanimator.baldinger.se`. |
| **RES-LNK-001** | Editor Donate Link | `src/components/EditorPage.tsx:3317` | Actively routes donations to Robert Baldinger's personal PayPal account (`4Z34EYQP2T548`). |
| **RES-IMG-007** | Browser Favicon | `index.html:5` | Unbranded default Vite development starter icon (`/vite.svg`). |
| **MIS-001–007** | Native App Icons | `package.json`, `ios/App/App/Assets.xcassets/` | Windows, macOS, and iOS native packages currently use generic default template icons. |
| **MIS-009–011** | Legal Policies & Licenses | Missing (`/terms`, `/privacy`, `licenses.txt`) | Required for App Store approval and open-source license compliance. |

### 2. Rewrite Required
*Resources that are active in the product but contain copied expressions, decompiled code comments, or identical nomenclature that should be rewritten.*

| Resource ID | Resource Name | File Location | Reason |
| :--- | :--- | :--- | :--- |
| **RES-TXT-003** | In-Editor Help Guide | `src/components/EditorPage.tsx:3952-4005` | Near-verbatim literary reproduction of reference site's `/help` documentation. |
| **RES-ICO-011** | Theme Swatch Vector | `src/components/EditorPage.tsx:122` | Direct reproduction of reference `k6` SVG helper with explicit source comment. |
| **RES-BRD-003** | 21 Custom Map Themes | `src/utils/mapStyleBuilder.ts:80-640` | Exact 21-theme list, sequence, descriptive sentences, and hex rules ported from reference. Needs re-grouping and re-naming. |
| **RES-SEO-001** | Page Title | `index.html:7` | Identical `<title>` string to reference site. |
| **RES-BRD-010** | Theme CSS Classnames | `src/styles/theme.css:1` | Contains proprietary selectors (`.baldinger`, `.tutorial-bubble`). |

### 3. Remove Only After Usage Verification
*Dormant or unreferenced files containing third-party intellectual property.*

| Resource ID | Resource Name | File Location | Reason |
| :--- | :--- | :--- | :--- |
| **RES-IMG-002** | Baldinger Typographic Logo | `src/components/HomePage.tsx:71` | Third-party trademark vector logo. Dormant, but in repository. |
| **RES-TXT-006** | Baldinger Bio & FAQ | `src/components/HomePage.tsx:180-310` | Verbatim text and author biography. Dormant, but in repository. |
| **RES-LEG-008** | Baldinger Corporate Copyright | `src/components/HomePage.tsx:336` | Statement claiming copyright for Baldinger Works AB. |
| **RES-LNK-002–004** | Baldinger YouTube & Newsletter Links | `src/components/HomePage.tsx:90, 282, 290` | Third-party promotional links. |

### 4. Retain
*Original code, standard UI components, and compliant open-source implementations that are completely safe to retain.*

| Resource ID | Resource Name | File Location | Reason |
| :--- | :--- | :--- | :--- |
| **RES-TXT-001–002** | Marketing Copy & How It Works | `src/marketing/` | Original internal copywriting created specifically for Map Animator. |
| **RES-ICO-001–002** | Lucide Icons & Transport Glyphs | `src/components/`, `src/constants/transports.ts` | Standard open-source icons (ISC license). Fully permissible. |
| **RES-ICO-003–010** | Map Markers, Pins & Elevation Chart | `src/components/MapViewer.tsx`, `ElevationProfileChart.tsx` | Functional procedural SVG visualizers. Fully permissible. |
| **RES-BRD-004–009** | Open Source Typography | `public/config/fonts.json` | SIL Open Font License 1.1 fonts. Permissible for commercial use with attribution in `licenses.txt`. |
| **RES-LEG-004–006** | Mandatory Map Attributions | `src/constants/mapCredit.ts`, `mapStyleBuilder.ts` | Legally mandatory attribution for OpenStreetMap, EOxCloudless, and AWS Terrain Tiles. |
| **RES-EXT-001–003** | OpenFreeMap, EOX, AWS Open Data | `src/utils/mapStyleBuilder.ts` | Permissible, open-access public data services. |

### 5. Further Investigation Required
*Items requiring legal or infrastructure business decisions before changing.*

| Resource ID | Resource Name | Subject of Investigation | Recommendation |
| :--- | :--- | :--- | :--- |
| **RES-BRD-001** | "Map Animator" Brand Name | Trademark availability in commercial markets (US, EU, UK). | Legal counsel to evaluate whether "Map Animator" is protectable as a descriptive mark or if a distinctive modifier (e.g., *Map Animator Studio*) should be adopted. |
| **RES-EXT-004–005** | Public Routing API Capacity | Rate limits and concurrency thresholds of `router.project-osrm.org`. | Benchmark expected user concurrency and evaluate provisioning a dedicated OSRM container or commercial API fallback. |
| **RES-EXT-007** | Nominatim Search Header | User-Agent policy conformance under high volume. | Ensure all geocoding search queries pass a distinct `User-Agent: MapAnimatorApp/1.2.0` string. |

---
*Report compiled strictly as an evidence-based investigation. No project files, configurations, or Git tags were modified.*
