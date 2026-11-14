import type { StepId } from '../types/index.ts';

export interface RouteStopInput {
  id: string;
  query: string;
  selectedPlace?: { lng: number; lat: number; name: string } | null;
}

export interface RouteStopValidationResult {
  valid: boolean;
  missingStart: boolean;
  missingFinish: boolean;
  missingIntermediateIndices: number[];
  message: string | null;
}

/**
 * Validates that a route / new project has both a start and finish destination
 * (and no empty intermediate stops) before geocoding or route calculation starts.
 */
export function validateRouteStops(stops: RouteStopInput[]): RouteStopValidationResult {
  if (!stops || stops.length < 2) {
    return {
      valid: false,
      missingStart: true,
      missingFinish: true,
      missingIntermediateIndices: [],
      message: 'Start and finish destinations are required to create a route.',
    };
  }

  const missingStart = !stops[0]?.query?.trim();
  const missingFinish = !stops[stops.length - 1]?.query?.trim();
  const missingIntermediateIndices: number[] = [];

  for (let i = 1; i < stops.length - 1; i++) {
    if (!stops[i]?.query?.trim()) {
      missingIntermediateIndices.push(i);
    }
  }

  if (missingStart && missingFinish) {
    return {
      valid: false,
      missingStart: true,
      missingFinish: true,
      missingIntermediateIndices,
      message: 'Start and finish destinations are required to create a route.',
    };
  }

  if (missingStart) {
    return {
      valid: false,
      missingStart: true,
      missingFinish: false,
      missingIntermediateIndices,
      message: 'Start destination is required. Please enter a start location.',
    };
  }

  if (missingFinish) {
    return {
      valid: false,
      missingStart: false,
      missingFinish: true,
      missingIntermediateIndices,
      message: 'Finish destination is required. Please enter a finish location.',
    };
  }

  if (missingIntermediateIndices.length > 0) {
    const firstIdx = missingIntermediateIndices[0];
    return {
      valid: false,
      missingStart: false,
      missingFinish: false,
      missingIntermediateIndices,
      message: `Stop #${firstIdx + 1} is empty. Please enter a location or remove it.`,
    };
  }

  return {
    valid: true,
    missingStart: false,
    missingFinish: false,
    missingIntermediateIndices: [],
    message: null,
  };
}

/**
 * In Plan/Route mode when Quick Route Preview is idle, returns 1 so the static
 * SVG route path renders the complete route without altering playback progress.
 */
export function resolveStaticRouteProgress(
  currentStep: StepId,
  isQuickPreviewActive: boolean,
  playbackProgress: number
): number {
  if (currentStep === 'route' && !isQuickPreviewActive) {
    return 1;
  }
  return playbackProgress;
}
