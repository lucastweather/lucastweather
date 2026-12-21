import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { buildDailyForecastFromHourly, precipToRainCode } from './ensemble.server.ts';

describe('buildDailyForecastFromHourly', () => {
  it('derives daily forecast rows from the hourly trace and respects the 10/16 day plan horizon', () => {
    const base = new Date('2026-01-01T00:00:00Z').getTime();
    const hourly = Array.from({ length: 20 * 24 }, (_, index) => {
      const timeMs = base + index * 60 * 60 * 1000;
      const temp = 50 + (index % 7) * 2;
      return {
        timeMs,
        temp,
        dewPoint: temp - 5,
        humidity: 60 + (index % 10),
        pressure: 29.9,
        windSpeed: 10,
        windGust: 12,
        windDirection: 180,
        cloudCover: 20 + (index % 5) * 10,
        uvIndex: 2,
        precip: (index % 3 === 0 ? 0.12 : 0.02),
        precipProb: 20 + (index % 6) * 12,
        weatherCode: 1,
      };
    });

    const free = buildDailyForecastFromHourly(hourly, 10);
    assert.equal(free.length, 10);
    assert.equal(free[0].date, '2026-01-01');
    assert.equal(free[0].tMax, 62);
    assert.equal(free[0].tMin, 50);

    const premium = buildDailyForecastFromHourly(hourly, 16);
    assert.equal(premium.length, 16);
    assert.equal(premium[0].date, '2026-01-01');
    assert.equal(premium[15].date, '2026-01-16');
  });
});

describe('precipToRainCode', () => {
  it('returns 0 for zero precip', () => {
    assert.equal(precipToRainCode(0), 0);
    assert.equal(precipToRainCode(0.001), 61);
  });

  it('returns 61 (light rain) for precip between 0 and 0.1 in/hr', () => {
    assert.equal(precipToRainCode(0.005), 61);
    assert.equal(precipToRainCode(0.05), 61);
    assert.equal(precipToRainCode(0.099), 61);
  });

  it('returns 63 (moderate rain) for precip between 0.1 and 0.3 in/hr', () => {
    assert.equal(precipToRainCode(0.101), 63);
    assert.equal(precipToRainCode(0.15), 63);
    assert.equal(precipToRainCode(0.299), 63);
  });

  it('returns 65 (heavy rain) for precip above 0.3 in/hr', () => {
    assert.equal(precipToRainCode(0.301), 65);
    assert.equal(precipToRainCode(0.5), 65);
    assert.equal(precipToRainCode(1.0), 65);
  });
});
