#!/usr/bin/env node
/**
 * Build static export (`out/`) + native Hostinger PHP 8 / MariaDB backend (`out/api/`).
 *
 * Keeps all `/admin/*` pages inside the static export, temporarily excludes server-only
 * Next.js App Router API / catch-all SSR handlers (`proxy.ts`, `/api`, `/[slug]`, `/services/[slug]`),
 * compiles `_defaults.json` & `_config.php` for Hostinger PHP, then restores the workspace cleanly.
 */

import fs from 'fs';
import path from 'path';
import vm from 'vm';
import { createRequire } from 'module';
import { execSync } from 'child_process';
import dotenv from 'dotenv';
import ts from 'typescript';

const ROOT = process.cwd();
const BACKUP_DIR = path.join(ROOT, '.hostinger-build-backup');
const OUT_DIR = path.join(ROOT, 'out');
const NEXT_DIR = path.join(ROOT, '.next');
const EXPORTED_BLOGS_PUBLIC_DIR = path.join(ROOT, 'public', 'images', 'exported-blogs');

// Load local .env if present (without overriding CI/environment secrets)
const localEnvPath = path.join(ROOT, '.env');
if (fs.existsSync(localEnvPath)) {
  dotenv.config({ path: localEnvPath });
}

// Paths relative to repo root that require a Node.js server runtime and must be excluded from `output: 'export'`
const SERVER_ONLY_PATHS = [
  'src/proxy.ts',
  'src/app/api',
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
  } catch {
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

function loadTsExports(relFilePath) {
  const absPath = path.join(ROOT, relFilePath);
  const tsSource = fs.readFileSync(absPath, 'utf8');
  const transpiled = ts.transpileModule(tsSource, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      esModuleInterop: true,
    },
  });
  const moduleObj = { exports: {} };
  const req = createRequire(absPath);
  const wrapped = `(function (exports, require, module, __filename, __dirname) {\n${transpiled.outputText}\n})`;
  const compiledFn = vm.runInThisContext(wrapped, { filename: absPath });
  compiledFn(moduleObj.exports, req, moduleObj, absPath, path.dirname(absPath));
  return moduleObj.exports;
}

function toPhpSingleQuoted(value) {
  const str = String(value ?? '').trim();
  return `'${str.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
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
  console.log('==> [1/5] Preparing workspace for Hostinger static + PHP build...');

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

  // Temporarily move server-only Next.js paths out of src/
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
  console.log('==> [2/5] Switching routes to static prerendering...');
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
  const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL || 'https://www.dityagroup.com').trim();
  const buildEnv = {
    ...process.env,
    STATIC_EXPORT: 'true',
    NEXT_PUBLIC_STATIC_EXPORT: 'true',
    NEXT_PUBLIC_SITE_URL: siteUrl,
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

  // Inject Hostinger Apache/LiteSpeed .htaccess & Native PHP 8 / MariaDB API bundle into out/
  console.log('==> [4/5] Building Hostinger .htaccess & native PHP 8 API bundle in out/api/...');
  const htaccessSrc = path.join(ROOT, 'hostinger', '.htaccess');
  if (fs.existsSync(htaccessSrc)) {
    fs.copyFileSync(htaccessSrc, path.join(OUT_DIR, '.htaccess'));
    console.log('    - Added out/.htaccess');
  }

  const phpApiSrcDir = path.join(ROOT, 'hostinger', 'api');
  const phpApiOutDir = path.join(OUT_DIR, 'api');
  fs.mkdirSync(phpApiOutDir, { recursive: true });

  if (fs.existsSync(phpApiSrcDir)) {
    for (const entry of fs.readdirSync(phpApiSrcDir, { withFileTypes: true })) {
      if (!entry.isFile()) continue;
      if (entry.name === '_config.php' || entry.name === '_defaults.json') continue;
      fs.copyFileSync(path.join(phpApiSrcDir, entry.name), path.join(phpApiOutDir, entry.name));
      console.log(`    - Added out/api/${entry.name}`);
    }
  }

  // Compile PAGE_DEFINITIONS, DEFAULT_PAGE_CONTENTS, and BLOG_POSTS into out/api/_defaults.json
  const pageContentExports = loadTsExports('src/lib/defaultPageContent.ts');
  const blogDataExports = loadTsExports('src/lib/blogData.ts');
  const defaultsBundle = {
    PAGE_DEFINITIONS: pageContentExports.PAGE_DEFINITIONS || [],
    DEFAULT_PAGE_CONTENTS: pageContentExports.DEFAULT_PAGE_CONTENTS || {},
    BLOG_POSTS: blogDataExports.BLOG_POSTS || [],
  };
  fs.writeFileSync(
    path.join(phpApiOutDir, '_defaults.json'),
    JSON.stringify(defaultsBundle),
    'utf8'
  );
  console.log(
    `    - Compiled out/api/_defaults.json (${defaultsBundle.PAGE_DEFINITIONS.length} page defs, ${defaultsBundle.BLOG_POSTS.length} default blogs)`
  );

  // Generate protected out/api/_config.php from CI / build environment secrets
  const jwtSecret =
    (process.env.ADMIN_JWT_SECRET || '').trim() || 'fallback-secret-key-min-32-characters-long';
  const dbUrl = (process.env.DATABASE_URL || '').trim();
  const emailUser = (process.env.EMAIL_USER || '').trim() || 'gnbmailsender@gmail.com';
  const emailPass = (process.env.EMAIL_PASS || '').trim();
  const githubDeployToken = (process.env.GITHUB_DEPLOY_TOKEN || '').trim();

  if (!dbUrl) {
    console.warn('    ! WARNING: DATABASE_URL is empty; Hostinger PHP API DB routes require DATABASE_URL in GitHub Secrets.');
  }
  if (!emailPass) {
    console.warn('    ! WARNING: EMAIL_PASS is empty; Gmail SMTP will fall back to Hostinger PHP mail().');
  }

  const configPhpContent = `<?php
/**
 * Generated at build time by scripts/build-hostinger.mjs — never commit to Git.
 */
if (basename($_SERVER['SCRIPT_FILENAME'] ?? '') === '_config.php') {
    http_response_code(403);
    exit;
}

return [
    'DATABASE_URL' => ${toPhpSingleQuoted(dbUrl)},
    'ADMIN_JWT_SECRET' => ${toPhpSingleQuoted(jwtSecret)},
    'EMAIL_USER' => ${toPhpSingleQuoted(emailUser)},
    'EMAIL_PASS' => ${toPhpSingleQuoted(emailPass)},
    'GITHUB_DEPLOY_TOKEN' => ${toPhpSingleQuoted(githubDeployToken)},
    'SITE_URL' => ${toPhpSingleQuoted(siteUrl)},
];
`;
  fs.writeFileSync(path.join(phpApiOutDir, '_config.php'), configPhpContent, 'utf8');
  console.log('    - Generated out/api/_config.php');

  // Verify critical output files
  console.log('==> [5/5] Verifying exported static & PHP bundle...');
  const requiredOutputs = [
    'index.html',
    '404.html',
    'about-us/index.html',
    'blog/index.html',
    'blog/powerful-remedy-to-remove-negative-energy-and-attract-success-in-life/index.html',
    'contact-us/index.html',
    'services/index.html',
    'admin/index.html',
    'admin/login/index.html',
    'admin/inquiries/index.html',
    'admin/blogs/index.html',
    'admin/pages/index.html',
    'admin/pages/home/index.html',
    'admin/ai/index.html',
    'admin/ai/setup/index.html',
    'sitemap.xml',
    'robots.txt',
    '.htaccess',
    'api/.htaccess',
    'api/router.php',
    'api/_lib.php',
    'api/_smtp.php',
    'api/_sync.php',
    'api/_ai.php',
    'api/_config.php',
    'api/_defaults.json',
  ];

  const missing = requiredOutputs.filter((rel) => !fs.existsSync(path.join(OUT_DIR, rel)));
  if (missing.length > 0) {
    throw new Error(`Missing expected static export artifacts: ${missing.join(', ')}`);
  }

  const stats = countFilesAndSize(OUT_DIR);
  const sizeMB = (stats.bytes / (1024 * 1024)).toFixed(2);
  console.log(
    `\n✅ Hostinger static + PHP export ready in ./out (${stats.files} files, ${sizeMB} MB)!`
  );
} finally {
  restoreAll();
  console.log('==> Workspace restored cleanly.');
}
