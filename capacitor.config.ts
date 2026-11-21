import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.mapanimator.app',
  appName: 'Map Animator',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
  },
};

export default config;
