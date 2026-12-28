import type { BlogNewsUpdateItem } from './aiStorage';

export interface MarketNewsFetchResult {
  headlines: BlogNewsUpdateItem[];
  liveTokens: Record<string, string>;
  sourcesUsed: string[];
}

export function scoreHeadlineSentiment(
  text: string
): 'positive' | 'neutral' | 'caution' {
  const lower = text.toLowerCase();
  if (
    /\b(surge|rally|gain|growth|record|profit|boom|rise|upgrade|bullish|expand|soar)\b/.test(
      lower
    )
  ) {
    return 'positive';
  }
  if (
    /\b(crash|plunge|drop|loss|recession|risk|warning|volatility|decline|slump|downgrade|fear|selloff)\b/.test(
      lower
    )
  ) {
    return 'caution';
  }
  return 'neutral';
}

function decodeXmlEntities(raw: string): string {
  return raw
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

function extractXmlTag(block: string, tag: string): string {
  const m = block.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, 'i'));
  return m?.[1] ? decodeXmlEntities(m[1]) : '';
}

async function fetchRssFeed(
  feedUrl: string,
  limit = 4
): Promise<BlogNewsUpdateItem[]> {
  try {
    const res = await fetch(feedUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; DityaNewsSync/1.0)',
        Accept: 'application/rss+xml, application/xml, text/xml',
      },
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) return [];
    const xml = await res.text();
    const items: BlogNewsUpdateItem[] = [];
    const itemMatches = xml.match(/<item\b[\s\S]*?<\/item>/gi) || [];
    let hostLabel = 'Market RSS';
    try {
      hostLabel = new URL(feedUrl).hostname.replace(/^www\./, '');
    } catch {
      // ignore
    }

    for (const block of itemMatches) {
      const title = extractXmlTag(block, 'title');
      const link = extractXmlTag(block, 'link');
      const pubDate = extractXmlTag(block, 'pubDate');
      const desc = extractXmlTag(block, 'description');
      if (!title) continue;
      let iso = new Date().toISOString();
      if (pubDate) {
        const dt = new Date(pubDate);
        if (!Number.isNaN(dt.getTime())) iso = dt.toISOString();
      }
      items.push({
        title: title.slice(0, 180),
        source: hostLabel,
        url: link || feedUrl,
        publishedAt: iso,
        summary: desc ? desc.slice(0, 220) : undefined,
        sentiment: scoreHeadlineSentiment(title),
      });
      if (items.length >= limit) break;
    }
    return items;
  } catch {
    return [];
  }
}

async function fetchFinnhub(finnhubKey: string): Promise<{
  headlines: BlogNewsUpdateItem[];
  quoteTokens: Record<string, string>;
}> {
  const headlines: BlogNewsUpdateItem[] = [];
  const quoteTokens: Record<string, string> = {};
  if (!finnhubKey.trim()) return { headlines, quoteTokens };

  const key = finnhubKey.trim();

  try {
    const [newsRes, quoteRes] = await Promise.all([
      fetch(
        `https://finnhub.io/api/v1/news?category=general&token=${encodeURIComponent(key)}`,
        { signal: AbortSignal.timeout(6000) }
      ).catch(() => null),
      fetch(
        `https://finnhub.io/api/v1/quote?symbol=SPY&token=${encodeURIComponent(key)}`,
        { signal: AbortSignal.timeout(5000) }
      ).catch(() => null),
    ]);

    if (newsRes && newsRes.ok) {
      const arr = await newsRes.json();
      if (Array.isArray(arr)) {
        for (const item of arr.slice(0, 5)) {
          const title = String(item?.headline || '').trim();
          if (!title) continue;
          const ts = Number(item?.datetime || 0);
          headlines.push({
            title: title.slice(0, 180),
            source: String(item?.source || 'Finnhub'),
            url: String(item?.url || 'https://finnhub.io'),
            publishedAt: ts > 0 ? new Date(ts * 1000).toISOString() : new Date().toISOString(),
            summary: item?.summary ? String(item.summary).slice(0, 220) : undefined,
            sentiment: scoreHeadlineSentiment(title),
          });
        }
      }
    }

    if (quoteRes && quoteRes.ok) {
      const q = await quoteRes.json();
      if (typeof q?.c === 'number' && q.c > 0) {
        quoteTokens.market_spy_price = `$${q.c.toFixed(2)}`;
        if (typeof q?.dp === 'number') {
          quoteTokens.market_spy_change = `${q.dp >= 0 ? '+' : ''}${q.dp.toFixed(2)}%`;
        }
      }
    }
  } catch {
    // non-fatal
  }

  return { headlines, quoteTokens };
}

async function fetchAlphaVantage(alphaKey: string): Promise<{
  headlines: BlogNewsUpdateItem[];
  quoteTokens: Record<string, string>;
}> {
  const headlines: BlogNewsUpdateItem[] = [];
  const quoteTokens: Record<string, string> = {};
  if (!alphaKey.trim()) return { headlines, quoteTokens };

  try {
    const res = await fetch(
      `https://www.alphavantage.co/query?function=NEWS_SENTIMENT&limit=5&apikey=${encodeURIComponent(
        alphaKey.trim()
      )}`,
      { signal: AbortSignal.timeout(7000) }
    );
    if (!res.ok) return { headlines, quoteTokens };
    const data = await res.json();
    const feed = Array.isArray(data?.feed) ? data.feed : [];
    for (const item of feed.slice(0, 5)) {
      const title = String(item?.title || '').trim();
      if (!title) continue;
      const rawSentiment = String(item?.overall_sentiment_label || '').toLowerCase();
      const sentiment: 'positive' | 'neutral' | 'caution' = rawSentiment.includes('bull')
        ? 'positive'
        : rawSentiment.includes('bear')
        ? 'caution'
        : scoreHeadlineSentiment(title);
      headlines.push({
        title: title.slice(0, 180),
        source: String(item?.source || 'Alpha Vantage'),
        url: String(item?.url || 'https://www.alphavantage.co'),
        publishedAt: new Date().toISOString(),
        summary: item?.summary ? String(item.summary).slice(0, 220) : undefined,
        sentiment,
      });
    }
  } catch {
    // non-fatal
  }

  return { headlines, quoteTokens };
}

export async function fetchLiveMarketAndNews(params: {
  finnhubKey?: string;
  alphaVantageKey?: string;
  rssFeedUrls?: string[];
}): Promise<MarketNewsFetchResult> {
  const { finnhubKey = '', alphaVantageKey = '', rssFeedUrls = [] } = params;
  const collected: BlogNewsUpdateItem[] = [];
  const liveTokens: Record<string, string> = {};
  const sourcesUsed: string[] = [];

  if (finnhubKey.trim()) {
    const fh = await fetchFinnhub(finnhubKey);
    if (fh.headlines.length > 0) {
      collected.push(...fh.headlines);
      sourcesUsed.push('Finnhub');
    }
    Object.assign(liveTokens, fh.quoteTokens);
  }

  if (alphaVantageKey.trim()) {
    const av = await fetchAlphaVantage(alphaVantageKey);
    if (av.headlines.length > 0) {
      collected.push(...av.headlines);
      sourcesUsed.push('Alpha Vantage');
    }
    Object.assign(liveTokens, av.quoteTokens);
  }

  for (const url of rssFeedUrls.slice(0, 3)) {
    const cleanUrl = url.trim();
    if (!cleanUrl) continue;
    const rssItems = await fetchRssFeed(cleanUrl, 4);
    if (rssItems.length > 0) {
      collected.push(...rssItems);
      sourcesUsed.push(rssItems[0].source);
    }
  }

  // Deduplicate by title
  const seen = new Set<string>();
  const uniqueHeadlines: BlogNewsUpdateItem[] = [];
  for (const h of collected) {
    const key = h.title.toLowerCase().slice(0, 60);
    if (!seen.has(key)) {
      seen.add(key);
      uniqueHeadlines.push(h);
    }
    if (uniqueHeadlines.length >= 8) break;
  }

  if (uniqueHeadlines.length > 0) {
    liveTokens.latest_market_headline = uniqueHeadlines[0].title;
    liveTokens.news_synced_date = new Date().toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  }

  return {
    headlines: uniqueHeadlines,
    liveTokens,
    sourcesUsed: Array.from(new Set(sourcesUsed)),
  };
}
