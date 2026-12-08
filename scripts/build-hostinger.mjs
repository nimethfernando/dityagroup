#!/usr/bin/env node
/**
 * Build static export (`out/`) optimized for Hostinger Shared Hosting (FTP/SFTP, no Node.js runtime).
 *
 * Safely excludes server-only routes (proxy.ts, /api, /admin, catch-all DB routes) and switches
 * public pages from `force-dynamic` to `force-static` only for the duration of the static build,
 * then restores the working tree completely in `finally`.
 */

import fs from 'fs';
import path from 'path';
import { execSync } from 'child_process';

const ROOT = process.cwd();
const BACKUP_DIR = path.join(ROOT, '.hostinger-build-backup');
const OUT_DIR = path.join(ROOT, 'out');
const NEXT_DIR = path.join(ROOT, '.next');
const EXPORTED_BLOGS_PUBLIC_DIR = path.join(ROOT, 'public', 'images', 'exported-blogs');

// Paths relative to repo root that require a Node.js server runtime and must be excluded from `output: 'export'`
const SERVER_ONLY_PATHS = [
  'src/proxy.ts',
  'src/app/api',
  'src/app/admin',
  'src/app/[slug]',
  'src/app/services/[slug]',
];

const movedPaths = [];
const modifiedFiles = new Map();
let restored = false;

function movePathSafe(srcPath, destPath) {
  fs.mkdirSync(path.dirname(destPath), { recursive: true });
  try {
    fs.renameSync(srcPath, destPath);
  } catch (err) {
    // Fallback for cross-device / Windows file lock edge cases
    fs.cpSync(srcPath, destPath, { recursive: true, force: true });
    fs.rmSync(srcPath, { recursive: true, force: true });
  }
}

function walkFiles(dir, collector = []) {
  if (!fs.existsSync(dir)) return collector;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkFiles(full, collector);
    } else if (entry.isFile() && /\.(ts|tsx|js|jsx)$/.test(entry.name)) {
      collector.push(full);
    }
  }
  return collector;
}

function restoreAll() {
  if (restored) return;
  restored = true;

  // 1. Restore modified files
  for (const [filePath, originalContent] of modifiedFiles.entries()) {
    try {
      fs.writeFileSync(filePath, originalContent, 'utf8');
    } catch (err) {
      console.error(`[build-hostinger] Failed to restore ${filePath}:`, err.message);
    }
  }

  // 2. Restore moved server-only files/directories in reverse order
  for (let i = movedPaths.length - 1; i >= 0; i--) {
    const { original, backup } = movedPaths[i];
    try {
      if (fs.existsSync(backup)) {
        if (fs.existsSync(original)) {
          fs.rmSync(original, { recursive: true, force: true });
        }
        movePathSafe(backup, original);
      }
    } catch (err) {
      console.error(`[build-hostinger] Failed to restore ${original}:`, err.message);
    }
  }

  // 3. Clean up backup & temporary extracted blog image directories
  try {
    if (fs.existsSync(BACKUP_DIR)) {
      fs.rmSync(BACKUP_DIR, { recursive: true, force: true });
    }
    if (fs.existsSync(EXPORTED_BLOGS_PUBLIC_DIR)) {
      fs.rmSync(EXPORTED_BLOGS_PUBLIC_DIR, { recursive: true, force: true });
    }
  } catch {
    // Ignore
  }
}

process.on('SIGINT', () => {
  console.warn('\n[build-hostinger] Interrupted. Restoring workspace...');
  restoreAll();
  process.exit(130);
});

process.on('SIGTERM', () => {
  console.warn('\n[build-hostinger] Terminated. Restoring workspace...');
  restoreAll();
  process.exit(143);
});

function countFilesAndSize(dir) {
  let files = 0;
  let bytes = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      const sub = countFilesAndSize(full);
      files += sub.files;
      bytes += sub.bytes;
    } else if (entry.isFile()) {
      files += 1;
      bytes += fs.statSync(full).size;
    }
  }
  return { files, bytes };
}

try {
  console.log('==> [1/5] Preparing workspace for Hostinger static export...');

  if (fs.existsSync(BACKUP_DIR)) {
    fs.rmSync(BACKUP_DIR, { recursive: true, force: true });
  }
  fs.mkdirSync(BACKUP_DIR, { recursive: true });

  // Clean previous build caches so Next.js typegen never references excluded routes
  if (fs.existsSync(NEXT_DIR)) {
    fs.rmSync(NEXT_DIR, { recursive: true, force: true });
  }
  if (fs.existsSync(OUT_DIR)) {
    fs.rmSync(OUT_DIR, { recursive: true, force: true });
  }
  if (fs.existsSync(EXPORTED_BLOGS_PUBLIC_DIR)) {
    fs.rmSync(EXPORTED_BLOGS_PUBLIC_DIR, { recursive: true, force: true });
  }

  // Temporarily move server-only paths out of src/
  for (const rel of SERVER_ONLY_PATHS) {
    const original = path.join(ROOT, rel);
    if (fs.existsSync(original)) {
      const backup = path.join(BACKUP_DIR, rel);
      movePathSafe(original, backup);
      movedPaths.push({ original, backup });
      console.log(`    - Temporarily excluded server-only path: ${rel}`);
    }
  }

  // Temporarily switch public pages from force-dynamic -> force-static and remove ISR revalidate
  console.log('==> [2/5] Switching public routes to static prerendering...');
  const appFiles = walkFiles(path.join(ROOT, 'src', 'app'));
  for (const filePath of appFiles) {
    const original = fs.readFileSync(filePath, 'utf8');
    let updated = original;

    updated = updated.replace(
      /export\s+const\s+dynamic\s*=\s*['"]force-dynamic['"]\s*;?/g,
      "export const dynamic = 'force-static';"
    );
    updated = updated.replace(
      /export\s+const\s+revalidate\s*=\s*\d+\s*;?/g,
      '// revalidate omitted during static export'
    );

    if (updated !== original) {
      modifiedFiles.set(filePath, original);
      fs.writeFileSync(filePath, updated, 'utf8');
    }
  }
  console.log(`    - Converted ${modifiedFiles.size} route file(s) for static export`);

  // Run Prisma generate + Next.js static export build
  console.log('==> [3/5] Running Prisma generate & Next.js static export build...');
  const buildEnv = {
    ...process.env,
    STATIC_EXPORT: 'true',
    NEXT_PUBLIC_STATIC_EXPORT: 'true',
    NEXT_PUBLIC_SITE_URL: process.env.NEXT_PUBLIC_SITE_URL || 'https://www.dityagroup.com',
  };

  execSync('npx prisma generate', { stdio: 'inherit', env: buildEnv });
  execSync('npx next build', { stdio: 'inherit', env: buildEnv });

  // Copy extracted blog images (if any were materialized during static prerendering) into out/
  if (fs.existsSync(EXPORTED_BLOGS_PUBLIC_DIR)) {
    const outExportedBlogsDir = path.join(OUT_DIR, 'images', 'exported-blogs');
    fs.mkdirSync(outExportedBlogsDir, { recursive: true });
    fs.cpSync(EXPORTED_BLOGS_PUBLIC_DIR, outExportedBlogsDir, { recursive: true, force: true });
    console.log('    - Copied materialized blog cover images into out/images/exported-blogs/');
  }

  // Inject Hostinger Apache/LiteSpeed .htaccess & PHP form handlers into out/
  console.log('==> [4/5] Copying Hostinger .htaccess & PHP form handlers into out/...');
  const rawAdminUrl = (process.env.ADMIN_BACKEND_URL || '').trim();
  let adminBackendUrl = '';
  if (rawAdminUrl) {
    try {
      const parsedAdmin = new URL(
        /^https?:\/\//i.test(rawAdminUrl) ? rawAdminUrl : `https://${rawAdminUrl}`
      );
      const hostLower = parsedAdmin.hostname.toLowerCase();
      if (hostLower !== 'dityagroup.com' && hostLower !== 'www.dityagroup.com') {
        adminBackendUrl = parsedAdmin.origin;
      } else {
        console.warn('    ! Ignoring ADMIN_BACKEND_URL pointing to public frontend domain to prevent redirect loops.');
      }
    } catch {
      console.warn('    ! Invalid ADMIN_BACKEND_URL ignored.');
    }
  }

  if (adminBackendUrl) {
    console.log(`    - Hybrid Admin Backend configured: ${adminBackendUrl}`);
  } else {
    console.log('    - ADMIN_BACKEND_URL not set; generating clean /admin/ bridge page (no 404).');
  }

  const adminRedirectRules = adminBackendUrl
    ? [
        '# 2b. Forward /admin and /admin/* to dedicated Vercel Admin & AI Studio backend',
        `  RewriteRule ^admin/?$ ${adminBackendUrl}/admin [R=302,L,QSA]`,
        `  RewriteRule ^admin/(.*)$ ${adminBackendUrl}/admin/$1 [R=302,L,QSA]`,
      ].join('\n')
    : [
        '# 2b. Serve branded Admin Portal bridge page for /admin/* until ADMIN_BACKEND_URL is set',
        '  RewriteRule ^admin/.+$ /admin/index.html [L]',
      ].join('\n');

  const htaccessSrc = path.join(ROOT, 'hostinger', '.htaccess');
  if (fs.existsSync(htaccessSrc)) {
    let htaccessContent = fs.readFileSync(htaccessSrc, 'utf8');
    htaccessContent = htaccessContent.replace('# __ADMIN_REDIRECT_RULES__', adminRedirectRules);
    fs.writeFileSync(path.join(OUT_DIR, '.htaccess'), htaccessContent, 'utf8');
    console.log('    - Added out/.htaccess');
  }

  // Always write a clean /admin/index.html fallback bridge when no automatic redirect target is configured
  if (!adminBackendUrl) {
    const adminOutDir = path.join(OUT_DIR, 'admin');
    fs.mkdirSync(adminOutDir, { recursive: true });
    const adminBridgeHtml = `<!DOCTYPE html>
<html lang="en" class="dark">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta name="robots" content="noindex, nofollow" />
  <title>Executive Admin Portal | Ditya Group</title>
  <link rel="icon" href="/images/favicon.png" />
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 24px;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background: radial-gradient(circle at top, #072722 0%, #030F0E 65%);
      color: #f1f5f9;
    }
    .card {
      width: 100%;
      max-width: 440px;
      background: #061A17;
      border: 1px solid rgba(255, 255, 255, 0.1);
      border-radius: 20px;
      padding: 32px 28px;
      box-shadow: 0 24px 60px rgba(0, 0, 0, 0.55);
      text-align: center;
    }
    .logo { height: 44px; width: auto; margin: 0 auto 18px; display: block; }
    h1 { margin: 0 0 8px; font-size: 20px; font-weight: 800; color: #ffffff; }
    p { margin: 0 0 20px; font-size: 13px; line-height: 1.6; color: #94a3b8; }
    .form { text-align: left; }
    label { display: block; font-size: 11px; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: #cbd5e1; margin-bottom: 6px; }
    input {
      width: 100%;
      padding: 11px 13px;
      border-radius: 10px;
      border: 1px solid rgba(255, 255, 255, 0.15);
      background: #030F0E;
      color: #ffffff;
      font-size: 13px;
      outline: none;
      margin-bottom: 12px;
    }
    input:focus { border-color: #10B981; }
    .btn {
      width: 100%;
      padding: 11px 16px;
      border: none;
      border-radius: 10px;
      background: #059669;
      color: #ffffff;
      font-size: 13px;
      font-weight: 700;
      cursor: pointer;
      transition: background 0.2s;
    }
    .btn:hover { background: #047857; }
    .back {
      display: inline-block;
      margin-top: 18px;
      font-size: 12px;
      font-weight: 600;
      color: #34d399;
      text-decoration: none;
    }
    .back:hover { text-decoration: underline; }
    .err { color: #fca5a5; font-size: 12px; margin: -4px 0 10px; display: none; }
  </style>
</head>
<body>
  <div class="card">
    <img src="/images/logo-white.png" alt="Ditya Group" class="logo" />
    <h1>Executive Admin Portal</h1>
    <p>
      Your public site runs as a fast static build on Hostinger, while the Admin Panel &amp; AI Studio run on Vercel.
      Enter your Vercel backend domain once below to open Admin directly.
    </p>
    <form class="form" id="portalForm">
      <label for="backendUrl">Vercel Admin Domain</label>
      <input id="backendUrl" type="text" required placeholder="https://dityagroup.vercel.app" />
      <div class="err" id="errBox">Please enter a valid Vercel or admin subdomain URL (e.g. https://dityagroup.vercel.app).</div>
      <button type="submit" class="btn">Open Admin Portal &rarr;</button>
    </form>
    <a href="/" class="back">&larr; Back to Ditya Group Website</a>
  </div>
  <script>
    (function () {
      var STORAGE_KEY = 'ditya_admin_backend_url';
      var input = document.getElementById('backendUrl');
      var err = document.getElementById('errBox');
      var saved = '';
      try { saved = localStorage.getItem(STORAGE_KEY) || ''; } catch (e) {}
      if (saved && /^https:\\/\\//i.test(saved)) {
        try {
          var savedHost = new URL(saved).hostname.toLowerCase();
          if (savedHost !== 'dityagroup.com' && savedHost !== 'www.dityagroup.com') {
            input.value = saved;
          }
        } catch (e) {}
      }
      document.getElementById('portalForm').addEventListener('submit', function (ev) {
        ev.preventDefault();
        var raw = (input.value || '').trim();
        if (!raw) {
          err.style.display = 'block';
          return;
        }
        if (!/^https?:\\/\\//i.test(raw)) {
          raw = 'https://' + raw;
        }
        var parsed;
        try {
          parsed = new URL(raw);
        } catch (e) {
          err.textContent = 'Please enter a valid URL (e.g. https://dityagroup.vercel.app).';
          err.style.display = 'block';
          return;
        }
        var host = parsed.hostname.toLowerCase();
        if (host === 'dityagroup.com' || host === 'www.dityagroup.com') {
          err.textContent = 'dityagroup.com is the static Hostinger frontend. Enter your Vercel URL (e.g. *.vercel.app or admin.dityagroup.com).';
          err.style.display = 'block';
          return;
        }
        err.style.display = 'none';
        var origin = parsed.origin;
        try { localStorage.setItem(STORAGE_KEY, origin); } catch (e) {}
        window.location.href = origin + '/admin/login';
      });
    })();
  </script>
</body>
</html>`;
    fs.writeFileSync(path.join(adminOutDir, 'index.html'), adminBridgeHtml, 'utf8');
    console.log('    - Added out/admin/index.html');
  }

  const phpApiSrcDir = path.join(ROOT, 'hostinger', 'api');
  if (fs.existsSync(phpApiSrcDir)) {
    const phpApiOutDir = path.join(OUT_DIR, 'api');
    fs.mkdirSync(phpApiOutDir, { recursive: true });
    const phpSafeUrl = adminBackendUrl.replace(/'/g, '');
    for (const file of fs.readdirSync(phpApiSrcDir)) {
      if (file.endsWith('.php')) {
        let phpContent = fs.readFileSync(path.join(phpApiSrcDir, file), 'utf8');
        phpContent = phpContent.replaceAll('__ADMIN_BACKEND_URL__', phpSafeUrl);
        fs.writeFileSync(path.join(phpApiOutDir, file), phpContent, 'utf8');
        console.log(`    - Added out/api/${file}`);
      }
    }
  }

  // Verify critical output files
  console.log('==> [5/5] Verifying exported static bundle...');
  const requiredOutputs = [
    'index.html',
    '404.html',
    'about-us/index.html',
    'blog/index.html',
    'contact-us/index.html',
    'services/index.html',
    'sitemap.xml',
    'robots.txt',
    '.htaccess',
    'api/inquiries.php',
    'api/newsletter.php',
  ];

  const missing = requiredOutputs.filter((rel) => !fs.existsSync(path.join(OUT_DIR, rel)));
  if (missing.length > 0) {
    throw new Error(`Missing expected static export artifacts: ${missing.join(', ')}`);
  }

  const stats = countFilesAndSize(OUT_DIR);
  const sizeMB = (stats.bytes / (1024 * 1024)).toFixed(2);
  console.log(
    `\n✅ Hostinger static export ready in ./out (${stats.files} files, ${sizeMB} MB)!`
  );
} finally {
  restoreAll();
  console.log('==> Workspace restored cleanly.');
}
