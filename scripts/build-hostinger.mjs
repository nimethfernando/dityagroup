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
  const htaccessSrc = path.join(ROOT, 'hostinger', '.htaccess');
  if (fs.existsSync(htaccessSrc)) {
    fs.copyFileSync(htaccessSrc, path.join(OUT_DIR, '.htaccess'));
    console.log('    - Added out/.htaccess');
  }

  const phpApiSrcDir = path.join(ROOT, 'hostinger', 'api');
  if (fs.existsSync(phpApiSrcDir)) {
    const phpApiOutDir = path.join(OUT_DIR, 'api');
    fs.mkdirSync(phpApiOutDir, { recursive: true });
    for (const file of fs.readdirSync(phpApiSrcDir)) {
      if (file.endsWith('.php')) {
        fs.copyFileSync(path.join(phpApiSrcDir, file), path.join(phpApiOutDir, file));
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
