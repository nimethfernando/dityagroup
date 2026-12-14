<?php
/**
 * Ditya Group — Lightweight Authenticated Gmail SMTP Mailer (Zero External Dependencies)
 * Connects to smtp.gmail.com:465 over SSL with EMAIL_USER / EMAIL_PASS, falling back to PHP mail().
 */

if (basename($_SERVER['SCRIPT_FILENAME'] ?? '') === '_smtp.php') {
    http_response_code(403);
    exit;
}

function smtp_read_multiline($sock): array {
    $response = '';
    $code = 0;
    while (!feof($sock)) {
        $line = fgets($sock, 515);
        if ($line === false) break;
        $response .= $line;
        $code = (int)substr($line, 0, 3);
        if (strlen($line) >= 4 && $line[3] === ' ') {
            break;
        }
    }
    return [$code, $response];
}

function smtp_command($sock, string $cmd, array $expectedCodes): bool {
    fwrite($sock, $cmd . "\r\n");
    [$code, $resp] = smtp_read_multiline($sock);
    if (!in_array($code, $expectedCodes, true)) {
        error_log("[HostingerSMTP] Command '$cmd' unexpected response ($code): " . trim($resp));
        return false;
    }
    return true;
}

function send_gmail_smtp(string $toEmail, string $subject, string $htmlBody, string $fromName = 'Ditya Group', string $replyTo = ''): bool {
    $cfg = load_hostinger_config();
    $user = trim((string)($cfg['EMAIL_USER'] ?? ''));
    $pass = trim((string)($cfg['EMAIL_PASS'] ?? ''));

    // Fallback to PHP mail() if Gmail SMTP app password is not configured
    if ($user === '' || $pass === '') {
        return send_php_mail_fallback($toEmail, $subject, $htmlBody, $fromName, $replyTo);
    }

    $ctx = stream_context_create([
        'ssl' => [
            'verify_peer' => true,
            'verify_peer_name' => true,
            'allow_self_signed' => false,
        ],
    ]);

    $sock = @stream_socket_client('ssl://smtp.gmail.com:465', $errno, $errstr, 8, STREAM_CLIENT_CONNECT, $ctx);
    if (!$sock) {
        error_log("[HostingerSMTP] Socket connection failed ($errno): $errstr");
        return send_php_mail_fallback($toEmail, $subject, $htmlBody, $fromName, $replyTo);
    }

    stream_set_timeout($sock, 8);
    [$greetCode] = smtp_read_multiline($sock);
    if ($greetCode !== 220) {
        fclose($sock);
        return send_php_mail_fallback($toEmail, $subject, $htmlBody, $fromName, $replyTo);
    }

    $host = preg_replace('/[^a-zA-Z0-9.-]/', '', $_SERVER['HTTP_HOST'] ?? 'dityagroup.com') ?: 'dityagroup.com';

    $ok = smtp_command($sock, "EHLO {$host}", [250])
        && smtp_command($sock, 'AUTH LOGIN', [334])
        && smtp_command($sock, base64_encode($user), [334])
        && smtp_command($sock, base64_encode($pass), [235])
        && smtp_command($sock, "MAIL FROM:<{$user}>", [250])
        && smtp_command($sock, "RCPT TO:<{$toEmail}>", [250, 251])
        && smtp_command($sock, 'DATA', [354]);

    if (!$ok) {
        @fclose($sock);
        return send_php_mail_fallback($toEmail, $subject, $htmlBody, $fromName, $replyTo);
    }

    $safeFromName = str_replace(["\r", "\n", '"'], '', $fromName);
    $encodedSubject = '=?UTF-8?B?' . base64_encode($subject) . '?=';
    $msgHeaders = [
        "Date: " . date('r'),
        "From: \"{$safeFromName}\" <{$user}>",
        "To: <{$toEmail}>",
        "Subject: {$encodedSubject}",
        'MIME-Version: 1.0',
        'Content-Type: text/html; charset=UTF-8',
        'Content-Transfer-Encoding: base64',
    ];
    if ($replyTo !== '' && filter_var($replyTo, FILTER_VALIDATE_EMAIL)) {
        $msgHeaders[] = "Reply-To: <{$replyTo}>";
    }

    $payload = implode("\r\n", $msgHeaders) . "\r\n\r\n" . chunk_split(base64_encode($htmlBody));
    // Dot-stuff lines beginning with a dot per RFC 5321
    $payload = preg_replace('/^\./m', '..', $payload);

    fwrite($sock, $payload . "\r\n.\r\n");
    [$dataCode] = smtp_read_multiline($sock);
    @fwrite($sock, "QUIT\r\n");
    @fclose($sock);

    return $dataCode === 250;
}

function send_php_mail_fallback(string $toEmail, string $subject, string $htmlBody, string $fromName, string $replyTo = ''): bool {
    $host = preg_replace('/[^a-zA-Z0-9.-]/', '', $_SERVER['HTTP_HOST'] ?? 'dityagroup.com');
    $host = preg_replace('/^www\./i', '', $host) ?: 'dityagroup.com';
    $fromEmail = "noreply@{$host}";
    $safeFromName = str_replace(["\r", "\n", '"'], '', $fromName);

    $headers = [
        'MIME-Version: 1.0',
        'Content-Type: text/html; charset=UTF-8',
        "From: \"{$safeFromName}\" <{$fromEmail}>",
    ];
    if ($replyTo !== '' && filter_var($replyTo, FILTER_VALIDATE_EMAIL)) {
        $headers[] = "Reply-To: <{$replyTo}>";
    }
    return @mail($toEmail, $subject, $htmlBody, implode("\r\n", $headers));
}

function send_inquiry_notification_email(array $inq): bool {
    $source = htmlspecialchars((string)($inq['source'] ?? 'Website'), ENT_QUOTES, 'UTF-8');
    $name = htmlspecialchars((string)($inq['name'] ?? 'Website Visitor'), ENT_QUOTES, 'UTF-8');
    $phone = htmlspecialchars((string)($inq['phone'] ?? ''), ENT_QUOTES, 'UTF-8');
    $email = htmlspecialchars((string)($inq['email'] ?? ''), ENT_QUOTES, 'UTF-8');
    $service = !empty($inq['service'])
        ? '<p><strong>Service Interest:</strong> ' . htmlspecialchars((string)$inq['service'], ENT_QUOTES, 'UTF-8') . '</p>'
        : '';
    $msg = !empty($inq['message'])
        ? '<div style="margin-top: 15px; padding: 12px; background-color: #f9f9f9; border-left: 4px solid #059669;"><p style="margin: 0; font-style: italic;">"' . nl2br(htmlspecialchars((string)$inq['message'], ENT_QUOTES, 'UTF-8')) . '"</p></div>'
        : '';
    $year = max(2027, (int)date('Y'));

    $html = "
      <div style=\"font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #e0e0e0; border-radius: 8px;\">
        <div style=\"background-color: #041614; padding: 20px; text-align: center; border-radius: 6px 6px 0 0;\">
          <h2 style=\"color: #ffffff; margin: 0;\">New Consultation Inquiry</h2>
          <p style=\"color: #059669; margin: 5px 0 0 0; font-size: 14px; font-weight: bold;\">Ditya Group Website Lead</p>
        </div>
        <div style=\"padding: 20px; background-color: #ffffff;\">
          <p><strong>Source:</strong> {$source}</p>
          <p><strong>Name:</strong> {$name}</p>
          <p><strong>Phone:</strong> <a href=\"tel:{$phone}\">{$phone}</a></p>
          <p><strong>Email:</strong> <a href=\"mailto:{$email}\">{$email}</a></p>
          {$service}
          {$msg}
        </div>
        <div style=\"background-color: #f4f4f4; padding: 12px; text-align: center; font-size: 12px; color: #777;\">
          &copy; {$year} Ditya Group &bull; Automated Notification System
        </div>
      </div>
    ";

    return send_gmail_smtp(
        'groupditya@gmail.com',
        "New Lead: " . ($inq['name'] ?? 'Website Visitor') . " (" . ($inq['source'] ?? 'Consultation') . ")",
        $html,
        'Ditya Group Lead Portal',
        (string)($inq['email'] ?? '')
    );
}

function send_admin_otp_email(string $toEmail, string $otp): bool {
    $safeOtp = htmlspecialchars($otp, ENT_QUOTES, 'UTF-8');
    $html = "
      <div style=\"font-family: Arial, sans-serif; max-width: 500px; margin: 0 auto; padding: 20px; border: 1px solid #e0e0e0; border-radius: 8px;\">
        <div style=\"background-color: #041614; padding: 20px; text-align: center; border-radius: 6px 6px 0 0;\">
          <h2 style=\"color: #ffffff; margin: 0;\">Admin Security Verification</h2>
          <p style=\"color: #059669; margin: 5px 0 0 0; font-size: 14px; font-weight: bold;\">Ditya Group Executive Portal</p>
        </div>
        <div style=\"padding: 25px; text-align: center; background-color: #ffffff;\">
          <p style=\"color: #555; font-size: 15px;\">You requested a password reset for your Ditya Group administrator account.</p>
          <div style=\"margin: 25px 0; padding: 15px 25px; background: #ECFDF5; border: 2px dashed #059669; border-radius: 8px; display: inline-block;\">
            <span style=\"font-size: 32px; font-weight: bold; letter-spacing: 6px; color: #041614;\">{$safeOtp}</span>
          </div>
          <p style=\"color: #888; font-size: 13px;\">This 6-digit code will expire in 10 minutes. If you did not request this, please disregard this email.</p>
        </div>
        <div style=\"background-color: #f4f4f4; padding: 12px; text-align: center; font-size: 12px; color: #777;\">
          Security Alert &bull; Ditya Group
        </div>
      </div>
    ";

    return send_gmail_smtp(
        $toEmail,
        "Your Admin Verification Code: {$otp}",
        $html,
        'Ditya Group Security'
    );
}
