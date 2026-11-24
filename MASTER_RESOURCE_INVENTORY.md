# Master Resource Inventory: Map Animator

**Document Version:** 1.0.0  
**Project:** Map Animator  
**Base Release:** `v1.2.0` (Git commit: `e7aa220`, branch: `main`)  
**Status:** Audit & Resource Inventory Only (No application changes made)  
**Date of Audit:** November 23, 2026  

---

## Executive Overview

This master resource inventory details every visual, textual, branding, legal, architectural, and third-party resource currently present or referenced in the Map Animator repository across all target platforms:
- **Web Application** (Marketing landing page & web editor)
- **macOS Desktop Application** (Electron .dmg / .app)
- **Windows Desktop Application** (Electron NSIS installer / portable .exe)
- **iOS Application** (Capacitor / Xcode iPhone & iPad native bundle)
- **Exported Artifacts** (Rendered 1080p/4K MP4 travel videos)

Each resource has been audited for origin, intellectual property independence, hosting stability, external dependencies, and commercial release readiness.

---

## Proposed Replacement & Remediation Priority Order

Before public commercial distribution, resources requiring modification should be addressed in the following sequence:

```mermaid
graph TD
    P0["P0: Critical IP & External Hotlinks\n(Demo video/poster hotlinks, PayPal donate link, Dormant Baldinger code)"]
    P1["P1: Legal & Mandatory Compliance\n(Terms of Service, Privacy Policy, licenses.txt, OpenStreetMap credits)"]
    P2["P2: Text & Instructional Independence\n(Help modal workflow guide, FAQ, About/Support modal)"]
    P3["P3: Branding & Visual Identity\n(App icon, favicon, social card, theme naming & palettes)"]
    P4["P4: Service Resiliency & Packaging\n(Offline font bundling, production routing keys, local asset fallbacks)"]

    P0 --> P1 --> P2 --> P3 --> P4
```

---

## 1. Images and Videos

| Unique ID | Resource Name & Category | Current Content / Description | Exact File Path & Location | Where It Appears | Original Source | Belongs to Other Product / Hosted Externally? | Recommended Action | Priority | Needed Replacement Asset / Content |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **RES-VID-001** | Hero Demo Video (Video) | Remote MP4 video displaying an animated route and terrain flight (`demo-ComxO6Fi.mp4`). | `public/config/website.json:22`<br>`src/config/config.defaults.ts:103`<br>`src/components/HomePage.tsx:171` | Website landing page (Hero showcase & Video section) | Baldinger Works AB (`mapanimator.baldinger.se/assets/...`) | **YES** (Hosted on competitor domain) | **Replace** | **P0** | Self-hosted 1080p MP4/WebM video of a genuine Map Animator route export stored in `public/assets/`. |
| **RES-IMG-001** | Hero Demo Poster (Image) | JPEG cover image for demo video showing mountain terrain and route overlay (`demo-poster-D6u-3mkb.jpg`). | `public/config/website.json:23`<br>`src/config/config.defaults.ts:104`<br>`src/components/HomePage.tsx:172` | Website landing page (Hero background & Video poster) | Baldinger Works AB (`mapanimator.baldinger.se/assets/...`) | **YES** (Hosted on competitor domain) | **Replace** | **P0** | High-resolution 1920x1080 WebP/PNG frame captured directly from the new demo video. |
| **RES-IMG-002** | Baldinger Typographic Logo (Vector Logo) | Inline SVG vector mark representing "Baldinger" brand identity. | `src/components/HomePage.tsx:71-78` | Dormant legacy homepage header | Baldinger Works AB | **YES** (Proprietary third-party trademark/logo) | **Remove** | **P0** | Remove dormant component or replace with Map Animator vector compass/globe brand mark. |
| **RES-IMG-003** | iOS Application Icon (App Icon) | 1024x1024 PNG app icon (`AppIcon-512@2x.png`). | `ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png` | iPhone / iPad Home Screen, App Switcher, Settings | Default Capacitor template asset | **YES** (Generic Capacitor default placeholder) | **Replace** | **P1** | Custom official 1024x1024 Map Animator brand app icon (3D compass / map motif). |
| **RES-IMG-004** | iOS Launch Splash Screen (Splash Images) | 2732x2732 PNG launch splash screens (1x, 2x, 3x). | `ios/App/App/Assets.xcassets/Splash.imageset/splash-2732x2732*.png` | iOS App startup loading screen | Default Capacitor template asset | **YES** (Generic Capacitor default placeholder) | **Replace** | **P2** | Branded dark-mode Map Animator launch screen with logo and neutral background. |
| **RES-IMG-005** | Windows Desktop App Icon (App Icon) | No icon configured in Electron builder config. | `package.json:36-48` / `electron/main.cjs` | Windows taskbar, .exe installer, desktop shortcut | Default Electron executable icon | **YES** (Generic Electron placeholder) | **Replace** | **P1** | Dedicated Windows multi-resolution icon (`build/icon.ico`, containing 16x16 to 256x256). |
| **RES-IMG-006** | macOS Desktop App Icon (App Icon) | No icon configured in Electron builder config. | `package.json:29-35` / `electron/main.cjs` | macOS Dock, Finder, .dmg volume icon | Default Electron executable icon | **YES** (Generic Electron placeholder) | **Replace** | **P1** | Apple standard `.icns` icon file (`build/icon.icns`, 1024x1024 retina ready). |
| **RES-IMG-007** | Web Browser Favicon (Favicon) | Default Vite starter SVG icon (`/vite.svg`). | `index.html:5` | Web browser tab & bookmarks | Vite build tool starter template | **YES** (Vite generic developer icon) | **Replace** | **P1** | Custom SVG/PNG favicon set (`favicon.ico`, `icon.svg`, `apple-touch-icon.png`). |

---

## 2. Icons and Graphics

| Unique ID | Resource Name & Category | Current Content / Description | Exact File Path & Location | Where It Appears | Original Source | Belongs to Other Product / Hosted Externally? | Recommended Action | Priority | Needed Replacement Asset / Content |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **RES-ICO-001** | Editor Action Icons (Icon Set) | Lucide React icon package (`Play`, `Pause`, `HelpCircle`, `Download`, `PanelLeftClose`, etc.). | `src/components/EditorPage.tsx:52`<br>`src/components/*.tsx` | Editor top header, sidebars, buttons, toolbars | `lucide-react` (ISC License) | Open Source Library | **Retain** | **P3** | Verified open source (ISC). Permissible for commercial use. Attribute in `licenses.txt`. |
| **RES-ICO-002** | Transport Vehicle Icons (Icon Set) | Vehicle and activity symbols (`Car`, `Bus`, `Compass`, `Footprints`, `Waves`, `Truck`, `Ship`, `Plane`). | `src/constants/transports.ts:25-90`<br>`src/components/MapViewer.tsx` | Route editor, transport selector, timeline leg badges | `lucide-react` (ISC License) | Open Source Library | **Retain** | **P3** | Standard open source vector glyphs. Retain and verify coverage for all modes. |
| **RES-ICO-003** | Map Pin Sign Graphic (Map Marker) | Custom SVG pin with drop animation and anchor dot. | `src/components/MapViewer.tsx:180-210`<br>`src/styles/theme.css:1` | 3D Map canvas during playback & editing | Custom / Derived implementation | No (Local inline SVG) | **Retain** | **P3** | Functional SVG marker. Safe to retain. |
| **RES-ICO-004** | Campsite Tent Sign Graphic (Map Marker) | Triangular campsite tent vector graphic. | `src/components/MapViewer.tsx:215-235` | 3D Map canvas at designated pause points | Custom / Derived implementation | No (Local inline SVG) | **Retain** | **P3** | Functional sign graphic. Safe to retain. |
| **RES-ICO-005** | Start Arch Sign Graphic (Map Marker) | Finish/Start inflatable arch vector graphic. | `src/components/MapViewer.tsx:240-265` | 3D Map canvas at route origin | Custom / Derived implementation | No (Local inline SVG) | **Retain** | **P3** | Functional sign graphic. Safe to retain. |
| **RES-ICO-006** | Finish Checkered Flag Graphic (Map Marker) | Checkered flag sign marker. | `src/components/MapViewer.tsx:270-295` | 3D Map canvas at route terminus | Custom / Derived implementation | No (Local inline SVG) | **Retain** | **P3** | Functional sign graphic. Safe to retain. |
| **RES-ICO-007** | Hotel / Lodging Sign Graphic (Map Marker) | Bed / building vector lodging marker. | `src/components/MapViewer.tsx:300-325` | 3D Map canvas at overnight stops | Custom / Derived implementation | No (Local inline SVG) | **Retain** | **P3** | Functional sign graphic. Safe to retain. |
| **RES-ICO-008** | Photo Leader Sign Graphic (Map Marker) | Rounded photo thumbnail frame on vertical leader line. | `src/components/MapViewer.tsx:330-365` | 3D Map canvas at geotagged photo coordinates | Custom / Derived implementation | No (Local inline SVG) | **Retain** | **P3** | Proprietary multi-photo leader collision layout. Retain. |
| **RES-ICO-009** | Compass Rose Graphic (Overlay Graphic) | Circular navigational compass rose with needle. | `src/components/EditorPage.tsx:1200-1230`<br>`src/components/MapViewer.tsx` | HUD overlay layer on map & video export | Custom / Derived implementation | No (Local inline SVG) | **Retain** | **P3** | Functional HUD instrument. Retain. |
| **RES-ICO-010** | Dynamic Elevation Chart (Chart Graphic) | Real-time SVG path with elevation profile, ascent fill, and moving scrubber. | `src/components/ElevationProfileChart.tsx:1-120` | HUD overlay layer on map & video export | Original internal implementation | No (Original code) | **Retain** | **P3** | Original vector implementation. Retain. |
| **RES-ICO-011** | Theme Preview Swatch SVG (`k6`) | Code comment notes: `Exact 'k6' SVG theme swatch from mapanimator.baldinger.se`. | `src/components/EditorPage.tsx:122-140` | Map Theme picker swatch previews | Baldinger Works AB | **YES** (Direct code comment citation) | **Rewrite** | **P2** | Replace hardcoded reference swatch SVG with dynamically rendered thumbnail canvas or original SVG pattern. |
| **RES-ICO-012** | Marketing Navigation Brand Icon | Rounded container with compass polygon vector. | `src/marketing/components/MarketingNav.tsx:30-40`<br>`src/marketing/components/MarketingFooter.tsx:20-25` | Marketing header and footer branding | Original internal implementation | No (Original design) | **Retain** | **P3** | Original brand iconography. Retain. |
| **RES-ICO-013** | Marketing Feature Section SVGs | 8 custom vector cards (Terrain, Route, Video, Photo, Mobile, Camera, Speed, Export). | `src/marketing/components/FeaturesGridSection.tsx:1-150` | Landing page feature grid | Original internal implementation | No (Original design) | **Retain** | **P3** | Original marketing graphics. Retain. |

---

## 3. Branding and Design

| Unique ID | Resource Name & Category | Current Content / Description | Exact File Path & Location | Where It Appears | Original Source | Belongs to Other Product / Hosted Externally? | Recommended Action | Priority | Needed Replacement Asset / Content |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **RES-BRD-001** | Product Brand Name | "Map Animator" | Codebase wide (`package.json:2`, `index.html:7`, `src/config/config.defaults.ts:84`) | Application header, titlebar, mobile app, export credit | Shared with reference product | **YES** (Exact name collision with `mapanimator.baldinger.se`) | **Investigate** | **P1** | Evaluate trademark availability of "Map Animator" or add brand qualifier (e.g. *Map Animator Studio*, *Map Animator Pro*). |
| **RES-BRD-002** | Brand Color Scheme (CSS Variables) | Dark charcoal `#0e1013`, panel `#16191e`, accent orange `#ff7a45`, teal `#14b8a6`, muted `#8f96a0`. | `src/styles/theme.css:1`<br>`src/index.css`<br>`src/marketing/marketing.css` | Entire application theme & UI controls | Derived from reference dark theme + teal marketing theme | Partial overlap with reference color scheme | **Retain** | **P3** | Functional dark-mode UI colors. Color hex codes are standard across dark cartographic apps. |
| **RES-BRD-003** | 21 Custom Map Themes (Theme Palettes) | 21 custom cartographic styles: Old Atlas, Sea Chart, Blueprint, Ink Wash, Neon Night, Synthwave, Pastel, Desert, Arctic, Ranger, Autumn, Swiss Topo, Road Atlas, Field Map, Military, Red Planet, Deep Ocean, Pop Art, Chalkboard, Newsprint, Golden Hour. | `src/utils/mapStyleBuilder.ts:80-640` | Map theme selector dialog & 3D viewport | Baldinger Works AB (Exact 21-theme list and color rules) | **YES** (Exact theme list matches reference site) | **Rewrite** | **P2** | Reorganize themes into distinct curated categories (e.g., *Cinematic, Topographic, Vintage, High-Contrast*), rename selected styles, and tune palettes. |
| **RES-BRD-004** | Title Font: Plus Jakarta Sans | Modern geometric sans-serif font family (600, 700, 800 weights). | `public/config/fonts.json:4-17`<br>`src/utils/titleFonts.ts` | Video overlay title presets & marketing typography | Google Fonts / Tokotype (SIL Open Font License 1.1) | Open Source Font (SIL OFL) | **Retain** | **P3** | Retain font. Include SIL OFL license notice in `licenses.txt`. Bundle offline font files for desktop/iOS. |
| **RES-BRD-005** | Title Font: Inter | Neutral grotesque interface font family (400, 500, 600, 700 weights). | `public/config/fonts.json:18-31`<br>`src/utils/titleFonts.ts` | Video overlay title presets | Rasmus Andersson (SIL Open Font License 1.1) | Open Source Font (SIL OFL) | **Retain** | **P3** | Retain font. Include SIL OFL license notice in `licenses.txt`. |
| **RES-BRD-006** | Title Font: Bebas Neue | Condensed tall headline font family. | `public/config/fonts.json:32-43`<br>`src/utils/titleFonts.ts` | Video overlay title presets | Ryoichi Tsunekawa (SIL Open Font License 1.1) | Open Source Font (SIL OFL) | **Retain** | **P3** | Retain font. Include SIL OFL license notice in `licenses.txt`. |
| **RES-BRD-007** | Title Font: Playfair Display | Classic editorial serif font family (600, 700, 800 weights). | `public/config/fonts.json:44-57`<br>`src/utils/titleFonts.ts` | Video overlay title presets | Claus Eggers Sørensen (SIL Open Font License 1.1) | Open Source Font (SIL OFL) | **Retain** | **P3** | Retain font. Include SIL OFL license notice in `licenses.txt`. |
| **RES-BRD-008** | Title Font: Caveat | Casual handwriting font family. | `public/config/fonts.json:58-71`<br>`src/mapanimator.css:2` | Video overlay title presets & handwriting notes | Pablo Impallari (SIL Open Font License 1.1) | Open Source Font (SIL OFL) | **Retain** | **P3** | Retain font. Include SIL OFL license notice in `licenses.txt`. |
| **RES-BRD-009** | Title Font: JetBrains Mono | Monospaced technical font family. | `public/config/fonts.json:72-85`<br>`src/utils/titleFonts.ts` | Video overlay title presets & telemetry numbers | JetBrains (SIL Open Font License 1.1) | Open Source Font (SIL OFL) | **Retain** | **P3** | Retain font. Include SIL OFL license notice in `licenses.txt`. |
| **RES-BRD-010** | CSS Stylesheet Bundle (`theme.css`) | Minified CSS stylesheet containing `.baldinger`, `.site`, `.site-bar`, `.tutorial-bubble` selectors. | `src/styles/theme.css:1-2` | Editor and component layout styles | Extracted bundle from `mapanimator.baldinger.se` | **YES** (Contains vendor-specific class names) | **Rewrite** | **P1** | Refactor class names to remove `.baldinger` and proprietary prefixes. |

---

## 4. Text and Content

| Unique ID | Resource Name & Category | Current Content / Description | Exact File Path & Location | Where It Appears | Original Source | Belongs to Other Product / Hosted Externally? | Recommended Action | Priority | Needed Replacement Asset / Content |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **RES-TXT-001** | Marketing Headline & Slogan | "Turn Your Journeys Into Cinematic Stories. Create beautiful animated travel maps..." | `src/config/config.defaults.ts:85, 97-100`<br>`src/marketing/components/MarketingHero.tsx:40` | Marketing page hero section | Original internal copywriting | No (Original) | **Retain** | **P3** | Fully original marketing copy. Retain. |
| **RES-TXT-002** | Marketing 3-Step "How It Works" Copy | 01: Create Your Journey, 02: Style & Enhance, 03: Animate & Export. | `src/config/config.defaults.ts:109-130`<br>`src/marketing/components/HowItWorksSection.tsx` | Marketing landing page | Original internal copywriting | No (Original) | **Retain** | **P3** | Original structured narrative. Retain. |
| **RES-TXT-003** | In-Editor 6-Step Workflow Guide | "A video is made in six steps, shown along the top of the editor. You can move between them at any time. 1. Route: The editor opens ready to draw: click on the map to place points... Pause here (½ to 20 seconds)..." | `src/components/EditorPage.tsx:3952-4005` | In-editor Help modal (Tab 1) | Baldinger Works AB (`mapanimator.baldinger.se/help`) | **YES** (Near-verbatim copy of reference `/help` guide) | **Rewrite** | **P1** | Completely rewrite workflow instructions into original, clear guide tailored to Map Animator features. |
| **RES-TXT-004** | Keyboard Shortcuts Guide Text | Explanations for shortcuts `1-6`, `Space`, `Ctrl+Z`, `Ctrl+drag`, `/`, `Esc`, `?`. | `src/components/EditorPage.tsx:4008-4050` | In-editor Help modal (Tab 2) | Functional editor terminology | Partially derived from reference | **Rewrite** | **P2** | Expand with platform-specific instructions (Mac Command key symbols, Windows shortcuts, mobile gestures). |
| **RES-TXT-005** | iPhone HEIC Conversion Guide | Instructions for exporting HEIC photos as JPEG with preserved GPS metadata on Mac and Windows. | `src/components/EditorPage.tsx:4054-4076` | In-editor Help modal (Tab 3) | Technical instructions | Derived from reference | **Rewrite** | **P2** | Rewrite into concise, original troubleshooting bullet points. |
| **RES-TXT-006** | Legacy Homepage FAQ & Bio Content | Robert Baldinger bio, full reference FAQ questions/answers, and Baldinger Works AB copyright text. | `src/components/HomePage.tsx:180-310` | Dormant legacy homepage file | Baldinger Works AB (`mapanimator.baldinger.se/faq`, `/about`) | **YES** (Verbatim copy of reference site text) | **Remove** | **P0** | Purge dormant `HomePage.tsx` file from repository. |
| **RES-TXT-007** | Editor Stepbar Labels | "1 Route", "2 Map", "3 Line", "4 Title", "5 Photos", "6 Info", "7 Video". | `src/components/EditorPage.tsx:3330-3375` | Desktop/tablet top navigation step bar | Functional workflow steps | Descriptive UI terms | **Retain** | **P3** | Standard functional step labels. Retain. |
| **RES-TXT-008** | Route Planning Context Labels | "Follow Roads", "Follow Paths", "Free Mode (Flight Arc)", "Free Mode (Sea)", "Follow Bike Routes". | `src/constants/canonicalTransports.ts:16-22` | Route panel transport engine badge | Functional routing labels | Original internal descriptions | **Retain** | **P3** | Original routing mode descriptions. Retain. |
| **RES-TXT-009** | Version Expiration Toast & Modal Text | "This preview build of Map Animator has reached its expiration date... Please update to the latest release." | `src/components/ExpirationModal.tsx:40-60`<br>`src/services/appAccessService.ts` | Temporary beta build expiration dialog | Internal project safety feature (commit `6a2a754`) | No (Original) | **Retain** | **P3** | Original internal text. Retain for preview builds; bypass for permanent commercial licenses. |

---

## 5. External Links

| Unique ID | Resource Name & Category | Current Content / Destination URL | Exact File Path & Location | Where It Appears | Original Source | Belongs to Other Product / Hosted Externally? | Recommended Action | Priority | Needed Replacement Asset / Content |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **RES-LNK-001** | Robert Baldinger PayPal Donation Link | `https://www.paypal.com/donate/?hosted_button_id=4Z34EYQP2T548` | `src/components/EditorPage.tsx:3317`<br>`src/components/HomePage.tsx:97, 305` | Editor top header "Donate" button with heart icon | Robert Baldinger personal account | **YES** (Personal PayPal of third-party creator) | **Replace** | **P0** | Replace with company checkout / licensing portal, feedback link, or remove entirely. |
| **RES-LNK-002** | Robert Baldinger YouTube Tutorial | `https://youtu.be/7UxEJsWk7cc` | `src/components/HomePage.tsx:90` | Dormant legacy homepage header | Baldinger Works AB YouTube video | **YES** (Competitor tutorial video) | **Remove** | **P0** | Remove external competitor video link. |
| **RES-LNK-003** | Robert Baldinger YouTube Channel | `https://www.youtube.com/@rbaldinger?sub_confirmation=1` | `src/components/HomePage.tsx:282` | Dormant legacy homepage footer | Baldinger personal YouTube channel | **YES** (Third-party channel) | **Remove** | **P0** | Remove external personal channel link. |
| **RES-LNK-004** | Baldinger Newsletter Signup | `https://baldinger.se/#newsletter` | `src/components/HomePage.tsx:290` | Dormant legacy homepage footer | Baldinger Works corporate domain | **YES** (Competitor corporate domain) | **Remove** | **P0** | Remove external domain link. |
| **RES-LNK-005** | Remote Demo Video Asset Link | `https://mapanimator.baldinger.se/assets/demo-ComxO6Fi.mp4` | `public/config/website.json:22`<br>`src/config/config.defaults.ts:103`<br>`src/components/HomePage.tsx:171` | Config & video loader | Baldinger Works AB web server | **YES** (Direct hotlink to competitor bandwidth) | **Replace** | **P0** | Self-hosted `/assets/demo.mp4` on owned origin or CDN. |
| **RES-LNK-006** | Remote Demo Poster Asset Link | `https://mapanimator.baldinger.se/assets/demo-poster-D6u-3mkb.jpg` | `public/config/website.json:23`<br>`src/config/config.defaults.ts:104`<br>`src/components/HomePage.tsx:172` | Config & video poster | Baldinger Works AB web server | **YES** (Direct hotlink to competitor asset) | **Replace** | **P0** | Self-hosted `/assets/demo-poster.png` on owned origin or CDN. |
| **RES-LNK-007** | EOxCloudless Homepage Link | `https://cloudless.eox.at` | `src/utils/mapStyleBuilder.ts:687, 788` | Map attribution click-through | EOX IT Services GmbH | Open Data Provider | **Retain** | **P3** | Mandatory attribution hyperlink under CC BY 4.0 terms. |
| **RES-LNK-008** | AWS Terrain Tiles Open Data Link | `https://registry.opendata.aws/terrain-tiles/` | `src/utils/mapStyleBuilder.ts:797` | Map attribution click-through | Amazon Web Services Open Data | Open Data Provider | **Retain** | **P3** | Mandatory attribution hyperlink under AWS Open Data terms. |
| **RES-LNK-009** | Google Fonts API Webfont Link | `https://fonts.googleapis.com/css2?family=...` | `src/mapanimator.css:2`<br>`src/utils/titleFonts.ts:154` | Web font stylesheet loader | Google Fonts | Third-party font CDN | **Investigate** | **P3** | Works online; for full offline operation on macOS/Windows/iOS, bundle fonts locally. |

---

## 6. Product Information

| Unique ID | Resource Name & Category | Current Content / Description | Exact File Path & Location | Where It Appears | Original Source | Belongs to Other Product / Hosted Externally? | Recommended Action | Priority | Needed Replacement Asset / Content |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **RES-PRD-001** | About Page / Modal | Only exists in dormant `HomePage.tsx:270` describing Robert Baldinger. Missing from active UI. | `src/components/HomePage.tsx:270` (Active: None) | Missing in active application | Baldinger Works AB | **YES** (In dormant file) | **Rewrite** | **P1** | Create an official **About Map Animator** modal showing version (v1.2.0), developer credits, tech stack, and support info. |
| **RES-PRD-002** | FAQ Page / Section | Only exists in dormant `HomePage.tsx:180-260`. Missing from active UI. | `src/components/HomePage.tsx:180` (Active: None) | Missing in active application | Baldinger Works AB | **YES** (In dormant file) | **Rewrite** | **P2** | Author original FAQ covering video formats, GPX imports, photo privacy, and commercial rights. |
| **RES-PRD-003** | Product Feature Matrix | Desktop/mobile multi-scene, offline rendering, 4K export, customizable speed, GPX/KML parsing. | `src/config/config.defaults.ts:135-180`<br>`src/marketing/components/FeaturesGridSection.tsx` | Marketing features section & editor | Original internal feature set | No (Original) | **Retain** | **P3** | Retain original feature documentation. |
| **RES-PRD-004** | Changelog / Release Notes | Live changelog missing in UI (documented only in release baseline file). | `release_baseline_v1.2.0.md` | Internal repo documentation | Original internal documentation | No (Original) | **Retain** | **P2** | Add a user-facing "What's New in v1.2.0" modal or page. |
| **RES-PRD-005** | Customer Support / Contact | No active support email or contact URL exists in application UI. | Missing | Footer / Editor Help dialog | Not implemented | N/A | **Add** | **P1** | Add official support contact email (e.g., `support@mapanimator.com`) and documentation link. |

---

## 7. Legal and Licensing

| Unique ID | Resource Name & Category | Current Content / Description | Exact File Path & Location | Where It Appears | Original Source | Belongs to Other Product / Hosted Externally? | Recommended Action | Priority | Needed Replacement Asset / Content |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **RES-LEG-001** | Terms of Use / Service | Completely missing from active UI. Only dormant `HomePage.tsx` has Baldinger Swedish-law terms. | Missing (`HomePage.tsx:300`) | Footer / Navigation | Not implemented | N/A | **Add** | **P1** | Draft and publish original commercial Terms of Service / End User License Agreement (EULA). |
| **RES-LEG-002** | Privacy Policy | Completely missing from active UI. | Missing | Footer / Navigation / App Store | Not implemented | N/A | **Add** | **P1** | Draft and publish original Privacy Policy covering local-first data processing, zero analytics, and third-party tile requests. |
| **RES-LEG-003** | Third-Party Open Source Licenses | Missing in published distribution (`licenses.txt`). | Missing in `public/` / `dist/` | Legal documentation | Not implemented | N/A | **Add** | **P1** | Compile and package `licenses.txt` covering MapLibre GL, Lucide React, Mediabunny, and SIL OFL fonts. |
| **RES-LEG-004** | OpenStreetMap Attribution Notice | "Map data © OpenStreetMap contributors, MapLibre" | `src/constants/mapCredit.ts:11-45`<br>`src/marketing/components/MarketingFooter.tsx:50` | Exported video watermark & footer | OpenStreetMap Foundation | Open Data Legal Notice | **Retain** | **P1** | Mandatory legal attribution. Enforce in all exported videos and marketing pages. |
| **RES-LEG-005** | Sentinel-2 / EOxCloudless Attribution | "EOxCloudless https://cloudless.eox.at by EOX IT Services GmbH (Contains modified Copernicus Sentinel data 2016)" | `src/utils/mapStyleBuilder.ts:687, 788` | Satellite map style metadata & watermark | EOX IT Services GmbH / ESA Copernicus | Open Data Legal Notice | **Retain** | **P1** | Mandatory attribution under CC BY 4.0 license. Retain in satellite style definitions. |
| **RES-LEG-006** | AWS Terrain Tiles Attribution | "Terrain Tiles: https://registry.opendata.aws/terrain-tiles/" | `src/utils/mapStyleBuilder.ts:797` | Terrain elevation style metadata | Mapzen / AWS Open Data | Open Data Legal Notice | **Retain** | **P1** | Mandatory attribution for 3D elevation tiles. Retain in style definitions. |
| **RES-LEG-007** | Application Copyright Notice | `© 2026 Map Animator. Built for creators, adventurers, and travelers.` | `src/config/config.defaults.ts:250`<br>`src/marketing/components/MarketingFooter.tsx:48` | Website landing page footer | Original internal copyright | No (Original) | **Retain** | **P3** | Retain copyright notice. Ensure legal corporate entity is designated if required. |
| **RES-LEG-008** | Baldinger Works AB Copyright | `© 2026 Baldinger Works AB` | `src/components/HomePage.tsx:300` | Dormant legacy homepage footer | Baldinger Works AB | **YES** (Third-party copyright statement) | **Remove** | **P0** | Remove by purging dormant `HomePage.tsx`. |

---

## 8. SEO and Website Metadata

| Unique ID | Resource Name & Category | Current Content / Description | Exact File Path & Location | Where It Appears | Original Source | Belongs to Other Product / Hosted Externally? | Recommended Action | Priority | Needed Replacement Asset / Content |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **RES-SEO-001** | HTML Page Title | `<title>Map Animator: animated map videos of your trips</title>` | `index.html:7` | Browser tab title & search engine result header | Baldinger Works AB (Identical `<title>`) | **YES** (Exact string match with reference site) | **Rewrite** | **P1** | Update to original title: `Map Animator - Turn Your Journeys Into Cinematic 3D Videos`. |
| **RES-SEO-002** | Meta Description Tag | Missing from `index.html`. | `index.html` | Search engine result snippet | Missing | N/A | **Add** | **P1** | Add descriptive meta description: `Create stunning 3D animated travel map videos from GPS routes, GPX tracks, and travel photos on Windows, Mac, and iPhone.` |
| **RES-SEO-003** | Open Graph Title & Description | Missing from `index.html`. | `index.html` | Social sharing previews (iMessage, Twitter/X, LinkedIn, WhatsApp) | Missing | N/A | **Add** | **P2** | Add standard `og:title`, `og:description`, `og:type="website"`, and `og:url`. |
| **RES-SEO-004** | Open Graph Social Preview Image | Missing from `index.html` and `public/`. | `index.html` / `public/` | Rich link preview card image (1200x630) | Missing | N/A | **Add** | **P2** | Design and bundle `public/og-preview.jpg` (1200x630 high-res card). |
| **RES-SEO-005** | Twitter Card Meta Tags | Missing from `index.html`. | `index.html` | Twitter/X share cards (`twitter:card`, `twitter:title`) | Missing | N/A | **Add** | **P2** | Add `twitter:card="summary_large_image"`. |
| **RES-SEO-006** | Viewport & Mobile Meta Tags | `<meta name="viewport" content="width=device-width, initial-scale=1.0, minimum-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover" />` | `index.html:6` | Mobile browser & iOS safe-area handling | Original internal implementation | No (Original) | **Retain** | **P3** | Verified mobile viewport configuration for iOS safe-area notch. Retain. |
| **RES-SEO-007** | Robots.txt & Sitemap | No `robots.txt` or `sitemap.xml` in `public/`. | `public/` | Search engine web crawlers | Missing | N/A | **Add** | **P3** | Add standard `robots.txt` and `sitemap.xml` for marketing domain. |

---

## 9. External Services and Dependencies

| Unique ID | Resource Name & Category | Service Endpoint / Integration | Exact File Path & Location | Where It Appears | Service Provider | Terms / Usage Policy | Recommended Action | Priority | Continuity / Mitigation Plan |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **RES-EXT-001** | Vector Map Tiles API | `https://tiles.openfreemap.org/styles/{style}.json` | `src/utils/mapStyleBuilder.ts:766` | 3D Map rendering in editor & video exporter | OpenFreeMap / OpenMapTiles | Free, open-access public tile server | **Retain** | **P2** | OpenFreeMap is free and open-source. For high commercial traffic, configure fallback CDN tile endpoint. |
| **RES-EXT-002** | Cloudless Satellite Imagery | `https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g/{z}/{y}/{x}.jpg` | `src/utils/mapStyleBuilder.ts:784` | Satellite map style rendering | EOX IT Services GmbH | Free access under CC BY 4.0 with attribution | **Retain** | **P2** | Service is stable. Attribution string is legally mandatory and verified present. |
| **RES-EXT-003** | 3D Terrain Elevation Tiles | `https://elevation-tiles-prod.s3.amazonaws.com/terrarium/{z}/{x}/{y}.png` | `src/utils/mapStyleBuilder.ts:793, 802` | 3D elevation mesh for mountains & valleys | Amazon Web Services / Mapzen | AWS Open Data Sponsorship (Public) | **Retain** | **P2** | Highly reliable AWS S3 bucket. Retain. |
| **RES-EXT-004** | Road Routing API (OSRM) | `https://router.project-osrm.org/route/v1/{profile}/{coords}` | `src/utils/roadRouter.ts:147` | Automated road calculation for car, bike, walk | Project-OSRM Demo Server | Public demo server (Best-effort rate limits) | **Investigate** | **P1** | Demo server is sufficient for prototyping. For commercial production, deploy dedicated OSRM instance or API key fallback. |
| **RES-EXT-005** | Road Routing Backup API | `https://routing.openstreetmap.de/routed-{mode}/route/v1/{profile}/{coords}` | `src/utils/roadRouter.ts:148` | Fallback road snapping if primary OSRM fails | FOSSGIS e.V. / OpenStreetMap Germany | Community server (Fair use policy) | **Investigate** | **P2** | Secondary fallback. Monitor rate limits. |
| **RES-EXT-006** | Place Search API (Photon) | `https://photon.komoot.io/api/` | `src/utils/roadRouter.ts:307`<br>`src/components/MapViewer.tsx:307` | Top-right search bar for place names & cities | Komoot | Free community search API | **Retain** | **P2** | Fast and privacy-friendly. Retain. |
| **RES-EXT-007** | Geocoding API (Nominatim) | `https://nominatim.openstreetmap.org/search` | `src/utils/roadRouter.ts:251`<br>`src/components/MapViewer.tsx:249` | Place search fallback | OpenStreetMap Foundation | Strict Usage Policy (Max 1 req/sec, user-agent required) | **Investigate** | **P2** | Ensure custom descriptive User-Agent header is passed to comply with OSM policy. |
| **RES-EXT-008** | Webfont Delivery (Google Fonts) | `https://fonts.googleapis.com/css2?family=...` | `src/mapanimator.css:2`<br>`src/utils/titleFonts.ts:154` | Typography in web & video overlays | Google Fonts CDN | Free for commercial use (OFL) | **Retain** | **P3** | For offline desktop and iOS builds, package fonts locally into app bundles. |

---

## 10. Catalog of Missing Resources

The following resources do not currently exist in the Map Animator repository and must be created prior to commercial distribution:

| Missing ID | Resource Needed | Intended Category | Purpose & Where It Must Be Placed | Severity / Impact if Missing |
| :--- | :--- | :--- | :--- | :--- |
| **MIS-001** | Original 1080p Demo Video | Images & Videos | `public/assets/demo.mp4` – video showcasing genuine Map Animator routes on the marketing page. | **CRITICAL:** Currently hotlinks competitor video. |
| **MIS-002** | Original Demo Video Poster | Images & Videos | `public/assets/demo-poster.png` – video fallback poster for hero section. | **CRITICAL:** Currently hotlinks competitor image. |
| **MIS-003** | Branded Web Favicon Set | Icons & Graphics | `public/favicon.ico`, `public/icon.svg`, `public/apple-touch-icon.png` – browser tab branding. | **HIGH:** Currently shows Vite default icon. |
| **MIS-004** | Windows Desktop Icon (`.ico`) | Icons & Graphics | `build/icon.ico` – multi-resolution icon for Windows .exe installer and taskbar. | **HIGH:** Windows app currently displays generic default icon. |
| **MIS-005** | macOS Desktop Icon (`.icns`) | Icons & Graphics | `build/icon.icns` – 1024x1024 retina icon for macOS Dock and .dmg volume. | **HIGH:** macOS app currently displays generic default icon. |
| **MIS-006** | Custom iOS App Icon | Icons & Graphics | `ios/App/App/Assets.xcassets/AppIcon.appiconset/` – branded 1024x1024 icon. | **HIGH:** iOS app currently displays default Capacitor icon. |
| **MIS-007** | Custom iOS Launch Screen | Icons & Graphics | `ios/App/App/Assets.xcassets/Splash.imageset/` – branded startup launch screen. | **MEDIUM:** iOS currently displays generic Capacitor splash. |
| **MIS-008** | Social Preview Card (`og:image`) | SEO & Graphics | `public/og-card.jpg` (1200x630) – rich preview card when sharing links on social media. | **MEDIUM:** Links shared on Twitter/iMessage display blank previews. |
| **MIS-009** | Terms of Service Page / Modal | Legal & Licensing | `/terms` route or modal – contractual terms governing commercial license, liability, and usage. | **HIGH:** Mandatory for commercial sales & App Store review. |
| **MIS-010** | Privacy Policy Page / Modal | Legal & Licensing | `/privacy` route or modal – privacy disclosure covering tile requests and local project storage. | **HIGH:** Mandatory for Apple App Store & commercial trust. |
| **MIS-011** | Open Source Software Notice | Legal & Licensing | `public/licenses.txt` – complete attribution text for all bundled open source libraries. | **HIGH:** Required for license compliance with MapLibre, Lucide, and SIL fonts. |
| **MIS-012** | In-App About & Support Modal | Product Info | Triggered from editor header – displays app version (`v1.2.0`), platform, and support email. | **MEDIUM:** Users have no in-app way to view version info or contact support. |

---

## 11. Unverified Findings & Open Technical Items

1. **Routing Server Rate Limits under High Concurrency:**
   - `router.project-osrm.org` is a free community demo server. We could not verify whether it will throttle or block traffic under high commercial user volume. A dedicated OSRM server or commercial routing API key is recommended for scale.
2. **Offline Font Rendering in WebCodecs Video Export:**
   - Google Fonts loaded via `@import` in `mapanimator.css` render correctly when an internet connection is active. When the desktop or iOS app is operating completely offline, title fonts fall back to system sans-serif unless locally bundled into the package.
3. **Trademark Clearance for "Map Animator":**
   - We cannot verify whether "Map Animator" is currently registered as a trademark in specific jurisdictions (US PTO, EU IPO, PRV Sweden). Legal counsel should confirm trademark status or advise on using a differentiated product brand name.

---
*Inventory completed strictly without modifying any files or behavior in the repository.*
