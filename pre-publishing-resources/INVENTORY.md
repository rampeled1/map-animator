# Pre-Publishing Resources Inventory: Map Animator

**Status:** Complete — All Replacement Resources Collected & Verified  
**Location:** `map-animator/pre-publishing-resources/`  
**Last Updated:** November 24, 2026  
**Implementation State:** Pending Explicit User Approval (No source code or production assets modified)

---

## Complete Resource Inventory

| # | Resource Name | Staged Location / Content | Category | Target Replacement Location | Verification Status | Implementation Task Supported |
| :-: | :--- | :--- | :--- | :--- | :--- | :--- |
| **1** | **Demo Video** | `pre-publishing-resources/video/demo.mp4`<br>*(Source: `justDoItANIMATOR_demo.MP4`)* | Video | `public/assets/demo.mp4` | **Verified & Ready**<br>• H.264 / 1280x720 / 30 fps<br>• 19.27s duration / 15.0 MB | Replaces external hotlink `https://mapanimator.baldinger.se/assets/demo-ComxO6Fi.mp4` in `website.json` & `config.defaults.ts`. |
| **2** | **Demo Video Poster** | `pre-publishing-resources/images/demo-poster.jpg`<br>*(Source: `media_...fcdb142c.jpg`)* | Image | `public/assets/demo-poster.jpg` | **Verified & Ready**<br>• JPEG / 1024x639 / 105 KB<br>• Authentic Map Animator 3D UI screenshot | Replaces external hotlink `https://mapanimator.baldinger.se/assets/demo-poster-D6u-3mkb.jpg` in `website.json` & `config.defaults.ts`. |
| **3** | **Official Support & Channel Accounts** | `pre-publishing-resources/links.json`<br>• PayPal: `https://paypal.me/wiselink`<br>• Label: `"Support Map Animator"`<br>• YouTube: `https://www.youtube.com/@JustDoIt-Ver2.0` | Account Links | `src/components/EditorPage.tsx`<br>`src/components/HomePage.tsx`<br>About Modal | **Verified & Ready**<br>• Official user-owned accounts<br>• Integrated into About & Support modal | Replaces personal PayPal link `4Z34EYQP2T548` and channel `@rbaldinger`. |
| **4** | **Newsletter Link Removal** | Action: Remove link entirely<br>*(No replacement link)* | Navigation | `src/components/HomePage.tsx:290` | **Verified & Ready**<br>• Complete removal confirmed | Removes third-party corporate URL `https://baldinger.se/#newsletter`. |

---

## Accompanying Independent Asset & Code Specifications

In addition to the above collected external assets, the following items are prepared for implementation using existing internal code and independent design specifications:

| Asset / Component | Source / Strategy | Target Location | Status |
| :--- | :--- | :--- | :--- |
| **Logo** | Reuse original Map Animator compass mark already active in `MarketingNav.tsx` | `src/components/HomePage.tsx:70-78` | **Ready** (Internal asset) |
| **Copyright Notice** | Standardize to: `© 2026 Map Animator. All rights reserved. · Maps © OpenStreetMap contributors · OpenMapTiles · OpenFreeMap` | `src/components/HomePage.tsx:336` | **Ready** (Standardized text) |
| **HTML Page Title** | Update to: `Map Animator \| 3D Animated Map Videos` | `index.html:7` | **Ready** (Approved string) |
| **CSS Classnames** | Refactor `.baldinger` selectors to `.brand-logo` | `src/styles/theme.css:1` | **Ready** (CSS refactor) |
| **SVG Theme Preview** | Original stylized vector land/water/route swatch (removes decompiled `k6` code & comment) | `src/components/EditorPage.tsx:122` | **Ready** (Original SVG design) |
| **21 Map Themes** | Full before/after mapping preserving all 21 internal `id` values for 100% backward compatibility | `src/utils/mapStyleBuilder.ts:80-640` | **Ready** (Independent mapping) |

---
*No application source code or production assets have been modified. Ready for execution upon user approval.*
