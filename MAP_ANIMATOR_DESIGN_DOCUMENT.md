# Map Animator: Detailed Technical Design & Architecture Document

**Document Version:** 4.0.0 (Production Release Baseline & Feature Evaluation)  
**Target Application:** [Map Animator](file:///Users/rampeled/developer/map-animator)  
**Release Baseline:** `v1.2.0` (Git commit: `e7aa220`, branch: `main`)  
**Platforms Supported:** Web (Modern Browsers), macOS (Electron DMG), Windows (Electron NSIS/Portable), iOS (Capacitor Native iPhone/iPad)  
**Primary Tech Stack:** React 18, TypeScript, MapLibre GL JS, Three.js (WebGL CustomLayer), WebCodecs / Mediabunny, OSRM Geodesic Engine, IndexedDB, Tailwind CSS  

---

## 1. Executive Summary & System Vision

**Map Animator** is a high-performance, cross-platform 3D geospatial animation and video production workstation. It empowers content creators, documentary producers, travelers, and geospatial analysts to transform GPS tracks, travel logs, and multi-modal waypoints into cinematic, photorealistic 3D map videos.

Unlike server-rendered animation tools, Map Animator executes its entire pipeline—from vector map tiling and 3D vehicle kinematics to frame-by-frame 4K video encoding—**entirely on the client device** using WebGL, WebCodecs, and hardware acceleration.

```mermaid
flowchart TD
    subgraph Client Workstation ["Map Animator Cross-Platform Shell"]
        Platforms["Web (PWA) · macOS (Electron) · Windows (Electron) · iOS (Capacitor)"]
        
        subgraph Core_Engine ["Client Runtime Engine"]
            UI["Responsive React 18 UI\n(Desktop · Tablet · Mobile Sheet)"]
            Store["Local-First IndexedDB Storage\n+ Runtime Config Loader"]
            Geo["Geospatial Kinematics\n(OSRM + Catmull-Rom + Arc-Length)"]
            WebGL["3D WebGL Composite Layer\n(MapLibre GL JS + Three.js Shared Depth)"]
            Cam["Cinematic Camera Director\n(Follow · Still · Tripod · Orbit)"]
            Export["Deterministic Frame Exporter\n(Virtual Clock + WebCodecs / Mediabunny)"]
        end
    end

    Platforms --> Core_Engine
    UI --> Store
    UI --> Geo
    Geo --> WebGL
    WebGL --> Cam
    Cam --> Export
    Export --> Output["4K / 60 FPS MP4 / WebM Video"]
```

---

## 2. Cross-Platform Target Architecture

Map Animator is deployed across four primary distributions from a single unified TypeScript codebase:

```mermaid
graph LR
    subgraph Shared_Codebase ["Core Shared Frontend (/src)"]
        React["React 18 Components & State"]
        Engine["Geospatial, 3D WebGL & Export Engines"]
        Styles["Tailwind CSS + Custom Theming"]
    end

    Shared_Codebase --> Web["Web Browser (PWA)\nStatic Vite SPA"]
    Shared_Codebase --> Mac["macOS Desktop\nElectron Shell (.dmg / .app)"]
    Shared_Codebase --> Win["Windows Desktop\nElectron Shell (.exe NSIS/Portable)"]
    Shared_Codebase --> iOS["iPhone & iPad\nCapacitor Native Shell (Xcode)"]
```

### Platform-Specific Implementations

| Platform | Runtime Environment | Windowing & Shell | Hardware Acceleration | Offline Capabilities |
| :--- | :--- | :--- | :--- | :--- |
| **Web Application** | Chrome, Edge, Safari, Firefox | Browser Viewport | WebGL 2.0, WebCodecs (Chromium), Canvas Capture | Cached via Service Worker / localStorage / IndexedDB |
| **macOS Desktop** | Node.js + Chromium (Electron) | Native Frameless Window (`main.cjs`) | Metal-backed WebGL, Apple Silicon VideoToolbox hardware encoding | Full local project storage; offline rendering with cached tiles |
| **Windows Desktop** | Node.js + Chromium (Electron) | NSIS Native Installer & Portable Exe | DirectX / ANGLE WebGL, NVENC / Intel QuickSync hardware encoding | Full local project storage; background process stability |
| **iOS (iPhone & iPad)** | Mobile WebKit (WKWebView) | Capacitor Native App with SafeArea Notch adaptation | Apple Metal via WebKit WebGL | Local IndexedDB storage; native photo library EXIF access |

---

## 3. Core Subsystems & Technical Pipelines

```mermaid
flowchart TB
    subgraph Input_Stage ["1. Geospatial Ingestion & Planning"]
        GPX["GPX / KML / KMZ / IGC Track Import"]
        Freehand["Interactive Click & Drag Waypoints"]
        OSRM["OSRM Road Snapping + Geodesic Densification"]
    end

    subgraph Kinematics_Stage ["2. Kinematics & Arc-Length Parameterization"]
        Spline["Centripetal Catmull-Rom Smoothing"]
        ArcLength["Monotonic Arc-Length Parameterization"]
        SpeedProfile["Dynamic Speed Profile + Pause Points"]
    end

    subgraph Rendering_Stage ["3. 3D WebGL & Cartographic Composition"]
        MapLibre["MapLibre GL JS Vector Tile Canvas"]
        ThreeJS["Three.js CustomLayer (Shared WebGL Context)"]
        Vehicles["Procedural PBR Vehicles & Dynamic 3D Ribbon"]
        HUD["SVG Telemetry & Dynamic Elevation Profile"]
    end

    subgraph Camera_Stage ["4. Cinematic Director Rig"]
        CamMode["4 Camera Modes: Follow · Still · Tripod · Orbit"]
        Smoothing["Spherical SLERP & Exponential Damping"]
        Orientation["Direction of Travel vs. Fixed Heading Up"]
    end

    subgraph Export_Stage ["5. Deterministic Export Pipeline"]
        Clock["Virtual Step Clock (Deterministic dt)"]
        Composer["Offscreen Canvas Compositor"]
        Encoder["WebCodecs / Mediabunny H.264 Encoder"]
        Muxer["MP4 Fast-Start Container Muxer"]
    end

    Input_Stage --> Kinematics_Stage
    Kinematics_Stage --> Rendering_Stage
    Rendering_Stage --> Camera_Stage
    Camera_Stage --> Export_Stage
```

### 3.1 Geospatial & Kinematics Subsystem
1. **Automated Geodesic Densification (`roadRouter.ts`):** Raw waypoints or OSRM-snapped road vectors are recursively densified using the Great-Circle Haversine formula at 100-meter intervals ($d \le 0.1\text{ km}$). This guarantees that Catmull-Rom spline control points remain uniformly spaced, preventing velocity spikes when negotiating tight mountain switchbacks.
2. **Arc-Length Parameterization (`snakePathInterpolation.ts`):** Standard parametric splines $P(t)$ produce non-uniform speed relative to parameter $t$. Map Animator builds a monotonic cumulative distance lookup table:
   $$s(t) = \int_0^t \|\mathbf{P}'(\tau)\|\,d\tau$$
   Given target travel distance $s^* = v \cdot t_{\text{elapsed}}$, the engine performs binary search over the table followed by linear interpolation to evaluate the exact spatial coordinate $\mathbf{P}(s^*)$ and tangent heading $\theta(s^*)$.
3. **Multi-Modal Route Segments ("Legs"):** A single journey can split into independent transport legs (e.g., Car $\to$ Ferry $\to$ Motorcycle $\to$ Airplane), each switching between road-snapped OSRM routing and free-mode spherical flight arcs with independent vehicle speeds.
4. **Pause Point Handling:** Specific waypoints can be designated with pause durations (0.5s to 20s). The kinematics engine stops forward distance progression while sustaining idle camera orbit and animated photo popups.

### 3.2 3D WebGL & Cartographic Composition Subsystem
1. **Unified Depth Buffer Integration:** Instead of overlaying an HTML `<canvas>` above MapLibre (which creates depth-fighting and transparency artifacts), Three.js is instantiated directly inside MapLibre’s render loop via a `CustomLayerInterface`.
2. **Coordinate Matrix Synchronization:** MapLibre’s 4×4 projection and view matrices are injected directly into Three.js’s scene camera per frame:
   ```ts
   render(gl, matrix) {
     threeCamera.projectionMatrix.fromArray(matrix);
     threeRenderer.resetState();
     threeRenderer.render(threeScene, threeCamera);
     map.triggerRepaint();
   }
   ```
3. **Dynamic 3D Route Ribbon:** As the vehicle advances, the route path behind it is extruded as a 3D volumetric polygonal ribbon with customizable thickness, dashed styling, and border glows, dynamically adjusting vertex normals to face camera elevation.
4. **Photo Landmark Leader Collision Engine:** Geotagged travel photos automatically project onto the 3D map. When multiple photos share close spatial proximity, a spring-repulsion 2D collision algorithm offsets their vertical leader pins side-by-side, preventing overlapping thumbnails.

### 3.3 Cinematic Camera Director Subsystem
The camera rig supports four distinct operating modes controlled along a keyframe timeline:
- **Follow Mode:** The camera locks to the vehicle at a configured distance, pitch ($0^\circ \text{ to } 80^\circ$), and elevation, rotating automatically to track the vehicle's forward vector.
- **Still Mode:** A panoramic overview camera with fixed geographic coordinates and zoom level, tracking the travel path without moving the observer station.
- **Tripod Mode:** The camera remains stationed at a stationary geographic vantage point (e.g., mountain peak or roadside) and pans/tilts dynamically to watch the vehicle pass by.
- **Orbit Mode:** The camera continuously revolves $360^\circ$ around the moving or paused subject, offering dramatic cinematic sweeps.

### 3.4 Deterministic Frame-by-Frame Video Export Pipeline
Video generation does not rely on real-time screen recording. Instead, it utilizes a **deterministic virtual clock**:
1. **Time-Stepping ($dt = 1 / \text{FPS}$):** The virtual animation time advances by exactly $1/30\text{s}$ or $1/60\text{s}$ per tick.
2. **Render Synchronization:** The engine renders MapLibre vector tiles, Three.js 3D models, SVG HUD telemetry overlays, and photo signs to an offscreen buffer, waiting until tile textures resolve before capturing.
3. **Hardware-Accelerated Muxing:** Frames are delivered to the `WebCodecs` API via `VideoFrame` objects and encoded into H.264 at user-selected bitrates (12 to 28 Mbps), outputting a standard fast-start MP4 container that opens instantly in Premiere, Final Cut, and DaVinci Resolve.

### 3.5 Device-Adaptive Responsive UX
The interface dynamically adapts to three primary form factors:
- **Desktop (Width $> 1024\text{px}$):** Persistent top 8-step workflow bar (`Route`, `Map`, `Signs`, `Overlays`, `Camera`, `Preview`), dual-column editor drawers, and full keyboard shortcut integration (`1-6`, `Space`, `⌘+Z`).
- **Tablet (Width $768\text{px} - 1024\text{px}$):** Collapsible lateral drawer with floating viewport action buttons.
- **Mobile (iPhone / Android $< 768\text{px}$):** Floating step pill bar, bottom-sheet sliding modal drawers, portrait/landscape orientation lock resilience, and touch pinch-to-zoom map navigation.

---

## 4. Comprehensive Data Models

```mermaid
classDiagram
    class MapProject {
        +string id
        +string name
        +number createdAt
        +number updatedAt
        +Scene[] scenes
        +Route[] routes
        +ProjectSettings settings
    }

    class Scene {
        +string id
        +string name
        +number duration
        +CameraConfig camera
        +OverlayConfig overlays
        +SignConfig[] signs
    }

    class Route {
        +string id
        +string name
        +string color
        +Waypoint[] points
        +RouteLeg[] legs
        +RouteStyle style
    }

    class Waypoint {
        +number lng
        +number lat
        +number alt
        +number pauseDuration
        +boolean sharpCorner
    }

    class RouteLeg {
        +string transportType
        +string routingMode
        +number speedKmH
        +number startIndex
        +number endIndex
    }

    class CameraConfig {
        +string mode
        +number pitch
        +number zoom
        +number bearing
        +boolean followHeading
    }

    MapProject "1" *-- "many" Scene
    MapProject "1" *-- "many" Route
    Route "1" *-- "many" Waypoint
    Route "1" *-- "many" RouteLeg
    Scene "1" *-- "1" CameraConfig
```

---

## 5. In-Depth Features to Examine & Architecture Roadmap

The following 8 prospective feature candidates have been examined for architectural feasibility, complexity, performance impact, and commercial value:

```mermaid
quadrantChart
    title Feature Evaluation: Value vs. Implementation Effort
    x-axis Low Effort --> High Effort
    y-axis Low Commercial Value --> High Commercial Value
    quadrant-1 High Value / High Effort (Strategic Bets)
    quadrant-2 High Value / Low Effort (Quick Wins)
    quadrant-3 Low Value / Low Effort (Nice to Have)
    quadrant-4 Low Value / High Effort (Avoid / Deprioritize)
    
    "Custom Themes & Palettes": [0.25, 0.85]
    "Watermark & Pro Licensing": [0.35, 0.90]
    "Social Multi-Aspect Export": [0.30, 0.80]
    "Audio Soundtrack Engine": [0.55, 0.75]
    "Offline PMTiles / Routing": [0.75, 0.85]
    "Custom 3D Model Upload": [0.60, 0.65]
    "Cloud Sync & Collaboration": [0.85, 0.70]
    "AI Smart Itinerary Tour": [0.80, 0.60]
```

### Feature 1: Map Themes & Shader Cartography Redesign
* **Objective:** Differentiate the cartographic visual palette completely from the reference product while providing distinct, high-contrast, artistic visual styles.
* **Architectural Requirements:**
  - Create a modular `ThemeDefinition` schema separating landcover, water, road hierarchy, borders, typography, and hillshade lighting.
  - Implement dynamic GL-style JSON generation directly from declarative theme tokens, eliminating hardcoded color arrays.
  - Add client-side custom shader uniforms for paper textures (e.g. vintage canvas, topographical contour lines).
* **Technical Complexity:** Low-to-Medium (2–3 engineering days).
* **Value Assessment:** **Critical (P0/P1)**. Resolves intellectual property overlap and enhances visual brand differentiation.

### Feature 2: Audio & Dynamic Soundtrack Engine
* **Objective:** Enable creators to export complete videos with integrated background music, vehicle ambient sounds (engine, tires, wind), and spatial sound effects at waypoint popups.
* **Architectural Requirements:**
  - Utilize the Web Audio API (`AudioContext`, `GainNode`, `AudioBufferSourceNode`) synchronized to the deterministic virtual clock.
  - Implement vehicle audio synthesis (procedural pitch modulation tied to real-time kinematics speed $v$).
  - Integrate an audio track encoder (`WebCodecs` AAC or Opus muxing) directly into the MP4 muxing pipeline alongside the video bitstream.
* **Technical Complexity:** Medium (3–5 engineering days).
* **Value Assessment:** **High**. Elevates exported video quality to broadcast standards.

### Feature 3: 100% Offline Vector Tiles & Embedded Routing
* **Objective:** Allow military analysts, field expedition teams, and travelers on airplanes to plan routes and render maps with zero internet access.
* **Architectural Requirements:**
  - Replace live HTTP tile fetching (`tiles.openfreemap.org`) with a local [PMTiles](https://github.com/protomaps/PMTiles) reader reading from a single bundled or user-loaded `.pmtiles` regional archive.
  - Embed a lightweight WebAssembly routing engine (e.g. OSRM compiled to WASM or Valhalla WASM) with offline road networks.
* **Technical Complexity:** High (7–10 engineering days).
* **Value Assessment:** **High** for desktop/enterprise; moderate for casual consumer web users.

### Feature 4: Cloud Sync & Team Storyboarding
* **Objective:** Sync projects seamlessly between iPhone and Mac/Windows desktop, enabling collaborative team review.
* **Architectural Requirements:**
  - Introduce an encrypted cloud storage sync layer (e.g. Supabase, Firebase, or self-hosted S3 + PostgreSQL) backing the local IndexedDB database.
  - Add optimistic conflict resolution (CRDTs or last-write-wins per scene).
* **Technical Complexity:** High (8–12 engineering days).
* **Value Assessment:** **Moderate** (desktop file export `.mapanim` already satisfies single-user backup).

### Feature 5: User-Customizable 3D Models & Vehicle Skins
* **Objective:** Allow users to upload custom `.gltf` / `.glb` models (e.g. their specific car, motorcycle, or brand logo) and bind them to the route.
* **Architectural Requirements:**
  - Integrate `three/examples/jsm/loaders/GLTFLoader` with client-side drag-and-drop validation.
  - Implement automated bounding-box normalization and scale matching to conform custom models to MapLibre world units.
  - Store imported binary assets inside IndexedDB `blob` tables.
* **Technical Complexity:** Medium (4–5 engineering days).
* **Value Assessment:** **High** for power creators and commercial marketing agencies.

### Feature 6: Pro Licensing, Commercial Entitlements & Watermark Control
* **Objective:** Enable commercial monetization via license key activation or In-App Purchase (IAP on iOS), allowing users to legally suppress the watermark or unlock 4K export.
* **Architectural Requirements:**
  - Client-side cryptographic license verification using asymmetric Ed25519 signature checks (offline-capable; no server check-in required).
  - Apple StoreKit 2 integration for iOS native in-app purchases via Capacitor plugin.
  - Watermark toggle logic conditioned on active license state in `videoRecorder.ts`.
* **Technical Complexity:** Low-to-Medium (3–4 engineering days).
* **Value Assessment:** **Critical** for commercial revenue generation.

### Feature 7: Multi-Aspect Social Export & Alpha Video Overlays
* **Objective:** Export tailored formats for social platforms (9:16 vertical TikTok/Reels, 1:1 Instagram, 16:9 YouTube) and export transparent background alpha video (ProRes 4444 / WebM with alpha) so video editors can overlay animated maps onto drone footage.
* **Architectural Requirements:**
  - Aspect ratio switcher decoupling viewport dimensions from render dimensions.
  - Transparent map background mode (clearing vector land/water fills and rendering only the 3D route line, vehicle, and signs over an alpha channel `rgba(0,0,0,0)`).
* **Technical Complexity:** Medium (3–4 engineering days).
* **Value Assessment:** **Very High** for professional video editors and social creators.

### Feature 8: AI-Assisted Smart Itinerary & Tour Generator
* **Objective:** Generate a complete animated travel map project automatically from a text prompt (e.g., *"3-day road trip from Rome to Amalfi Coast with stops in Naples and Pompeii"*) or an uploaded folder of iPhone travel photos.
* **Architectural Requirements:**
  - LLM integration to parse location names into geocoded coordinates via Nominatim/Photon.
  - Automated photo time-clustering: group EXIF timestamps into distinct travel days, automatically creating multi-scene chapters.
* **Technical Complexity:** Medium (4–6 engineering days).
* **Value Assessment:** **High** marketing appeal; highly viral feature.

---

## 6. Feature Examination & Prioritization Matrix

| Feature Candidate | Category | Implementation Effort | Technical Risk | Commercial Value | Recommended Milestone |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **1. Map Themes Redesign** | Branding & Design | Low (2-3 days) | Low | **Critical (P0/P1)** | **v1.3.0 (Immediate)** |
| **6. Pro Licensing & Entitlements** | Monetization | Low-Med (3-4 days) | Low | **Critical (P0/P1)** | **v1.3.0 (Immediate)** |
| **7. Multi-Aspect & Alpha Export** | Video Production | Med (3-4 days) | Low-Med | **Very High (P1)** | **v1.4.0** |
| **2. Audio & Soundtrack Engine** | Multimedia | Med (4-5 days) | Medium | **High (P2)** | **v1.4.0** |
| **5. Custom 3D Model Upload** | Visual Assets | Med (4-5 days) | Low-Med | **High (P2)** | **v1.5.0** |
| **3. Offline PMTiles & Routing** | Offline Architecture | High (7-10 days) | Medium | **High (Enterprise)** | **v2.0.0** |
| **8. AI Smart Itinerary Generator** | AI & Automation | Med (4-6 days) | Medium | **High (Marketing)** | **v2.0.0** |
| **4. Cloud Sync & Collaboration** | Backend Infra | High (8-12 days) | High | **Medium (P3)** | **v2.1.0** |

---

## 7. Architectural Decisions & Non-Negotiable Guidelines

1. **Local-First & Client-Side Execution:** The application must remain fully functional on the client device without requiring mandatory server-side rendering farms.
2. **Deterministic Export Integrity:** All video capture pipelines must advance via the virtual step clock ($dt$), never wall-clock time, ensuring that frame rates remain constant regardless of CPU/GPU throttling.
3. **OpenStreetMap Attribution Compliance:** In accordance with ODbL and commercial data terms, map attribution credits must remain enforced on exported media unless a verified Pro commercial entitlement is active and secondary credit requirements are met.
4. **Stable Baseline Protection:** Architectural updates must never break compatibility with existing `.mapanim` project schemas or regression-test passing baselines established in `v1.2.0`.

---
*Document authoritatively compiled for Map Animator engineering and product leadership.*
