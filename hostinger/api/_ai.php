<?php
/**
 * Ditya Group — Native PHP AI Studio Engine for Hostinger Shared Hosting
 * Mirrors src/lib/aiStorage.ts & src/lib/aiClient.ts for Google Gemini, OpenAI,
 * OpenRouter, and Custom OpenAI-compatible providers.
 */

if (basename($_SERVER['SCRIPT_FILENAME'] ?? '') === '_ai.php') {
    http_response_code(403);
    exit;
}

const AI_CONFIG_SLUG = 'admin_ai_config';
const AI_CHAT_INDEX_SLUG = 'admin_ai_chat_index';
const AI_CHAT_PREFIX = 'admin_ai_chat_';
const AI_IMAGE_PREFIX = 'admin_ai_img_';
const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com/v1beta';

const GEMINI_TEXT_FALLBACKS = [
    'gemini-3.5-flash',
    'gemini-3.5-flash-lite',
    'gemini-3.8-flash',
    'gemini-3.5-pro',
    'gemini-3-flash-preview',
    'gemini-2.5-flash',
    'gemini-2.5-pro',
];

const GEMINI_IMAGE_FALLBACKS = [
    'gemini-3.1-flash-image',
    'gemini-2.5-flash-image',
    'gemini-nano-banana-2.1',
    'gemini-3-pro-image',
    'gemini-2.5-flash-image-preview',
    'imagen-4.0-generate-001',
    'imagen-3.0-generate-002',
];

const DITYA_BLOG_CATEGORIES = [
    'Ditya Astroverse',
    'Ancient Wisdom & Science',
    'Business & Wealth',
    'Vedic Mathematics',
    'Tech & Architecture',
    'Personal Growth & Mindset',
    'Global Expansion',
    'Leadership',
    'Networking & Trust',
];

function ai_http_json(string $method, string $url, array $headers = [], ?array $body = null, int $timeout = 45): array {
    if (!function_exists('curl_init')) {
        throw new RuntimeException('PHP cURL extension is required for AI Studio.');
    }

    $ch = curl_init($url);
    $reqHeaders = $headers;
    if ($body !== null) {
        $reqHeaders[] = 'Content-Type: application/json';
    }

    curl_setopt_array($ch, [
        CURLOPT_CUSTOMREQUEST => $method,
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_HTTPHEADER => $reqHeaders,
        CURLOPT_TIMEOUT => $timeout,
        CURLOPT_CONNECTTIMEOUT => 10,
        CURLOPT_FOLLOWLOCATION => true,
    ]);

    if ($body !== null) {
        curl_setopt($ch, CURLOPT_POSTFIELDS, json_encode($body, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES));
    }

    $raw = curl_exec($ch);
    $err = curl_error($ch);
    $status = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
    curl_close($ch);

    if ($raw === false) {
        throw new RuntimeException('AI network request failed: ' . ($err ?: 'Connection error'));
    }

    $data = json_decode($raw, true);
    return ['status' => $status, 'data' => is_array($data) ? $data : [], 'raw' => $raw];
}

function ai_fetch_binary(string $url): array {
    $ch = curl_init($url);
    curl_setopt_array($ch, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_FOLLOWLOCATION => true,
        CURLOPT_TIMEOUT => 25,
    ]);
    $bytes = curl_exec($ch);
    $mime = curl_getinfo($ch, CURLINFO_CONTENT_TYPE) ?: 'image/png';
    $status = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
    curl_close($ch);
    if ($bytes === false || $status >= 400) {
        throw new RuntimeException('Failed to download generated image from provider.');
    }
    return ['mimeType' => explode(';', $mime)[0], 'base64' => base64_encode($bytes)];
}

// =========================================================================
// AI CONFIG & HISTORY STORAGE HELPERS
// =========================================================================

function ai_get_config_record(): ?array {
    $row = get_page_content_row(AI_CONFIG_SLUG);
    if (!$row || empty($row['data'])) return null;
    $parsed = json_decode($row['data'], true);
    return is_array($parsed) ? $parsed : null;
}

function ai_get_public_config(): array {
    $cfg = ai_get_config_record();
    $decrypted = (!empty($cfg['encryptedApiKey'])) ? decrypt_secret((string)$cfg['encryptedApiKey']) : '';
    if (!$cfg || $decrypted === '') {
        return [
            'configured' => false,
            'provider' => $cfg['provider'] ?? 'gemini',
            'keyHint' => '',
            'baseUrl' => '',
            'textModel' => '',
            'imageModel' => '',
            'availableTextModels' => [],
            'availableImageModels' => [],
            'updatedAt' => null,
        ];
    }

    return [
        'configured' => true,
        'provider' => $cfg['provider'] ?? 'gemini',
        'keyHint' => $cfg['keyHint'] ?? mask_api_key($decrypted),
        'baseUrl' => $cfg['baseUrl'] ?? '',
        'textModel' => $cfg['textModel'] ?? '',
        'imageModel' => $cfg['imageModel'] ?? '',
        'availableTextModels' => $cfg['availableTextModels'] ?? [],
        'availableImageModels' => $cfg['availableImageModels'] ?? [],
        'updatedAt' => $cfg['updatedAt'] ?? null,
    ];
}

function ai_list_chat_sessions(): array {
    $row = get_page_content_row(AI_CHAT_INDEX_SLUG);
    if (!$row || empty($row['data'])) return [];
    $list = json_decode($row['data'], true);
    if (!is_array($list)) return [];
    usort($list, fn($a, $b) => strcmp((string)($b['updatedAt'] ?? ''), (string)($a['updatedAt'] ?? '')));
    return $list;
}

function ai_get_chat_session(string $id): ?array {
    $cleanId = preg_replace('/[^a-zA-Z0-9_-]/', '', $id);
    if ($cleanId === '') return null;
    $row = get_page_content_row(AI_CHAT_PREFIX . $cleanId);
    if (!$row || empty($row['data'])) return null;
    $parsed = json_decode($row['data'], true);
    return is_array($parsed) ? $parsed : null;
}

function ai_save_chat_session(array $session): array {
    $cleanId = preg_replace('/[^a-zA-Z0-9_-]/', '', (string)($session['id'] ?? ''));
    $session['id'] = $cleanId;
    $session['updatedAt'] = gmdate('c');

    $title = (string)($session['title'] ?? 'New AI Session');
    upsert_page_content_row(
        AI_CHAT_PREFIX . $cleanId,
        'AI Chat: ' . mb_substr($title, 0, 80),
        json_encode($session, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES)
    );

    $messages = is_array($session['messages'] ?? null) ? $session['messages'] : [];
    $lastMsg = end($messages) ?: [];
    $preview = $lastMsg['blogDraft']['title'] ?? $lastMsg['text'] ?? $lastMsg['imagePrompt'] ?? 'New conversation';

    $hasBlog = false;
    $hasImage = false;
    foreach ($messages as $m) {
        if (!empty($m['blogDraft'])) $hasBlog = true;
        if (!empty($m['imageUrl']) || !empty($m['blogDraft']['imageUrl'])) $hasImage = true;
    }

    $summary = [
        'id' => $cleanId,
        'title' => $title,
        'preview' => mb_substr((string)$preview, 0, 120),
        'messageCount' => count($messages),
        'hasBlog' => $hasBlog,
        'hasImage' => $hasImage,
        'createdAt' => $session['createdAt'] ?? $session['updatedAt'],
        'updatedAt' => $session['updatedAt'],
    ];

    $existing = ai_list_chat_sessions();
    $filtered = array_values(array_filter($existing, fn($s) => ($s['id'] ?? '') !== $cleanId));
    $updated = array_slice(array_merge([$summary], $filtered), 0, 100);
    upsert_page_content_row(
        AI_CHAT_INDEX_SLUG,
        'Admin AI Chat Index',
        json_encode($updated, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES)
    );

    return ['session' => $session, 'summary' => $summary];
}

function ai_delete_chat_session(string $id): void {
    $cleanId = preg_replace('/[^a-zA-Z0-9_-]/', '', $id);
    if ($cleanId === '') return;

    $session = ai_get_chat_session($cleanId);
    if ($session && !empty($session['messages']) && is_array($session['messages'])) {
        foreach ($session['messages'] as $msg) {
            if (!empty($msg['imageId'])) {
                delete_page_content_row(AI_IMAGE_PREFIX . preg_replace('/[^a-zA-Z0-9_-]/', '', (string)$msg['imageId']));
            }
        }
    }

    delete_page_content_row(AI_CHAT_PREFIX . $cleanId);
    $existing = ai_list_chat_sessions();
    $updated = array_values(array_filter($existing, fn($s) => ($s['id'] ?? '') !== $cleanId));
    upsert_page_content_row(
        AI_CHAT_INDEX_SLUG,
        'Admin AI Chat Index',
        json_encode($updated, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES)
    );
}

// =========================================================================
// MODEL DISCOVERY & VALIDATION
// =========================================================================

function score_gemini_text_model(string $id): int {
    $m = strtolower($id);
    if (str_contains($m, 'image') || str_contains($m, 'imagen') || str_contains($m, 'nano-banana')) return -100;
    if (str_contains($m, 'embedding') || str_contains($m, 'aqa') || str_contains($m, 'tts') || str_contains($m, 'audio')) return -200;
    if (str_contains($m, 'robotics') || str_contains($m, 'computer-use') || str_contains($m, 'veo')) return -200;

    if (str_contains($m, 'gemini-2.0') || str_contains($m, 'gemini-1.')) return -50;

    $score = 0;
    if (str_contains($m, 'gemini-3.5')) $score += 62;
    elseif (str_contains($m, 'gemini-3')) $score += 58;
    elseif (str_contains($m, 'gemini-4')) $score += 54;
    elseif (str_contains($m, 'gemini-2.5')) $score += 45;

    if (str_contains($m, 'flash') && !str_contains($m, 'lite')) $score += 22;
    elseif (str_contains($m, 'pro')) $score += 16;
    elseif (str_contains($m, 'lite')) $score += 10;

    // Demote experimental/high-demand preview codenames below stable GA models
    if (
        str_contains($m, 'hydrogen') ||
        str_contains($m, 'neon') ||
        str_contains($m, 'alpha') ||
        str_contains($m, 'beta')
    ) {
        $score -= 35;
    }
    if (str_contains($m, 'exp') || str_contains($m, 'preview')) $score -= 15;
    if (str_contains($m, 'thinking')) $score -= 10;
    return $score;
}

function ai_rank_and_dedupe_models(array $models, callable $scorer): array {
    $clean = array_values(array_unique(array_filter(array_map('trim', $models))));
    usort($clean, fn($a, $b) => $scorer((string)$b) <=> $scorer((string)$a));
    return $clean;
}

function score_gemini_image_model(string $id): int {
    $m = strtolower($id);
    $score = 0;
    if (str_contains($m, 'nano-banana')) $score += 60;
    elseif (str_contains($m, 'gemini-3') && str_contains($m, 'image')) $score += 55;
    elseif (str_contains($m, 'gemini-2.5') && str_contains($m, 'image')) $score += 50;
    elseif (str_contains($m, 'gemini') && str_contains($m, 'image')) $score += 40;
    elseif (str_contains($m, 'imagen-4')) $score += 35;
    elseif (str_contains($m, 'imagen-3')) $score += 30;
    elseif (str_contains($m, 'imagen')) $score += 20;
    else return -100;

    if (str_contains($m, 'fast') || str_contains($m, 'flash')) $score += 5;
    if (str_contains($m, 'exp')) $score -= 5;
    return $score;
}

function ai_validate_and_discover(string $provider, string $apiKey, string $baseUrl = ''): array {
    $cleanKey = trim($apiKey);
    if ($cleanKey === '') {
        throw new RuntimeException('API key is required.');
    }

    if ($provider === 'gemini') {
        $res = ai_http_json('GET', GEMINI_API_BASE . '/models?pageSize=100', ['x-goog-api-key: ' . $cleanKey], null, 20);
        if ($res['status'] >= 400) {
            $err = $res['data']['error']['message'] ?? ("Gemini API rejected the key (HTTP {$res['status']}). Verify your Google AI Studio key.");
            throw new RuntimeException($err);
        }

        $textCandidates = [];
        $imageCandidates = [];
        foreach (($res['data']['models'] ?? []) as $item) {
            $id = preg_replace('/^models\//', '', (string)($item['name'] ?? ''));
            $methods = $item['supportedGenerationMethods'] ?? [];
            if ($id === '') continue;
            $lower = strtolower($id);
            $isImg = str_contains($lower, 'image') || str_contains($lower, 'nano-banana') || str_contains($lower, 'imagen');
            if ($isImg && (in_array('generateContent', $methods, true) || in_array('predict', $methods, true))) {
                $imageCandidates[] = $id;
            } elseif (str_starts_with($lower, 'gemini-') && in_array('generateContent', $methods, true) && score_gemini_text_model($id) > 0) {
                $textCandidates[] = $id;
            }
        }

        usort($textCandidates, fn($a, $b) => score_gemini_text_model($b) <=> score_gemini_text_model($a));
        usort($imageCandidates, fn($a, $b) => score_gemini_image_model($b) <=> score_gemini_image_model($a));

        $textModels = array_slice(array_values(array_unique(array_merge($textCandidates, GEMINI_TEXT_FALLBACKS))), 0, 20);
        $imageModels = array_slice(array_values(array_unique(array_merge($imageCandidates, GEMINI_IMAGE_FALLBACKS))), 0, 12);

        return [
            'valid' => true,
            'provider' => 'gemini',
            'textModels' => $textModels,
            'imageModels' => $imageModels,
            'recommendedTextModel' => $textCandidates[0] ?? 'gemini-2.5-flash',
            'recommendedImageModel' => $imageCandidates[0] ?? 'gemini-2.5-flash-image',
            'message' => 'Connected to Google Gemini API (' . count($textCandidates) . ' text models, ' . count($imageCandidates) . ' image models detected).',
        ];
    }

    if ($provider === 'openai') {
        $res = ai_http_json('GET', 'https://api.openai.com/v1/models', ['Authorization: Bearer ' . $cleanKey], null, 20);
        if ($res['status'] >= 400) {
            $err = $res['data']['error']['message'] ?? ("OpenAI API rejected the key (HTTP {$res['status']}).");
            throw new RuntimeException($err);
        }
        $ids = array_values(array_filter(array_map(fn($m) => (string)($m['id'] ?? ''), $res['data']['data'] ?? [])));
        $detected = array_values(array_filter($ids, function ($id) {
            return (str_starts_with($id, 'gpt-4') || str_starts_with($id, 'gpt-5') || str_starts_with($id, 'o3') || str_starts_with($id, 'o4'))
                && !str_contains($id, 'audio')
                && !str_contains($id, 'realtime')
                && !str_contains($id, 'transcribe')
                && !str_contains($id, 'tts')
                && !str_contains($id, 'image');
        }));
        $preferred = ['gpt-4o', 'gpt-4.1', 'gpt-4o-mini', 'gpt-4.1-mini', 'gpt-5', 'gpt-5-mini'];
        $textModels = array_slice(array_values(array_unique(array_merge(
            array_values(array_filter($preferred, fn($m) => in_array($m, $detected, true))),
            array_slice($detected, 0, 12),
            ['gpt-4o', 'gpt-4o-mini']
        ))), 0, 16);

        return [
            'valid' => true,
            'provider' => 'openai',
            'textModels' => $textModels,
            'imageModels' => ['gpt-image-1', 'dall-e-3', 'dall-e-2'],
            'recommendedTextModel' => $textModels[0] ?? 'gpt-4o',
            'recommendedImageModel' => in_array('gpt-image-1', $ids, true) ? 'gpt-image-1' : 'dall-e-3',
            'message' => 'Connected to OpenAI API (' . count($detected) . ' chat models available).',
        ];
    }

    if ($provider === 'openrouter') {
        $res = ai_http_json('GET', 'https://openrouter.ai/api/v1/auth/key', ['Authorization: Bearer ' . $cleanKey], null, 20);
        if ($res['status'] >= 400) {
            $err = $res['data']['error']['message'] ?? ("OpenRouter rejected the key (HTTP {$res['status']}).");
            throw new RuntimeException($err);
        }
        $textModels = ['google/gemini-2.5-flash', 'google/gemini-2.5-pro', 'openai/gpt-4o', 'openai/gpt-4o-mini', 'anthropic/claude-sonnet-4'];
        $imageModels = ['google/gemini-2.5-flash-image-preview', 'openai/gpt-image-1'];
        return [
            'valid' => true,
            'provider' => 'openrouter',
            'textModels' => $textModels,
            'imageModels' => $imageModels,
            'recommendedTextModel' => $textModels[0],
            'recommendedImageModel' => $imageModels[0],
            'message' => 'Connected to OpenRouter API successfully.',
        ];
    }

    $cleanBase = rtrim(trim($baseUrl), '/');
    if ($cleanBase === '' || !preg_match('/^https?:\/\//i', $cleanBase)) {
        throw new RuntimeException('Please enter a valid Base URL starting with https:// for Custom Provider.');
    }

    $detectedModels = [];
    try {
        $res = ai_http_json('GET', $cleanBase . '/models', ['Authorization: Bearer ' . $cleanKey], null, 15);
        if ($res['status'] === 401 || $res['status'] === 403) {
            throw new RuntimeException("Authentication failed at {$cleanBase} (HTTP {$res['status']}).");
        }
        if ($res['status'] < 400 && is_array($res['data']['data'] ?? null)) {
            foreach ($res['data']['data'] as $m) {
                if (!empty($m['id'])) $detectedModels[] = (string)$m['id'];
            }
            $detectedModels = array_slice($detectedModels, 0, 20);
        }
    } catch (Throwable $e) {
        if (str_contains($e->getMessage(), 'Authentication failed')) throw $e;
    }

    return [
        'valid' => true,
        'provider' => 'custom',
        'textModels' => $detectedModels ?: ['gpt-4o-mini'],
        'imageModels' => ['dall-e-3'],
        'recommendedTextModel' => $detectedModels[0] ?? 'gpt-4o-mini',
        'recommendedImageModel' => 'dall-e-3',
        'message' => $detectedModels ? 'Connected to custom endpoint (' . count($detectedModels) . ' models found).' : 'Custom endpoint configured.',
    ];
}

// =========================================================================
// TEXT & STRUCTURED BLOG GENERATION
// =========================================================================

function strip_md(string $text): string {
    $t = preg_replace('/^#{1,6}\s+/m', '', $text);
    $t = preg_replace('/\*\*(.*?)\*\*/s', '$1', $t);
    $t = preg_replace('/__(.*?)__/s', '$1', $t);
    $t = preg_replace('/`{1,3}([^`]*)`{1,3}/s', '$1', $t);
    $t = preg_replace('/bmcgenie@gmail\.com?/i', 'groupditya@gmail.com', $t);
    return trim((string)$t);
}

function extract_json_object(string $raw): ?array {
    $trimmed = trim($raw);
    $d = json_decode($trimmed, true);
    if (is_array($d)) return $d;

    if (preg_match('/```(?:json)?\s*([\s\S]*?)```/i', $trimmed, $m)) {
        $d = json_decode(trim($m[1]), true);
        if (is_array($d)) return $d;
    }

    $start = strpos($trimmed, '{');
    $end = strrpos($trimmed, '}');
    if ($start !== false && $end !== false && $end > $start) {
        $d = json_decode(substr($trimmed, $start, $end - $start + 1), true);
        if (is_array($d)) return $d;
    }
    return null;
}

function sanitize_blog_slug(string $input): string {
    $slug = strtolower($input);
    $slug = preg_replace('/[^a-z0-9]+/', '-', $slug);
    $slug = trim((string)$slug, '-');
    return substr($slug, 0, 90);
}

function normalize_blog_draft(array $rawBlog, string $fallbackPrompt, ?array $prevDraft = null): array {
    $title = strip_md((string)($rawBlog['title'] ?? 'Untitled Ditya Group Article'));
    $slug = sanitize_blog_slug((string)($rawBlog['slug'] ?? ''))
        ?: sanitize_blog_slug($title)
        ?: ('ditya-article-' . time());
    $category = trim((string)($rawBlog['category'] ?? 'Business & Wealth')) ?: 'Business & Wealth';
    $readTime = trim((string)($rawBlog['readTime'] ?? '6 min read')) ?: '6 min read';
    $authorName = trim((string)($rawBlog['authorName'] ?? 'Ditya Group Editorial')) ?: 'Ditya Group Editorial';
    $excerpt = strip_md((string)($rawBlog['excerpt'] ?? ('Insights from Ditya Group on ' . substr($fallbackPrompt, 0, 100))));
    $content = strip_md((string)($rawBlog['content'] ?? ''));
    $imagePrompt = trim((string)($rawBlog['imagePrompt'] ?? "Cinematic editorial cover photography representing {$title}, luxury dark emerald and warm gold lighting, high resolution, ultra sharp, no text, no watermark"));

    $draft = [
        'title' => $title,
        'slug' => $slug,
        'category' => $category,
        'readTime' => $readTime,
        'authorName' => $authorName,
        'excerpt' => $excerpt,
        'content' => $content,
        'imagePrompt' => $imagePrompt,
    ];
    if (!empty($prevDraft['imageUrl'])) {
        $draft['imageUrl'] = $prevDraft['imageUrl'];
    }
    return $draft;
}

function ai_generate_text_or_blog(array $cfg, string $apiKey, string $mode, string $prompt, array $history, ?array $activeDraft = null, string $requestedModel = ''): array {
    $provider = $cfg['provider'] ?? 'gemini';
    $textModel = $requestedModel ?: ($cfg['textModel'] ?? '');
    $availText = is_array($cfg['availableTextModels'] ?? null) ? $cfg['availableTextModels'] : [];

    $categoriesStr = implode(' | ', DITYA_BLOG_CATEGORIES);
    $draftContext = $activeDraft
        ? "\n\nCURRENT ACTIVE BLOG DRAFT IN THIS CHAT (update and return complete revised JSON if revising):\n" . json_encode([
            'title' => $activeDraft['title'] ?? '',
            'slug' => $activeDraft['slug'] ?? '',
            'category' => $activeDraft['category'] ?? '',
            'readTime' => $activeDraft['readTime'] ?? '',
            'authorName' => $activeDraft['authorName'] ?? '',
            'excerpt' => $activeDraft['excerpt'] ?? '',
            'content' => $activeDraft['content'] ?? '',
            'imagePrompt' => $activeDraft['imagePrompt'] ?? '',
        ], JSON_UNESCAPED_UNICODE)
        : '';

    $systemPrompt = $mode === 'blog'
        ? "You are the Senior Editorial AI Writer for Ditya Group (\"Code Your Destiny. Create Your Legacy.\"), uniting stock market trading, wealth management, Global Business Network (GBN), business consultancy, Vedic mathematics, and technology with Vedic astrology, numerology, Vastu, and ancient wisdom.\n\nCRITICAL OUTPUT RULES:\n1. Return ONLY valid JSON:\n{\n  \"assistantReply\": \"Friendly 1-2 sentence editorial summary.\",\n  \"blog\": {\n    \"title\": \"SEO headline (55-80 chars)\",\n    \"slug\": \"clean-kebab-case-slug\",\n    \"category\": \"Choose from: {$categoriesStr}\",\n    \"readTime\": \"e.g., 6 min read\",\n    \"authorName\": \"Ditya Group Editorial\",\n    \"excerpt\": \"Compelling 2-sentence summary (140-200 chars).\",\n    \"content\": \"700-1100 word article separated by \\n\\n. NO raw markdown (no **, ##, ###). Write clean section headings on their own line and use bullet '• '. Any email mentioned must ONLY be groupditya@gmail.com.\",\n    \"imagePrompt\": \"Cinematic 16:9 luxury dark emerald & warm gold cover image prompt with NO text, NO logos, NO watermarks.\"\n  }\n}\n2. Never leave placeholder brackets like [Insert Name].{$draftContext}"
        : "You are the Ditya Group Executive AI Strategist & Editorial Assistant helping plan high-converting blog topics, outlines, SEO ideas, and image prompts across Ditya Group's 6 Houses and Global Business Network. If mentioning company contact email, only use groupditya@gmail.com.";

    $recentHistory = [];
    foreach (array_slice($history, -10) as $m) {
        $t = (string)($m['text'] ?? '');
        if (!empty($m['blogDraft'])) {
            $t .= "\n[Generated Blog Draft: \"" . ($m['blogDraft']['title'] ?? '') . "\" | Category: " . ($m['blogDraft']['category'] ?? '') . "]";
        }
        if (!empty($m['imagePrompt'])) {
            $t .= "\n[Generated Image Prompt: \"" . $m['imagePrompt'] . "\"]";
        }
        $recentHistory[] = [
            'role' => ($m['role'] ?? 'user') === 'assistant' ? 'assistant' : 'user',
            'text' => trim($t) ?: '(empty)',
        ];
    }

    if ($provider === 'gemini') {
        @set_time_limit(120);
        // Rank live discovered models alongside current GA fallbacks BEFORE testing alternatives
        $sortedPool = ai_rank_and_dedupe_models(
            array_merge($availText, GEMINI_TEXT_FALLBACKS),
            'score_gemini_text_model'
        );
        $models = array_slice(
            array_values(array_unique(array_filter(array_merge([$textModel], $sortedPool)))),
            0,
            12
        );
        $contents = [];
        foreach ($recentHistory as $h) {
            $contents[] = [
                'role' => $h['role'] === 'assistant' ? 'model' : 'user',
                'parts' => [['text' => $h['text']]],
            ];
        }
        $contents[] = ['role' => 'user', 'parts' => [['text' => $prompt]]];

        $tried = [];
        $attemptErrors = [];
        $attemptGeminiText = function (string $model) use ($apiKey, $mode, $systemPrompt, $contents, $prompt, $activeDraft, &$tried, &$attemptErrors) {
            $tried[] = $model;
            $genCfg = [
                'temperature' => $mode === 'blog' ? 0.75 : 0.7,
                'maxOutputTokens' => $mode === 'blog' ? 4096 : 2048,
            ];
            if ($mode === 'blog') $genCfg['responseMimeType'] = 'application/json';

            try {
                $res = ai_http_json(
                    'POST',
                    GEMINI_API_BASE . '/models/' . rawurlencode($model) . ':generateContent',
                    ['x-goog-api-key: ' . $apiKey],
                    [
                        'systemInstruction' => ['parts' => [['text' => $systemPrompt]]],
                        'contents' => $contents,
                        'generationConfig' => $genCfg,
                    ],
                    30
                );
            } catch (Throwable $netErr) {
                $attemptErrors[] = "{$model}: " . $netErr->getMessage();
                return null;
            }

            if ($res['status'] >= 400) {
                $msg = (string)($res['data']['error']['message'] ?? ("HTTP {$res['status']}"));
                $errLine = "Gemini ({$model}): {$msg}";
                $msgLower = strtolower($msg);
                if ($res['status'] === 401 || ($res['status'] === 403 && str_contains($msgLower, 'api key'))) {
                    throw new RuntimeException($errLine);
                }
                $attemptErrors[] = $errLine;
                return null;
            }

            $parts = $res['data']['candidates'][0]['content']['parts'] ?? [];
            $rawText = '';
            foreach ($parts as $p) {
                $rawText .= (string)($p['text'] ?? '');
            }
            $rawText = trim($rawText);
            if ($rawText === '') {
                $attemptErrors[] = "Gemini ({$model}) returned empty response.";
                return null;
            }

            if ($mode === 'blog') {
                $parsed = extract_json_object($rawText);
                if ($parsed && !empty($parsed['blog']) && is_array($parsed['blog'])) {
                    $draft = normalize_blog_draft($parsed['blog'], $prompt, $activeDraft);
                    $reply = trim((string)($parsed['assistantReply'] ?? '')) ?: "I have crafted your article \"{$draft['title']}\".";
                    return ['assistantText' => $reply, 'blogDraft' => $draft, 'usedModel' => $model];
                }
                $fallbackDraft = normalize_blog_draft([
                    'title' => mb_substr($prompt, 0, 75),
                    'content' => $rawText,
                    'excerpt' => mb_substr($rawText, 0, 180),
                ], $prompt, $activeDraft);
                return [
                    'assistantText' => "I generated your blog draft \"{$fallbackDraft['title']}\". Review and customize it below before publishing.",
                    'blogDraft' => $fallbackDraft,
                    'usedModel' => $model,
                ];
            }

            return ['assistantText' => $rawText, 'blogDraft' => null, 'usedModel' => $model];
        };

        foreach ($models as $model) {
            if (in_array($model, $tried, true)) continue;
            $out = $attemptGeminiText($model);
            if ($out !== null) return $out;
        }

        // Last-resort live model discovery against Google AI Studio if cached list had no working models
        try {
            $live = ai_validate_and_discover('gemini', $apiKey);
            $freshList = ai_rank_and_dedupe_models($live['textModels'] ?? [], 'score_gemini_text_model');
            foreach ($freshList as $freshModel) {
                if (in_array($freshModel, $tried, true)) continue;
                if (score_gemini_text_model($freshModel) <= 0) continue;
                $out = $attemptGeminiText($freshModel);
                if ($out !== null) {
                    $out['refreshedTextModels'] = $freshList;
                    return $out;
                }
                if (count($tried) >= 18) break;
            }
        } catch (Throwable $discErr) {
            $attemptErrors[] = 'Live discovery: ' . $discErr->getMessage();
        }

        throw new RuntimeException($attemptErrors[0] ?? 'Gemini API request failed.');
    }

    // OpenAI / OpenRouter / Custom
    $endpointBase = $provider === 'openai'
        ? 'https://api.openai.com/v1'
        : ($provider === 'openrouter' ? 'https://openrouter.ai/api/v1' : rtrim((string)($cfg['baseUrl'] ?? ''), '/'));

    if ($endpointBase === '') throw new RuntimeException('Provider base URL is not configured.');

    $msgs = [['role' => 'system', 'content' => $systemPrompt]];
    foreach ($recentHistory as $h) {
        $msgs[] = ['role' => $h['role'], 'content' => $h['text']];
    }
    $msgs[] = ['role' => 'user', 'content' => $prompt];

    $headers = ['Authorization: Bearer ' . $apiKey];
    if ($provider === 'openrouter') {
        $headers[] = 'HTTP-Referer: https://www.dityagroup.com';
        $headers[] = 'X-Title: Ditya Group Admin AI Studio';
    }

    $payload = [
        'model' => $textModel,
        'messages' => $msgs,
        'temperature' => $mode === 'blog' ? 0.75 : 0.7,
    ];
    if ($mode === 'blog' && $provider === 'openai') {
        $payload['response_format'] = ['type' => 'json_object'];
    }

    $res = ai_http_json('POST', $endpointBase . '/chat/completions', $headers, $payload, 50);
    if ($res['status'] >= 400) {
        throw new RuntimeException($res['data']['error']['message'] ?? ("AI provider error (HTTP {$res['status']})."));
    }

    $rawText = trim((string)($res['data']['choices'][0]['message']['content'] ?? ''));
    if ($rawText === '') throw new RuntimeException('AI model returned an empty response.');

    if ($mode === 'blog') {
        $parsed = extract_json_object($rawText);
        if ($parsed && !empty($parsed['blog']) && is_array($parsed['blog'])) {
            $draft = normalize_blog_draft($parsed['blog'], $prompt, $activeDraft);
            $reply = trim((string)($parsed['assistantReply'] ?? '')) ?: "I have drafted \"{$draft['title']}\".";
            return ['assistantText' => $reply, 'blogDraft' => $draft, 'usedModel' => $textModel];
        }
        $fallbackDraft = normalize_blog_draft([
            'title' => mb_substr($prompt, 0, 75),
            'content' => $rawText,
            'excerpt' => mb_substr($rawText, 0, 180),
        ], $prompt, $activeDraft);
        return [
            'assistantText' => "I generated your blog draft \"{$fallbackDraft['title']}\".",
            'blogDraft' => $fallbackDraft,
            'usedModel' => $textModel,
        ];
    }

    return ['assistantText' => $rawText, 'blogDraft' => null, 'usedModel' => $textModel];
}

// =========================================================================
// IMAGE GENERATION
// =========================================================================

function ai_generate_image_asset(array $cfg, string $apiKey, string $prompt, string $aspectRatio = '16:9', string $style = '', string $requestedModel = ''): array {
    $provider = $cfg['provider'] ?? 'gemini';
    $imageModel = $requestedModel ?: ($cfg['imageModel'] ?? '');
    $availImg = is_array($cfg['availableImageModels'] ?? null) ? $cfg['availableImageModels'] : [];

    $styledPrompt = ($style !== '' && $style !== 'none')
        ? trim($prompt) . ". Visual style: {$style}. High resolution, refined composition, aspect ratio {$aspectRatio}."
        : trim($prompt) . ". High quality, crisp editorial photography/artwork, aspect ratio {$aspectRatio}.";

    if ($provider === 'gemini') {
        @set_time_limit(120);
        $sortedImgPool = ai_rank_and_dedupe_models(
            array_merge($availImg, GEMINI_IMAGE_FALLBACKS),
            'score_gemini_image_model'
        );
        $models = array_slice(
            array_values(array_unique(array_filter(array_merge([$imageModel], $sortedImgPool)))),
            0,
            10
        );
        $lastErr = 'Gemini image generation failed. Ensure your API key has image generation enabled.';
        $tried = [];

        $attemptImageModel = function (string $model) use ($apiKey, $styledPrompt, $aspectRatio, &$tried, &$lastErr) {
            $tried[] = $model;
            $lower = strtolower($model);
            if (str_starts_with($lower, 'imagen')) {
                try {
                    $res = ai_http_json(
                        'POST',
                        GEMINI_API_BASE . '/models/' . rawurlencode($model) . ':predict',
                        ['x-goog-api-key: ' . $apiKey],
                        [
                            'instances' => [['prompt' => $styledPrompt]],
                            'parameters' => ['sampleCount' => 1, 'aspectRatio' => $aspectRatio],
                        ],
                        40
                    );
                } catch (Throwable $netErr) {
                    $lastErr = "Imagen ({$model}): " . $netErr->getMessage();
                    return null;
                }
                if ($res['status'] >= 400) {
                    $lastErr = "Imagen ({$model}): " . ($res['data']['error']['message'] ?? "HTTP {$res['status']}");
                    return null;
                }
                $pred = $res['data']['predictions'][0] ?? null;
                if (!empty($pred['bytesBase64Encoded'])) {
                    return [
                        'mimeType' => $pred['mimeType'] ?? 'image/png',
                        'base64' => $pred['bytesBase64Encoded'],
                        'usedModel' => $model,
                    ];
                }
                return null;
            }

            $runGenerate = function (bool $withImgCfg) use ($model, $apiKey, $styledPrompt, $aspectRatio) {
                $genCfg = ['responseModalities' => ['TEXT', 'IMAGE']];
                if ($withImgCfg) $genCfg['imageConfig'] = ['aspectRatio' => $aspectRatio];
                return ai_http_json(
                    'POST',
                    GEMINI_API_BASE . '/models/' . rawurlencode($model) . ':generateContent',
                    ['x-goog-api-key: ' . $apiKey],
                    ['contents' => [['parts' => [['text' => $styledPrompt]]]], 'generationConfig' => $genCfg],
                    40
                );
            };

            try {
                $res = $runGenerate(true);
                if ($res['status'] === 400 && str_contains(strtolower((string)($res['data']['error']['message'] ?? '')), 'imageconfig')) {
                    $res = $runGenerate(false);
                }
            } catch (Throwable $netErr) {
                $lastErr = "Gemini Image ({$model}): " . $netErr->getMessage();
                return null;
            }

            if ($res['status'] >= 400) {
                $msg = $res['data']['error']['message'] ?? ("HTTP {$res['status']}");
                $lastErr = "Gemini Image ({$model}): {$msg}";
                $msgLower = strtolower((string)$msg);
                if ($res['status'] === 401 || ($res['status'] === 403 && str_contains($msgLower, 'api key'))) {
                    throw new RuntimeException($lastErr);
                }
                return null;
            }

            $parts = $res['data']['candidates'][0]['content']['parts'] ?? [];
            foreach ($parts as $p) {
                $inline = $p['inlineData'] ?? (isset($p['inline_data']) ? ['mimeType' => $p['inline_data']['mime_type'] ?? 'image/png', 'data' => $p['inline_data']['data'] ?? ''] : null);
                if (!empty($inline['data'])) {
                    return [
                        'mimeType' => $inline['mimeType'] ?? 'image/png',
                        'base64' => $inline['data'],
                        'usedModel' => $model,
                    ];
                }
            }
            $lastErr = "Gemini ({$model}) responded without image bytes.";
            return null;
        };

        foreach ($models as $model) {
            if (in_array($model, $tried, true)) continue;
            $out = $attemptImageModel($model);
            if ($out !== null) return $out;
        }

        try {
            $live = ai_validate_and_discover('gemini', $apiKey);
            $freshImgs = ai_rank_and_dedupe_models($live['imageModels'] ?? [], 'score_gemini_image_model');
            foreach ($freshImgs as $freshImg) {
                if (in_array($freshImg, $tried, true)) continue;
                if (score_gemini_image_model($freshImg) <= 0) continue;
                $out = $attemptImageModel($freshImg);
                if ($out !== null) {
                    $out['refreshedImageModels'] = $freshImgs;
                    return $out;
                }
            }
        } catch (Throwable) {
            // keep original lastErr
        }

        throw new RuntimeException($lastErr);
    }

    if ($provider === 'openai') {
        $model = $imageModel ?: 'gpt-image-1';
        $isGpt = str_starts_with($model, 'gpt-image');
        $size = $aspectRatio === '16:9' ? ($isGpt ? '1536x1024' : '1792x1024')
            : ($aspectRatio === '9:16' ? ($isGpt ? '1024x1536' : '1024x1792') : '1024x1024');
        $body = ['model' => $model, 'prompt' => $styledPrompt, 'n' => 1, 'size' => $size];
        if (!$isGpt) $body['response_format'] = 'b64_json';

        $res = ai_http_json('POST', 'https://api.openai.com/v1/images/generations', ['Authorization: Bearer ' . $apiKey], $body, 55);
        if ($res['status'] >= 400) {
            throw new RuntimeException($res['data']['error']['message'] ?? ("OpenAI image error (HTTP {$res['status']})."));
        }
        $item = $res['data']['data'][0] ?? [];
        if (!empty($item['b64_json'])) {
            return ['mimeType' => 'image/png', 'base64' => $item['b64_json'], 'usedModel' => $model];
        }
        if (!empty($item['url'])) {
            $fetched = ai_fetch_binary($item['url']);
            return ['mimeType' => $fetched['mimeType'], 'base64' => $fetched['base64'], 'usedModel' => $model];
        }
        throw new RuntimeException('OpenAI did not return image data.');
    }

    if ($provider === 'openrouter') {
        $model = $imageModel ?: 'google/gemini-2.5-flash-image-preview';
        $res = ai_http_json(
            'POST',
            'https://openrouter.ai/api/v1/chat/completions',
            ['Authorization: Bearer ' . $apiKey, 'HTTP-Referer: https://www.dityagroup.com', 'X-Title: Ditya Group Admin AI Studio'],
            ['model' => $model, 'modalities' => ['image', 'text'], 'messages' => [['role' => 'user', 'content' => $styledPrompt]]],
            55
        );
        if ($res['status'] >= 400) {
            throw new RuntimeException($res['data']['error']['message'] ?? ("OpenRouter image error (HTTP {$res['status']})."));
        }
        $imgUrl = $res['data']['choices'][0]['message']['images'][0]['image_url']['url']
            ?? $res['data']['choices'][0]['message']['images'][0]['url']
            ?? '';
        if ($imgUrl !== '' && str_starts_with($imgUrl, 'data:') && preg_match('/^data:([^;]+);base64,(.+)$/', $imgUrl, $m)) {
            return ['mimeType' => $m[1], 'base64' => $m[2], 'usedModel' => $model];
        }
        if ($imgUrl !== '' && str_starts_with($imgUrl, 'http')) {
            $fetched = ai_fetch_binary($imgUrl);
            return ['mimeType' => $fetched['mimeType'], 'base64' => $fetched['base64'], 'usedModel' => $model];
        }
        throw new RuntimeException('OpenRouter model did not return an image.');
    }

    // Custom OpenAI-compatible image endpoint
    $cleanBase = rtrim((string)($cfg['baseUrl'] ?? ''), '/');
    $model = $imageModel ?: 'dall-e-3';
    $res = ai_http_json(
        'POST',
        $cleanBase . '/images/generations',
        ['Authorization: Bearer ' . $apiKey],
        ['model' => $model, 'prompt' => $styledPrompt, 'n' => 1, 'size' => '1024x1024', 'response_format' => 'b64_json'],
        55
    );
    if ($res['status'] >= 400) {
        throw new RuntimeException($res['data']['error']['message'] ?? ("Custom image error (HTTP {$res['status']})."));
    }
    $item = $res['data']['data'][0] ?? [];
    if (!empty($item['b64_json'])) {
        return ['mimeType' => 'image/png', 'base64' => $item['b64_json'], 'usedModel' => $model];
    }
    if (!empty($item['url'])) {
        $fetched = ai_fetch_binary($item['url']);
        return ['mimeType' => $fetched['mimeType'], 'base64' => $fetched['base64'], 'usedModel' => $model];
    }
    throw new RuntimeException('Custom provider did not return image data.');
}
