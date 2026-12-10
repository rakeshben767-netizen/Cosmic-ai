import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  detectRealTimeIntent,
  extractCityFromWeatherQuery,
  extractYouTubeVideoId,
  fetchLiveExchangeRate,
  fetchLiveWeather,
  resolveWorldTime,
} from './realtimeDataEngine.ts';

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe('realtimeDataEngine', () => {
  it('routes Hinglish and English real-time queries to the right live engine', () => {
    assert.equal(detectRealTimeIntent('Kal Mumbai mein baarish hogi kya?').route, 'weather');
    assert.equal(detectRealTimeIntent('USD to INR exchange rate today').route, 'currency');
    assert.equal(detectRealTimeIntent('What is the current time in Tokyo and London?').route, 'world-time');
    assert.equal(detectRealTimeIntent('Cosmic, latest AI technology videos dikhao YouTube par').route, 'youtube');
    assert.equal(detectRealTimeIntent('Cosmic, open YouTube and play Arijit Singh songs').route, 'internal');
    assert.equal(detectRealTimeIntent('IPL cricket live score kya hai?').route, 'sports');
    assert.equal(detectRealTimeIntent('Gold rate today in India').route, 'finance-prices');
    assert.equal(detectRealTimeIntent('Mumbai Pune highway traffic update').route, 'traffic');
    assert.equal(detectRealTimeIntent('India mein aaj kya news hai?').route, 'news');
    assert.equal(detectRealTimeIntent('Tell me a good morning shayari').needsLiveData, false);
  });

  it('extracts clean city names from Hinglish weather commands', () => {
    assert.equal(extractCityFromWeatherQuery('Mumbai ka weather check karo'), 'Mumbai');
    assert.equal(extractCityFromWeatherQuery('Mere city ka temperature batao'), 'Mumbai');
    assert.equal(extractCityFromWeatherQuery('Aaj Pune mein baarish hogi?'), 'Pune');
  });

  it('extracts valid YouTube video IDs from watch, share, and shorts URLs', () => {
    assert.equal(extractYouTubeVideoId('https://www.youtube.com/watch?v=dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
    assert.equal(extractYouTubeVideoId('https://youtu.be/dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
    assert.equal(extractYouTubeVideoId('https://www.youtube.com/shorts/dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
    assert.equal(extractYouTubeVideoId('dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
    assert.equal(extractYouTubeVideoId('https://example.com/not-youtube'), null);
  });

  it('resolves live world clocks across requested countries', () => {
    const res = resolveWorldTime('Current time in India, Japan, and London');
    assert.equal(res.ok, true);
    assert.equal(res.items.length, 3);
    assert.match(res.summary, /India \(IST\)/);
    assert.match(res.summary, /Japan \(Tokyo\)/);
    assert.match(res.summary, /UK \(London\)/);
  });

  it('fetches and parses Open-Meteo weather forecasts cleanly and never fabricates missing cities', async () => {
    let callCount = 0;
    globalThis.fetch = (async () => {
      callCount += 1;
      if (callCount === 1) {
        return new Response(
          JSON.stringify({
            results: [
              { name: 'Pune', admin1: 'Maharashtra', country: 'India', latitude: 18.52, longitude: 73.85 },
            ],
          }),
          { status: 200 },
        );
      }
      return new Response(
        JSON.stringify({
          current: {
            temperature_2m: 29.4,
            apparent_temperature: 31.0,
            relative_humidity_2m: 62,
            wind_speed_10m: 12.5,
            weather_code: 2,
          },
          daily: {
            weather_code: [2, 61],
            temperature_2m_max: [32.1, 30.0],
            temperature_2m_min: [23.0, 22.4],
            precipitation_probability_max: [20, 75],
          },
        }),
        { status: 200 },
      );
    }) as typeof fetch;

    const okRes = await fetchLiveWeather('Pune weather');
    assert.equal(okRes.ok, true);
    assert.equal(okRes.data?.city, 'Pune');
    assert.equal(okRes.data?.temperatureC, 29.4);
    assert.equal(okRes.data?.rainChanceTomorrowPercent, 75);
    assert.match(okRes.summary, /29\.4°C/);

    globalThis.fetch = (async () => new Response(JSON.stringify({ results: [] }), { status: 200 })) as typeof fetch;
    const missingRes = await fetchLiveWeather('AtlantisXYZ123');
    assert.equal(missingRes.ok, false);
    assert.equal(missingRes.data, null);
  });

  it('fetches live FX rates cleanly and fails gracefully on HTTP errors', async () => {
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          result: 'success',
          time_last_update_utc: 'Sun, 06 Dec 2026 00:00:00 +0000',
          rates: { INR: 84.55 },
        }),
        { status: 200 },
      )) as typeof fetch;

    const fxOk = await fetchLiveExchangeRate('USD to INR exchange rate');
    assert.equal(fxOk.ok, true);
    assert.match(fxOk.summary, /1 USD = 84\.55 INR/);

    globalThis.fetch = (async () => new Response('down', { status: 503 })) as typeof fetch;
    const fxFail = await fetchLiveExchangeRate('USD to INR');
    assert.equal(fxFail.ok, false);
    assert.equal(fxFail.items.length, 0);
  });
});
