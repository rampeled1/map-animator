export interface MapCreditConfig {
  text: string;
  textColor: string;
  backgroundColor: string;
}

export const REQUIRED_MAP_ATTRIBUTION = 'Map data © OpenStreetMap contributors, MapLibre';

const LEGACY_INCOMPLETE_ATTRIBUTIONS = new Set([
  '© openstreetmap contributors · maplibre',
  '© openstreetmap contributors, maplibre',
]);

export const DEFAULT_MAP_CREDIT_CONFIG: Readonly<MapCreditConfig> = {
  text: REQUIRED_MAP_ATTRIBUTION,
  textColor: '#FFFFFF',
  backgroundColor: 'rgba(51, 65, 85, 0.88)',
};

/**
 * Resolves Map Credit configuration with safe defaults and guarantees required
 * map-provider attribution text is never accidentally omitted or blanked out.
 * Legacy saved projects with the previous incomplete default text are upgraded
 * to the complete attribution string without overwriting custom attributions.
 */
export function resolveMapCreditConfig(
  override?: Partial<MapCreditConfig> | null
): MapCreditConfig {
  const rawText = typeof override?.text === 'string' ? override.text.trim() : '';
  const isLegacyIncomplete = LEGACY_INCOMPLETE_ATTRIBUTIONS.has(rawText.toLowerCase());
  const hasProviderAttribution =
    !isLegacyIncomplete &&
    rawText.length > 0 &&
    rawText.toLowerCase().includes('openstreetmap');
  const text = isLegacyIncomplete
    ? REQUIRED_MAP_ATTRIBUTION
    : hasProviderAttribution
    ? rawText
    : rawText.length > 0
    ? `${rawText} · ${REQUIRED_MAP_ATTRIBUTION}`
    : DEFAULT_MAP_CREDIT_CONFIG.text;

  const textColor =
    typeof override?.textColor === 'string' && override.textColor.trim().length > 0
      ? override.textColor.trim()
      : DEFAULT_MAP_CREDIT_CONFIG.textColor;

  const backgroundColor =
    typeof override?.backgroundColor === 'string' && override.backgroundColor.trim().length > 0
      ? override.backgroundColor.trim()
      : DEFAULT_MAP_CREDIT_CONFIG.backgroundColor;

  return { text, textColor, backgroundColor };
}
