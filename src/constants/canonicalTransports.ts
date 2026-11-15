import type { CanonicalTransportType } from '../types/index.ts';
import type { SnapProfile } from '../utils/roadRouter.ts';

export interface CanonicalTransportMeta {
  id: CanonicalTransportType;
  label: string;
  snap: SnapProfile;
  engine: 'osrm' | 'free';
  routingDescription: string;
  legacy?: boolean;
}

export const CANONICAL_TRANSPORTS: CanonicalTransportMeta[] = [
  { id: 'car', label: 'Car', snap: 'driving', engine: 'osrm', routingDescription: 'Follow Roads' },
  { id: 'walking', label: 'Walk', snap: 'walking', engine: 'osrm', routingDescription: 'Follow Paths' },
  { id: 'boat', label: 'Boat', snap: 'off', engine: 'free', routingDescription: 'Free Mode (Sea)' },
  { id: 'train', label: 'Train', snap: 'off', engine: 'free', routingDescription: 'Free Mode (Rail)' },
  { id: 'plane', label: 'Airplane', snap: 'off', engine: 'free', routingDescription: 'Free Mode (Flight Arc)' },
  { id: 'bike', label: 'Bike', snap: 'cycling', engine: 'osrm', routingDescription: 'Follow Bike Routes', legacy: true },
];

export const STANDARD_CANONICAL_TRANSPORTS: CanonicalTransportMeta[] =
  CANONICAL_TRANSPORTS.filter((t) => !t.legacy);

export function isLegacyTransport(t?: CanonicalTransportType | string): boolean {
  return t === 'bike';
}

export function getRoutingProfileForTransport(t: CanonicalTransportType): 'driving' | 'cycling' | 'foot' | 'direct' {
  if (t === 'car') return 'driving';
  if (t === 'walking') return 'foot';
  if (t === 'bike') return 'cycling';
  return 'direct';
}
