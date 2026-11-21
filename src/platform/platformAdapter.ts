import { Capacitor } from '@capacitor/core';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';

export interface DesktopAppInfo {
  isDesktop: true;
  appName: string;
  appVersion: string;
  electronVersion: string;
  chromeVersion: string;
  nodeVersion: string;
  platform: string;
  arch: string;
  userDataPath: string;
  sessionDataPath: string;
  origin: string;
}

export interface MapAnimatorDesktopBridge {
  getAppInfo: () => Promise<DesktopAppInfo>;
  openExternal: (url: string) => Promise<boolean>;
  showOpenDialog: (options?: {
    title?: string;
    multiple?: boolean;
    filters?: Array<{ name: string; extensions: string[] }>;
  }) => Promise<{ canceled: boolean; files: Array<{ name: string; bytes: Uint8Array }> }>;
  showSaveDialog: (options: {
    title?: string;
    defaultName?: string;
    bytes: Uint8Array;
  }) => Promise<{ canceled: boolean; savedName?: string }>;
  setExportActive?: (active: boolean) => Promise<boolean>;
}

declare global {
  interface Window {
    mapAnimatorDesktop?: MapAnimatorDesktopBridge;
  }
}

export function isDesktopEnvironment(): boolean {
  return typeof window !== 'undefined' && Boolean(window.mapAnimatorDesktop);
}

export async function getDesktopInfo(): Promise<DesktopAppInfo | null> {
  if (!isDesktopEnvironment()) return null;
  return window.mapAnimatorDesktop!.getAppInfo();
}

export function openExternalUrl(url: string): void {
  if (typeof window === 'undefined') return;
  if (window.mapAnimatorDesktop?.openExternal) {
    void window.mapAnimatorDesktop.openExternal(url).catch(() => {
      window.open(url, '_blank', 'noopener,noreferrer');
    });
    return;
  }
  window.open(url, '_blank', 'noopener,noreferrer');
}

export function notifyDesktopExportActive(active: boolean): void {
  if (typeof window === 'undefined') return;
  if (window.mapAnimatorDesktop?.setExportActive) {
    void window.mapAnimatorDesktop.setExportActive(Boolean(active)).catch(() => {});
  }
}

export function isNativeMobile(): boolean {
  return typeof window !== 'undefined' && Capacitor.isNativePlatform();
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = reader.result as string;
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.substring(commaIdx + 1) : result);
    };
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

/**
 * Universal export saver.
 * - On Native Mobile (iOS/Android): invokes native Share Sheet (enabling Save Video to Photos or Files)
 * - On Web & Desktop: retains standard instant browser download
 */
export async function saveExportedBlob(blob: Blob, filename: string): Promise<boolean> {
  if (isNativeMobile()) {
    // 1. Try standard Web Share with File first (zero extra memory overhead)
    try {
      const file = new File([blob], filename, { type: blob.type || 'video/mp4' });
      if (typeof navigator !== 'undefined' && typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })) {
        await navigator.share({
          files: [file],
          title: filename,
        });
        return true;
      }
    } catch (err: any) {
      if (err?.name === 'AbortError') return true; // User dismissed share sheet
    }

    // 2. Fallback: write to native cache and open iOS Share Sheet with file:// URL
    try {
      const base64Data = await blobToBase64(blob);
      const writeResult = await Filesystem.writeFile({
        path: filename,
        data: base64Data,
        directory: Directory.Cache,
      });

      await Share.share({
        title: filename,
        url: writeResult.uri,
      });
      return true;
    } catch (err: any) {
      if (err?.name === 'AbortError') return true;
      console.warn('Native mobile share failed, falling back to download anchor:', err);
    }
  }

  // Exact standard browser / desktop behavior
  if (typeof document !== 'undefined') {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }
  return true;
}

