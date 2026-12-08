<?php
/**
 * Ditya Group — Hostinger Shared Hosting Inquiry & Consultation Handler
 * Forwards leads to the Vercel Admin API (/api/inquiries) so they save into MariaDB
 * and appear in /admin/inquiries + trigger Gmail SMTP alerts, with PHP mail() fallback.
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

if (!is_array($data)) {
    http_response_code(400);
    echo json_encode(['success' => false, 'message' => 'Invalid request payload.']);
    exit;
}

function clean_line($val, $maxLen = 200) {
    $str = trim(strip_tags((string)$val));
    $str = str_replace(["\r", "\n", "\0"], ' ', $str);
    return mb_substr($str, 0, $maxLen);
}

$name = clean_line($data['name'] ?? '', 120);
$phone = clean_line($data['phone'] ?? '', 40);
$email = clean_line($data['email'] ?? '', 160);
$service = clean_line($data['service'] ?? 'General Consultation', 120);
$source = clean_line($data['source'] ?? 'Website Form', 100);
$message = trim(strip_tags((string)($data['message'] ?? '')));
$message = mb_substr($message, 0, 3000);

if ($phone === '' || $email === '' || !filter_var($email, FILTER_VALIDATE_EMAIL)) {
    http_response_code(400);
    echo json_encode([
        'success' => false,
        'message' => 'Please provide a valid phone number and email address.',
    ]);
    exit;
}

$adminBackendUrl = '__ADMIN_BACKEND_URL__';
if ($adminBackendUrl === '__ADMIN_BACKEND_' . 'URL__') {
    $adminBackendUrl = '';
}
$adminBackendUrl = rtrim($adminBackendUrl, '/');

// 1. Forward to Vercel Backend API so lead is stored in MariaDB & sent via Nodemailer SMTP
if ($adminBackendUrl !== '' && function_exists('curl_init')) {
    $ch = curl_init($adminBackendUrl . '/api/inquiries');
    curl_setopt_array($ch, [
        CURLOPT_POST => true,
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_HTTPHEADER => [
            'Content-Type: application/json',
            'Accept: application/json',
        ],
        CURLOPT_POSTFIELDS => json_encode([
            'name' => $name ?: 'Website Visitor',
            'phone' => $phone,
            'email' => $email,
            'service' => $service,
            'message' => $message,
            'source' => $source,
        ]),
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

$subject = "New Inquiry: " . ($name ?: $email) . " ({$service})";
$safeName = htmlspecialchars($name ?: 'Website Visitor', ENT_QUOTES, 'UTF-8');
$safePhone = htmlspecialchars($phone ?: 'Not provided', ENT_QUOTES, 'UTF-8');
$safeEmail = htmlspecialchars($email, ENT_QUOTES, 'UTF-8');
$safeService = htmlspecialchars($service, ENT_QUOTES, 'UTF-8');
$safeSource = htmlspecialchars($source, ENT_QUOTES, 'UTF-8');
$safeMessage = nl2br(htmlspecialchars($message ?: 'No message provided.', ENT_QUOTES, 'UTF-8'));
$year = date('Y');

$htmlBody = "
<div style=\"font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #e5e7eb; border-radius: 10px; overflow: hidden;\">
  <div style=\"background: #041614; color: #ffffff; padding: 20px; text-align: center;\">
    <h2 style=\"margin: 0;\">New Website Inquiry</h2>
    <p style=\"margin: 6px 0 0; color: #10B981; font-size: 13px; font-weight: bold;\">Ditya Group Lead Notification</p>
  </div>
  <div style=\"padding: 20px; background: #ffffff; color: #1f2937; font-size: 14px; line-height: 1.6;\">
    <p><strong>Source:</strong> {$safeSource}</p>
    <p><strong>Name:</strong> {$safeName}</p>
    <p><strong>Phone:</strong> {$safePhone}</p>
    <p><strong>Email:</strong> <a href=\"mailto:{$safeEmail}\">{$safeEmail}</a></p>
    <p><strong>Service:</strong> {$safeService}</p>
    <div style=\"margin-top: 14px; padding: 12px 14px; background: #f9fafb; border-left: 4px solid #059669;\">
      <strong>Message:</strong><br/>{$safeMessage}
    </div>
  </div>
  <div style=\"background: #f3f4f6; color: #6b7280; padding: 12px; text-align: center; font-size: 12px;\">
    &copy; {$year} Ditya Group &bull; Automated Website Notification
  </div>
</div>
";

$headers = [
    'MIME-Version: 1.0',
    'Content-Type: text/html; charset=UTF-8',
    "From: Ditya Group Website <{$fromEmail}>",
    "Reply-To: {$email}",
];

$sent = @mail($to, $subject, $htmlBody, implode("\r\n", $headers));

if ($sent) {
    echo json_encode([
        'success' => true,
        'message' => 'Thank you! Your consultation request has been received. Our team will reach out shortly.',
    ]);
} else {
    http_response_code(500);
    echo json_encode([
        'success' => false,
        'message' => 'We could not deliver your request right now. Please email groupditya@gmail.com directly.',
    ]);
}
