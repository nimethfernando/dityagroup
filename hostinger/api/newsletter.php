<?php
/**
 * Ditya Group — Hostinger Shared Hosting Newsletter Handler
 * Forwards subscribers to the Vercel Admin API (/api/newsletter) with PHP mail() fallback.
 */

header('Content-Type: application/json; charset=utf-8');

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    http_response_code(204);
    exit;
}

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    http_response_code(405);
    echo json_encode(['success' => false, 'message' => 'Method not allowed.']);
    exit;
}

$raw = file_get_contents('php://input');
$data = json_decode($raw, true);

$email = trim(strip_tags((string)($data['email'] ?? '')));
$email = str_replace(["\r", "\n", "\0"], '', $email);

if ($email === '' || !filter_var($email, FILTER_VALIDATE_EMAIL)) {
    http_response_code(400);
    echo json_encode([
        'success' => false,
        'message' => 'Please enter a valid email address.',
    ]);
    exit;
}

$adminBackendUrl = '__ADMIN_BACKEND_URL__';
if ($adminBackendUrl === '__ADMIN_BACKEND_' . 'URL__') {
    $adminBackendUrl = '';
}
$adminBackendUrl = rtrim($adminBackendUrl, '/');

// 1. Forward to Vercel Backend API so subscriber is saved to MariaDB
if ($adminBackendUrl !== '' && function_exists('curl_init')) {
    $ch = curl_init($adminBackendUrl . '/api/newsletter');
    curl_setopt_array($ch, [
        CURLOPT_POST => true,
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_HTTPHEADER => [
            'Content-Type: application/json',
            'Accept: application/json',
        ],
        CURLOPT_POSTFIELDS => json_encode(['email' => $email]),
        CURLOPT_TIMEOUT => 8,
        CURLOPT_CONNECTTIMEOUT => 5,
    ]);
    $remoteBody = curl_exec($ch);
    $remoteCode = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
    curl_close($ch);

    if ($remoteCode >= 200 && $remoteCode < 300 && is_string($remoteBody)) {
        $decoded = json_decode($remoteBody, true);
        if (is_array($decoded) && !empty($decoded['success'])) {
            http_response_code($remoteCode);
            echo $remoteBody;
            exit;
        }
    }
}

// 2. Fallback: Direct PHP mail() notification on Hostinger
$to = 'groupditya@gmail.com';
$host = preg_replace('/[^a-zA-Z0-9.-]/', '', $_SERVER['HTTP_HOST'] ?? 'dityagroup.com');
$host = preg_replace('/^www\./i', '', $host);
$fromEmail = 'noreply@' . ($host ?: 'dityagroup.com');

$subject = "New Newsletter Subscriber: {$email}";
$body = "A new visitor subscribed to the Ditya Group newsletter:\n\nEmail: {$email}\nDate: " . date('Y-m-d H:i:s T');

$headers = [
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=UTF-8',
    "From: Ditya Group Website <{$fromEmail}>",
    "Reply-To: {$email}",
];

$sent = @mail($to, $subject, $body, implode("\r\n", $headers));

if ($sent) {
    echo json_encode([
        'success' => true,
        'message' => 'Thank you for subscribing to Ditya Group insights!',
    ]);
} else {
    http_response_code(500);
    echo json_encode([
        'success' => false,
        'message' => 'Unable to process subscription right now. Please try again later.',
    ]);
}
