import type { AppConfig, TitleFontsConfig, WebsiteConfig } from './config.types.ts';

export const DEFAULT_TITLE_FONTS_CONFIG: TitleFontsConfig = {
  schemaVersion: 1,
  fonts: [
    {
      id: 'jakarta',
      name: 'Plus Jakarta Sans',
      family: 'Plus Jakarta Sans',
      category: 'sans-serif',
      sample: 'Modern Travel',
      weights: [600, 700, 800],
      defaultWeight: 800,
      license: 'SIL OFL',
      source: { type: 'google-fonts' },
      enabled: true,
    },
    {
      id: 'inter',
      name: 'Inter',
      family: 'Inter',
      category: 'sans-serif',
      sample: 'Clean Editorial',
      weights: [400, 500, 600, 700],
      defaultWeight: 700,
      license: 'SIL OFL',
      source: { type: 'google-fonts' },
      enabled: true,
    },
    {
      id: 'bebas',
      name: 'Bebas Neue',
      family: 'Bebas Neue',
      category: 'display',
      sample: 'CINEMATIC TITLE',
      weights: [400],
      defaultWeight: 400,
      license: 'SIL OFL',
      source: { type: 'google-fonts' },
      enabled: true,
    },
    {
      id: 'playfair',
      name: 'Playfair Display',
      family: 'Playfair Display',
      category: 'serif',
      sample: 'Classic Journey',
      weights: [600, 700, 800],
      defaultWeight: 700,
      license: 'SIL OFL',
      source: { type: 'google-fonts' },
      enabled: true,
    },
    {
      id: 'caveat',
      name: 'Caveat',
      family: 'Caveat',
      category: 'handwriting',
      sample: 'Handwritten Note',
      weights: [600, 700],
      defaultWeight: 700,
      license: 'SIL OFL',
      source: { type: 'google-fonts' },
      enabled: true,
    },
    {
      id: 'jetbrains',
      name: 'JetBrains Mono',
      family: 'JetBrains Mono',
      category: 'monospace',
      sample: 'EXPEDITION 01',
      weights: [500, 700],
      defaultWeight: 700,
      license: 'SIL OFL',
      source: { type: 'google-fonts' },
      enabled: true,
    },
  ],
};

export const DEFAULT_WEBSITE_CONFIG: WebsiteConfig = {
  schemaVersion: 1,
  brand: {
    name: 'Map Animator',
    tagline: 'Turn Your Journeys Into Cinematic Stories.',
  },
  navigation: {
    links: [
      { label: 'Learn How It Works', href: '#how-it-works' },
      { label: 'Explore Features', href: '#features' },
      { label: 'See Examples', href: '#showcase' },
      { label: 'Your Projects', href: '#launchpad' },
    ],
    primaryCta: 'Start Creating',
  },
  hero: {
    headlinePrefix: 'Turn Your Journeys Into',
    headlineHighlight: 'Cinematic Stories.',
    subtitle:
      'Create beautiful animated travel maps, bring your photos into the journey, and export videos ready to share.',
    primaryCta: 'Start Creating',
    secondaryCta: 'Watch a Demo',
    demoVideoSrc: 'https://mapanimator.baldinger.se/assets/demo-ComxO6Fi.mp4',
    demoVideoPoster: 'https://mapanimator.baldinger.se/assets/demo-poster-D6u-3mkb.jpg',
  },
  howItWorks: {
    sectionTitle: 'How It Works',
    subtitle: 'Transform your travels into high-quality videos in three easy steps.',
    steps: [
      {
        number: '01',
        title: 'Create Your Journey',
        description:
          'Add your starting point, destinations, and intermediate stops using automated road calculation or custom Free Mode drawing.',
        badgeText: 'Route Creation',
      },
      {
        number: '02',
        title: 'Customize and Animate',
        description:
          'Choose transportation modes, 3D camera angles, photos along the route, and clear two-line stop labels.',
        badgeText: 'Visual Styling',
      },
      {
        number: '03',
        title: 'Export and Share',
        description:
          'Preview your journey with frame-accurate scrubbing, then export crisp Full HD video in 16:9, 9:16, or 1:1 aspect ratios.',
        badgeText: 'Video Export',
      },
    ],
  },
  features: {
    sectionTitle: 'Everything for Travel Storytelling',
    subtitle:
      'A complete toolkit designed specifically for travel vloggers, creators, and adventurers.',
    items: [
      {
        id: 'animated-routes',
        title: 'Animated Travel Routes',
        description:
          'Smooth animated line progression with configurable segment speeds, Chaikin smoothing, and pause controls.',
        iconName: 'route',
      },
      {
        id: 'transportation-styles',
        title: 'Multiple Transportation Styles',
        description:
          'Distinctive styles for Car, Walking, Airplane, Boat, and Train with 3D vehicle markers and realistic flight arcs.',
        iconName: 'transport',
      },
      {
        id: 'map-styles',
        title: 'Customizable Map Styles',
        description:
          'High-resolution Satellite imagery, 3D Terrain, Outdoor, Dark, and Light vector map themes.',
        iconName: 'layers',
      },
      {
        id: '3d-terrain',
        title: '3D Terrain & Camera Movement',
        description:
          'Realistic elevation hillshading with dynamic camera tracking, pitch angles, and smooth cinematic transitions.',
        iconName: 'mountain',
      },
      {
        id: 'photos-timeline',
        title: 'Photos Along the Journey',
        description:
          'Automatic EXIF GPS photo placement along the route with sequential display cards timed to your journey.',
        iconName: 'camera',
      },
      {
        id: 'stop-labels',
        title: 'Titles & Stop Labels',
        description:
          'Clean, centered stop name pills with automatic two-line wrapping for long locations and boundary protection.',
        iconName: 'tag',
      },
      {
        id: 'video-previews',
        title: 'Real-Time Video Previews',
        description:
          'Instant in-browser preview playback with timeline scrubbing, authoritative duration controls, and scene switching.',
        iconName: 'play',
      },
      {
        id: 'aspect-export',
        title: 'Multi-Aspect Video Export',
        description:
          'Direct in-browser canvas recording to MP4/WebM in 16:9 Landscape, 9:16 Vertical, and 1:1 Square at 1080p Full HD.',
        iconName: 'aspect',
      },
    ],
  },
  showcase: {
    sectionTitle: 'Export Ready for Any Screen',
    subtitle: 'Download videos tailored to your destination platform at Full HD 1080p resolution.',
    aspects: [
      {
        ratio: '16:9',
        name: 'Landscape',
        resolution: '1920 × 1080',
        intendedFor: 'YouTube, desktop video players, and widescreen presentations',
      },
      {
        ratio: '9:16',
        name: 'Vertical',
        resolution: '1080 × 1920',
        intendedFor: 'Instagram Reels, YouTube Shorts, and TikTok stories',
      },
      {
        ratio: '1:1',
        name: 'Square',
        resolution: '1080 × 1080',
        intendedFor: 'Social media feeds and embedded posts',
      },
    ],
  },
  whyUs: {
    sectionTitle: 'Why Creators Choose Map Animator',
    subtitle: 'Built from the ground up for travel video production without complex 3D software.',
    reasons: [
      {
        title: 'Stored Locally in Your Browser',
        description:
          'Projects and imported photos are stored locally on your device in browser IndexedDB. No account creation required.',
      },
      {
        title: 'Integrated Storytelling Workflow',
        description:
          'From route calculation and Free Mode drawing to 3D elevation and photo sequencing, everything happens in one application.',
      },
      {
        title: 'Production-Grade 1080p Export',
        description:
          'Export high-bitrate video streams ready to drop directly into Premiere Pro, Final Cut Pro, DaVinci Resolve, or CapCut.',
      },
    ],
  },
  responsive: {
    sectionTitle: 'Crafted for Any Screen',
    subtitle: 'From wide desktop editing to responsive on-the-go viewing.',
    devices: [
      {
        name: 'Desktop (1440px+)',
        highlight: 'Full multi-stage editing workspace with side drawer and 3D preview map.',
      },
      {
        name: 'Tablet (768px – 1024px)',
        highlight: 'Fluid adaptive panels and touch-friendly controls.',
      },
      {
        name: 'Mobile (320px – 767px)',
        highlight: 'Bottom-sheet navigation and clear step progression.',
      },
    ],
  },
  finalCta: {
    headline: 'Your Journey, Brought to Life.',
    subtitle: 'Start mapping your route today. Free in your browser, no registration required.',
    buttonText: 'Start Creating',
  },
  footer: {
    copyright: '© 2026 Map Animator. All rights reserved.',
    attribution: 'Maps © OpenStreetMap contributors · OpenMapTiles · OpenFreeMap',
  },
};

export const DEFAULT_APP_CONFIG: AppConfig = {
  schemaVersion: 1,
  projectDefaults: {
    durationSec: 40,
    durationPreset: 40,
    aspectRatio: '16:9',
    size: 1080,
    fps: 30,
    includeMapCredit: true,
    camera: {
      preset: 'whole_tour',
      smoothness: 0.5,
      pitch: 10,
    },
    route: {
      color: '#ff4d2e',
      width: 8,
      style: 'solid',
      gap: 6,
    },
    scene: {
      holdStartSec: 1,
      holdEndSec: 2,
      mapThemeId: 'liberty',
    },
    overlays: {
      showDistance: true,
      showAltitude: false,
      showSpeed: false,
      showElevationProfile: false,
      showCompass: true,
      unit: 'metric',
      theme: 'dark',
    },
  },
  editorOptions: {
    aspectRatios: ['16:9', '9:16', '1:1'],
    resolutions: [480, 720, 1080, 1440, 2160],
    frameRates: [24, 25, 30, 50, 60],
    durationPresetsSec: [20, 40, 60],
  },
  limits: {
    duration: {
      minSec: 5,
      maxSec: 300,
    },
    maxPhotosPerScene: 10,
  },
};
