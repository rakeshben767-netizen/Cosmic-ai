import type { GoogleGenAI } from '@google/genai';
import type {
  LiveKnowledgeItem,
  WeatherForecastData,
  YouTubeLiveItem,
} from '../types/cosmic.ts';

const FETCH_TIMEOUT_MS = 9000;

function formatLastUpdatedIst(isoStr?: string): string {
  const dt = isoStr ? new Date(isoStr) : new Date();
  if (Number.isNaN(dt.getTime())) return 'Updated just now';
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(dt) + ' IST';
}

function wmoWeatherDescription(code: number): string {
  if (code === 0) return 'Clear sky';
  if (code === 1) return 'Mainly clear';
  if (code === 2) return 'Partly cloudy';
  if (code === 3) return 'Overcast clouds';
  if (code === 45 || code === 48) return 'Foggy';
  if (code >= 51 && code <= 55) return 'Light drizzle';
  if (code >= 61 && code <= 65) return 'Rain showers';
  if (code >= 66 && code <= 67) return 'Freezing rain';
  if (code >= 71 && code <= 77) return 'Snowfall';
  if (code >= 80 && code <= 82) return 'Rain showers';
  if (code >= 95) return 'Thunderstorm';
  return 'Variable conditions';
}

export function extractCityFromWeatherQuery(rawQuery: string): string {
  const cleaned = rawQuery
    .replace(/[?!.,]+/g, ' ')
    .replace(
      /\b(cosmic|aaj|kal|parso|ka|ki|ke|mein|me|batao|bata|check|karo|kar|weather|mausam|temperature|temp|baarish|barish|rain|hogi|kya|forecast|humidity|live|today|tomorrow|mere|city|kaun|sa|kaisa|hai|haal|khabar|please)\b/gi,
      ' ',
    )
    .replace(/\s+/g, ' ')
    .trim();

  if (cleaned.length >= 2) {
    return cleaned.slice(0, 80);
  }
  return 'Mumbai';
}

export interface LiveWeatherResponse {
  ok: boolean;
  data: WeatherForecastData | null;
  summary: string;
  items: LiveKnowledgeItem[];
  error?: string;
}

export async function fetchLiveWeather(
  cityOrQuery: string,
  signal?: AbortSignal,
): Promise<LiveWeatherResponse> {
  const cityCandidate = extractCityFromWeatherQuery(cityOrQuery);
  const effectiveSignal = signal ?? AbortSignal.timeout(FETCH_TIMEOUT_MS);

  try {
    const geoUrl = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(
      cityCandidate,
    )}&count=3&language=en&format=json`;
    const geoRes = await fetch(geoUrl, {
      signal: effectiveSignal,
      headers: { Accept: 'application/json', 'User-Agent': 'CosmicAI-LiveEngine/1.0' },
    });
    if (!geoRes.ok) {
      throw new Error(`Weather geocoding failed (HTTP ${geoRes.status})`);
    }
    const geoJson = (await geoRes.json()) as {
      results?: Array<{
        name: string;
        admin1?: string;
        country?: string;
        latitude: number;
        longitude: number;
      }>;
    };
    const place = geoJson.results?.[0];
    if (!place) {
      return {
        ok: false,
        data: null,
        summary: `Could not find verified location coordinates for "${cityCandidate}".`,
        items: [],
        error: `Location "${cityCandidate}" not found.`,
      };
    }

    const forecastUrl =
      `https://api.open-meteo.com/v1/forecast?latitude=${place.latitude}&longitude=${place.longitude}` +
      `&current=temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,weather_code,wind_speed_10m` +
      `&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=auto&forecast_days=3`;

    const wxRes = await fetch(forecastUrl, {
      signal: effectiveSignal,
      headers: { Accept: 'application/json', 'User-Agent': 'CosmicAI-LiveEngine/1.0' },
    });
    if (!wxRes.ok) {
      throw new Error(`Open-Meteo forecast HTTP ${wxRes.status}`);
    }
    const wxJson = (await wxRes.json()) as {
      current?: {
        temperature_2m?: number;
        apparent_temperature?: number;
        relative_humidity_2m?: number;
        wind_speed_10m?: number;
        weather_code?: number;
        time?: string;
      };
      daily?: {
        weather_code?: number[];
        temperature_2m_max?: number[];
        temperature_2m_min?: number[];
        precipitation_probability_max?: number[];
      };
    };

    const nowIso = new Date().toISOString();
    const cur = wxJson.current ?? {};
    const daily = wxJson.daily ?? {};
    const temp = Math.round((cur.temperature_2m ?? 0) * 10) / 10;
    const feels = Math.round((cur.apparent_temperature ?? temp) * 10) / 10;
    const humidity = Math.round(cur.relative_humidity_2m ?? 0);
    const wind = Math.round((cur.wind_speed_10m ?? 0) * 10) / 10;
    const condition = wmoWeatherDescription(cur.weather_code ?? 0);
    const rainToday = Math.round(daily.precipitation_probability_max?.[0] ?? 0);
    const rainTomorrow = Math.round(daily.precipitation_probability_max?.[1] ?? 0);
    const tomorrowCond = wmoWeatherDescription(daily.weather_code?.[1] ?? 0);
    const tomorrowMax = Math.round((daily.temperature_2m_max?.[1] ?? temp) * 10) / 10;
    const tomorrowMin = Math.round((daily.temperature_2m_min?.[1] ?? temp - 4) * 10) / 10;

    const sourceUrl = `https://open-meteo.com/en/docs#latitude=${place.latitude}&longitude=${place.longitude}`;
    const data: WeatherForecastData = {
      city: place.name,
      region: place.admin1,
      country: place.country || '',
      latitude: place.latitude,
      longitude: place.longitude,
      temperatureC: temp,
      feelsLikeC: feels,
      humidityPercent: humidity,
      windKmh: wind,
      condition,
      rainChanceTodayPercent: rainToday,
      rainChanceTomorrowPercent: rainTomorrow,
      tomorrowCondition: tomorrowCond,
      tomorrowMaxC: tomorrowMax,
      tomorrowMinC: tomorrowMin,
      fetchedAt: nowIso,
      sourceUrl,
    };

    const placeLabel = [place.name, place.admin1, place.country].filter(Boolean).join(', ');
    const summary =
      `${placeLabel}: ${temp}°C (feels like ${feels}°C), ${condition}, humidity ${humidity}%, wind ${wind} km/h. ` +
      `Rain chance today: ${rainToday}%. Tomorrow forecast: ${tomorrowCond}, ${tomorrowMin}°C–${tomorrowMax}°C (${rainTomorrow}% rain chance). ` +
      `Updated ${formatLastUpdatedIst(nowIso)}.`;

    const items: LiveKnowledgeItem[] = [
      {
        headline: `${place.name} Live Weather: ${temp}°C (${condition})`,
        source: 'Open-Meteo Live Weather',
        url: sourceUrl,
        publishedAt: nowIso,
        dateLabel: nowIso.slice(0, 10),
        snippet: summary,
        relevanceScore: 0.99,
        corroboratedBy: 1,
      },
    ];

    return { ok: true, data, summary, items };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Weather service unavailable';
    return {
      ok: false,
      data: null,
      summary: `Live weather data is temporarily unavailable (${msg}).`,
      items: [],
      error: msg,
    };
  }
}

const CURRENCY_ALIASES: Record<string, string> = {
  usd: 'USD',
  dollar: 'USD',
  dollars: 'USD',
  inr: 'INR',
  rupee: 'INR',
  rupees: 'INR',
  eur: 'EUR',
  euro: 'EUR',
  gbp: 'GBP',
  pound: 'GBP',
  aed: 'AED',
  dirham: 'AED',
  jpy: 'JPY',
  yen: 'JPY',
  aud: 'AUD',
  cad: 'CAD',
  sgd: 'SGD',
  sar: 'SAR',
  riyal: 'SAR',
  cny: 'CNY',
  yuan: 'CNY',
  chf: 'CHF',
};

export async function fetchLiveExchangeRate(
  rawQuery: string,
  signal?: AbortSignal,
): Promise<{
  ok: boolean;
  summary: string;
  items: LiveKnowledgeItem[];
  fetchedAt: string;
  error?: string;
}> {
  const effectiveSignal = signal ?? AbortSignal.timeout(FETCH_TIMEOUT_MS);
  const tokens = rawQuery.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  const detected: string[] = [];
  for (const tok of tokens) {
    const code = CURRENCY_ALIASES[tok];
    if (code && !detected.includes(code)) detected.push(code);
  }
  const base = detected[0] || 'USD';
  const target = detected[1] || (base === 'INR' ? 'USD' : 'INR');

  try {
    const url = `https://open.er-api.com/v6/latest/${encodeURIComponent(base)}`;
    const res = await fetch(url, {
      signal: effectiveSignal,
      headers: { Accept: 'application/json', 'User-Agent': 'CosmicAI-LiveEngine/1.0' },
    });
    if (!res.ok) throw new Error(`FX API HTTP ${res.status}`);
    const json = (await res.json()) as {
      result?: string;
      time_last_update_utc?: string;
      rates?: Record<string, number>;
    };
    const rate = json.rates?.[target];
    if (typeof rate !== 'number') {
      throw new Error(`Exchange rate unavailable for ${base}/${target}`);
    }
    const fetchedAt = new Date().toISOString();
    const formattedRate = rate >= 1 ? rate.toFixed(2) : rate.toFixed(4);
    const updatedUtc = json.time_last_update_utc || fetchedAt;
    const summary = `1 ${base} = ${formattedRate} ${target} (live FX rate, updated ${updatedUtc}).`;
    return {
      ok: true,
      summary,
      fetchedAt,
      items: [
        {
          headline: `Live Exchange Rate: 1 ${base} = ${formattedRate} ${target}`,
          source: 'ExchangeRate-API',
          url: `https://open.er-api.com/v6/latest/${base}`,
          publishedAt: fetchedAt,
          dateLabel: fetchedAt.slice(0, 10),
          snippet: summary,
          relevanceScore: 0.98,
          corroboratedBy: 1,
        },
      ],
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Exchange rate lookup failed';
    return {
      ok: false,
      summary: `Live currency exchange rate unavailable right now (${msg}).`,
      items: [],
      fetchedAt: new Date().toISOString(),
      error: msg,
    };
  }
}

const COUNTRY_TIMEZONES: Array<{ keywords: string[]; label: string; timeZone: string }> = [
  { keywords: ['india', 'mumbai', 'delhi', 'bangalore', 'bengaluru', 'pune', 'ist'], label: 'India (IST)', timeZone: 'Asia/Kolkata' },
  { keywords: ['usa', 'us', 'america', 'new york', 'nyc', 'washington', 'est'], label: 'USA (New York)', timeZone: 'America/New_York' },
  { keywords: ['california', 'los angeles', 'san francisco', 'la', 'pst'], label: 'USA (Los Angeles)', timeZone: 'America/Los_Angeles' },
  { keywords: ['uk', 'london', 'britain', 'england', 'gmt', 'bst'], label: 'UK (London)', timeZone: 'Europe/London' },
  { keywords: ['dubai', 'uae', 'abu dhabi'], label: 'UAE (Dubai)', timeZone: 'Asia/Dubai' },
  { keywords: ['japan', 'tokyo'], label: 'Japan (Tokyo)', timeZone: 'Asia/Tokyo' },
  { keywords: ['singapore'], label: 'Singapore', timeZone: 'Asia/Singapore' },
  { keywords: ['australia', 'sydney', 'melbourne'], label: 'Australia (Sydney)', timeZone: 'Australia/Sydney' },
  { keywords: ['germany', 'berlin', 'frankfurt'], label: 'Germany (Berlin)', timeZone: 'Europe/Berlin' },
  { keywords: ['france', 'paris'], label: 'France (Paris)', timeZone: 'Europe/Paris' },
  { keywords: ['canada', 'toronto'], label: 'Canada (Toronto)', timeZone: 'America/Toronto' },
  { keywords: ['saudi', 'riyadh'], label: 'Saudi Arabia (Riyadh)', timeZone: 'Asia/Riyadh' },
  { keywords: ['china', 'beijing', 'shanghai'], label: 'China (Beijing)', timeZone: 'Asia/Shanghai' },
  { keywords: ['russia', 'moscow'], label: 'Russia (Moscow)', timeZone: 'Europe/Moscow' },
  { keywords: ['pakistan', 'karachi', 'lahore', 'islamabad'], label: 'Pakistan (Karachi)', timeZone: 'Asia/Karachi' },
  { keywords: ['bangladesh', 'dhaka'], label: 'Bangladesh (Dhaka)', timeZone: 'Asia/Dhaka' },
  { keywords: ['nepal', 'kathmandu'], label: 'Nepal (Kathmandu)', timeZone: 'Asia/Kathmandu' },
];

export function resolveWorldTime(rawQuery: string): {
  ok: boolean;
  summary: string;
  items: LiveKnowledgeItem[];
  fetchedAt: string;
} {
  const lower = rawQuery.toLowerCase();
  const matched = COUNTRY_TIMEZONES.filter((entry) =>
    entry.keywords.some((kw) => new RegExp(`\\b${kw}\\b`, 'i').test(lower)),
  );
  const targets =
    matched.length > 0
      ? matched.slice(0, 4)
      : COUNTRY_TIMEZONES.slice(0, 4);

  const now = new Date();
  const fetchedAt = now.toISOString();
  const lines = targets.map((t) => {
    const formatted = new Intl.DateTimeFormat('en-IN', {
      timeZone: t.timeZone,
      weekday: 'short',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      timeZoneName: 'short',
    }).format(now);
    return `${t.label}: ${formatted}`;
  });

  const summary = lines.join(' | ');
  return {
    ok: true,
    summary,
    fetchedAt,
    items: targets.map((t, idx) => ({
      headline: lines[idx],
      source: 'IANA System Timezone Clock',
      url: 'https://time.gov/',
      publishedAt: fetchedAt,
      dateLabel: fetchedAt.slice(0, 10),
      snippet: lines[idx],
      relevanceScore: 0.99,
      corroboratedBy: 1,
    })),
  };
}

export function extractYouTubeVideoId(input: string): string | null {
  const trimmed = input.trim();
  if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) return trimmed;
  try {
    const u = new URL(trimmed);
    const host = u.hostname.toLowerCase();
    if (host.includes('youtu.be')) {
      const id = u.pathname.replace(/^\/+/, '').split('/')[0];
      return /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null;
    }
    if (host.includes('youtube.com')) {
      const v = u.searchParams.get('v');
      if (v && /^[a-zA-Z0-9_-]{11}$/.test(v)) return v;
      const parts = u.pathname.split('/').filter(Boolean);
      const shortsIdx = parts.indexOf('shorts');
      if (shortsIdx >= 0 && parts[shortsIdx + 1] && /^[a-zA-Z0-9_-]{11}$/.test(parts[shortsIdx + 1])) {
        return parts[shortsIdx + 1];
      }
    }
  } catch {
    // not a URL
  }
  return null;
}

export type YouTubeSearchMode =
  | 'search'
  | 'latest'
  | 'shorts'
  | 'creator'
  | 'playlists'
  | 'related'
  | 'summarize';

export interface YouTubeSearchResponse {
  ok: boolean;
  mode: YouTubeSearchMode;
  query: string;
  fetchedAt: string;
  summary: string;
  videos: YouTubeLiveItem[];
  items: LiveKnowledgeItem[];
  error?: string;
}

function decodeXmlEntities(text: string): string {
  return text
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

async function tryFetchYouTubeCaptions(
  videoId: string,
  signal: AbortSignal,
): Promise<string | null> {
  try {
    const watchRes = await fetch(`https://www.youtube.com/watch?v=${videoId}`, {
      signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; CosmicAI/1.0)',
        'Accept-Language': 'en-IN,en;q=0.9,hi;q=0.8',
      },
    });
    if (!watchRes.ok) return null;
    const html = await watchRes.text();
    const captionMatch = html.match(/"captionTracks":\[\{"baseUrl":"([^"]+)"/);
    if (!captionMatch?.[1]) return null;
    const captionUrlRaw = captionMatch[1].replace(/\\u0026/g, '&');
    const parsedUrl = new URL(captionUrlRaw);
    if (
      parsedUrl.protocol !== 'https:' ||
      (!parsedUrl.hostname.endsWith('youtube.com') && !parsedUrl.hostname.endsWith('googlevideo.com'))
    ) {
      return null;
    }
    const xmlRes = await fetch(parsedUrl.toString(), { signal });
    if (!xmlRes.ok) return null;
    const xml = await xmlRes.text();
    const chunks = Array.from(xml.matchAll(/<text[^>]*>([\s\S]*?)<\/text>/g))
      .map((m) => decodeXmlEntities(m[1]))
      .filter(Boolean);
    if (chunks.length === 0) return null;
    return chunks.join(' ').slice(0, 4500);
  } catch {
    return null;
  }
}

export async function searchYouTubeLive(options: {
  query: string;
  mode?: YouTubeSearchMode;
  videoUrlOrId?: string;
  ai?: GoogleGenAI | null;
  signal?: AbortSignal;
}): Promise<YouTubeSearchResponse> {
  const mode: YouTubeSearchMode = options.mode ?? 'search';
  const cleanQuery = options.query.replace(/[\r\n\t]+/g, ' ').trim().slice(0, 180);
  const fetchedAt = new Date().toISOString();
  const effectiveSignal = options.signal ?? AbortSignal.timeout(FETCH_TIMEOUT_MS);
  const videos: YouTubeLiveItem[] = [];
  const rawYtKey = (process.env.YOUTUBE_API_KEY ?? '')
    .trim()
    .replace(/^["'](.*)["']$/, '$1')
    .trim();
  const ytApiKey = /^MY_[A-Z0-9_]+$/i.test(rawYtKey) ? '' : rawYtKey;

  // Summarize a specific YouTube video if videoUrlOrId is supplied
  const explicitVideoId = options.videoUrlOrId ? extractYouTubeVideoId(options.videoUrlOrId) : null;
  if (mode === 'summarize' && explicitVideoId) {
    const videoUrl = `https://www.youtube.com/watch?v=${explicitVideoId}`;
    let title = `YouTube Video (${explicitVideoId})`;
    let channelTitle = 'YouTube';
    try {
      const oembedRes = await fetch(
        `https://www.youtube.com/oembed?url=${encodeURIComponent(videoUrl)}&format=json`,
        { signal: effectiveSignal },
      );
      if (oembedRes.ok) {
        const meta = (await oembedRes.json()) as { title?: string; author_name?: string };
        if (meta.title) title = meta.title;
        if (meta.author_name) channelTitle = meta.author_name;
      }
    } catch {
      // fallback below
    }

    const transcript = await tryFetchYouTubeCaptions(explicitVideoId, effectiveSignal);
    let summaryText = transcript
      ? `Transcript excerpt (${title} by ${channelTitle}): ${transcript.slice(0, 450)}`
      : `Video verified: "${title}" by ${channelTitle}. Live caption transcript is not publicly exposed for this video, so summary uses verified metadata.`;

    if (options.ai) {
      try {
        const prompt = transcript
          ? `Summarize this YouTube video clearly in 3-4 concise bullet points based strictly on its title "${title}" by "${channelTitle}" and captions:\n${transcript}`
          : `Using urlContext or verified title "${title}" by "${channelTitle}" (${videoUrl}), give a brief factual overview without inventing transcript quotes.`;
        const aiRes = await options.ai.models.generateContent({
          model: 'gemini-3.1-flash-lite',
          contents: prompt,
          config: transcript ? undefined : { tools: [{ urlContext: {} }], abortSignal: effectiveSignal },
        });
        if (aiRes.text?.trim()) summaryText = aiRes.text.trim();
      } catch {
        // keep deterministic summary
      }
    }

    const item: YouTubeLiveItem = {
      videoId: explicitVideoId,
      title,
      channelTitle,
      description: summaryText.slice(0, 300),
      publishedAt: fetchedAt,
      url: videoUrl,
      thumbnailUrl: `https://i.ytimg.com/vi/${explicitVideoId}/hqdefault.jpg`,
      summary: summaryText,
    };
    return {
      ok: true,
      mode,
      query: cleanQuery || title,
      fetchedAt,
      summary: summaryText,
      videos: [item],
      items: [
        {
          headline: title,
          source: channelTitle,
          url: videoUrl,
          publishedAt: fetchedAt,
          dateLabel: fetchedAt.slice(0, 10),
          snippet: summaryText.slice(0, 220),
          relevanceScore: 0.99,
          corroboratedBy: 1,
        },
      ],
    };
  }

  // 1. Official YouTube Data API v3 when key is configured on server
  if (ytApiKey && cleanQuery) {
    try {
      const params = new URLSearchParams({
        part: 'snippet',
        q:
          mode === 'shorts'
            ? `${cleanQuery} #shorts`
            : mode === 'playlists'
              ? `${cleanQuery} playlist`
              : cleanQuery,
        type: mode === 'playlists' ? 'playlist,video' : 'video',
        maxResults: '6',
        order: mode === 'latest' ? 'date' : 'relevance',
        key: ytApiKey,
      });
      if (mode === 'shorts') {
        params.set('videoDuration', 'short');
      }
      const ytRes = await fetch(`https://www.googleapis.com/youtube/v3/search?${params.toString()}`, {
        signal: effectiveSignal,
      });
      if (ytRes.ok) {
        const ytJson = (await ytRes.json()) as {
          items?: Array<{
            id?: { videoId?: string; playlistId?: string };
            snippet?: {
              title?: string;
              channelTitle?: string;
              description?: string;
              publishedAt?: string;
              thumbnails?: { high?: { url?: string } };
            };
          }>;
        };
        for (const entry of ytJson.items ?? []) {
          const vid = entry.id?.videoId;
          const pid = entry.id?.playlistId;
          const sn = entry.snippet;
          if (!sn?.title) continue;
          if (vid) {
            videos.push({
              videoId: vid,
              title: decodeXmlEntities(sn.title),
              channelTitle: sn.channelTitle || 'YouTube',
              description: decodeXmlEntities(sn.description || ''),
              publishedAt: sn.publishedAt || null,
              url:
                mode === 'shorts'
                  ? `https://www.youtube.com/shorts/${vid}`
                  : `https://www.youtube.com/watch?v=${vid}`,
              thumbnailUrl:
                sn.thumbnails?.high?.url || `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`,
              isShort: mode === 'shorts',
            });
          } else if (pid) {
            videos.push({
              videoId: pid,
              title: decodeXmlEntities(sn.title),
              channelTitle: sn.channelTitle || 'YouTube Playlist',
              description: decodeXmlEntities(sn.description || ''),
              publishedAt: sn.publishedAt || null,
              url: `https://www.youtube.com/playlist?list=${pid}`,
              thumbnailUrl: sn.thumbnails?.high?.url || '',
            });
          }
        }
      }
    } catch {
      // fall through cleanly to YouTube HTML/Gemini search fallback
    }
  }

  // 2. Public YouTube HTML initial-data extraction (no API key needed, extracts real YouTube watch IDs)
  if (videos.length === 0 && cleanQuery) {
    try {
      const searchSuffix =
        mode === 'shorts' ? ' shorts' : mode === 'playlists' ? ' playlist' : '';
      const spParam = mode === 'latest' ? '&sp=CAI%253D' : '';
      const ytPageUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(
        cleanQuery + searchSuffix,
      )}${spParam}`;
      const pageRes = await fetch(ytPageUrl, {
        signal: effectiveSignal,
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0.0.0 Safari/537.36',
          'Accept-Language': 'en-IN,en;q=0.9,hi;q=0.8',
        },
      });
      if (pageRes.ok) {
        const html = await pageRes.text();
        const rendererRegex =
          /"videoRenderer":\{"videoId":"([a-zA-Z0-9_-]{11})"[\s\S]*?"title":\{"runs":\[\{"text":"((?:[^"\\]|\\.)*)"\}/g;
        const seenIds = new Set<string>();
        let m: RegExpExecArray | null;
        while ((m = rendererRegex.exec(html)) !== null && videos.length < 6) {
          const vid = m[1];
          if (seenIds.has(vid)) continue;
          seenIds.add(vid);
          let title = m[2];
          try {
            title = JSON.parse(`"${title}"`) as string;
          } catch {
            // keep raw
          }
          const sliceAfter = html.slice(m.index, m.index + 1600);
          const chanMatch = sliceAfter.match(/"ownerText":\{"runs":\[\{"text":"((?:[^"\\]|\\.)*)"/);
          let channelTitle = 'YouTube';
          if (chanMatch?.[1]) {
            try {
              channelTitle = JSON.parse(`"${chanMatch[1]}"`) as string;
            } catch {
              channelTitle = chanMatch[1];
            }
          }
          videos.push({
            videoId: vid,
            title: decodeXmlEntities(title),
            channelTitle,
            description: `${title} — on ${channelTitle}`,
            publishedAt: null,
            url:
              mode === 'shorts'
                ? `https://www.youtube.com/shorts/${vid}`
                : `https://www.youtube.com/watch?v=${vid}`,
            thumbnailUrl: `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`,
            isShort: mode === 'shorts',
          });
        }
      }
    } catch {
      // fall through to grounded search
    }
  }

  // 3. Gemini googleSearch grounding fallback if HTML/API yielded nothing
  if (videos.length === 0 && options.ai && cleanQuery) {
    try {
      const searchRes = await options.ai.models.generateContent({
        model: 'gemini-3.1-flash-lite',
        contents: `Find real, current YouTube videos for "${cleanQuery}" (mode: ${mode}). Summarize matching video titles and channels.`,
        config: {
          tools: [{ googleSearch: {} }],
          abortSignal: effectiveSignal,
        },
      });
      const chunks = searchRes.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
      for (const ch of chunks) {
        const uri = ch?.web?.uri || '';
        const vid = extractYouTubeVideoId(uri);
        if (vid && !videos.some((v) => v.videoId === vid)) {
          videos.push({
            videoId: vid,
            title: ch?.web?.title || `YouTube Video (${vid})`,
            channelTitle: 'YouTube',
            description: (searchRes.text || '').slice(0, 200),
            publishedAt: null,
            url: `https://www.youtube.com/watch?v=${vid}`,
            thumbnailUrl: `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`,
            isShort: uri.includes('/shorts/'),
          });
        }
      }
    } catch {
      // handled cleanly below
    }
  }

  if (videos.length === 0) {
    return {
      ok: false,
      mode,
      query: cleanQuery,
      fetchedAt,
      summary: `Could not fetch verified YouTube results for "${cleanQuery}" right now.`,
      videos: [],
      items: [],
      error: 'No verified YouTube results available.',
    };
  }

  const items: LiveKnowledgeItem[] = videos.map((v) => ({
    headline: v.title,
    source: `${v.channelTitle} · YouTube`,
    url: v.url,
    publishedAt: v.publishedAt,
    dateLabel: v.publishedAt ? v.publishedAt.slice(0, 10) : 'YouTube',
    snippet: v.description || v.title,
    relevanceScore: 0.96,
    corroboratedBy: 1,
  }));

  const summary =
    `Found ${videos.length} real YouTube results for "${cleanQuery}" (${formatLastUpdatedIst(fetchedAt)}): ` +
    videos
      .slice(0, 3)
      .map((v, i) => `${i + 1}. "${v.title}" (${v.channelTitle})`)
      .join(' | ');

  return {
    ok: true,
    mode,
    query: cleanQuery,
    fetchedAt,
    summary,
    videos,
    items,
  };
}

export interface RealTimeDecision {
  needsLiveData: boolean;
  route:
    | 'weather'
    | 'currency'
    | 'world-time'
    | 'youtube'
    | 'sports'
    | 'finance-prices'
    | 'news'
    | 'traffic'
    | 'products'
    | 'internal';
  reason: string;
}

export function detectRealTimeIntent(rawMessage: string): RealTimeDecision {
  const lower = rawMessage.toLowerCase();

  if (
    /\b(weather|mausam|baarish|barish|rain|temperature|temp|forecast|humidity|aqi|barish hogi|garmi|sardi)\b/i.test(
      lower,
    )
  ) {
    return { needsLiveData: true, route: 'weather', reason: 'Live weather or forecast query' };
  }
  if (
    /\b(exchange rate|currency|usd to inr|dollar to rupee|euro to inr|gbp to inr|aed to inr|forex|conversion rate)\b/i.test(
      lower,
    )
  ) {
    return { needsLiveData: true, route: 'currency', reason: 'Live currency exchange rate query' };
  }
  if (
    /\b(time in|current time|kya time|kitne baje|time across|timezone|world clock)\b/i.test(lower)
  ) {
    return { needsLiveData: true, route: 'world-time', reason: 'Live country/timezone clock query' };
  }
  if (
    /\b(youtube|yt videos?|youtube shorts?|creator videos?|latest videos?|video dikhao|summarize video|video summary)\b/i.test(
      lower,
    ) &&
    !/\bopen youtube and play\b/i.test(lower)
  ) {
    return { needsLiveData: true, route: 'youtube', reason: 'Live YouTube search & intelligence query' };
  }
  if (
    /\b(cricket|ipl|score|scorecard|wicket|runs|football|premier league|champions league|fifa|standings|match result|points table|upcoming match)\b/i.test(
      lower,
    )
  ) {
    return { needsLiveData: true, route: 'sports', reason: 'Live sports/match/standings query' };
  }
  if (
    /\b(gold|silver|sona|chandi|nifty|sensex|stock|share price|nasdaq|bitcoin|btc|crypto|petrol|diesel|price today|kitna rate|aaj ka rate|product price|iphone price)\b/i.test(
      lower,
    )
  ) {
    return { needsLiveData: true, route: 'finance-prices', reason: 'Live market, gold, or price query' };
  }
  if (
    /\b(traffic|route|highway|jam|road block)\b/i.test(lower)
  ) {
    return { needsLiveData: true, route: 'traffic', reason: 'Live traffic/route update query' };
  }
  if (
    /\b(news|khabar|breaking|trending|headlines?|aaj kya hua|latest update|tech update|app update|website status|release date|current|today|aaj|abhi|live|202[5-9])\b/i.test(
      lower,
    )
  ) {
    return { needsLiveData: true, route: 'news', reason: 'Current events, news, or live web lookup' };
  }

  return { needsLiveData: false, route: 'internal', reason: 'Conversational or general knowledge' };
}
