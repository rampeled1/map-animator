import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { computeRouteDashArray } from './routeProjection.ts';
import { validateAppConfig } from '../config/config.schema.ts';
import { DEFAULT_APP_CONFIG } from '../config/config.defaults.ts';
import { getAdaptedCanonicalRoute } from './routeAdapter.ts';
import type { CanonicalRoute } from '../types/index.ts';

describe('Route Gap Parameter (Dotted and Dashed Lines)', () => {
  describe('computeRouteDashArray', () => {
    it('returns undefined for solid or undefined route styles', () => {
      assert.equal(computeRouteDashArray('solid', 8, 6, 1), undefined);
      assert.equal(computeRouteDashArray(undefined, 8, 6, 1), undefined);
    });

    it('computes correct SVG dasharray for dotted style with round linecap compensation', () => {
      // For dotted: dash is 0.1, svgGap = (gap * scale) + strokeW
      // strokeW = 6, scale = 1:
      // gap = 2 -> svgGap = 2 + 6 = 8
      assert.equal(computeRouteDashArray('dotted', 6, 2, 1), '0.1 8');
      // gap = 6 (default) -> svgGap = 6 + 6 = 12
      assert.equal(computeRouteDashArray('dotted', 6, 6, 1), '0.1 12');
      // gap = 30 -> svgGap = 30 + 6 = 36
      assert.equal(computeRouteDashArray('dotted', 6, 30, 1), '0.1 36');

      // scale = 2, strokeW = 12:
      // gap = 6 -> G = 6 * 2 = 12, svgGap = 12 + 12 = 24
      assert.equal(computeRouteDashArray('dotted', 12, 6, 2), '0.1 24');
    });

    it('computes correct SVG dasharray for dashed style with round linecap compensation', () => {
      // For dashed: dash is strokeW * 1.8, svgGap = (gap * scale) + strokeW
      // strokeW = 6, scale = 1:
      // dash = 6 * 1.8 = 10.8
      // gap = 2 -> svgGap = 2 + 6 = 8
      assert.equal(computeRouteDashArray('dashed', 6, 2, 1), '10.8 8');
      // gap = 6 (default) -> svgGap = 6 + 6 = 12
      assert.equal(computeRouteDashArray('dashed', 6, 6, 1), '10.8 12');
      // gap = 30 -> svgGap = 30 + 6 = 36
      assert.equal(computeRouteDashArray('dashed', 6, 30, 1), '10.8 36');

      // scale = 1.5, strokeW = 9:
      // dash = 9 * 1.8 = 16.2
      // gap = 10 -> G = 10 * 1.5 = 15, svgGap = 15 + 9 = 24
      assert.equal(computeRouteDashArray('dashed', 9, 10, 1.5), '16.2 24');
    });

    it('falls back safely to default gap of 6px when gap is undefined, NaN, or out of [2, 30]', () => {
      // Undefined gap defaults to 6: svgGap = 6 + 8 = 14
      assert.equal(computeRouteDashArray('dotted', 8, undefined, 1), '0.1 14');
      // NaN gap defaults to 6
      assert.equal(computeRouteDashArray('dotted', 8, NaN, 1), '0.1 14');
      // Below min (gap = 1) defaults to 6
      assert.equal(computeRouteDashArray('dotted', 8, 1, 1), '0.1 14');
      // Above max (gap = 50) defaults to 6
      assert.equal(computeRouteDashArray('dotted', 8, 50, 1), '0.1 14');
      // Dashed fallback
      assert.equal(computeRouteDashArray('dashed', 8, undefined, 1), `${8 * 1.8} 14`);
    });
  });

  describe('validateAppConfig route.gap validation', () => {
    it('accepts valid gap values between 2 and 30', () => {
      const config = JSON.parse(JSON.stringify(DEFAULT_APP_CONFIG));
      config.projectDefaults.route.gap = 15;
      const validated = validateAppConfig(config);
      assert.ok(validated !== null);
      assert.equal(validated.projectDefaults.route.gap, 15);
    });

    it('rounds non-integer gap values and clamps to [2, 30]', () => {
      const config = JSON.parse(JSON.stringify(DEFAULT_APP_CONFIG));
      config.projectDefaults.route.gap = 12.7;
      const validated = validateAppConfig(config);
      assert.ok(validated !== null);
      assert.equal(validated.projectDefaults.route.gap, 13);
    });

    it('defaults to 6 if gap is invalid or missing', () => {
      const config = JSON.parse(JSON.stringify(DEFAULT_APP_CONFIG));
      delete config.projectDefaults.route.gap;
      const validated = validateAppConfig(config);
      assert.ok(validated !== null);
      assert.equal(validated.projectDefaults.route.gap, 6);

      config.projectDefaults.route.gap = -5;
      const validatedNegative = validateAppConfig(config);
      assert.ok(validatedNegative !== null);
      assert.equal(validatedNegative.projectDefaults.route.gap, 6);

      config.projectDefaults.route.gap = 100;
      const validatedTooLarge = validateAppConfig(config);
      assert.ok(validatedTooLarge !== null);
      assert.equal(validatedTooLarge.projectDefaults.route.gap, 6);
    });
  });

  describe('getAdaptedCanonicalRoute gap forwarding', () => {
    it('forwards gap property from CanonicalRoute to adapted Route', () => {
      const canonical: CanonicalRoute = {
        id: 'test-route',
        name: 'Test Journey',
        status: 'idle',
        color: '#ff4d2e',
        width: 8,
        style: 'dashed',
        gap: 16,
        stops: [],
        segments: [],
        calculatedGeometry: [{ lng: 10, lat: 20 }],
      };
      const adapted = getAdaptedCanonicalRoute(canonical);
      assert.equal(adapted.gap, 16);
      assert.equal(adapted.style, 'dashed');
    });

    it('preserves undefined gap when canonical route has no gap property', () => {
      const canonical: CanonicalRoute = {
        id: 'legacy-route',
        name: 'Legacy Journey',
        status: 'idle',
        color: '#3b82f6',
        width: 6,
        style: 'dotted',
        stops: [],
        segments: [],
        calculatedGeometry: [],
      };
      const adapted = getAdaptedCanonicalRoute(canonical);
      assert.equal(adapted.gap, undefined);
    });
  });
});
