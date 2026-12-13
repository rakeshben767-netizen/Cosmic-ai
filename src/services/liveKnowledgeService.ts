import type { GoogleGenAI } from '@google/genai';
import type { LiveKnowledgeItem, LiveKnowledgeSearchResult } from '../types/cosmic.ts';
import {
  fetchLiveExchangeRate,
  fetchLiveWeather,
  resolveWorldTime,
  searchYouTubeLive,
} from './realtimeDataEngine.ts';

export const KNOWLEDGE_CATEGORIES = [
  'breaking',
  'india',
  'maharashtra-mumbai',
  'international',
  'technology',
  'ai',
  'gaming',
  'mobile',
  'social-trends',
  'memes',
  'entertainment',
  'sports',
  'weather',
  'finance-prices',
  'currency',
  'world-time',
  'youtube',
  'traffic',
  'products',
  'pop-culture',
  'slang',
  'general',
] as const;

export type KnowledgeCategory = (typeof KNOWLEDGE_CATEGORIES)[number];

interface CacheEntry {
  expiresAt: number;
  result: LiveKnowledgeSearchResult;
}

interface RateBucket {
  timestamps: number[];
}

const CACHE_TTL_MS = 5 * 60 * 1000;
const VOLATILE_LIVE_CACHE_TTL_MS = 45 * 1000;
const MAX_CACHE_ENTRIES = 100;
const RATE_LIMIT_WINDOW_MS = 60 * 1000;
const RATE_LIMIT_MAX_REQUESTS = 24;
const SEARCH_TIMEOUT_MS = 11000;

const knowledgeCache = new Map<string, CacheEntry>();
const rateLimitBuckets = new Map<string, RateBucket>();

export function clearKnowledgeCacheForTests(): void {
  knowledgeCache.clear();
  rateLimitBuckets.clear();
}

export function checkKnowledgeRateLimit(clientKey: string, now = Date.now()): boolean {
  const key = clientKey.trim() || 'anonymous';
  const bucket = rateLimitBuckets.get(key) ?? { timestamps: [] };
  bucket.timestamps = bucket.timestamps.filter((ts) => now - ts < RATE_LIMIT_WINDOW_MS);
  if (bucket.timestamps.length >= RATE_LIMIT_MAX_REQUESTS) {
    rateLimitBuckets.set(key, bucket);
    return false;
  }
  bucket.timestamps.push(now);
  rateLimitBuckets.set(key, bucket);
  return true;
}

export function normalizeKnowledgeCategory(raw?: string): KnowledgeCategory {
  if (!raw || typeof raw !== 'string') return 'general';
  const cleaned = raw.trim().toLowerCase().replace(/[\s_]+/g, '-');
  const direct = KNOWLEDGE_CATEGORIES.find((c) => c === cleaned);
  if (direct) return direct;

  if (/weather|mausam|barish|baarish|rain|temperature|forecast|aqi|humidity|climate/.test(cleaned)) {
    return 'weather';
  }
  if (/exchange|forex|usd|euro|eur|gbp|dirham|aed|currency|dollar-to|rupee/.test(cleaned)) {
    return 'currency';
  }
  if (/world-time|timezone|current-time|time-in|kitne-baje/.test(cleaned)) {
    return 'world-time';
  }
  if (/youtube|yt-video|youtube-short|creator-video/.test(cleaned)) {
    return 'youtube';
  }
  if (/traffic|route|highway|road-block/.test(cleaned)) {
    return 'traffic';
  }
  if (/product-price|amazon|flipkart|iphone-price|laptop-price/.test(cleaned)) {
    return 'products';
  }
  if (/gold|silver|sona|chandi|price|rate|bullion|petrol|diesel|nifty|sensex|stock|share|crypto|bitcoin|btc|finance/.test(cleaned)) {
    return 'finance-prices';
  }
  if (/sport|cricket|ipl|score|run|wicket|football|match|bcci|tournament|premier-league|fifa|standings/.test(cleaned)) {
    return 'sports';
  }
  if (/mumbai|maharashtra|pune|marathi/.test(cleaned)) return 'maharashtra-mumbai';
  if (/india|bharat|national/.test(cleaned)) return 'india';
  if (/ai|artificial|llm|gemini|openai/.test(cleaned)) return 'ai';
  if (/tech|software|hardware/.test(cleaned)) return 'technology';
  if (/game|gaming|esports/.test(cleaned)) return 'gaming';
  if (/android|mobile|phone|smartphone/.test(cleaned)) return 'mobile';
  if (/meme|viral/.test(cleaned)) return 'memes';
  if (/trend|social/.test(cleaned)) return 'social-trends';
  if (/movie|series|music|hip-?hop|bollywood|entertain/.test(cleaned)) return 'entertainment';
  if (/slang|lingo|expression/.test(cleaned)) return 'slang';
  if (/world|global|international/.test(cleaned)) return 'international';
  if (/break|latest|today/.test(cleaned)) return 'breaking';
  return 'general';
}

export function inferKnowledgeCategoryFromQuery(
  rawQuery: string,
  explicitCategory?: string,
): KnowledgeCategory {
  const normalizedExplicit = normalizeKnowledgeCategory(explicitCategory);
  if (normalizedExplicit !== 'general') return normalizedExplicit;
  return normalizeKnowledgeCategory(rawQuery);
}

export function buildFocusedSearchQuery(rawQuery: string, category: KnowledgeCategory): string {
  const clean = rawQuery
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 180);

  if (!clean) {
    if (category === 'maharashtra-mumbai') return 'Mumbai Maharashtra latest news today';
    if (category === 'india') return 'India top news today';
    if (category === 'ai') return 'latest artificial intelligence news today';
    if (category === 'technology') return 'latest technology news today';
    if (category === 'memes') return 'trending internet memes India today';
    if (category === 'weather') return 'India live weather forecast today';
    if (category === 'finance-prices') return 'gold silver rate India today';
    if (category === 'sports') return 'IPL live cricket score scorecard today';
    return 'top trending news India world today';
  }

  const lower = clean.toLowerCase();
  if (category === 'finance-prices') {
    if (
      /\b(gold|silver|sona|chandi|24k|22k)\b/.test(lower) &&
      !/\b(india|mumbai|delhi|pune|hyderabad|chennai|kolkata|bangalore|today|aaj)\b/.test(lower)
    ) {
      return `${clean} rate today India`;
    }
    if (!/\b(today|live|rate|price|latest|aaj)\b/.test(lower)) {
      return `${clean} live rate today`;
    }
    return clean;
  }
  if (category === 'weather') {
    if (!/\b(weather|forecast|temperature|today|live|mausam)\b/.test(lower)) {
      return `${clean} live weather today`;
    }
    return clean;
  }
  if (category === 'sports') {
    if (/\b(ipl|cricket|match)\b/.test(lower) && !/\b(score|scorecard|live|runs)\b/.test(lower)) {
      return `${clean} live score scorecard`;
    }
    return clean;
  }
  if (category === 'maharashtra-mumbai' && !/mumbai|maharashtra/.test(lower)) {
    return `${clean} Mumbai Maharashtra`;
  }
  if (category === 'india' && !/india|indian/.test(lower)) {
    return `${clean} India`;
  }
  if (category === 'ai' && !/\bai\b|artificial intelligence/.test(lower)) {
    return `${clean} artificial intelligence`;
  }
  return clean;
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function formatDateLabel(isoOrRaw: string | null): string {
  if (!isoOrRaw) return 'Date unverified';
  const parsed = new Date(isoOrRaw);
  if (Number.isNaN(parsed.getTime())) return 'Date unverified';
  return parsed.toISOString().slice(0, 10);
}

export function parseGoogleNewsRss(xml: string, query: string): LiveKnowledgeItem[] {
  const items: LiveKnowledgeItem[] = [];
  const itemMatches = xml.match(/<item>([\s\S]*?)<\/item>/gi) || [];
  const queryTokens = query
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 2);

  const nowMs = Date.now();

  for (const block of itemMatches.slice(0, 16)) {
    const rawTitle = block.match(/<title>([\s\S]*?)<\/title>/i)?.[1] || '';
    const rawLink = block.match(/<link>([\s\S]*?)<\/link>/i)?.[1] || '';
    const rawPubDate = block.match(/<pubDate>([\s\S]*?)<\/pubDate>/i)?.[1] || '';
    const rawSource = block.match(/<source[^>]*>([\s\S]*?)<\/source>/i)?.[1] || '';
    const rawDesc = block.match(/<description>([\s\S]*?)<\/description>/i)?.[1] || '';

    let headline = decodeHtmlEntities(rawTitle);
    let source = decodeHtmlEntities(rawSource) || 'News Publisher';
    const url = decodeHtmlEntities(rawLink);
    const snippet = decodeHtmlEntities(rawDesc);

    // Google News RSS titles often end with " - Publisher Name"
    const dashIdx = headline.lastIndexOf(' - ');
    if (dashIdx > 12 && (!rawSource || headline.slice(dashIdx + 3).length <= 45)) {
      if (!rawSource) {
        source = headline.slice(dashIdx + 3).trim();
      }
      headline = headline.slice(0, dashIdx).trim();
    }

    if (!headline || !url || !/^https?:\/\//i.test(url)) continue;

    const parsedDate = rawPubDate ? new Date(rawPubDate.trim()) : null;
    const validDate = parsedDate && !Number.isNaN(parsedDate.getTime()) ? parsedDate : null;
    const ageDays = validDate ? Math.max(0, (nowMs - validDate.getTime()) / (1000 * 60 * 60 * 24)) : 14;

    const haystack = `${headline} ${snippet}`.toLowerCase();
    let tokenHits = 0;
    for (const token of queryTokens) {
      if (haystack.includes(token)) tokenHits++;
    }
    const overlapScore = queryTokens.length > 0 ? tokenHits / queryTokens.length : 0.4;
    const freshnessBoost = ageDays <= 1 ? 0.55 : ageDays <= 3 ? 0.42 : ageDays <= 7 ? 0.25 : 0.08;
    const relevanceScore = Number(Math.min(1, overlapScore * 0.65 + freshnessBoost).toFixed(2));

    items.push({
      headline,
      source,
      url,
      publishedAt: validDate ? validDate.toISOString() : null,
      dateLabel: validDate ? validDate.toISOString().slice(0, 10) : 'Recent',
      snippet: snippet && snippet !== headline ? snippet.slice(0, 220) : headline,
      relevanceScore,
      corroboratedBy: 1,
    });
  }

  return items;
}

export function deduplicateAndScoreItems(items: LiveKnowledgeItem[]): LiveKnowledgeItem[] {
  const seenUrls = new Set<string>();
  const normalizedList: LiveKnowledgeItem[] = [];

  for (const item of items) {
    const cleanUrl = item.url.trim().toLowerCase().replace(/\/+$/, '');
    const normTitle = item.headline
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    if (!normTitle || seenUrls.has(cleanUrl)) continue;

    const wordsA = new Set(normTitle.split(' ').filter((w) => w.length > 2));
    let duplicateOfExisting: LiveKnowledgeItem | null = null;
    for (const existing of normalizedList) {
      const existingNorm = existing.headline
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      if (existingNorm === normTitle) {
        duplicateOfExisting = existing;
        break;
      }
      const wordsB = new Set(existingNorm.split(' ').filter((w) => w.length > 2));
      if (wordsA.size > 0 && wordsB.size > 0) {
        let overlap = 0;
        for (const w of wordsA) if (wordsB.has(w)) overlap++;
        const ratio = overlap / Math.min(wordsA.size, wordsB.size);
        if (ratio >= 0.72) {
          duplicateOfExisting = existing;
          break;
        }
      }
    }

    if (duplicateOfExisting) {
      if (item.source !== duplicateOfExisting.source) {
        duplicateOfExisting.corroboratedBy += 1;
        duplicateOfExisting.relevanceScore = Number(
          Math.min(1, duplicateOfExisting.relevanceScore + 0.08).toFixed(2),
        );
      }
      continue;
    }

    seenUrls.add(cleanUrl);
    normalizedList.push({ ...item });
  }

  return normalizedList.sort((a, b) => {
    if (b.relevanceScore !== a.relevanceScore) return b.relevanceScore - a.relevanceScore;
    return b.corroboratedBy - a.corroboratedBy;
  });
}

async function fetchGoogleNewsFeed(
  focusedQuery: string,
  signal: AbortSignal,
): Promise<LiveKnowledgeItem[]> {
  const url = `https://news.google.com/rss/search?q=${encodeURIComponent(
    focusedQuery,
  )}&hl=en-IN&gl=IN&ceid=IN:en`;

  const response = await fetch(url, {
    signal,
    headers: {
      'User-Agent': 'CosmicAI-LiveKnowledge/1.0',
      Accept: 'application/rss+xml, application/xml, text/xml',
    },
  });
  if (!response.ok) {
    throw new Error(`News feed HTTP ${response.status}`);
  }
  const xml = await response.text();
  return parseGoogleNewsRss(xml, focusedQuery);
}

interface NewsApiArticlePayload {
  title?: string | null;
  description?: string | null;
  url?: string | null;
  publishedAt?: string | null;
  source?: { name?: string | null } | null;
}

function mapCategoryToNewsApiTopic(category: KnowledgeCategory): string | null {
  switch (category) {
    case 'sports':
      return 'sports';
    case 'ai':
    case 'technology':
    case 'gaming':
    case 'mobile':
      return 'technology';
    case 'entertainment':
    case 'pop-culture':
      return 'entertainment';
    case 'finance-prices':
      return 'business';
    default:
      return null;
  }
}

export async function fetchNewsApiArticles(
  rawQuery: string,
  focusedQuery: string,
  category: KnowledgeCategory,
  signal: AbortSignal,
  apiKey: string,
): Promise<LiveKnowledgeItem[]> {
  const cleanKey = apiKey.trim();
  if (!cleanKey) return [];

  const trimmedRaw = rawQuery.trim();
  const topic = mapCategoryToNewsApiTopic(category);
  const useTopHeadlines = !trimmedRaw && Boolean(topic);

  const endpoint = useTopHeadlines
    ? `https://newsapi.org/v2/top-headlines?category=${encodeURIComponent(
        topic!,
      )}&language=en&pageSize=8`
    : `https://newsapi.org/v2/everything?q=${encodeURIComponent(
        focusedQuery,
      )}&sortBy=publishedAt&language=en&pageSize=8`;

  const response = await fetch(endpoint, {
    signal,
    headers: {
      'X-Api-Key': cleanKey,
      Accept: 'application/json',
      'User-Agent': 'CosmicAI-LiveKnowledge/1.0',
    },
  });

  if (!response.ok) {
    throw new Error(`NewsAPI HTTP ${response.status}`);
  }

  const json = (await response.json()) as {
    status?: string;
    message?: string;
    articles?: NewsApiArticlePayload[];
  };

  if (json.status !== 'ok' || !Array.isArray(json.articles)) {
    throw new Error(json.message || 'NewsAPI returned invalid payload');
  }

  const queryTokens = focusedQuery
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 2);
  const nowMs = Date.now();
  const items: LiveKnowledgeItem[] = [];

  for (const article of json.articles) {
    const headline = decodeHtmlEntities(article.title || '');
    const url = (article.url || '').trim();
    if (!headline || headline === '[Removed]' || !url || !/^https?:\/\//i.test(url)) {
      continue;
    }

    const source = decodeHtmlEntities(article.source?.name || '') || 'NewsAPI';
    const snippet = decodeHtmlEntities(article.description || '') || headline;
    const parsedDate = article.publishedAt ? new Date(article.publishedAt) : null;
    const validDate = parsedDate && !Number.isNaN(parsedDate.getTime()) ? parsedDate : null;
    const ageDays = validDate ? Math.max(0, (nowMs - validDate.getTime()) / (1000 * 60 * 60 * 24)) : 7;

    const haystack = `${headline} ${snippet}`.toLowerCase();
    let tokenHits = 0;
    for (const token of queryTokens) {
      if (haystack.includes(token)) tokenHits++;
    }
    const overlapScore = queryTokens.length > 0 ? tokenHits / queryTokens.length : 0.5;
    const freshnessBoost = ageDays <= 1 ? 0.58 : ageDays <= 3 ? 0.44 : ageDays <= 7 ? 0.28 : 0.1;
    const relevanceScore = Number(Math.min(1, overlapScore * 0.65 + freshnessBoost).toFixed(2));

    items.push({
      headline,
      source,
      url,
      publishedAt: validDate ? validDate.toISOString() : null,
      dateLabel: validDate ? validDate.toISOString().slice(0, 10) : 'Recent',
      snippet: snippet.slice(0, 240),
      relevanceScore,
      corroboratedBy: 1,
    });
  }

  return items;
}

function getCategoryPrecisionHint(category: KnowledgeCategory): string {
  if (category === 'finance-prices') {
    return 'Extract exact live/latest numbers with units and currency (for gold/silver: 24K and 22K rate per 10 grams in INR in India/city; for stocks/crypto/fuel: exact current price, change, date, and source).';
  }
  if (category === 'sports') {
    return 'Extract live match scorecard details: exact team scores (runs/wickets/overs), active or top batters with exact runs & balls faced, top bowlers with wickets, and match status or result.';
  }
  if (category === 'weather') {
    return 'Extract exact live weather report for the requested city/region: current temperature in °C, feels-like, sky/rain condition, rain probability, humidity %, and wind.';
  }
  return 'Provide a brief, strictly factual 2-4 sentence summary highlighting key dates, exact figures, source names, and verified facts.';
}

async function fetchGeminiGroundedSearch(
  ai: GoogleGenAI,
  focusedQuery: string,
  category: KnowledgeCategory,
  signal: AbortSignal,
): Promise<{
  summaryText: string;
  groundedItems: LiveKnowledgeItem[];
} | null> {
  const now = new Date();
  const todayIso = now.toISOString().slice(0, 10);
  const istTime = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    dateStyle: 'full',
    timeStyle: 'short',
  }).format(now);
  const precisionHint = getCategoryPrecisionHint(category);
  const searchPrompt = `Current reference date: ${todayIso} (${istTime} IST).
Search live web sources for the latest verified real-time information on: "${focusedQuery}" (category: ${category}).
${precisionHint}
Never invent prices, scores, temperatures, or dates if live data could not be verified.`;

  let response: Awaited<ReturnType<GoogleGenAI['models']['generateContent']>> | null = null;
  let lastErr: unknown = null;
  for (const searchModel of ['gemini-4-hydrogen', 'gemini-3.1-flash-lite']) {
    for (let attempt = 0; attempt < 2; attempt++) {
      if (signal.aborted) break;
      try {
        response = await ai.models.generateContent({
          model: searchModel,
          contents: searchPrompt,
          config: {
            tools: [{ googleSearch: {} }],
            abortSignal: signal,
          },
        });
        break;
      } catch (err) {
        lastErr = err;
        const msg = err instanceof Error ? err.message : String(err);
        const isTransient =
          /503|429|unavailable|high demand|overloaded|resource_exhausted|rate.?limit/i.test(msg);
        if (!isTransient || attempt === 1 || signal.aborted) {
          break;
        }
        await new Promise((resolve) => setTimeout(resolve, 450 * (attempt + 1)));
      }
    }
    if (response || signal.aborted) break;
  }
  if (!response) {
    throw lastErr instanceof Error ? lastErr : new Error('Grounded search failed');
  }

  const summaryText = (response.text || '').trim();
  const chunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
  const groundedItems: LiveKnowledgeItem[] = [];

  for (const chunk of chunks) {
    const web = chunk?.web;
    if (web?.uri && /^https?:\/\//i.test(web.uri)) {
      let hostSource = 'Web Source';
      try {
        hostSource = new URL(web.uri).hostname.replace(/^www\./, '');
      } catch {
        // ignore
      }
      groundedItems.push({
        headline: (web.title || hostSource).trim(),
        source: hostSource,
        url: web.uri,
        publishedAt: now.toISOString(),
        dateLabel: todayIso,
        snippet: summaryText.slice(0, 220) || (web.title || hostSource),
        relevanceScore: 0.92,
        corroboratedBy: 1,
      });
    }
  }

  return { summaryText, groundedItems };
}

export interface SearchLiveKnowledgeDeps {
  ai?: GoogleGenAI | null;
  newsApiKey?: string;
  fetchNewsApiFn?: (
    rawQuery: string,
    focusedQuery: string,
    category: KnowledgeCategory,
    signal: AbortSignal,
  ) => Promise<LiveKnowledgeItem[]>;
  fetchRssFn?: (query: string, signal: AbortSignal) => Promise<LiveKnowledgeItem[]>;
}

export function getCacheTtlForCategory(category: KnowledgeCategory): number {
  if (
    category === 'sports' ||
    category === 'weather' ||
    category === 'finance-prices' ||
    category === 'currency' ||
    category === 'world-time' ||
    category === 'traffic' ||
    category === 'breaking'
  ) {
    return VOLATILE_LIVE_CACHE_TTL_MS;
  }
  return CACHE_TTL_MS;
}

function formatReadableTimestamp(iso: string): string {
  try {
    return (
      new Intl.DateTimeFormat('en-IN', {
        timeZone: 'Asia/Kolkata',
        dateStyle: 'medium',
        timeStyle: 'short',
      }).format(new Date(iso)) + ' IST'
    );
  } catch {
    return iso;
  }
}

export async function searchLiveKnowledge(
  rawQuery: string,
  rawCategory?: string,
  deps: SearchLiveKnowledgeDeps = {},
): Promise<LiveKnowledgeSearchResult> {
  const category = inferKnowledgeCategoryFromQuery(rawQuery, rawCategory);
  const focusedQuery = buildFocusedSearchQuery(rawQuery, category);
  const cacheKey = `${category}::${focusedQuery.toLowerCase()}`;
  const now = Date.now();

  const cached = knowledgeCache.get(cacheKey);
  if (cached && cached.expiresAt > now) {
    return { ...cached.result, cached: true };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SEARCH_TIMEOUT_MS);

  // Direct verified live API paths when no custom mock RSS loader was injected in unit tests
  if (!deps.fetchRssFn) {
    try {
      if (category === 'world-time') {
        clearTimeout(timer);
        const wt = resolveWorldTime(rawQuery);
        return {
          ok: wt.ok,
          query: focusedQuery,
          category,
          fetchedAt: wt.fetchedAt,
          lastUpdatedLabel: formatReadableTimestamp(wt.fetchedAt),
          offline: false,
          cached: false,
          decisionMode: 'live_api',
          summary: wt.summary,
          items: wt.items,
          sources: wt.items.map((it) => ({
            title: it.headline,
            url: it.url,
            source: it.source,
            dateLabel: it.dateLabel,
          })),
        };
      }

      if (category === 'currency') {
        const fx = await fetchLiveExchangeRate(rawQuery, controller.signal);
        if (fx.ok) {
          clearTimeout(timer);
          const result: LiveKnowledgeSearchResult = {
            ok: true,
            query: focusedQuery,
            category,
            fetchedAt: fx.fetchedAt,
            lastUpdatedLabel: formatReadableTimestamp(fx.fetchedAt),
            offline: false,
            cached: false,
            decisionMode: 'live_api',
            summary: fx.summary,
            items: fx.items,
            sources: fx.items.map((it) => ({
              title: it.headline,
              url: it.url,
              source: it.source,
              dateLabel: it.dateLabel,
            })),
          };
          knowledgeCache.set(cacheKey, {
            expiresAt: now + getCacheTtlForCategory(category),
            result,
          });
          return result;
        }
      }

      if (category === 'weather') {
        const wx = await fetchLiveWeather(rawQuery, controller.signal);
        if (wx.ok && wx.data) {
          clearTimeout(timer);
          const result: LiveKnowledgeSearchResult = {
            ok: true,
            query: focusedQuery,
            category,
            fetchedAt: wx.data.fetchedAt,
            lastUpdatedLabel: formatReadableTimestamp(wx.data.fetchedAt),
            offline: false,
            cached: false,
            decisionMode: 'live_api',
            summary: wx.summary,
            items: wx.items,
            weatherData: wx.data,
            sources: wx.items.map((it) => ({
              title: it.headline,
              url: it.url,
              source: it.source,
              dateLabel: it.dateLabel,
            })),
          };
          knowledgeCache.set(cacheKey, {
            expiresAt: now + getCacheTtlForCategory(category),
            result,
          });
          return result;
        }
      }

      if (category === 'youtube') {
        const yt = await searchYouTubeLive({
          query: rawQuery,
          ai: deps.ai,
          signal: controller.signal,
        });
        if (yt.ok) {
          clearTimeout(timer);
          const result: LiveKnowledgeSearchResult = {
            ok: true,
            query: yt.query,
            category,
            fetchedAt: yt.fetchedAt,
            lastUpdatedLabel: formatReadableTimestamp(yt.fetchedAt),
            offline: false,
            cached: false,
            decisionMode: 'live_api',
            summary: yt.summary,
            items: yt.items,
            youtubeItems: yt.videos,
            sources: yt.items.map((it) => ({
              title: it.headline,
              url: it.url,
              source: it.source,
              dateLabel: it.dateLabel,
            })),
          };
          knowledgeCache.set(cacheKey, {
            expiresAt: now + getCacheTtlForCategory(category),
            result,
          });
          return result;
        }
      }
    } catch {
      // Fall through cleanly to RSS + Gemini Search grounding
    }
  }

  const rssLoader = deps.fetchRssFn ?? fetchGoogleNewsFeed;
  const rawNewsApiKey = (deps.newsApiKey ?? process.env.NEWS_API_KEY ?? '')
    .trim()
    .replace(/^["'](.*)["']$/, '$1')
    .trim();
  const resolvedNewsApiKey = /^MY_[A-Z0-9_]+$/i.test(rawNewsApiKey) ? '' : rawNewsApiKey;
  const shouldUseNewsApi = Boolean(deps.fetchNewsApiFn) || (Boolean(resolvedNewsApiKey) && !deps.fetchRssFn);
  const collectedItems: LiveKnowledgeItem[] = [];
  let newsApiSucceeded = false;
  let groundedSummary = '';
  const errors: string[] = [];

  try {
    const tasks: Array<Promise<void>> = [
      rssLoader(focusedQuery, controller.signal)
        .then((items) => {
          collectedItems.push(...items);
        })
        .catch((err) => {
          errors.push(`RSS: ${err instanceof Error ? err.message : String(err)}`);
        }),
    ];

    if (shouldUseNewsApi) {
      const newsLoader = deps.fetchNewsApiFn
        ? () => deps.fetchNewsApiFn!(rawQuery, focusedQuery, category, controller.signal)
        : () => fetchNewsApiArticles(rawQuery, focusedQuery, category, controller.signal, resolvedNewsApiKey);

      tasks.push(
        newsLoader()
          .then((items) => {
            if (items.length > 0) {
              newsApiSucceeded = true;
              collectedItems.push(...items);
            }
          })
          .catch((err) => {
            errors.push(`NewsAPI: ${err instanceof Error ? err.message : String(err)}`);
          }),
      );
    }

    if (deps.ai) {
      tasks.push(
        fetchGeminiGroundedSearch(deps.ai, focusedQuery, category, controller.signal)
          .then((res) => {
            if (res) {
              if (res.summaryText) groundedSummary = res.summaryText;
              collectedItems.push(...res.groundedItems);
            }
          })
          .catch((err) => {
            errors.push(`SearchGrounding: ${err instanceof Error ? err.message : String(err)}`);
          }),
      );
    }

    await Promise.all(tasks);
  } finally {
    clearTimeout(timer);
  }

  const deduped = deduplicateAndScoreItems(collectedItems).slice(0, 6);
  const fetchedAt = new Date().toISOString();

  if (deduped.length === 0 && !groundedSummary) {
    const isNetworkOrTimeout = errors.length > 0;
    return {
      ok: false,
      query: focusedQuery,
      category,
      fetchedAt,
      lastUpdatedLabel: formatReadableTimestamp(fetchedAt),
      offline: isNetworkOrTimeout,
      decisionMode: 'unverified',
      summary:
        'Live information is temporarily unavailable right now because trusted search sources could not be reached.',
      items: [],
      sources: [],
      error: errors.join(' | ') || 'No recent verified results found.',
    };
  }

  const headlinesSummary =
    deduped.length > 0
      ? deduped
          .slice(0, 3)
          .map((item) => `[${item.dateLabel}] ${item.headline} (${item.source})`)
          .join(' | ')
      : '';

  const combinedSummary = groundedSummary
    ? headlinesSummary
      ? `${groundedSummary} | Sources: ${headlinesSummary}`
      : groundedSummary
    : headlinesSummary;

  const result: LiveKnowledgeSearchResult = {
    ok: true,
    query: focusedQuery,
    category,
    fetchedAt,
    lastUpdatedLabel: formatReadableTimestamp(fetchedAt),
    offline: false,
    cached: false,
    decisionMode: newsApiSucceeded ? 'live_api' : 'web_search',
    summary: combinedSummary,
    items: deduped,
    sources: deduped.map((item) => ({
      title: item.headline,
      url: item.url,
      source: item.source,
      dateLabel: item.dateLabel,
    })),
  };

  if (knowledgeCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = knowledgeCache.keys().next().value;
    if (oldestKey) knowledgeCache.delete(oldestKey);
  }
  knowledgeCache.set(cacheKey, {
    expiresAt: now + getCacheTtlForCategory(category),
    result,
  });

  return result;
}
