/**
 * routeProjection.ts
 *
 * Perspective-safe near-plane frustum projection for SVG routes (Option A).
 * Guarantees that points behind the camera eye plane (w <= 0.05) are clipped at the near plane
 * and split into independent subpaths with disjoint M commands, preventing inverted diagonal line artifacts.
 */

import maplibregl from 'maplibre-gl';

export interface OptionARouteProjection {
  d: string;
  startDotPos: [number, number] | null;
  tipPos: [number, number] | null;
  headAngle: number;
}

/**
 * Calculates the homogeneous clip-space w coordinate for a geographic point.
 * In MapLibre's camera projection:
 * - w > 0.05 indicates the point is strictly in front of the camera's near clipping plane.
 * - w <= 0.05 indicates the point is behind the camera eye plane or within the near clip singularity zone.
 */
export function getCameraClipW(
  mapInstance: maplibregl.Map,
  lng: number,
  lat: number,
  ele: number = 0
): number {
  const tr = (mapInstance as any).transform;
  if (!tr || !tr._pixelMatrix) return 1.0;
  const m = tr._pixelMatrix;
  const ws = tr.worldSize || 1;
  const mc = maplibregl.MercatorCoordinate.fromLngLat([lng, lat], ele);
  const x = mc.x * ws;
  const y = mc.y * ws;
  const z = mc.z * ws;
  return m[3] * x + m[7] * y + m[11] * z + m[15];
}

/**
 * Computes perspective-safe near-plane frustum projection for SVG routes (Option A).
 */
export function computeOptionARouteProjection(
  map: maplibregl.Map,
  currentPoints: { lng: number; lat: number; ele?: number }[],
  fallbackHeadingDeg: number = 0
): OptionARouteProjection {
  const W_NEAR_MIN = 0.05;
  const projectedSubpaths: [number, number][][] = [];
  let currentProjSegment: [number, number][] = [];
  let lastPx = -9999;
  let lastPy = -9999;

  if (currentPoints.length === 1) {
    const w0 = getCameraClipW(map, currentPoints[0].lng, currentPoints[0].lat, currentPoints[0].ele || 0);
    if (w0 > W_NEAR_MIN) {
      const p = map.project([currentPoints[0].lng, currentPoints[0].lat]);
      currentProjSegment.push([p.x, p.y]);
      projectedSubpaths.push(currentProjSegment);
    }
  } else if (currentPoints.length > 1) {
    for (let i = 0; i < currentPoints.length - 1; i++) {
      const p0 = currentPoints[i];
      const p1 = currentPoints[i + 1];
      const w0 = getCameraClipW(map, p0.lng, p0.lat, p0.ele || 0);
      const w1 = getCameraClipW(map, p1.lng, p1.lat, p1.ele || 0);

      if (w0 > W_NEAR_MIN && w1 > W_NEAR_MIN) {
        if (currentProjSegment.length === 0) {
          const pr0 = map.project([p0.lng, p0.lat]);
          currentProjSegment.push([pr0.x, pr0.y]);
          lastPx = pr0.x;
          lastPy = pr0.y;
        }
        const pr1 = map.project([p1.lng, p1.lat]);
        if (Math.abs(pr1.x - lastPx) >= 1.5 || Math.abs(pr1.y - lastPy) >= 1.5 || i === currentPoints.length - 2) {
          currentProjSegment.push([pr1.x, pr1.y]);
          lastPx = pr1.x;
          lastPy = pr1.y;
        }
      } else if (w0 <= W_NEAR_MIN && w1 > W_NEAR_MIN) {
        if (currentProjSegment.length > 0) {
          projectedSubpaths.push(currentProjSegment);
          currentProjSegment = [];
        }
        const t = Math.max(0, Math.min(1, (W_NEAR_MIN - w0) / (w1 - w0)));
        const clippedLng = p0.lng + t * (p1.lng - p0.lng);
        const clippedLat = p0.lat + t * (p1.lat - p0.lat);
        const cp = map.project([clippedLng, clippedLat]);
        const pr1 = map.project([p1.lng, p1.lat]);

        currentProjSegment.push([cp.x, cp.y]);
        currentProjSegment.push([pr1.x, pr1.y]);
        lastPx = pr1.x;
        lastPy = pr1.y;
      } else if (w0 > W_NEAR_MIN && w1 <= W_NEAR_MIN) {
        if (currentProjSegment.length === 0) {
          const pr0 = map.project([p0.lng, p0.lat]);
          currentProjSegment.push([pr0.x, pr0.y]);
        }
        const t = Math.max(0, Math.min(1, (W_NEAR_MIN - w0) / (w1 - w0)));
        const clippedLng = p0.lng + t * (p1.lng - p0.lng);
        const clippedLat = p0.lat + t * (p1.lat - p0.lat);
        const cp = map.project([clippedLng, clippedLat]);

        currentProjSegment.push([cp.x, cp.y]);
        projectedSubpaths.push(currentProjSegment);
        currentProjSegment = [];
        lastPx = -9999;
        lastPy = -9999;
      } else {
        if (currentProjSegment.length > 0) {
          projectedSubpaths.push(currentProjSegment);
          currentProjSegment = [];
          lastPx = -9999;
          lastPy = -9999;
        }
      }
    }

    if (currentProjSegment.length > 0) {
      projectedSubpaths.push(currentProjSegment);
    }
  }

  const d = projectedSubpaths
    .filter((sub) => sub.length >= 2)
    .map((sub) =>
      sub.map((p, idx) => `${idx ? 'L' : 'M'}${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join('')
    )
    .join(' ');

  let headAngle = 0;
  let tipPos: [number, number] | null = null;
  if (projectedSubpaths.length > 0) {
    const lastSub = projectedSubpaths[projectedSubpaths.length - 1];
    if (lastSub.length >= 2) {
      const tip = lastSub[lastSub.length - 1];
      const prev = lastSub[lastSub.length - 2];
      headAngle = (Math.atan2(tip[1] - prev[1], tip[0] - prev[0]) * 180) / Math.PI;
      tipPos = tip;
    } else if (lastSub.length === 1) {
      tipPos = lastSub[0];
      headAngle = fallbackHeadingDeg - map.getBearing() - 90;
    }
  }

  const wStart =
    currentPoints.length > 0
      ? getCameraClipW(map, currentPoints[0].lng, currentPoints[0].lat, currentPoints[0].ele || 0)
      : 0;
  const startDotPos: [number, number] | null =
    wStart > W_NEAR_MIN && currentPoints.length > 0
      ? (() => {
          const sp = map.project([currentPoints[0].lng, currentPoints[0].lat]);
          return [sp.x, sp.y] as [number, number];
        })()
      : null;

  return { d, startDotPos, tipPos, headAngle };
}

/**
 * Converts a 3D marker position `(lng, lat, mercatorZ)` (where `mercatorZ` is in normalized
 * Web Mercator Z coordinate units `coord.z`, matching `CatmullRom3DPath.sample().worldPoint[2]`)
 * into the exact ground-equivalent `[lng, lat]` where the camera perspective ray through the 3D
 * marker intersects the `Z = 0` ground plane (`maplibre-gl@^5.1.1`).
 *
 * When `mercatorZ === 0` (2D mode or ground 3D mode), returns `markerLngLat` unchanged.
 */
export function computeGroundEquivalentLngLat(params: {
  centerLngLat: [number, number];
  markerLngLat: [number, number];
  mercatorZ?: number;
  zoom: number;
  pitchDeg: number;
  bearingDeg: number;
  viewportHeight: number;
}): [number, number] {
  const {
    centerLngLat,
    markerLngLat,
    mercatorZ = 0,
    zoom,
    pitchDeg,
    bearingDeg,
    viewportHeight,
  } = params;
  if (!Number.isFinite(mercatorZ) || Math.abs(mercatorZ) <= 1e-12) {
    return markerLngLat;
  }

  const mcC = maplibregl.MercatorCoordinate.fromLngLat(centerLngLat, 0);
  const mcP = maplibregl.MercatorCoordinate.fromLngLat(markerLngLat, 0);
  const S = 512 * Math.pow(2, zoom);
  const d = 1.5 * Math.max(1, viewportHeight);
  const theta = (pitchDeg * Math.PI) / 180;
  const psi = (bearingDeg * Math.PI) / 180;

  const dX = (mcP.x - mcC.x) * S;
  const dY = (mcP.y - mcC.y) * S;
  const dCosTheta = d * Math.cos(theta);
  const dSinTheta = d * Math.sin(theta);
  // Clamp effective pixel altitude Z below 0.75 * d * cos(theta) so marker never crosses behind camera eye plane at close zoom
  const Z = Math.max(-0.75 * dCosTheta, Math.min(0.75 * dCosTheta, mercatorZ * S));

  const cosPsi = Math.cos(psi);
  const sinPsi = Math.sin(psi);
  const x1 = dX * cosPsi + dY * sinPsi;
  const y1 = -dX * sinPsi + dY * cosPsi;

  const denom = Math.max(1, dCosTheta - Z);
  const lam = dCosTheta / denom;

  const x1Eq = lam * x1;
  const y1Eq = dSinTheta + lam * (y1 - dSinTheta);

  const mcEqX = Math.max(0, Math.min(1, mcC.x + (x1Eq * cosPsi - y1Eq * sinPsi) / S));
  const mcEqY = Math.max(0, Math.min(1, mcC.y + (x1Eq * sinPsi + y1Eq * cosPsi) / S));
  const ll = new maplibregl.MercatorCoordinate(mcEqX, mcEqY, 0).toLngLat();
  return [ll.lng, ll.lat];
}

/**
 * Projects a 2D or 3D route marker onto screen pixel coordinates `(x, y)` using
 * public MapLibre APIs (`map.project`, `MercatorCoordinate`, camera getters).
 *
 * `mercatorZ` is in normalized Web Mercator Z coordinate units (`kinematics.worldPoint[2]`).
 */
export function projectMarkerToScreen(
  map: Pick<
    maplibregl.Map,
    'project' | 'getCenter' | 'getZoom' | 'getPitch' | 'getBearing'
  >,
  markerLngLat: [number, number],
  mercatorZ: number = 0,
  viewportHeight: number = 720
): { x: number; y: number; groundEquivalentLngLat: [number, number] } {
  const c = map.getCenter();
  const groundEquivalentLngLat = computeGroundEquivalentLngLat({
    centerLngLat: [c.lng, c.lat],
    markerLngLat,
    mercatorZ,
    zoom: map.getZoom(),
    pitchDeg: map.getPitch(),
    bearingDeg: map.getBearing(),
    viewportHeight,
  });
  const pt = map.project(groundEquivalentLngLat);
  return { x: pt.x, y: pt.y, groundEquivalentLngLat };
}

export interface MapProjectionAdapterTarget {
  project: (lnglat: [number, number]) => { x: number; y: number };
  unproject: (point: [number, number]) => { lng: number; lat: number };
  jumpTo: (options: {
    center?: [number, number];
    zoom?: number;
    pitch?: number;
    bearing?: number;
  }) => unknown;
  getCenter: () => { lng: number; lat: number };
  getZoom: () => number;
  getPitch: () => number;
  getBearing: () => number;
}

/**
 * Authoritatively verifies that the projected 2D or 3D marker lies within the anisotropic
 * elliptical safe screen region (`Rx = safeRatio * frame.width`, `Ry = safeRatio * frame.height`)
 * using MapLibre's public `map.project` and `map.unproject`, and applies a one-step exact
 * Mercator translation correction if `rho > 1.0`.
 */
export function enforceSafeScreenTetherOnMap(params: {
  map: MapProjectionAdapterTarget;
  center: [number, number];
  zoom: number;
  pitch: number;
  bearing: number;
  markerLngLat: [number, number];
  mercatorZ?: number;
  frame: { x: number; y: number; width: number; height: number };
  safeRatio?: number;
}): {
  center: [number, number];
  screenX: number;
  screenY: number;
  rho: number;
  corrected: boolean;
} {
  const {
    map,
    center,
    zoom,
    pitch,
    bearing,
    markerLngLat,
    mercatorZ = 0,
    frame,
    safeRatio = 0.18,
  } = params;

  const frameW = Math.max(1, frame.width);
  const frameH = Math.max(1, frame.height);
  const u0 = frame.x + frameW / 2;
  const v0 = frame.y + frameH / 2;
  const rx = Math.max(1, safeRatio * frameW);
  const ry = Math.max(1, safeRatio * frameH);

  map.jumpTo({ center, zoom, pitch, bearing });

  // Guard against behind-camera near-plane inversion: if marker is behind camera, center on marker directly
  const clipW = getCameraClipW(map as any, markerLngLat[0], markerLngLat[1], 0);
  if (Number.isFinite(clipW) && clipW <= 0.05) {
    map.jumpTo({ center: markerLngLat, zoom, pitch, bearing });
    const fallbackProj = projectMarkerToScreen(map as any, markerLngLat, mercatorZ, frameH);
    return {
      center: markerLngLat,
      screenX: fallbackProj.x,
      screenY: fallbackProj.y,
      rho: Math.hypot((fallbackProj.x - u0) / rx, (fallbackProj.y - v0) / ry),
      corrected: true,
    };
  }

  const proj = projectMarkerToScreen(map as any, markerLngLat, mercatorZ, frameH);
  const du = proj.x - u0;
  const dv = proj.y - v0;
  const rho = Math.hypot(du / rx, dv / ry);

  if (!Number.isFinite(rho) || rho <= 1.0) {
    return {
      center,
      screenX: proj.x,
      screenY: proj.y,
      rho: Number.isFinite(rho) ? rho : 0,
      corrected: false,
    };
  }

  // One-step exact Web Mercator translation correction using public map.unproject
  // Account for 3D ray magnification factor lambda_ray = d*cos(theta) / (d*cos(theta) - Z_eff)
  const S = 512 * Math.pow(2, zoom);
  const d = 1.5 * frameH;
  const theta = (pitch * Math.PI) / 180;
  const dCosTheta = d * Math.cos(theta);
  const Z = Math.max(-0.75 * dCosTheta, Math.min(0.75 * dCosTheta, mercatorZ * S));
  const lam = dCosTheta / Math.max(1, dCosTheta - Z);

  const scale = 0.995 / rho;
  const uTarget = u0 + du * scale;
  const vTarget = v0 + dv * scale;

  const llMarkerGround = proj.groundEquivalentLngLat;
  const llTargetGround = map.unproject([uTarget, vTarget]);

  const mcC0 = maplibregl.MercatorCoordinate.fromLngLat(center, 0);
  const mcMarker = maplibregl.MercatorCoordinate.fromLngLat(llMarkerGround, 0);
  const mcTarget = maplibregl.MercatorCoordinate.fromLngLat(
    [llTargetGround.lng, llTargetGround.lat],
    0
  );

  const mcCorrectedX = Math.max(
    0,
    Math.min(1, mcC0.x + (mcMarker.x - mcTarget.x) / lam)
  );
  const mcCorrectedY = Math.max(
    0,
    Math.min(1, mcC0.y + (mcMarker.y - mcTarget.y) / lam)
  );
  const llCorrected = new maplibregl.MercatorCoordinate(
    mcCorrectedX,
    mcCorrectedY,
    0
  ).toLngLat();
  const correctedCenter: [number, number] = [llCorrected.lng, llCorrected.lat];

  map.jumpTo({ center: correctedCenter, zoom, pitch, bearing });
  const verified = projectMarkerToScreen(map as any, markerLngLat, mercatorZ, frameH);
  const verifiedRho = Math.hypot((verified.x - u0) / rx, (verified.y - v0) / ry);

  return {
    center: correctedCenter,
    screenX: verified.x,
    screenY: verified.y,
    rho: verifiedRho,
    corrected: true,
  };
}

/**
 * Computes SVG strokeDasharray for route line styles ('dashed' | 'dotted'),
 * compensating for strokeLinecap="round" so the visible empty gap matches gapPx * scale.
 */
export function computeRouteDashArray(
  style: 'solid' | 'dashed' | 'dotted' | undefined,
  strokeW: number,
  gapPx: number | undefined,
  scale: number
): string | undefined {
  if (style !== 'dashed' && style !== 'dotted') {
    return undefined;
  }
  const effectiveGap =
    typeof gapPx === 'number' && Number.isFinite(gapPx) && gapPx >= 2 && gapPx <= 30
      ? gapPx
      : 6;
  const G = effectiveGap * scale;
  const svgGap = G + strokeW;

  if (style === 'dashed') {
    return `${strokeW * 1.8} ${svgGap}`;
  }
  return `0.1 ${svgGap}`;
}

