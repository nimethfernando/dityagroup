<?php
/**
 * Ditya Group — Native PHP Live Market Data & News Wire Sync
 * Supports Finnhub, Alpha Vantage, and Yahoo Finance / Business RSS feeds.
 */

if (basename($_SERVER['SCRIPT_FILENAME'] ?? '') === '_news.php') {
    http_response_code(403);
    exit;
}

function score_headline_sentiment(string $text): string {
    $lower = strtolower($text);
    if (preg_match('/\b(surge|rally|gain|growth|record|profit|boom|rise|upgrade|bullish|expand|soar)\b/', $lower)) {
        return 'positive';
    }
    if (preg_match('/\b(crash|plunge|drop|loss|recession|risk|warning|volatility|decline|slump|downgrade|fear|selloff)\b/', $lower)) {
        return 'caution';
    }
    return 'neutral';
}

function news_http_get(string $url, int $timeout = 6): ?array {
    if (function_exists('curl_init')) {
        $ch = curl_init($url);
        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_FOLLOWLOCATION => true,
            CURLOPT_CONNECTTIMEOUT => 4,
            CURLOPT_TIMEOUT => $timeout,
            CURLOPT_USERAGENT => 'Mozilla/5.0 (compatible; DityaNewsSync/1.0)',
            CURLOPT_SSL_VERIFYPEER => true,
        ]);
        $raw = curl_exec($ch);
        $code = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
        curl_close($ch);
        if ($raw === false || $code < 200 || $code >= 400) return null;
        return ['status' => $code, 'body' => (string)$raw];
    }

    $ctx = stream_context_create([
        'http' => [
            'method' => 'GET',
            'timeout' => $timeout,
            'header' => "User-Agent: DityaNewsSync/1.0\r\n",
            'ignore_errors' => true,
        ],
    ]);
    $raw = @file_get_contents($url, false, $ctx);
    return $raw !== false ? ['status' => 200, 'body' => (string)$raw] : null;
}

function extract_xml_tag(string $block, string $tag): string {
    if (!preg_match('/<' . preg_quote($tag, '/') . '[^>]*>([\s\S]*?)<\/' . preg_quote($tag, '/') . '>/i', $block, $m)) {
        return '';
    }
    $text = preg_replace('/<!\[CDATA\[([\s\S]*?)\]\]>/', '$1', (string)$m[1]);
    $text = html_entity_decode((string)$text, ENT_QUOTES | ENT_HTML5, 'UTF-8');
    $text = strip_tags((string)$text);
    return trim((string)preg_replace('/\s+/', ' ', (string)$text));
}

function fetch_rss_feed_items(string $feedUrl, int $limit = 4): array {
    $res = news_http_get($feedUrl, 6);
    if (!$res || empty($res['body'])) return [];

    $items = [];
    $host = parse_url($feedUrl, PHP_URL_HOST) ?: 'Market RSS';
    $host = preg_replace('/^www\./', '', (string)$host);

    if (preg_match_all('/<item\b[\s\S]*?<\/item>/i', $res['body'], $matches)) {
        foreach ($matches[0] as $block) {
            $title = extract_xml_tag($block, 'title');
            $link = extract_xml_tag($block, 'link');
            $pubDate = extract_xml_tag($block, 'pubDate');
            $desc = extract_xml_tag($block, 'description');
            if ($title === '') continue;
            $ts = $pubDate !== '' ? strtotime($pubDate) : false;
            $items[] = [
                'title' => mb_substr($title, 0, 180),
                'source' => $host,
                'url' => $link ?: $feedUrl,
                'publishedAt' => $ts ? gmdate('c', $ts) : gmdate('c'),
                'summary' => $desc !== '' ? mb_substr($desc, 0, 220) : '',
                'sentiment' => score_headline_sentiment($title),
            ];
            if (count($items) >= $limit) break;
        }
    }
    return $items;
}

function fetch_live_market_and_news(array $params): array {
    $finnhubKey = trim((string)($params['finnhubKey'] ?? ''));
    $alphaKey = trim((string)($params['alphaVantageKey'] ?? ''));
    $rssUrls = is_array($params['rssFeedUrls'] ?? null) ? $params['rssFeedUrls'] : [];

    $collected = [];
    $liveTokens = [];
    $sourcesUsed = [];

    if ($finnhubKey !== '') {
        $newsRes = news_http_get('https://finnhub.io/api/v1/news?category=general&token=' . urlencode($finnhubKey), 6);
        if ($newsRes) {
            $arr = json_decode($newsRes['body'], true);
            if (is_array($arr)) {
                $added = 0;
                foreach (array_slice($arr, 0, 5) as $item) {
                    $title = trim((string)($item['headline'] ?? ''));
                    if ($title === '') continue;
                    $ts = (int)($item['datetime'] ?? 0);
                    $collected[] = [
                        'title' => mb_substr($title, 0, 180),
                        'source' => (string)($item['source'] ?? 'Finnhub'),
                        'url' => (string)($item['url'] ?? 'https://finnhub.io'),
                        'publishedAt' => $ts > 0 ? gmdate('c', $ts) : gmdate('c'),
                        'summary' => isset($item['summary']) ? mb_substr((string)$item['summary'], 0, 220) : '',
                        'sentiment' => score_headline_sentiment($title),
                    ];
                    $added++;
                }
                if ($added > 0) $sourcesUsed[] = 'Finnhub';
            }
        }

        $qRes = news_http_get('https://finnhub.io/api/v1/quote?symbol=SPY&token=' . urlencode($finnhubKey), 5);
        if ($qRes) {
            $q = json_decode($qRes['body'], true);
            if (is_array($q) && isset($q['c']) && (float)$q['c'] > 0) {
                $liveTokens['market_spy_price'] = '$' . number_format((float)$q['c'], 2);
                if (isset($q['dp'])) {
                    $dp = (float)$q['dp'];
                    $liveTokens['market_spy_change'] = ($dp >= 0 ? '+' : '') . number_format($dp, 2) . '%';
                }
            }
        }
    }

    if ($alphaKey !== '') {
        $avRes = news_http_get('https://www.alphavantage.co/query?function=NEWS_SENTIMENT&limit=5&apikey=' . urlencode($alphaKey), 7);
        if ($avRes) {
            $data = json_decode($avRes['body'], true);
            $feed = is_array($data['feed'] ?? null) ? $data['feed'] : [];
            $added = 0;
            foreach (array_slice($feed, 0, 5) as $item) {
                $title = trim((string)($item['title'] ?? ''));
                if ($title === '') continue;
                $rawSent = strtolower((string)($item['overall_sentiment_label'] ?? ''));
                $sentiment = str_contains($rawSent, 'bull')
                    ? 'positive'
                    : (str_contains($rawSent, 'bear') ? 'caution' : score_headline_sentiment($title));
                $collected[] = [
                    'title' => mb_substr($title, 0, 180),
                    'source' => (string)($item['source'] ?? 'Alpha Vantage'),
                    'url' => (string)($item['url'] ?? 'https://www.alphavantage.co'),
                    'publishedAt' => gmdate('c'),
                    'summary' => isset($item['summary']) ? mb_substr((string)$item['summary'], 0, 220) : '',
                    'sentiment' => $sentiment,
                ];
                $added++;
            }
            if ($added > 0) $sourcesUsed[] = 'Alpha Vantage';
        }
    }

    foreach (array_slice($rssUrls, 0, 3) as $url) {
        $u = trim((string)$url);
        if ($u === '') continue;
        $rssItems = fetch_rss_feed_items($u, 4);
        if (!empty($rssItems)) {
            $collected = array_merge($collected, $rssItems);
            $sourcesUsed[] = $rssItems[0]['source'];
        }
    }

    $seen = [];
    $unique = [];
    foreach ($collected as $h) {
        $key = strtolower(mb_substr((string)$h['title'], 0, 60));
        if (!isset($seen[$key])) {
            $seen[$key] = true;
            $unique[] = $h;
        }
        if (count($unique) >= 8) break;
    }

    if (!empty($unique)) {
        $liveTokens['latest_market_headline'] = $unique[0]['title'];
        $liveTokens['news_synced_date'] = gmdate('M j, Y');
    }

    return [
        'headlines' => $unique,
        'liveTokens' => $liveTokens,
        'sourcesUsed' => array_values(array_unique($sourcesUsed)),
    ];
}
