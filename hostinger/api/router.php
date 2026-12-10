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

// =========================================================================
// PUBLIC API ROUTES
// =========================================================================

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
    $dbPosts = [];
    if ($pdo) {
        try {
            $stmt = $pdo->query('SELECT id, title, slug, excerpt, content, image, category, readTime, authorName, published, createdAt FROM `Blog` WHERE published = 1 ORDER BY createdAt DESC');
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

        $stmt = $pdo->query('SELECT * FROM `Blog` ORDER BY createdAt DESC');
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
            $rows = $pdo->query('SELECT * FROM `Blog` ORDER BY createdAt DESC')->fetchAll() ?: [];
        }

        foreach ($rows as &$r) {
            $r['published'] = (bool)($r['published'] ?? true);
            $r['featured'] = (bool)($r['featured'] ?? false);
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
        $title = trim((string)($body['title'] ?? ''));
        $slug = strtolower(trim((string)($body['slug'] ?? '')));
        $excerpt = trim((string)($body['excerpt'] ?? ''));
        $content = trim((string)($body['content'] ?? ''));
        $category = trim((string)($body['category'] ?? '')) ?: 'Ditya Astroverse';
        $readTime = trim((string)($body['readTime'] ?? '')) ?: '5 min read';
        $authorName = trim((string)($body['authorName'] ?? '')) ?: 'Ditya Divine Code Team';
        $image = trim((string)($body['image'] ?? '')) ?: '/images/hero-banner.jpeg';

        if ($title === '' || $slug === '' || $content === '') {
            json_response(['success' => false, 'message' => 'Title, slug, and content are required'], 400);
        }

        $chk = $pdo->prepare('SELECT id FROM `Blog` WHERE slug = ? LIMIT 1');
        $chk->execute([$slug]);
        if ($chk->fetch()) {
            json_response(['success' => false, 'message' => 'An article with this URL slug already exists'], 400);
        }

        $id = generate_cuid_like('blg_');
        $now = now_mysql_utc();
        $stmt = $pdo->prepare('INSERT INTO `Blog` (id, title, slug, excerpt, content, image, category, readTime, authorName, authorRole, published, featured, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 0, ?, ?)');
        $stmt->execute([$id, $title, $slug, $excerpt, $content, $image, $category, $readTime, $authorName, 'Ditya Group Editorial', $now, $now]);

        trigger_hostinger_sync(false);
        json_response([
            'success' => true,
            'message' => 'Blog article published successfully!',
            'data' => ['id' => $id, 'title' => $title, 'slug' => $slug],
        ]);
    }

    if ($method === 'PUT') {
        $body = read_json_body();
        $id = trim((string)($body['id'] ?? ''));
        $title = trim((string)($body['title'] ?? ''));
        $slug = strtolower(trim((string)($body['slug'] ?? '')));
        $excerpt = trim((string)($body['excerpt'] ?? ''));
        $content = trim((string)($body['content'] ?? ''));
        $category = trim((string)($body['category'] ?? '')) ?: 'Ditya Astroverse';
        $readTime = trim((string)($body['readTime'] ?? '')) ?: '5 min read';
        $authorName = trim((string)($body['authorName'] ?? '')) ?: 'Ditya Divine Code Team';
        $image = trim((string)($body['image'] ?? '')) ?: '/images/hero-banner.jpeg';
        $published = array_key_exists('published', $body) ? ($body['published'] ? 1 : 0) : 1;

        if ($id === '' || $title === '' || $slug === '' || $content === '') {
            json_response(['success' => false, 'message' => 'ID, title, slug, and content are required'], 400);
        }

        $chk = $pdo->prepare('SELECT id FROM `Blog` WHERE slug = ? AND id <> ? LIMIT 1');
        $chk->execute([$slug, $id]);
        if ($chk->fetch()) {
            json_response(['success' => false, 'message' => 'An article with this URL slug already exists'], 400);
        }

        $now = now_mysql_utc();
        $stmt = $pdo->prepare('UPDATE `Blog` SET title = ?, slug = ?, excerpt = ?, content = ?, category = ?, readTime = ?, authorName = ?, image = ?, published = ?, updatedAt = ? WHERE id = ?');
        $stmt->execute([$title, $slug, $excerpt, $content, $category, $readTime, $authorName, $image, $published, $now, $id]);

        trigger_hostinger_sync(false);
        json_response([
            'success' => true,
            'message' => 'Article updated successfully!',
            'data' => ['id' => $id, 'title' => $title, 'slug' => $slug],
        ]);
    }

    if ($method === 'DELETE') {
        $body = read_json_body();
        $id = trim((string)($body['id'] ?? ''));
        if ($id === '') {
            json_response(['success' => false, 'message' => 'Blog ID is required'], 400);
        }
        $stmt = $pdo->prepare('DELETE FROM `Blog` WHERE id = ?');
        $stmt->execute([$id]);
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
        $rawProvider = strtolower(trim((string)($body['provider'] ?? 'gemini')));
        $provider = in_array($rawProvider, ['gemini', 'openai', 'openrouter', 'custom'], true) ? $rawProvider : 'gemini';
        $incomingKey = trim((string)($body['apiKey'] ?? ''));
        $baseUrl = trim((string)($body['baseUrl'] ?? ''));
        $reqTextModel = trim((string)($body['textModel'] ?? ''));
        $reqImageModel = trim((string)($body['imageModel'] ?? ''));
        $testOnly = !empty($body['testOnly']);

        $existing = ai_get_config_record();
        $effectiveKey = $incomingKey;
        if ($effectiveKey === '' && $existing && ($existing['provider'] ?? '') === $provider && !empty($existing['encryptedApiKey'])) {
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
        if (!empty($body['messageId']) && is_array($body['blogDraftPatch'] ?? null)) {
            foreach ($chat['messages'] as &$msg) {
                if (($msg['id'] ?? '') === $body['messageId'] && !empty($msg['blogDraft'])) {
                    $msg['blogDraft'] = array_merge($msg['blogDraft'], $body['blogDraftPatch']);
                }
            }
        }
        $saved = ai_save_chat_session($chat);
        json_response(['success' => true, 'data' => $saved]);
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

    try {
        $result = ai_generate_text_or_blog($cfg, $apiKey, $mode, $prompt, $msgs, $latestDraft, $requestedModel);
    } catch (Throwable $e) {
        json_response(['success' => false, 'message' => $e->getMessage()], 500);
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

json_response(['success' => false, 'message' => 'API endpoint not found.'], 404);
