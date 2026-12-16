<?php
/**
 * Ditya Group — Hostinger Shared Hosting Unified PHP API Router
 * Handles every /api/* and /api/admin/* endpoint natively on Hostinger Apache/PHP 8 + MariaDB.
 */

declare(strict_types=1);

require_once __DIR__ . '/_lib.php';
require_once __DIR__ . '/_smtp.php';
require_once __DIR__ . '/_sync.php';
require_once __DIR__ . '/_ai.php';

$method = strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET');
if ($method === 'OPTIONS') {
    http_response_code(204);
    exit;
}
if ($method === 'HEAD') {
    $method = 'GET';
}

$rawRoute = (string)($_GET['__route'] ?? '');
if ($rawRoute === '') {
    $uriPath = (string)(parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?? '/');
    $rawRoute = preg_replace('/^\/api\/?/', '', $uriPath);
}
$route = trim($rawRoute, '/');
// Normalize legacy .php suffixes if requested directly
$route = preg_replace('/\.php$/', '', $route);

function parse_takeaways_col($raw): array {
    if (is_array($raw)) {
        return array_values(array_filter(array_map('trim', $raw)));
    }
    $str = trim((string)$raw);
    if ($str === '') return [];
    $dec = json_decode($str, true);
    if (is_array($dec)) {
        return array_values(array_filter(array_map('trim', $dec)));
    }
    return array_values(array_filter(array_map('trim', preg_split('/\r?\n/', $str) ?: [])));
}

function encode_takeaways_col($raw): string {
    $list = parse_takeaways_col($raw);
    return $list ? json_encode($list, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES) : '[]';
}

function get_recent_blog_titles(?PDO $pdo, int $limit = 20): array {
    if (!$pdo) return [];
    try {
        $stmt = $pdo->query("SELECT title FROM `Blog` ORDER BY createdAt DESC LIMIT " . max(1, (int)$limit));
        $rows = $stmt->fetchAll() ?: [];
        return array_values(array_filter(array_map(fn($r) => trim((string)($r['title'] ?? '')), $rows)));
    } catch (Throwable) {
        return [];
    }
}

function deduplicate_blog_slug(PDO $pdo, string $baseSlug, string $excludeId = ''): string {
    $clean = sanitize_blog_slug($baseSlug) ?: ('ditya-blog-' . time());
    $candidate = $clean;
    $counter = 2;
    while ($counter < 50) {
        if ($excludeId !== '') {
            $chk = $pdo->prepare('SELECT id FROM `Blog` WHERE slug = ? AND id <> ? LIMIT 1');
            $chk->execute([$candidate, $excludeId]);
        } else {
            $chk = $pdo->prepare('SELECT id FROM `Blog` WHERE slug = ? LIMIT 1');
            $chk->execute([$candidate]);
        }
        if (!$chk->fetch()) return $candidate;
        $candidate = substr($clean, 0, 82) . '-' . $counter;
        $counter++;
    }
    return substr($clean, 0, 75) . '-' . time();
}

function compute_next_schedule_iso(string $interval, ?int $fromTs = null): string {
    $base = $fromTs ?? time();
    if ($interval === '6h') return gmdate('c', $base + 6 * 3600);
    if ($interval === '12h') return gmdate('c', $base + 12 * 3600);
    if ($interval === '48h') return gmdate('c', $base + 48 * 3600);
    if ($interval === 'daily_9am') {
        $next = strtotime('tomorrow 03:30:00 UTC', $base); // ~9:00 AM IST
        return gmdate('c', $next ?: ($base + 86400));
    }
    return gmdate('c', $base + 86400);
}

function publish_topic_via_smart_ai(PDO $pdo, string $topic, string $category, string $instructions, string $publishMode, string $customImageUrl = '', bool $skipAiImage = false): array {
    $cfg = ai_get_config_record();
    $recentTitles = get_recent_blog_titles($pdo, 20);
    $gen = ai_generate_blog_with_smart_fallback($cfg, $topic, [], null, $recentTitles, $category, $instructions);
    $draft = $gen['draft'];

    $image = trim($customImageUrl);
    $usedSvgCover = false;
    if ($image === '') {
        if ($skipAiImage) {
            $image = build_themed_svg_cover_data_url((string)$draft['title'], (string)$draft['category']);
            $usedSvgCover = true;
        } else {
            $cover = ai_generate_cover_with_smart_fallback($cfg, $draft['title'], $draft['category'], $draft['imagePrompt'] ?? '');
            $image = $cover['dataUrl'];
            $usedSvgCover = (bool)($cover['isSvgFallback'] ?? false);
        }
    }

    $slug = deduplicate_blog_slug($pdo, (string)($draft['slug'] ?? $draft['title']));
    $id = generate_cuid_like('blg_');
    $now = now_mysql_utc();
    $isPublished = $publishMode === 'draft' ? 0 : 1;
    $takeawaysJson = encode_takeaways_col($draft['takeaways'] ?? []);

    $stmt = $pdo->prepare('INSERT INTO `Blog` (id, title, slug, excerpt, content, takeaways, image, category, readTime, authorName, authorRole, published, featured, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)');
    $stmt->execute([
        $id,
        $draft['title'],
        $slug,
        $draft['excerpt'],
        $draft['content'],
        $takeawaysJson,
        $image,
        $draft['category'],
        $draft['readTime'],
        $draft['authorName'] ?: 'Ditya Group Editorial',
        'Ditya Group Editorial',
        $isPublished,
        $now,
        $now,
    ]);

    if ($isPublished === 1) {
        trigger_hostinger_sync(false);
    }

    return [
        'id' => $id,
        'title' => $draft['title'],
        'slug' => $slug,
        'excerpt' => $draft['excerpt'],
        'content' => $draft['content'],
        'takeaways' => $draft['takeaways'] ?? [],
        'image' => $image,
        'category' => $draft['category'],
        'readTime' => $draft['readTime'],
        'authorName' => $draft['authorName'] ?: 'Ditya Group Editorial',
        'published' => $isPublished === 1,
        'featured' => false,
        'createdAt' => gmdate('c'),
        'usedModel' => $gen['usedModel'] ?? 'ai',
        'usedFallback' => (bool)($gen['usedFallback'] ?? false),
        'usedSvgCover' => $usedSvgCover,
    ];
}

function process_due_blog_scheduler(?PDO $pdo, bool $forceOne = false): array {
    if (!$pdo) return ['published' => 0, 'items' => []];
    $sched = get_blog_scheduler_config();
    $nowTs = time();
    $publishedItems = [];
    $changed = false;

    // 1. Check queued items whose scheduledFor has arrived (or any pending item when forced)
    $queue = is_array($sched['queue'] ?? null) ? $sched['queue'] : [];
    foreach ($queue as &$item) {
        if (($item['status'] ?? '') !== 'PENDING') continue;
        $dueTs = !empty($item['scheduledFor']) ? strtotime((string)$item['scheduledFor']) : $nowTs;
        $isDue = $forceOne || ($dueTs !== false && $dueTs <= $nowTs);
        if (!$isDue) continue;

        try {
            $saved = publish_topic_via_smart_ai(
                $pdo,
                (string)$item['topic'],
                (string)($item['category'] ?? ($sched['defaultCategory'] ?? 'Business & Wealth')),
                (string)($item['instructions'] ?? ''),
                (string)($item['publishMode'] ?? ($sched['publishMode'] ?? 'publish'))
            );
            $item['status'] = ($saved['published'] ? 'PUBLISHED' : 'DRAFTED');
            $item['completedAt'] = gmdate('c');
            $item['publishedSlug'] = $saved['slug'];
            $item['error'] = null;
            $publishedItems[] = $saved;
            $changed = true;
            $sched['lastRunAt'] = gmdate('c');
            if ($forceOne) break;
        } catch (Throwable $e) {
            $item['status'] = 'FAILED';
            $item['error'] = $e->getMessage();
            $changed = true;
        }
    }
    unset($item);
    $sched['queue'] = $queue;

    // 2. Recurring auto-post if scheduler enabled and no queue item ran
    if (empty($publishedItems) && !empty($sched['enabled'])) {
        $nextTs = !empty($sched['nextRunAt']) ? strtotime((string)$sched['nextRunAt']) : 0;
        $recurringDue = $forceOne || ($nextTs === 0 || $nextTs <= $nowTs);
        if ($recurringDue) {
            $pool = $sched['autoTopicsPool'] ?? [];
            if (!empty($pool)) {
                $recentTitles = get_recent_blog_titles($pdo, 30);
                $chosen = $pool[array_rand($pool)];
                foreach ($pool as $cand) {
                    $alreadyUsed = false;
                    foreach ($recentTitles as $rt) {
                        if (str_contains(strtolower($rt), strtolower(substr($cand, 0, 28)))) {
                            $alreadyUsed = true;
                            break;
                        }
                    }
                    if (!$alreadyUsed) {
                        $chosen = $cand;
                        break;
                    }
                }
                try {
                    $saved = publish_topic_via_smart_ai(
                        $pdo,
                        $chosen,
                        (string)($sched['defaultCategory'] ?? 'Business & Wealth'),
                        'Write a fresh executive article for Ditya Group readers.',
                        (string)($sched['publishMode'] ?? 'publish')
                    );
                    $publishedItems[] = $saved;
                    $sched['lastRunAt'] = gmdate('c');
                    $sched['nextRunAt'] = compute_next_schedule_iso((string)($sched['interval'] ?? '24h'), $nowTs);
                    $changed = true;
                } catch (Throwable $e) {
                    error_log('[HostingerPHP] Recurring auto-post error: ' . $e->getMessage());
                }
            }
        }
    } elseif ($changed && !empty($sched['enabled'])) {
        $sched['nextRunAt'] = compute_next_schedule_iso((string)($sched['interval'] ?? '24h'), $nowTs);
    }

    if ($changed) {
        save_blog_scheduler_config($sched);
    }

    return ['published' => count($publishedItems), 'items' => $publishedItems, 'scheduler' => $sched];
}

// =========================================================================
// PUBLIC API ROUTES
// =========================================================================

if ($route === 'cron/publish-scheduled' && ($method === 'GET' || $method === 'POST')) {
    $pdo = get_pdo();
    $res = process_due_blog_scheduler($pdo, false);
    json_response(['success' => true, 'data' => $res]);
}

if ($route === 'header' && $method === 'GET') {
    $data = get_merged_page_content('header');
    json_response(['success' => true, 'data' => $data]);
}

if ($route === 'footer' && $method === 'GET') {
    $data = get_merged_page_content('footer');
    json_response(['success' => true, 'data' => $data]);
}

if ($route === 'blogs' && $method === 'GET') {
    $defaults = get_defaults_bundle();
    $defaultPosts = is_array($defaults['BLOG_POSTS'] ?? null) ? $defaults['BLOG_POSTS'] : [];
    $requestedSlug = trim((string)($_GET['slug'] ?? ''));
    $limit = max(0, (int)($_GET['limit'] ?? 0));

    $pdo = get_pdo();
    // Lightweight opportunistic check for overdue scheduled posts (no-op if none due)
    try {
        if ($pdo && $requestedSlug === '') {
            $schedCheck = get_blog_scheduler_config();
            $hasPending = false;
            foreach (($schedCheck['queue'] ?? []) as $qi) {
                if (($qi['status'] ?? '') === 'PENDING' && (!empty($qi['scheduledFor']) && strtotime((string)$qi['scheduledFor']) <= time())) {
                    $hasPending = true;
                    break;
                }
            }
            $recurringDue = !empty($schedCheck['enabled']) && (empty($schedCheck['nextRunAt']) || strtotime((string)$schedCheck['nextRunAt']) <= time());
            if ($hasPending || $recurringDue) {
                process_due_blog_scheduler($pdo, false);
            }
        }
    } catch (Throwable) {
        // Ignore scheduler probe failure on public read
    }

    $dbPosts = [];
    if ($pdo) {
        try {
            $stmt = $pdo->query('SELECT id, title, slug, excerpt, content, takeaways, image, category, readTime, authorName, published, featured, createdAt FROM `Blog` WHERE published = 1 ORDER BY featured DESC, createdAt DESC');
            $dbPosts = $stmt->fetchAll() ?: [];
        } catch (Throwable $e) {
            error_log('[HostingerPHP] public /api/blogs failed: ' . $e->getMessage());
        }
    }

    if ($requestedSlug !== '') {
        $post = null;
        foreach ($dbPosts as $row) {
            if (($row['slug'] ?? '') === $requestedSlug) {
                $paragraphs = array_values(array_filter(array_map('trim', explode("\n\n", (string)($row['content'] ?? '')))));
                $post = [
                    'title' => $row['title'] ?: 'Article',
                    'category' => $row['category'] ?: 'Articles',
                    'author' => $row['authorName'] ?: 'Ditya Group',
                    'date' => safe_format_blog_date($row['createdAt'] ?? null),
                    'readTime' => $row['readTime'] ?: '5 min read',
                    'excerpt' => $row['excerpt'] ?: '',
                    'takeaways' => parse_takeaways_col($row['takeaways'] ?? ''),
                    'featured' => (bool)($row['featured'] ?? false),
                    'image' => $row['image'] ?: '/images/hero-banner-clean.jpg',
                    'content' => $paragraphs,
                ];
                break;
            }
        }
        if (!$post) {
            foreach ($defaultPosts as $p) {
                $aliases = is_array($p['aliases'] ?? null) ? $p['aliases'] : [];
                if (($p['slug'] ?? '') === $requestedSlug || in_array($requestedSlug, $aliases, true)) {
                    $post = [
                        'title' => $p['title'],
                        'category' => $p['category'],
                        'author' => $p['author'] ?? 'Ditya Group',
                        'date' => $p['date'] ?? 'Recently',
                        'readTime' => $p['readTime'] ?? '5 min read',
                        'excerpt' => $p['excerpt'] ?? '',
                        'image' => $p['image'] ?? '/images/hero-banner-clean.jpg',
                        'content' => $p['content'] ?? [],
                    ];
                    break;
                }
            }
        }
        if (!$post) {
            json_response(['success' => false, 'message' => 'Article not found.'], 404);
        }

        $recent = [];
        foreach ($dbPosts as $row) {
            if (($row['slug'] ?? '') !== $requestedSlug && count($recent) < 3) {
                $recent[] = [
                    'id' => $row['id'],
                    'title' => $row['title'],
                    'slug' => $row['slug'],
                    'date' => safe_format_blog_date($row['createdAt'] ?? null),
                ];
            }
        }
        foreach ($defaultPosts as $p) {
            if (($p['slug'] ?? '') !== $requestedSlug && count($recent) < 3) {
                $already = false;
                foreach ($recent as $r) {
                    if ($r['slug'] === $p['slug']) { $already = true; break; }
                }
                if (!$already) {
                    $recent[] = [
                        'id' => $p['id'],
                        'title' => $p['title'],
                        'slug' => $p['slug'],
                        'date' => $p['date'] ?? 'Recently',
                    ];
                }
            }
        }

        json_response(['success' => true, 'data' => ['post' => $post, 'recentPosts' => $recent]]);
    }

    $items = [];
    $seenSlugs = [];
    foreach ($dbPosts as $p) {
        if (empty($p['slug'])) continue;
        $seenSlugs[$p['slug']] = true;
        $items[] = [
            'id' => $p['id'],
            'title' => $p['title'] ?: 'Untitled Post',
            'slug' => $p['slug'],
            'category' => $p['category'] ?: 'General',
            'excerpt' => $p['excerpt'] ?: '',
            'takeaways' => parse_takeaways_col($p['takeaways'] ?? ''),
            'featured' => (bool)($p['featured'] ?? false),
            'date' => safe_format_blog_date($p['createdAt'] ?? null),
            'readTime' => $p['readTime'] ?: '5 min read',
            'image' => $p['image'] ?: '/images/hero-banner-clean.jpg',
        ];
    }
    foreach ($defaultPosts as $bp) {
        if (empty($bp['slug']) || isset($seenSlugs[$bp['slug']])) continue;
        $items[] = [
            'id' => $bp['id'],
            'title' => $bp['title'],
            'slug' => $bp['slug'],
            'category' => $bp['category'],
            'excerpt' => $bp['excerpt'],
            'date' => $bp['date'] ?? 'Recently',
            'readTime' => $bp['readTime'] ?? '5 min read',
            'image' => $bp['image'] ?: '/images/hero-banner-clean.jpg',
        ];
    }

    if ($limit > 0) {
        $items = array_slice($items, 0, $limit);
    }
    json_response(['success' => true, 'data' => $items]);
}

if ($route === 'inquiries' && $method === 'POST') {
    $body = read_json_body();
    $name = trim((string)($body['name'] ?? '')) ?: 'Anonymous User';
    $phone = trim((string)($body['phone'] ?? ''));
    $email = strtolower(trim((string)($body['email'] ?? '')));
    $service = trim((string)($body['service'] ?? '')) ?: null;
    $message = trim((string)($body['message'] ?? '')) ?: null;
    $source = trim((string)($body['source'] ?? '')) ?: 'Contact Page Form';

    if ($phone === '' || $email === '' || !filter_var($email, FILTER_VALIDATE_EMAIL)) {
        json_response(['success' => false, 'message' => 'Phone number and valid Email address are required.'], 400);
    }

    $saved = null;
    $pdo = get_pdo();
    if ($pdo) {
        try {
            $id = generate_cuid_like('inq_');
            $now = now_mysql_utc();
            $stmt = $pdo->prepare('INSERT INTO `Inquiry` (id, name, phone, email, service, message, source, status, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
            $stmt->execute([$id, $name, $phone, $email, $service, $message, $source, 'NEW', $now, $now]);
            $saved = ['id' => $id, 'name' => $name, 'phone' => $phone, 'email' => $email, 'status' => 'NEW'];
        } catch (Throwable $e) {
            error_log('[HostingerPHP] Inquiry save failed: ' . $e->getMessage());
        }
    }

    send_inquiry_notification_email([
        'name' => $name,
        'phone' => $phone,
        'email' => $email,
        'service' => $service,
        'message' => $message,
        'source' => $source,
    ]);

    json_response([
        'success' => true,
        'message' => 'Thank you! Your request has been received. Our team will contact you shortly.',
        'data' => $saved ?: ['name' => $name, 'email' => $email, 'phone' => $phone, 'status' => 'PENDING'],
    ], $saved ? 201 : 200);
}

if ($route === 'newsletter' && $method === 'POST') {
    $body = read_json_body();
    $email = strtolower(trim((string)($body['email'] ?? '')));
    if ($email === '' || !filter_var($email, FILTER_VALIDATE_EMAIL)) {
        json_response(['success' => false, 'message' => 'A valid email address is required.'], 400);
    }

    $pdo = get_pdo();
    if ($pdo) {
        try {
            $stmt = $pdo->prepare('SELECT id FROM `Subscriber` WHERE email = ? LIMIT 1');
            $stmt->execute([$email]);
            if ($stmt->fetch()) {
                json_response(['success' => true, 'message' => 'You are already subscribed to our newsletter!']);
            }
            $ins = $pdo->prepare('INSERT INTO `Subscriber` (id, email, createdAt) VALUES (?, ?, ?)');
            $ins->execute([generate_cuid_like('sub_'), $email, now_mysql_utc()]);
            json_response(['success' => true, 'message' => 'Thank you for subscribing to Ditya Group newsletter!']);
        } catch (Throwable $e) {
            error_log('[HostingerPHP] Newsletter DB save error: ' . $e->getMessage());
        }
    }

    send_gmail_smtp(
        'groupditya@gmail.com',
        "New Newsletter Subscriber: {$email}",
        "<p>New subscriber: <strong>" . htmlspecialchars($email, ENT_QUOTES, 'UTF-8') . "</strong></p>",
        'Ditya Group Newsletter',
        $email
    );
    json_response(['success' => true, 'message' => 'Thank you for subscribing to Ditya Group newsletter!']);
}

// =========================================================================
// UNAUTHENTICATED ADMIN AUTH ROUTES
// =========================================================================

if ($route === 'admin/login' && $method === 'POST') {
    check_login_rate_limit();
    $body = read_json_body();
    $email = strtolower(trim((string)($body['email'] ?? '')));
    $password = (string)($body['password'] ?? '');

    if ($email === '' || $password === '') {
        json_response(['success' => false, 'message' => 'Administrator credentials are required.'], 400);
    }
    if (!is_valid_gmail($email)) {
        json_response(['success' => false, 'message' => 'Administrator access requires a valid @gmail.com address.'], 400);
    }
    if (!is_authorized_admin_email($email) || !verify_admin_password($password)) {
        record_failed_login();
        json_response(['success' => false, 'message' => 'Invalid administrative credentials.'], 401);
    }

    clear_login_rate_limit();
    set_admin_session_cookie($email);
    json_response([
        'success' => true,
        'message' => 'Authentication successful. Redirecting to executive dashboard...',
    ]);
}

if ($route === 'admin/logout' && $method === 'POST') {
    clear_admin_session_cookie();
    json_response(['success' => true, 'message' => 'Signed out successfully']);
}

if ($route === 'admin/forgot-password' && $method === 'POST') {
    $body = read_json_body();
    $email = strtolower(trim((string)($body['email'] ?? '')));
    if ($email === '') {
        json_response(['success' => false, 'message' => 'Email is required.'], 400);
    }
    if (!is_valid_gmail($email)) {
        json_response(['success' => false, 'message' => 'Please enter a valid administrator Gmail address (@gmail.com).'], 400);
    }
    if (!is_authorized_admin_email($email)) {
        json_response(['success' => false, 'message' => 'This email is not authorized for administrator access.'], 403);
    }

    $otp = (string)random_int(100000, 999999);
    $record = get_admin_security_record();
    $record['otp'] = $otp;
    $record['otpExpiry'] = (int)(microtime(true) * 1000) + (10 * 60 * 1000);
    save_admin_security_record($record);

    send_admin_otp_email($email, $otp);

    json_response([
        'success' => true,
        'message' => 'A 6-digit verification code has been dispatched to your email. Enter the code below to proceed.',
    ]);
}

if ($route === 'admin/reset-password' && $method === 'POST') {
    $body = read_json_body();
    $otp = (string)($body['otp'] ?? '');
    $newPassword = (string)($body['newPassword'] ?? '');
    if ($otp === '' || $newPassword === '') {
        json_response(['success' => false, 'message' => 'OTP and new password are required.'], 400);
    }
    if (strlen($newPassword) < 6) {
        json_response(['success' => false, 'message' => 'Password must be at least 6 characters.'], 400);
    }
    $check = verify_admin_otp($otp);
    if (!$check['valid']) {
        json_response(['success' => false, 'message' => $check['error'] ?? 'Invalid or expired OTP.'], 400);
    }
    update_admin_password($newPassword);
    json_response(['success' => true, 'message' => 'Password has been securely updated. You may now log in.']);
}

// =========================================================================
// PROTECTED ADMIN ROUTES (REQUIRE VALID ADMIN SESSION)
// =========================================================================

$adminSession = require_admin_session();

// 1. Admin Profile & Email
if ($route === 'admin/profile') {
    if ($method === 'GET') {
        $record = get_admin_security_record();
        $email = $record['adminEmail'] ?? ADMIN_PRIMARY_EMAIL;
        json_response([
            'success' => true,
            'data' => [
                'adminEmail' => $email,
                'lastChangedAt' => $record['lastChangedAt'] ?? null,
            ],
        ]);
    }
    if ($method === 'PUT') {
        $body = read_json_body();
        $newEmail = strtolower(trim((string)($body['newEmail'] ?? '')));
        $password = (string)($body['password'] ?? '');
        if ($newEmail === '' || $password === '') {
            json_response(['success' => false, 'message' => 'New Gmail address and current password are required.'], 400);
        }
        if (!is_valid_gmail($newEmail)) {
            json_response(['success' => false, 'message' => 'The new email must be a valid @gmail.com address.'], 400);
        }
        if (!verify_admin_password($password)) {
            json_response(['success' => false, 'message' => 'Incorrect current password.'], 401);
        }
        $record = get_admin_security_record();
        $record['adminEmail'] = $newEmail;
        save_admin_security_record($record);
        json_response([
            'success' => true,
            'message' => "Admin login Gmail updated successfully to {$newEmail}.",
        ]);
    }
}

// 2. Change Password
if ($route === 'admin/change-password' && $method === 'POST') {
    $body = read_json_body();
    $currentPassword = (string)($body['currentPassword'] ?? '');
    $newPassword = (string)($body['newPassword'] ?? '');
    $otp = (string)($body['otp'] ?? '');

    if (strlen($newPassword) < 6) {
        json_response(['success' => false, 'message' => 'New password must be at least 6 characters long.'], 400);
    }

    if ($otp !== '') {
        $check = verify_admin_otp($otp);
        if (!$check['valid']) {
            json_response(['success' => false, 'message' => $check['error'] ?? 'Invalid or expired OTP code.'], 400);
        }
        update_admin_password($newPassword);
        json_response(['success' => true, 'message' => 'Administrator password verified via Gmail OTP and updated successfully.']);
    }

    if ($currentPassword === '') {
        json_response(['success' => false, 'message' => 'Current password or Gmail OTP code is required.'], 400);
    }
    if (!verify_admin_password($currentPassword)) {
        json_response(['success' => false, 'message' => 'Current password is incorrect.'], 400);
    }
    update_admin_password($newPassword);
    json_response(['success' => true, 'message' => 'Administrator password updated successfully.']);
}

// 3. Admin Inquiries CRUD
if ($route === 'admin/inquiries') {
    $pdo = get_pdo();
    if (!$pdo) {
        json_response(['success' => false, 'message' => 'Database connection unavailable.'], 500);
    }

    if ($method === 'GET') {
        $status = trim((string)($_GET['status'] ?? 'ALL'));
        if ($status !== '' && $status !== 'ALL') {
            $stmt = $pdo->prepare('SELECT * FROM `Inquiry` WHERE status = ? ORDER BY createdAt DESC');
            $stmt->execute([$status]);
        } else {
            $stmt = $pdo->query('SELECT * FROM `Inquiry` ORDER BY createdAt DESC');
        }
        $rows = $stmt->fetchAll() ?: [];
        foreach ($rows as &$r) {
            $r['createdAt'] = format_iso_utc($r['createdAt'] ?? null) ?? ($r['createdAt'] ?? '');
            $r['updatedAt'] = format_iso_utc($r['updatedAt'] ?? null) ?? ($r['updatedAt'] ?? '');
        }
        json_response(['success' => true, 'data' => $rows]);
    }

    if ($method === 'PATCH') {
        $body = read_json_body();
        $id = trim((string)($body['id'] ?? ''));
        $status = trim((string)($body['status'] ?? ''));
        if ($id === '' || $status === '') {
            json_response(['success' => false, 'message' => 'ID and status required.'], 400);
        }
        $now = now_mysql_utc();
        $stmt = $pdo->prepare('UPDATE `Inquiry` SET status = ?, updatedAt = ? WHERE id = ?');
        $stmt->execute([$status, $now, $id]);
        json_response(['success' => true, 'data' => ['id' => $id, 'status' => $status, 'updatedAt' => $now]]);
    }

    if ($method === 'DELETE') {
        $body = read_json_body();
        $id = trim((string)($body['id'] ?? ''));
        if ($id === '') {
            json_response(['success' => false, 'message' => 'Inquiry ID required.'], 400);
        }
        $stmt = $pdo->prepare('DELETE FROM `Inquiry` WHERE id = ?');
        $stmt->execute([$id]);
        json_response(['success' => true, 'message' => 'Inquiry deleted successfully.']);
    }
}

// 4. Admin Blogs CRUD
if ($route === 'admin/blogs') {
    $pdo = get_pdo();
    $defaults = get_defaults_bundle();
    $defaultPosts = is_array($defaults['BLOG_POSTS'] ?? null) ? $defaults['BLOG_POSTS'] : [];

    if ($method === 'GET') {
        if (!$pdo) {
            $fallback = array_map(fn($p) => [
                'id' => $p['id'],
                'title' => $p['title'],
                'slug' => $p['slug'],
                'excerpt' => $p['excerpt'],
                'content' => implode("\n\n", $p['content'] ?? []),
                'category' => $p['category'],
                'readTime' => $p['readTime'],
                'authorName' => $p['author'] ?? 'Ditya Group',
                'image' => $p['image'] ?? '/images/hero-banner.jpeg',
                'published' => true,
                'createdAt' => gmdate('c'),
            ], $defaultPosts);
            json_response(['success' => true, 'data' => $fallback]);
        }

        $stmt = $pdo->query('SELECT * FROM `Blog` ORDER BY featured DESC, createdAt DESC');
        $rows = $stmt->fetchAll() ?: [];
        if (count($rows) === 0 && count($defaultPosts) > 0) {
            $now = now_mysql_utc();
            $ins = $pdo->prepare('INSERT IGNORE INTO `Blog` (id, title, slug, excerpt, content, category, readTime, authorName, authorRole, image, published, featured, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 0, ?, ?)');
            foreach ($defaultPosts as $p) {
                $ins->execute([
                    generate_cuid_like('blg_'),
                    $p['title'],
                    $p['slug'],
                    $p['excerpt'],
                    implode("\n\n", $p['content'] ?? []),
                    $p['category'] ?? 'Ditya Astroverse',
                    $p['readTime'] ?? '5 min read',
                    $p['author'] ?? 'Ditya Group',
                    'Ditya Group Editorial',
                    $p['image'] ?? '/images/hero-banner.jpeg',
                    $now,
                    $now,
                ]);
            }
            $rows = $pdo->query('SELECT * FROM `Blog` ORDER BY featured DESC, createdAt DESC')->fetchAll() ?: [];
        }

        foreach ($rows as &$r) {
            $r['published'] = (bool)($r['published'] ?? true);
            $r['featured'] = (bool)($r['featured'] ?? false);
            $r['takeaways'] = parse_takeaways_col($r['takeaways'] ?? '');
            $r['createdAt'] = format_iso_utc($r['createdAt'] ?? null) ?? gmdate('c');
            $r['updatedAt'] = format_iso_utc($r['updatedAt'] ?? null) ?? gmdate('c');
        }
        json_response(['success' => true, 'data' => $rows]);
    }

    if (!$pdo) {
        json_response(['success' => false, 'message' => 'Database connection unavailable.'], 500);
    }

    if ($method === 'POST') {
        $body = read_json_body();
        $title = strip_md(trim((string)($body['title'] ?? '')));
        $rawSlug = strtolower(trim((string)($body['slug'] ?? '')));
        $excerpt = strip_md(trim((string)($body['excerpt'] ?? '')));
        $content = strip_md(trim((string)($body['content'] ?? '')));
        $category = trim((string)($body['category'] ?? '')) ?: 'Ditya Astroverse';
        $readTime = trim((string)($body['readTime'] ?? '')) ?: '5 min read';
        $authorName = trim((string)($body['authorName'] ?? '')) ?: 'Ditya Divine Code Team';
        $image = trim((string)($body['image'] ?? '')) ?: build_themed_svg_cover_data_url($title ?: 'Ditya Group', $category);
        $published = array_key_exists('published', $body) ? (!empty($body['published']) ? 1 : 0) : 1;
        $featured = !empty($body['featured']) ? 1 : 0;
        $takeawaysJson = encode_takeaways_col($body['takeaways'] ?? []);
        $autoDedupe = !empty($body['autoDedupeSlug']);

        if ($title === '' || $rawSlug === '' || $content === '') {
            json_response(['success' => false, 'message' => 'Title, slug, and content are required'], 400);
        }

        if ($autoDedupe) {
            $slug = deduplicate_blog_slug($pdo, $rawSlug);
        } else {
            $slug = $rawSlug;
            $chk = $pdo->prepare('SELECT id FROM `Blog` WHERE slug = ? LIMIT 1');
            $chk->execute([$slug]);
            if ($chk->fetch()) {
                json_response(['success' => false, 'message' => 'An article with this URL slug already exists'], 400);
            }
        }

        $id = generate_cuid_like('blg_');
        $now = now_mysql_utc();
        $stmt = $pdo->prepare('INSERT INTO `Blog` (id, title, slug, excerpt, content, takeaways, image, category, readTime, authorName, authorRole, published, featured, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
        $stmt->execute([$id, $title, $slug, $excerpt, $content, $takeawaysJson, $image, $category, $readTime, $authorName, 'Ditya Group Editorial', $published, $featured, $now, $now]);

        if ($published === 1) {
            trigger_hostinger_sync(false);
        }
        json_response([
            'success' => true,
            'message' => $published === 1 ? 'Blog article published successfully!' : 'Draft saved successfully!',
            'data' => ['id' => $id, 'title' => $title, 'slug' => $slug, 'published' => $published === 1, 'featured' => $featured === 1, 'image' => $image],
        ]);
    }

    if ($method === 'PUT') {
        $body = read_json_body();
        $id = trim((string)($body['id'] ?? ''));
        $title = strip_md(trim((string)($body['title'] ?? '')));
        $slug = strtolower(trim((string)($body['slug'] ?? '')));
        $excerpt = strip_md(trim((string)($body['excerpt'] ?? '')));
        $content = strip_md(trim((string)($body['content'] ?? '')));
        $category = trim((string)($body['category'] ?? '')) ?: 'Ditya Astroverse';
        $readTime = trim((string)($body['readTime'] ?? '')) ?: '5 min read';
        $authorName = trim((string)($body['authorName'] ?? '')) ?: 'Ditya Divine Code Team';
        $image = trim((string)($body['image'] ?? '')) ?: build_themed_svg_cover_data_url($title ?: 'Ditya Group', $category);
        $published = array_key_exists('published', $body) ? ($body['published'] ? 1 : 0) : 1;
        $featured = array_key_exists('featured', $body) ? ($body['featured'] ? 1 : 0) : null;
        $hasTakeaways = array_key_exists('takeaways', $body);
        $takeawaysJson = $hasTakeaways ? encode_takeaways_col($body['takeaways']) : null;

        if ($id === '' || $title === '' || $slug === '' || $content === '') {
            json_response(['success' => false, 'message' => 'ID, title, slug, and content are required'], 400);
        }

        $chk = $pdo->prepare('SELECT id FROM `Blog` WHERE slug = ? AND id <> ? LIMIT 1');
        $chk->execute([$slug, $id]);
        if ($chk->fetch()) {
            json_response(['success' => false, 'message' => 'An article with this URL slug already exists'], 400);
        }

        $now = now_mysql_utc();
        if ($featured !== null && $hasTakeaways) {
            $stmt = $pdo->prepare('UPDATE `Blog` SET title = ?, slug = ?, excerpt = ?, content = ?, takeaways = ?, category = ?, readTime = ?, authorName = ?, image = ?, published = ?, featured = ?, updatedAt = ? WHERE id = ?');
            $stmt->execute([$title, $slug, $excerpt, $content, $takeawaysJson, $category, $readTime, $authorName, $image, $published, $featured, $now, $id]);
        } elseif ($featured !== null) {
            $stmt = $pdo->prepare('UPDATE `Blog` SET title = ?, slug = ?, excerpt = ?, content = ?, category = ?, readTime = ?, authorName = ?, image = ?, published = ?, featured = ?, updatedAt = ? WHERE id = ?');
            $stmt->execute([$title, $slug, $excerpt, $content, $category, $readTime, $authorName, $image, $published, $featured, $now, $id]);
        } else {
            $stmt = $pdo->prepare('UPDATE `Blog` SET title = ?, slug = ?, excerpt = ?, content = ?, category = ?, readTime = ?, authorName = ?, image = ?, published = ?, updatedAt = ? WHERE id = ?');
            $stmt->execute([$title, $slug, $excerpt, $content, $category, $readTime, $authorName, $image, $published, $now, $id]);
        }

        trigger_hostinger_sync(false);
        json_response([
            'success' => true,
            'message' => 'Article updated successfully!',
            'data' => ['id' => $id, 'title' => $title, 'slug' => $slug, 'published' => $published === 1],
        ]);
    }

    if ($method === 'PATCH') {
        $body = read_json_body();
        $id = trim((string)($body['id'] ?? ''));
        if ($id === '') {
            json_response(['success' => false, 'message' => 'Blog ID is required'], 400);
        }
        $fields = [];
        $params = [];
        if (array_key_exists('published', $body)) {
            $fields[] = 'published = ?';
            $params[] = !empty($body['published']) ? 1 : 0;
        }
        if (array_key_exists('featured', $body)) {
            $fields[] = 'featured = ?';
            $params[] = !empty($body['featured']) ? 1 : 0;
        }
        if (empty($fields)) {
            json_response(['success' => false, 'message' => 'No fields provided to update'], 400);
        }
        $fields[] = 'updatedAt = ?';
        $params[] = now_mysql_utc();
        $params[] = $id;
        $stmt = $pdo->prepare('UPDATE `Blog` SET ' . implode(', ', $fields) . ' WHERE id = ?');
        $stmt->execute($params);
        trigger_hostinger_sync(false);
        json_response(['success' => true, 'message' => 'Article status updated successfully!']);
    }

    if ($method === 'DELETE') {
        $body = read_json_body();
        $id = trim((string)($body['id'] ?? ''));
        $slug = trim((string)($body['slug'] ?? ''));
        if ($id === '' && $slug === '') {
            json_response(['success' => false, 'message' => 'Blog ID or slug is required'], 400);
        }
        if ($id !== '' && $slug !== '') {
            $stmt = $pdo->prepare('DELETE FROM `Blog` WHERE id = ? OR slug = ?');
            $stmt->execute([$id, $slug]);
        } elseif ($id !== '') {
            $stmt = $pdo->prepare('DELETE FROM `Blog` WHERE id = ?');
            $stmt->execute([$id]);
        } else {
            $stmt = $pdo->prepare('DELETE FROM `Blog` WHERE slug = ?');
            $stmt->execute([$slug]);
        }
        trigger_hostinger_sync(false);
        json_response(['success' => true, 'message' => 'Article deleted successfully']);
    }
}

// 5. Admin Pages Overview & Creation
if ($route === 'admin/pages') {
    $defaults = get_defaults_bundle();
    $pageDefs = is_array($defaults['PAGE_DEFINITIONS'] ?? null) ? $defaults['PAGE_DEFINITIONS'] : [];

    if ($method === 'GET') {
        $pdo = get_pdo();
        $savedMap = [];
        if ($pdo) {
            try {
                $stmt = $pdo->query('SELECT slug, title, updatedAt, data FROM `PageContent`');
                foreach (($stmt->fetchAll() ?: []) as $row) {
                    $savedMap[$row['slug']] = $row;
                }
            } catch (Throwable $e) {
                error_log('[HostingerPHP] GET admin/pages DB error: ' . $e->getMessage());
            }
        }

        $builtInSlugs = [];
        $builtInPages = [];
        foreach ($pageDefs as $def) {
            $s = $def['slug'];
            $builtInSlugs[$s] = true;
            $saved = $savedMap[$s] ?? null;
            $builtInPages[] = [
                'slug' => $s,
                'title' => $def['title'],
                'path' => $def['path'],
                'category' => $def['category'],
                'isCustomPage' => false,
                'isCustomized' => (bool)$saved,
                'updatedAt' => $saved ? format_iso_utc($saved['updatedAt'] ?? null) : null,
            ];
        }

        $customPages = [];
        foreach ($savedMap as $s => $r) {
            if (isset($builtInSlugs[$s]) || str_starts_with((string)$s, 'admin_')) continue;
            $parsed = json_decode((string)($r['data'] ?? '{}'), true);
            $cat = is_array($parsed) && !empty($parsed['category']) ? $parsed['category'] : 'Services Sub-Page';
            $p = str_starts_with((string)$s, '/') ? $s : "/{$s}";
            $customPages[] = [
                'slug' => $s,
                'title' => $r['title'],
                'path' => $p,
                'category' => $cat,
                'isCustomPage' => true,
                'isCustomized' => true,
                'updatedAt' => format_iso_utc($r['updatedAt'] ?? null),
            ];
        }

        $all = array_merge($builtInPages, $customPages);
        json_response([
            'success' => true,
            'data' => $all,
            'total' => count($all),
            'customCount' => count($customPages),
            'customizedCount' => count($savedMap),
        ]);
    }

    if ($method === 'POST') {
        $body = read_json_body();
        $title = trim((string)($body['title'] ?? ''));
        $rawSlug = trim((string)($body['slug'] ?? ''));
        $category = trim((string)($body['category'] ?? '')) ?: 'Services Sub-Page';
        if ($title === '' || $rawSlug === '') {
            json_response(['success' => false, 'message' => 'Page title and slug URL are required.'], 400);
        }

        $cleanSlug = strtolower($rawSlug);
        $cleanSlug = trim($cleanSlug, '/');
        $cleanSlug = preg_replace('/[^a-z0-9\/-]+/', '-', $cleanSlug);
        $cleanSlug = preg_replace('/-+/', '-', (string)$cleanSlug);
        if ($cleanSlug === '') {
            json_response(['success' => false, 'message' => 'Invalid slug path provided.'], 400);
        }
        if (str_starts_with($cleanSlug, 'admin') || str_starts_with($cleanSlug, 'api')) {
            json_response(['success' => false, 'message' => 'The slug prefix is reserved for internal system operations.'], 400);
        }

        $existsInDefs = false;
        foreach ($pageDefs as $def) {
            if ($def['slug'] === $cleanSlug) { $existsInDefs = true; break; }
        }
        if ($existsInDefs || get_page_content_row($cleanSlug)) {
            json_response(['success' => false, 'message' => "A page with slug \"{$cleanSlug}\" already exists."], 409);
        }

        $initialContent = $body['content'] ?? [
            'category' => $category,
            'banner' => [
                'badge' => $category,
                'title' => $title,
                'subtitle' => "Specialized advisory, precision frameworks, and strategic solutions for {$title}.",
                'backgroundImage' => '/images/inner-banner-bg.jpg',
            ],
            'details' => [
                'heading' => "About {$title}",
                'description' => "Ditya Group's {$title} division provides tailored guidance combining institutional systems, disciplined strategy, and personalized client support.",
                'checklists' => [
                    'Tailored client strategy & roadmap',
                    'Dedicated advisory & ongoing execution support',
                    'Structured methodologies backed by real-world results',
                ],
                'ctaTitle' => "Ready to Elevate With {$title}?",
                'ctaButtonText' => 'Schedule a Consultation',
            ],
        ];

        $ok = upsert_page_content_row($cleanSlug, $title, json_encode($initialContent, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES));
        if (!$ok) {
            json_response(['success' => false, 'message' => 'Failed to create sub-page in database.'], 500);
        }

        trigger_hostinger_sync(false);
        json_response([
            'success' => true,
            'message' => "Sub-page \"{$title}\" created successfully!",
            'data' => ['slug' => $cleanSlug, 'title' => $title, 'path' => "/{$cleanSlug}"],
        ]);
    }
}

// 6. Admin Specific Page Editor (/api/admin/pages/{slug...})
if (str_starts_with($route, 'admin/pages/')) {
    $slug = trim(substr($route, strlen('admin/pages/')), '/');
    if (str_starts_with($slug, 'admin_')) {
        json_response(['success' => false, 'message' => 'Protected system namespace'], 403);
    }

    $defaults = get_defaults_bundle();
    $pageDefs = is_array($defaults['PAGE_DEFINITIONS'] ?? null) ? $defaults['PAGE_DEFINITIONS'] : [];
    $pageDef = null;
    foreach ($pageDefs as $def) {
        if ($def['slug'] === $slug) { $pageDef = $def; break; }
    }

    if ($method === 'GET') {
        $fallback = $defaults['DEFAULT_PAGE_CONTENTS'][$slug] ?? null;
        if ($pageDef || is_array($fallback)) {
            $merged = get_merged_page_content($slug) ?: $fallback;
            $savedRow = get_page_content_row($slug);
            $fallbackTitle = ucwords(str_replace('-', ' ', $slug));
            json_response([
                'success' => true,
                'data' => [
                    'slug' => $pageDef['slug'] ?? $slug,
                    'title' => $pageDef['title'] ?? $fallbackTitle,
                    'path' => $pageDef['path'] ?? "/{$slug}",
                    'category' => $pageDef['category'] ?? 'Core Pages',
                    'isCustomPage' => false,
                    'content' => $merged,
                    'isCustomized' => (bool)$savedRow,
                    'updatedAt' => $savedRow ? format_iso_utc($savedRow['updatedAt'] ?? null) : null,
                ],
            ]);
        }

        $savedRow = get_page_content_row($slug);
        if ($savedRow) {
            $parsed = json_decode((string)($savedRow['data'] ?? '{}'), true) ?: [];
            json_response([
                'success' => true,
                'data' => [
                    'slug' => $savedRow['slug'],
                    'title' => $savedRow['title'],
                    'path' => '/' . ltrim($savedRow['slug'], '/'),
                    'category' => $parsed['category'] ?? 'Services Sub-Page',
                    'isCustomPage' => true,
                    'content' => $parsed,
                    'isCustomized' => true,
                    'updatedAt' => format_iso_utc($savedRow['updatedAt'] ?? null),
                ],
            ]);
        }

        json_response(['success' => false, 'message' => 'Page not found.'], 404);
    }

    if ($method === 'PUT') {
        $body = read_json_body();
        $content = $body['content'] ?? null;
        if (!is_array($content)) {
            json_response(['success' => false, 'message' => 'Valid content object is required'], 400);
        }
        $pageTitle = trim((string)($body['title'] ?? '')) ?: ($pageDef['title'] ?? ucwords(str_replace('-', ' ', $slug)));
        if (!empty($body['category'])) {
            $content['category'] = $body['category'];
        }

        $ok = upsert_page_content_row($slug, $pageTitle, json_encode($content, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES));
        if (!$ok) {
            json_response(['success' => false, 'message' => 'Failed to save page content to database.'], 500);
        }

        trigger_hostinger_sync(false);
        json_response([
            'success' => true,
            'message' => "Content for {$pageTitle} has been successfully updated.",
            'data' => ['slug' => $slug, 'updatedAt' => gmdate('c')],
        ]);
    }

    if ($method === 'DELETE') {
        delete_page_content_row($slug);
        trigger_hostinger_sync(false);
        if ($pageDef) {
            json_response(['success' => true, 'message' => "Content for {$pageDef['title']} has been reset to defaults."]);
        }
        json_response(['success' => true, 'message' => "Custom page \"{$slug}\" has been permanently deleted."]);
    }
}

// 7. AI Studio Config (/api/admin/ai/config)
if ($route === 'admin/ai/config') {
    if ($method === 'GET') {
        json_response(['success' => true, 'data' => ai_get_public_config()]);
    }

    if ($method === 'POST') {
        $body = read_json_body();
        $existing = ai_get_config_record() ?: [];
        $testTarget = strtolower(trim((string)($body['testTarget'] ?? 'primary')));
        $testOnly = !empty($body['testOnly']);

        // Allow testing backup provider independently
        if ($testOnly && $testTarget === 'backup') {
            $bProvRaw = strtolower(trim((string)($body['backupProvider'] ?? 'openai')));
            $bProv = in_array($bProvRaw, ['gemini', 'openai', 'openrouter', 'custom'], true) ? $bProvRaw : 'openai';
            $bKey = trim((string)($body['backupApiKey'] ?? ''));
            if ($bKey === '' && ($existing['backupProvider'] ?? '') === $bProv && !empty($existing['encryptedBackupApiKey'])) {
                $bKey = decrypt_secret((string)$existing['encryptedBackupApiKey']);
            }
            if ($bKey === '') {
                json_response(['success' => false, 'message' => 'Please enter a backup AI API key to verify.'], 400);
            }
            try {
                $bDisc = ai_validate_and_discover($bProv, $bKey, trim((string)($body['backupBaseUrl'] ?? '')) ?: (string)($existing['backupBaseUrl'] ?? ''));
            } catch (Throwable $e) {
                json_response(['success' => false, 'message' => $e->getMessage()], 400);
            }
            json_response(['success' => true, 'message' => $bDisc['message'], 'data' => $bDisc]);
        }

        // Handle backup-only clear or update if requested without primary key required
        if (!empty($body['clearBackup'])) {
            unset($existing['backupProvider'], $existing['encryptedBackupApiKey'], $existing['backupKeyHint'], $existing['backupBaseUrl'], $existing['backupTextModel'], $existing['backupImageModel']);
            $existing['updatedAt'] = gmdate('c');
            upsert_page_content_row(AI_CONFIG_SLUG, 'Admin AI Studio Configuration', json_encode($existing, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES));
            json_response(['success' => true, 'message' => 'Backup AI provider removed.', 'data' => ai_get_public_config()]);
        }

        $rawProvider = strtolower(trim((string)($body['provider'] ?? ($existing['provider'] ?? 'gemini'))));
        $provider = in_array($rawProvider, ['gemini', 'openai', 'openrouter', 'custom'], true) ? $rawProvider : 'gemini';
        $incomingKey = trim((string)($body['apiKey'] ?? ''));
        $baseUrl = trim((string)($body['baseUrl'] ?? ''));
        $reqTextModel = trim((string)($body['textModel'] ?? ''));
        $reqImageModel = trim((string)($body['imageModel'] ?? ''));

        $effectiveKey = $incomingKey;
        if ($effectiveKey === '' && ($existing['provider'] ?? '') === $provider && !empty($existing['encryptedApiKey'])) {
            $effectiveKey = decrypt_secret((string)$existing['encryptedApiKey']);
        }
        if ($effectiveKey === '') {
            json_response(['success' => false, 'message' => 'Please enter a valid AI API key.'], 400);
        }

        try {
            $discovery = ai_validate_and_discover($provider, $effectiveKey, $baseUrl ?: (string)($existing['baseUrl'] ?? ''));
        } catch (Throwable $e) {
            json_response(['success' => false, 'message' => $e->getMessage()], 400);
        }

        if ($testOnly) {
            json_response([
                'success' => true,
                'message' => $discovery['message'],
                'data' => [
                    'provider' => $provider,
                    'textModels' => $discovery['textModels'],
                    'imageModels' => $discovery['imageModels'],
                    'recommendedTextModel' => $discovery['recommendedTextModel'],
                    'recommendedImageModel' => $discovery['recommendedImageModel'],
                ],
            ]);
        }

        $finalTextModel = $reqTextModel ?: $discovery['recommendedTextModel'];
        $finalImageModel = $reqImageModel ?: $discovery['recommendedImageModel'];

        $record = [
            'provider' => $provider,
            'encryptedApiKey' => encrypt_secret($effectiveKey),
            'keyHint' => mask_api_key($effectiveKey),
            'baseUrl' => $provider === 'custom' ? $baseUrl : ($provider === 'openrouter' ? 'https://openrouter.ai/api/v1' : ''),
            'textModel' => $finalTextModel,
            'imageModel' => $finalImageModel,
            'availableTextModels' => array_values(array_unique(array_merge([$finalTextModel], $discovery['textModels']))),
            'availableImageModels' => array_values(array_unique(array_merge([$finalImageModel], $discovery['imageModels']))),
            'updatedAt' => gmdate('c'),
            'updatedBy' => $adminSession['email'] ?? 'admin',
        ];

        // Retain or update optional Backup AI provider
        $bIncomingKey = trim((string)($body['backupApiKey'] ?? ''));
        $bProvIn = strtolower(trim((string)($body['backupProvider'] ?? ($existing['backupProvider'] ?? ''))));
        if ($bIncomingKey !== '' && in_array($bProvIn, ['gemini', 'openai', 'openrouter', 'custom'], true)) {
            $bBase = trim((string)($body['backupBaseUrl'] ?? ''));
            try {
                $bDisc = ai_validate_and_discover($bProvIn, $bIncomingKey, $bBase);
                $record['backupProvider'] = $bProvIn;
                $record['encryptedBackupApiKey'] = encrypt_secret($bIncomingKey);
                $record['backupKeyHint'] = mask_api_key($bIncomingKey);
                $record['backupBaseUrl'] = $bProvIn === 'custom' ? $bBase : ($bProvIn === 'openrouter' ? 'https://openrouter.ai/api/v1' : '');
                $record['backupTextModel'] = trim((string)($body['backupTextModel'] ?? '')) ?: $bDisc['recommendedTextModel'];
                $record['backupImageModel'] = trim((string)($body['backupImageModel'] ?? '')) ?: $bDisc['recommendedImageModel'];
            } catch (Throwable $e) {
                json_response(['success' => false, 'message' => 'Backup AI Key error: ' . $e->getMessage()], 400);
            }
        } elseif (!empty($existing['encryptedBackupApiKey'])) {
            $record['backupProvider'] = $bProvIn ?: ($existing['backupProvider'] ?? 'openai');
            $record['encryptedBackupApiKey'] = $existing['encryptedBackupApiKey'];
            $record['backupKeyHint'] = $existing['backupKeyHint'] ?? '';
            $record['backupBaseUrl'] = trim((string)($body['backupBaseUrl'] ?? ($existing['backupBaseUrl'] ?? '')));
            $record['backupTextModel'] = trim((string)($body['backupTextModel'] ?? ($existing['backupTextModel'] ?? '')));
            $record['backupImageModel'] = trim((string)($body['backupImageModel'] ?? ($existing['backupImageModel'] ?? '')));
        }

        $savedOk = upsert_page_content_row(
            AI_CONFIG_SLUG,
            'Admin AI Studio Configuration',
            json_encode($record, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES)
        );
        if (!$savedOk) {
            json_response(['success' => false, 'message' => 'Failed to persist AI configuration in database.'], 500);
        }

        json_response([
            'success' => true,
            'message' => $discovery['message'],
            'redirectTo' => '/admin/ai',
            'data' => ai_get_public_config(),
        ]);
    }

    if ($method === 'DELETE') {
        delete_page_content_row(AI_CONFIG_SLUG);
        json_response([
            'success' => true,
            'message' => 'AI API key removed successfully.',
            'redirectTo' => '/admin/ai/setup',
        ]);
    }
}

// 8. AI Studio Chat History (/api/admin/ai/chats & /api/admin/ai/chats/{id})
if ($route === 'admin/ai/chats') {
    if ($method === 'GET') {
        json_response(['success' => true, 'data' => ai_list_chat_sessions()]);
    }
    if ($method === 'POST') {
        $body = read_json_body();
        $title = trim((string)($body['title'] ?? '')) ?: 'New AI Session';
        $now = gmdate('c');
        $session = [
            'id' => 'chat_' . (int)(microtime(true) * 1000) . '_' . bin2hex(random_bytes(4)),
            'title' => mb_substr($title, 0, 80),
            'messages' => [],
            'createdAt' => $now,
            'updatedAt' => $now,
        ];
        $saved = ai_save_chat_session($session);
        json_response(['success' => true, 'data' => $saved]);
    }
}

if (str_starts_with($route, 'admin/ai/chats/')) {
    $chatId = trim(substr($route, strlen('admin/ai/chats/')), '/');
    if ($method === 'GET') {
        $chat = ai_get_chat_session($chatId);
        if (!$chat) json_response(['success' => false, 'message' => 'Chat session not found.'], 404);
        json_response(['success' => true, 'data' => $chat]);
    }
    if ($method === 'PATCH') {
        $chat = ai_get_chat_session($chatId);
        if (!$chat) json_response(['success' => false, 'message' => 'Chat session not found.'], 404);
        $body = read_json_body();
        if (!empty($body['title']) && is_string($body['title'])) {
            $chat['title'] = mb_substr(trim($body['title']), 0, 100);
        }
        if (!empty($body['messageId']) && !empty($body['removeBlogDraft'])) {
            foreach ($chat['messages'] as &$msg) {
                if (($msg['id'] ?? '') === $body['messageId']) {
                    $deletedTitle = (string)($msg['blogDraft']['title'] ?? '');
                    unset($msg['blogDraft']);
                    $msg['text'] = $deletedTitle !== ''
                        ? "Deleted generated article \"{$deletedTitle}\". Enter a new prompt below to generate another version."
                        : 'Deleted generated article draft.';
                }
            }
            unset($msg);
        } elseif (!empty($body['messageId']) && is_array($body['blogDraftPatch'] ?? null)) {
            foreach ($chat['messages'] as &$msg) {
                if (($msg['id'] ?? '') === $body['messageId'] && !empty($msg['blogDraft'])) {
                    $msg['blogDraft'] = array_merge($msg['blogDraft'], $body['blogDraftPatch']);
                }
            }
            unset($msg);
        }
        $saved = ai_save_chat_session($chat);
        json_response(['success' => true, 'data' => ['session' => $chat, 'summary' => $saved]]);
    }
    if ($method === 'DELETE') {
        ai_delete_chat_session($chatId);
        json_response(['success' => true, 'message' => 'Chat session deleted.']);
    }
}

// 9. AI Studio Chat & Blog Generation (/api/admin/ai/chat)
if ($route === 'admin/ai/chat' && $method === 'POST') {
    $cfg = ai_get_config_record();
    $apiKey = (!empty($cfg['encryptedApiKey'])) ? decrypt_secret((string)$cfg['encryptedApiKey']) : '';
    if (!$cfg || $apiKey === '') {
        json_response([
            'success' => false,
            'needsSetup' => true,
            'redirectTo' => '/admin/ai/setup',
            'message' => 'Please configure your AI API key first.',
        ], 400);
    }

    $body = read_json_body();
    $prompt = trim((string)($body['prompt'] ?? ''));
    $mode = (($body['mode'] ?? '') === 'chat') ? 'chat' : 'blog';
    $sessionId = trim((string)($body['sessionId'] ?? ''));
    $requestedModel = trim((string)($body['model'] ?? ''));

    if ($prompt === '') {
        json_response(['success' => false, 'message' => 'Please enter a prompt or blog topic.'], 400);
    }

    $now = gmdate('c');
    $chat = $sessionId !== '' ? ai_get_chat_session($sessionId) : null;
    if (!$chat) {
        $chat = [
            'id' => 'chat_' . (int)(microtime(true) * 1000) . '_' . bin2hex(random_bytes(4)),
            'title' => mb_substr($prompt, 0, 65),
            'messages' => [],
            'createdAt' => $now,
            'updatedAt' => $now,
        ];
    }

    $latestDraft = null;
    $msgs = is_array($chat['messages'] ?? null) ? $chat['messages'] : [];
    for ($i = count($msgs) - 1; $i >= 0; $i--) {
        if (!empty($msgs[$i]['blogDraft'])) {
            $latestDraft = $msgs[$i]['blogDraft'];
            break;
        }
    }

    $userMessage = [
        'id' => 'msg_' . (int)(microtime(true) * 1000) . '_u_' . bin2hex(random_bytes(3)),
        'role' => 'user',
        'mode' => $mode,
        'text' => $prompt,
        'createdAt' => $now,
    ];

    $recentTitles = get_recent_blog_titles(get_pdo(), 20);
    if ($mode === 'blog') {
        $smartRes = ai_generate_blog_with_smart_fallback($cfg, $prompt, $msgs, $latestDraft, $recentTitles, 'Business & Wealth', '');
        $result = [
            'assistantText' => !empty($smartRes['usedFallback'])
                ? 'Generated using Ditya Editorial Fallback Engine because live AI models were temporarily unavailable. Feel free to edit and publish.'
                : ("I have crafted your article \"{$smartRes['draft']['title']}\" (checked against your recent articles to avoid repetition)."),
            'blogDraft' => $smartRes['draft'],
            'usedModel' => $smartRes['usedModel'],
            'refreshedTextModels' => $smartRes['refreshedTextModels'] ?? null,
        ];
    } else {
        try {
            $result = ai_generate_text_or_blog($cfg, $apiKey, $mode, $prompt, $msgs, $latestDraft, $requestedModel, $recentTitles);
        } catch (Throwable $e) {
            $backup = ai_build_backup_cfg($cfg);
            if ($backup) {
                try {
                    $result = ai_generate_text_or_blog($backup['cfg'], $backup['apiKey'], $mode, $prompt, $msgs, $latestDraft, '', $recentTitles);
                } catch (Throwable $be) {
                    json_response(['success' => false, 'message' => $be->getMessage()], 500);
                }
            } else {
                json_response(['success' => false, 'message' => $e->getMessage()], 500);
            }
        }
    }

    // Auto-heal saved default text model when a fallback model succeeded
    if ($requestedModel === '' && !empty($result['usedModel']) && ($result['usedModel'] !== ($cfg['textModel'] ?? '') || !empty($result['refreshedTextModels']))) {
        $cfg['textModel'] = $result['usedModel'];
        if (!empty($result['refreshedTextModels'])) {
            $cfg['availableTextModels'] = $result['refreshedTextModels'];
        }
        $cfg['updatedAt'] = gmdate('c');
        upsert_page_content_row(AI_CONFIG_SLUG, 'Admin AI Studio Configuration', json_encode($cfg, JSON_UNESCAPED_SLASHES));
    }

    $assistantMessage = [
        'id' => 'msg_' . (int)(microtime(true) * 1000) . '_a_' . bin2hex(random_bytes(3)),
        'role' => 'assistant',
        'mode' => $mode,
        'text' => $result['assistantText'],
        'createdAt' => gmdate('c'),
    ];
    if (!empty($result['blogDraft'])) {
        $assistantMessage['blogDraft'] = $result['blogDraft'];
    }

    $chat['messages'][] = $userMessage;
    $chat['messages'][] = $assistantMessage;
    if (count($chat['messages']) <= 2 || ($chat['title'] ?? '') === 'New AI Session') {
        $chat['title'] = mb_substr((string)($result['blogDraft']['title'] ?? $prompt), 0, 75);
    }

    $saved = ai_save_chat_session($chat);
    json_response([
        'success' => true,
        'data' => [
            'session' => $saved['session'],
            'summary' => $saved['summary'],
            'userMessage' => $userMessage,
            'assistantMessage' => $assistantMessage,
            'usedModel' => $result['usedModel'],
        ],
    ]);
}

// 10. AI Studio Image Generation (/api/admin/ai/generate-image)
if ($route === 'admin/ai/generate-image' && $method === 'POST') {
    $cfg = ai_get_config_record();
    $apiKey = (!empty($cfg['encryptedApiKey'])) ? decrypt_secret((string)$cfg['encryptedApiKey']) : '';
    if (!$cfg || $apiKey === '') {
        json_response([
            'success' => false,
            'needsSetup' => true,
            'redirectTo' => '/admin/ai/setup',
            'message' => 'Please configure your AI API key first.',
        ], 400);
    }

    $body = read_json_body();
    $prompt = trim((string)($body['prompt'] ?? ''));
    $sessionId = trim((string)($body['sessionId'] ?? ''));
    $attachToMsgId = trim((string)($body['attachToMessageId'] ?? ''));
    $rawAspect = (string)($body['aspectRatio'] ?? '16:9');
    $aspectRatio = in_array($rawAspect, ['16:9', '1:1', '4:3', '9:16'], true) ? $rawAspect : '16:9';
    $style = trim((string)($body['style'] ?? ''));
    $requestedModel = trim((string)($body['imageModel'] ?? ''));

    if ($prompt === '') {
        json_response(['success' => false, 'message' => 'Please enter an image prompt.'], 400);
    }

    try {
        $imgRes = ai_generate_image_asset($cfg, $apiKey, $prompt, $aspectRatio, $style, $requestedModel);
    } catch (Throwable $e) {
        json_response(['success' => false, 'message' => $e->getMessage()], 500);
    }

    if ($requestedModel === '' && !empty($imgRes['usedModel']) && ($imgRes['usedModel'] !== ($cfg['imageModel'] ?? '') || !empty($imgRes['refreshedImageModels']))) {
        $cfg['imageModel'] = $imgRes['usedModel'];
        if (!empty($imgRes['refreshedImageModels'])) {
            $cfg['availableImageModels'] = $imgRes['refreshedImageModels'];
        }
        $cfg['updatedAt'] = gmdate('c');
        upsert_page_content_row(AI_CONFIG_SLUG, 'Admin AI Studio Configuration', json_encode($cfg, JSON_UNESCAPED_SLASHES));
    }

    $imgId = 'img_' . (int)(microtime(true) * 1000) . '_' . bin2hex(random_bytes(6));
    $storedRecord = [
        'id' => $imgId,
        'mimeType' => $imgRes['mimeType'],
        'base64' => $imgRes['base64'],
        'prompt' => $prompt,
        'createdAt' => gmdate('c'),
    ];
    upsert_page_content_row(
        AI_IMAGE_PREFIX . $imgId,
        "AI Image {$imgId}",
        json_encode($storedRecord, JSON_UNESCAPED_SLASHES)
    );

    $imageUrl = "/api/admin/ai/image/{$imgId}";
    $now = gmdate('c');
    $chat = $sessionId !== '' ? ai_get_chat_session($sessionId) : null;
    if (!$chat) {
        $chat = [
            'id' => 'chat_' . (int)(microtime(true) * 1000) . '_' . bin2hex(random_bytes(4)),
            'title' => 'Image: ' . mb_substr($prompt, 0, 60),
            'messages' => [],
            'createdAt' => $now,
            'updatedAt' => $now,
        ];
    }

    $attachedTitle = '';
    if ($attachToMsgId !== '') {
        foreach ($chat['messages'] as &$m) {
            if (($m['id'] ?? '') === $attachToMsgId && !empty($m['blogDraft'])) {
                $m['blogDraft']['imageUrl'] = $imageUrl;
                $attachedTitle = (string)($m['blogDraft']['title'] ?? '');
            }
        }
    }

    $userMessage = [
        'id' => 'msg_' . (int)(microtime(true) * 1000) . '_u_' . bin2hex(random_bytes(3)),
        'role' => 'user',
        'mode' => 'image',
        'text' => $attachedTitle !== '' ? "Generate cover image for \"{$attachedTitle}\"" : $prompt,
        'imagePrompt' => $prompt,
        'aspectRatio' => $aspectRatio,
        'createdAt' => $now,
    ];

    $assistantMessage = [
        'id' => 'msg_' . (int)(microtime(true) * 1000) . '_a_' . bin2hex(random_bytes(3)),
        'role' => 'assistant',
        'mode' => 'image',
        'text' => $attachedTitle !== ''
            ? "Generated a custom {$aspectRatio} cover image and attached it to \"{$attachedTitle}\"."
            : "Generated your {$aspectRatio} AI artwork using {$imgRes['usedModel']}.",
        'imageUrl' => $imageUrl,
        'imageId' => $imgId,
        'imagePrompt' => $prompt,
        'aspectRatio' => $aspectRatio,
        'createdAt' => gmdate('c'),
    ];

    $chat['messages'][] = $userMessage;
    $chat['messages'][] = $assistantMessage;
    if (count($chat['messages']) <= 2 || ($chat['title'] ?? '') === 'New AI Session') {
        $chat['title'] = 'Image: ' . mb_substr($prompt, 0, 65);
    }

    $saved = ai_save_chat_session($chat);
    json_response([
        'success' => true,
        'data' => [
            'session' => $saved['session'],
            'summary' => $saved['summary'],
            'imageId' => $imgId,
            'imageUrl' => $imageUrl,
            'usedModel' => $imgRes['usedModel'],
            'userMessage' => $userMessage,
            'assistantMessage' => $assistantMessage,
        ],
    ]);
}

// 11. AI Image Binary Serving (/api/admin/ai/image/{id})
if (str_starts_with($route, 'admin/ai/image/') && $method === 'GET') {
    $imgId = preg_replace('/[^a-zA-Z0-9_-]/', '', substr($route, strlen('admin/ai/image/')));
    $row = $imgId !== '' ? get_page_content_row(AI_IMAGE_PREFIX . $imgId) : null;
    if (!$row || empty($row['data'])) {
        json_response(['success' => false, 'message' => 'Image not found.'], 404);
    }
    $record = json_decode($row['data'], true);
    if (!is_array($record) || empty($record['base64'])) {
        json_response(['success' => false, 'message' => 'Image not found.'], 404);
    }
    $bytes = base64_decode((string)$record['base64'], true);
    if ($bytes === false) {
        json_response(['success' => false, 'message' => 'Corrupt image data.'], 500);
    }

    header('Content-Type: ' . ($record['mimeType'] ?? 'image/png'));
    header('Cache-Control: private, max-age=31536000, immutable');
    header('Content-Length: ' . strlen($bytes));
    echo $bytes;
    exit;
}

// 12. Hostinger Static Rebuild Sync (/api/admin/deploy-hostinger)
if ($route === 'admin/deploy-hostinger') {
    if ($method === 'GET') {
        json_response(['success' => true, 'data' => get_hostinger_sync_status_payload()]);
    }
    if ($method === 'POST') {
        $res = trigger_hostinger_sync(true);
        if (!$res['triggered']) {
            json_response([
                'success' => false,
                'needsSetup' => ($res['reason'] ?? '') === 'missing_token',
                'message' => $res['message'],
            ], ($res['reason'] ?? '') === 'missing_token' ? 400 : 502);
        }
        json_response([
            'success' => true,
            'message' => $res['message'],
            'data' => get_hostinger_sync_status_payload(),
        ]);
    }
    if ($method === 'PUT') {
        $body = read_json_body();
        $token = trim((string)($body['token'] ?? ''));
        $repo = isset($body['repo']) ? trim((string)$body['repo']) : null;
        $branch = isset($body['branch']) ? trim((string)$body['branch']) : null;
        $autoSync = isset($body['autoSync']) ? (bool)$body['autoSync'] : null;

        if ($repo !== null && !preg_match('/^[a-zA-Z0-9._-]+\/[a-zA-Z0-9._-]+$/', $repo)) {
            json_response(['success' => false, 'message' => 'Repository must be in owner/repo format.'], 400);
        }

        $row = get_page_content_row(DEPLOY_CONFIG_SLUG);
        $existing = ($row && !empty($row['data'])) ? (json_decode($row['data'], true) ?: []) : [];

        $encryptedToken = $existing['encryptedToken'] ?? '';
        $tokenHint = $existing['tokenHint'] ?? '';
        if ($token !== '') {
            $encryptedToken = encrypt_secret($token);
            $tokenHint = mask_api_key($token);
        }

        $record = [
            'encryptedToken' => $encryptedToken,
            'tokenHint' => $tokenHint,
            'repo' => $repo ?? ($existing['repo'] ?? DEFAULT_GITHUB_REPO),
            'branch' => $branch ?? ($existing['branch'] ?? DEFAULT_GITHUB_BRANCH),
            'autoSync' => $autoSync !== null ? $autoSync : ($existing['autoSync'] ?? true),
            'updatedAt' => gmdate('c'),
        ];

        upsert_page_content_row(
            DEPLOY_CONFIG_SLUG,
            'Admin Hostinger Sync Configuration',
            json_encode($record, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES)
        );
        json_response([
            'success' => true,
            'message' => 'Hostinger sync settings saved securely.',
            'data' => get_hostinger_sync_status_payload()['config'],
        ]);
    }
    if ($method === 'DELETE') {
        delete_page_content_row(DEPLOY_CONFIG_SLUG);
        json_response(['success' => true, 'message' => 'Saved GitHub deploy token removed.']);
    }
}

// 13. 1-Click AI Blog Publisher (/api/admin/ai/one-click)
if ($route === 'admin/ai/one-click' && $method === 'POST') {
    $pdo = get_pdo();
    if (!$pdo) json_response(['success' => false, 'message' => 'Database connection unavailable.'], 500);

    $body = read_json_body();
    $topic = trim((string)($body['topic'] ?? ''));
    $instructions = trim((string)($body['instructions'] ?? ''));
    $category = trim((string)($body['category'] ?? '')) ?: 'Business & Wealth';
    $mode = (string)($body['mode'] ?? 'publish'); // publish | draft | preview
    $customImage = trim((string)($body['customImageUrl'] ?? ''));
    $skipAiImage = !empty($body['skipAiImage']);

    if ($topic === '') {
        json_response(['success' => false, 'message' => 'Please enter a topic or short instruction.'], 400);
    }

    if ($mode === 'preview') {
        $cfg = ai_get_config_record();
        $recentTitles = get_recent_blog_titles($pdo, 20);
        $gen = ai_generate_blog_with_smart_fallback($cfg, $topic, [], null, $recentTitles, $category, $instructions);
        $draft = $gen['draft'];
        $image = $customImage;
        $usedSvgCover = false;
        if ($image === '') {
            if ($skipAiImage) {
                $image = build_themed_svg_cover_data_url($draft['title'], $draft['category']);
                $usedSvgCover = true;
            } else {
                $cov = ai_generate_cover_with_smart_fallback($cfg, $draft['title'], $draft['category'], $draft['imagePrompt'] ?? '');
                $image = $cov['dataUrl'];
                $usedSvgCover = (bool)($cov['isSvgFallback'] ?? false);
            }
        }
        $slug = deduplicate_blog_slug($pdo, (string)$draft['slug']);
        json_response([
            'success' => true,
            'message' => 'Draft preview ready.',
            'data' => array_merge($draft, [
                'slug' => $slug,
                'image' => $image,
                'published' => false,
                'featured' => false,
                'usedModel' => $gen['usedModel'],
                'usedFallback' => $gen['usedFallback'],
                'usedSvgCover' => $usedSvgCover,
            ]),
        ]);
    }

    $saved = publish_topic_via_smart_ai($pdo, $topic, $category, $instructions, $mode === 'draft' ? 'draft' : 'publish', $customImage, $skipAiImage);

    json_response([
        'success' => true,
        'message' => $saved['published']
            ? "Published \"{$saved['title']}\" live to /blog/{$saved['slug']}!"
            : "Saved draft \"{$saved['title']}\".",
        'data' => $saved,
    ]);
}

// 14. AI Q&A Studio (/api/admin/ai/qa)
if ($route === 'admin/ai/qa' && $method === 'POST') {
    $body = read_json_body();
    $action = (string)($body['action'] ?? '');
    $cfg = ai_get_config_record();

    if ($action === 'questions') {
        $subject = trim((string)($body['subject'] ?? ''));
        if ($subject === '') json_response(['success' => false, 'message' => 'Please choose or enter a subject.'], 400);
        $res = ai_generate_qa_questions_with_fallback($cfg, $subject);
        json_response(['success' => true, 'data' => $res]);
    }

    if ($action === 'answer') {
        $subject = trim((string)($body['subject'] ?? ''));
        $question = trim((string)($body['question'] ?? ''));
        if ($subject === '' || $question === '') {
            json_response(['success' => false, 'message' => 'Subject and question are required.'], 400);
        }
        $res = ai_generate_qa_answer_with_fallback($cfg, $subject, $question);
        json_response(['success' => true, 'data' => $res]);
    }

    if ($action === 'build') {
        $pdo = get_pdo();
        $subject = trim((string)($body['subject'] ?? 'Executive Advisory Guide'));
        $category = trim((string)($body['category'] ?? '')) ?: 'Business & Wealth';
        $qaItems = is_array($body['qaItems'] ?? null) ? $body['qaItems'] : [];
        $publishMode = (string)($body['publishMode'] ?? 'preview'); // publish | draft | preview
        $customImage = trim((string)($body['customImageUrl'] ?? ''));

        if (count($qaItems) === 0) {
            json_response(['success' => false, 'message' => 'Add at least 1 question & answer to your queue before building the guide.'], 400);
        }

        $cleanSubject = extract_clean_blog_subject($subject);
        $title = mb_substr("{$cleanSubject}: Complete Executive Q&A Guide", 0, 82);
        $intro = "Navigating {$cleanSubject} raises important strategic and practical questions for leaders and decision-makers. In this curated Ditya Group briefing, we bring together the top " . count($qaItems) . " questions asked by our clients—paired with concise summaries and actionable deep dives.";
        $sections = [$intro];
        $takeaways = [];

        foreach ($qaItems as $idx => $qa) {
            $q = strip_md((string)($qa['question'] ?? 'Question'));
            $short = strip_md((string)($qa['shortAnswer'] ?? ''));
            $detailed = strip_md((string)($qa['detailedAnswer'] ?? ''));
            $num = $idx + 1;
            $block = "{$num}. {$q}\nQuick Takeaway: {$short}\n\n{$detailed}";
            $sections[] = $block;
            if (count($takeaways) < 5 && $short !== '') {
                $takeaways[] = $short;
            }
        }
        $sections[] = "Need personalized 1-on-1 clarity around {$cleanSubject}? Contact our senior advisory team at groupditya@gmail.com to book your private consultation.";
        $content = implode("\n\n", $sections);
        $words = str_word_count($content);
        $readTime = max(3, min(15, (int)round($words / 180) ?: 5)) . ' min read';
        $excerpt = "Practical client questions and clear answers on {$cleanSubject} curated into a single actionable guide by Ditya Group.";

        $image = $customImage;
        if ($image === '') {
            $cov = ai_generate_cover_with_smart_fallback($cfg, $title, $category, '');
            $image = $cov['dataUrl'];
        }

        $slugBase = sanitize_blog_slug($title) ?: ('ditya-qa-guide-' . time());
        $slug = $pdo ? deduplicate_blog_slug($pdo, $slugBase) : $slugBase;

        if ($publishMode === 'preview' || !$pdo) {
            json_response([
                'success' => true,
                'data' => [
                    'title' => $title,
                    'slug' => $slug,
                    'category' => $category,
                    'readTime' => $readTime,
                    'authorName' => 'Ditya Group Editorial',
                    'excerpt' => $excerpt,
                    'takeaways' => $takeaways,
                    'content' => $content,
                    'image' => $image,
                    'published' => false,
                    'featured' => false,
                ],
            ]);
        }

        $id = generate_cuid_like('blg_');
        $now = now_mysql_utc();
        $isPub = $publishMode === 'draft' ? 0 : 1;
        $stmt = $pdo->prepare('INSERT INTO `Blog` (id, title, slug, excerpt, content, takeaways, image, category, readTime, authorName, authorRole, published, featured, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)');
        $stmt->execute([$id, $title, $slug, $excerpt, $content, encode_takeaways_col($takeaways), $image, $category, $readTime, 'Ditya Group Editorial', 'Ditya Group Editorial', $isPub, $now, $now]);
        if ($isPub === 1) trigger_hostinger_sync(false);

        json_response([
            'success' => true,
            'message' => $isPub === 1 ? "Q&A Guide published live to /blog/{$slug}!" : 'Q&A Guide saved to Drafts.',
            'data' => ['id' => $id, 'title' => $title, 'slug' => $slug, 'published' => $isPub === 1, 'image' => $image, 'takeaways' => $takeaways],
        ]);
    }

    json_response(['success' => false, 'message' => 'Invalid Q&A Studio action.'], 400);
}

// 15. Admin Auto-Post Blog Scheduler (/api/admin/blogs/scheduler)
if ($route === 'admin/blogs/scheduler') {
    $pdo = get_pdo();
    if ($method === 'GET') {
        json_response(['success' => true, 'data' => get_blog_scheduler_config()]);
    }
    if ($method === 'PUT') {
        $body = read_json_body();
        $cur = get_blog_scheduler_config();
        $enabled = array_key_exists('enabled', $body) ? (bool)$body['enabled'] : (bool)$cur['enabled'];
        $interval = in_array((string)($body['interval'] ?? ''), ['6h', '12h', '24h', '48h', 'daily_9am'], true)
            ? (string)$body['interval']
            : (string)$cur['interval'];
        $defaultCategory = trim((string)($body['defaultCategory'] ?? '')) ?: (string)$cur['defaultCategory'];
        $publishMode = (($body['publishMode'] ?? $cur['publishMode']) === 'draft') ? 'draft' : 'publish';
        $pool = is_array($body['autoTopicsPool'] ?? null)
            ? array_values(array_filter(array_map('trim', $body['autoTopicsPool'])))
            : $cur['autoTopicsPool'];
        $queue = is_array($body['queue'] ?? null) ? $body['queue'] : $cur['queue'];

        $cur['enabled'] = $enabled;
        $cur['interval'] = $interval;
        $cur['defaultCategory'] = $defaultCategory;
        $cur['publishMode'] = $publishMode;
        if (!empty($pool)) $cur['autoTopicsPool'] = $pool;
        $cur['queue'] = $queue;
        $cur['nextRunAt'] = $enabled ? compute_next_schedule_iso($interval) : null;

        $saved = save_blog_scheduler_config($cur);
        json_response(['success' => true, 'message' => 'Auto-post schedule updated successfully.', 'data' => $saved]);
    }
    if ($method === 'POST') {
        $body = read_json_body();
        $action = (string)($body['action'] ?? '');
        $sched = get_blog_scheduler_config();

        if ($action === 'add_queue') {
            $topic = trim((string)($body['topic'] ?? ''));
            if ($topic === '') json_response(['success' => false, 'message' => 'Topic is required for queue.'], 400);
            $sched['queue'][] = [
                'id' => 'sch_' . (int)(microtime(true) * 1000) . '_' . bin2hex(random_bytes(3)),
                'topic' => $topic,
                'instructions' => trim((string)($body['instructions'] ?? '')),
                'category' => trim((string)($body['category'] ?? '')) ?: $sched['defaultCategory'],
                'scheduledFor' => trim((string)($body['scheduledFor'] ?? '')) ?: gmdate('c'),
                'status' => 'PENDING',
                'publishMode' => (($body['publishMode'] ?? $sched['publishMode']) === 'draft') ? 'draft' : 'publish',
                'createdAt' => gmdate('c'),
            ];
            $saved = save_blog_scheduler_config($sched);
            json_response(['success' => true, 'message' => 'Topic queued cleanly.', 'data' => $saved]);
        }

        if ($action === 'remove_queue') {
            $id = (string)($body['id'] ?? '');
            $sched['queue'] = array_values(array_filter($sched['queue'], fn($q) => ($q['id'] ?? '') !== $id));
            $saved = save_blog_scheduler_config($sched);
            json_response(['success' => true, 'data' => $saved]);
        }

        if ($action === 'run_now') {
            if (!$pdo) json_response(['success' => false, 'message' => 'Database unavailable.'], 500);
            $res = process_due_blog_scheduler($pdo, true);
            json_response([
                'success' => true,
                'message' => $res['published'] > 0
                    ? ("Generated & " . ($res['items'][0]['published'] ? 'published' : 'drafted') . " \"{$res['items'][0]['title']}\".")
                    : 'No pending topics found to publish.',
                'data' => $res,
            ]);
        }

        json_response(['success' => false, 'message' => 'Unsupported scheduler action.'], 400);
    }
}

json_response(['success' => false, 'message' => 'API endpoint not found.'], 404);
