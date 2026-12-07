<?php
/**
 * Ditya Group — Hostinger Shared Hosting Newsletter Handler
 * Replaces /api/newsletter when deployed as a static Next.js export on Hostinger.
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
