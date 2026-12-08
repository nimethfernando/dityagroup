<?php
/**
 * Ditya Group — GitHub Actions CI/CD Sync Helper for Hostinger PHP Backend
 * Dispatches deploy-hostinger.yml when blogs or CMS pages are updated inside Admin.
 */

if (basename($_SERVER['SCRIPT_FILENAME'] ?? '') === '_sync.php') {
    http_response_code(403);
    exit;
}

const DEPLOY_CONFIG_SLUG = 'admin_deploy_config';
const DEFAULT_GITHUB_REPO = 'nimethfernando/dityagroup';
const DEFAULT_GITHUB_BRANCH = 'main';
const DEPLOY_WORKFLOW_FILE = 'deploy-hostinger.yml';

function resolve_deploy_credentials(): array {
    $cfg = load_hostinger_config();
    $envToken = trim((string)($cfg['GITHUB_DEPLOY_TOKEN'] ?? ''));

    $row = get_page_content_row(DEPLOY_CONFIG_SLUG);
    $dbRecord = ($row && !empty($row['data'])) ? (json_decode($row['data'], true) ?: []) : [];

    if ($envToken !== '') {
        return [
            'token' => $envToken,
            'repo' => $dbRecord['repo'] ?? DEFAULT_GITHUB_REPO,
            'branch' => $dbRecord['branch'] ?? DEFAULT_GITHUB_BRANCH,
            'autoSync' => isset($dbRecord['autoSync']) ? (bool)$dbRecord['autoSync'] : true,
            'source' => 'env',
            'tokenHint' => mask_api_key($envToken),
            'updatedAt' => $dbRecord['updatedAt'] ?? null,
        ];
    }

    if (!empty($dbRecord['encryptedToken'])) {
        $dec = decrypt_secret((string)$dbRecord['encryptedToken']);
        if ($dec !== '') {
            return [
                'token' => $dec,
                'repo' => $dbRecord['repo'] ?? DEFAULT_GITHUB_REPO,
                'branch' => $dbRecord['branch'] ?? DEFAULT_GITHUB_BRANCH,
                'autoSync' => isset($dbRecord['autoSync']) ? (bool)$dbRecord['autoSync'] : true,
                'source' => 'database',
                'tokenHint' => $dbRecord['tokenHint'] ?? mask_api_key($dec),
                'updatedAt' => $dbRecord['updatedAt'] ?? null,
            ];
        }
    }

    return [
        'token' => '',
        'repo' => $dbRecord['repo'] ?? DEFAULT_GITHUB_REPO,
        'branch' => $dbRecord['branch'] ?? DEFAULT_GITHUB_BRANCH,
        'autoSync' => true,
        'source' => 'none',
        'tokenHint' => '',
        'updatedAt' => null,
    ];
}

function github_api_request(string $method, string $url, string $token, ?array $body = null): array {
    if (!function_exists('curl_init')) {
        return ['status' => 500, 'data' => ['message' => 'PHP cURL extension is unavailable.']];
    }

    $ch = curl_init($url);
    $headers = [
        'Authorization: Bearer ' . $token,
        'Accept: application/vnd.github+json',
        'X-GitHub-Api-Version: 2022-11-28',
        'User-Agent: DityaGroup-Hostinger-Admin',
    ];
    if ($body !== null) {
        $headers[] = 'Content-Type: application/json';
    }

    curl_setopt_array($ch, [
        CURLOPT_CUSTOMREQUEST => $method,
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_HTTPHEADER => $headers,
        CURLOPT_TIMEOUT => 6,
        CURLOPT_CONNECTTIMEOUT => 4,
    ]);
    if ($body !== null) {
        curl_setopt($ch, CURLOPT_POSTFIELDS, json_encode($body));
    }

    $resp = curl_exec($ch);
    $code = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
    curl_close($ch);

    $parsed = is_string($resp) && $resp !== '' ? (json_decode($resp, true) ?: []) : [];
    return ['status' => $code, 'data' => $parsed];
}

function trigger_hostinger_sync(bool $force = false): array {
    $creds = resolve_deploy_credentials();
    if ($creds['token'] === '') {
        return [
            'triggered' => false,
            'reason' => 'missing_token',
            'message' => 'Auto-sync is not configured yet (no GitHub deploy token saved).',
        ];
    }
    if (!$force && !$creds['autoSync']) {
        return [
            'triggered' => false,
            'reason' => 'auto_sync_disabled',
            'message' => 'Automatic Hostinger sync is paused.',
        ];
    }

    $url = "https://api.github.com/repos/{$creds['repo']}/actions/workflows/" . DEPLOY_WORKFLOW_FILE . "/dispatches";
    $res = github_api_request('POST', $url, $creds['token'], ['ref' => $creds['branch']]);

    if ($res['status'] === 204 || ($res['status'] >= 200 && $res['status'] < 300)) {
        return [
            'triggered' => true,
            'message' => 'Static HTML rebuild & sync started on GitHub Actions (~45s to refresh SEO pages).',
        ];
    }

    $msg = $res['data']['message'] ?? ("GitHub API returned HTTP " . $res['status']);
    return [
        'triggered' => false,
        'message' => "Could not trigger GitHub Actions rebuild: {$msg}",
    ];
}

function get_hostinger_sync_status_payload(): array {
    $creds = resolve_deploy_credentials();
    $config = [
        'configured' => $creds['token'] !== '',
        'source' => $creds['source'],
        'tokenHint' => $creds['tokenHint'],
        'repo' => $creds['repo'],
        'branch' => $creds['branch'],
        'autoSync' => $creds['autoSync'],
        'updatedAt' => $creds['updatedAt'],
    ];
    $actionsUrl = "https://github.com/{$creds['repo']}/actions/workflows/" . DEPLOY_WORKFLOW_FILE;
    $latestRun = null;

    if ($creds['token'] !== '') {
        $url = "https://api.github.com/repos/{$creds['repo']}/actions/workflows/" . DEPLOY_WORKFLOW_FILE . "/runs?per_page=1";
        $res = github_api_request('GET', $url, $creds['token']);
        $run = $res['data']['workflow_runs'][0] ?? null;
        if (is_array($run) && !empty($run['id'])) {
            $latestRun = [
                'id' => (int)$run['id'],
                'status' => $run['status'] ?? 'unknown',
                'conclusion' => $run['conclusion'] ?? null,
                'htmlUrl' => $run['html_url'] ?? $actionsUrl,
                'createdAt' => $run['created_at'] ?? '',
                'updatedAt' => $run['updated_at'] ?? '',
            ];
        }
    }

    return [
        'config' => $config,
        'latestRun' => $latestRun,
        'actionsUrl' => $actionsUrl,
    ];
}
