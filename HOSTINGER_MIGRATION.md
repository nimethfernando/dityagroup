# Ditya Group — Hybrid Hostinger Frontend + Vercel Admin & AI Studio Architecture

This repository runs a **Hybrid Architecture**:
- **Public Frontend (`https://dityagroup.com`)**: Fast static Next.js export (`out/`) deployed via **GitHub Actions CI/CD** to **Hostinger Shared Hosting** (`public_html/`).
- **Admin Portal, AI Studio & Backend (`ADMIN_BACKEND_URL`, e.g. `https://admin.dityagroup.com` or `https://*.vercel.app`)**: Full Next.js App Router server running on **Vercel** connected to **MariaDB**.
- **Automatic Sync**: Publishing a blog, generating a post in AI Studio, or updating any page in Vercel Admin automatically triggers GitHub Actions (`deploy-hostinger.yml`) so `dityagroup.com` updates live within ~45 seconds.
- **Seamless Form Persistence**: Consultation, Contact, and Newsletter forms on Hostinger (`api/inquiries.php` & `api/newsletter.php`) forward submissions directly to Vercel's MariaDB API + Nodemailer Gmail SMTP (with automatic PHP `mail()` fallback).

---

## Step 1: Configure GitHub Repository Secrets & Variables
Go to **GitHub Repository → Settings → Secrets and variables → Actions**:

### Repository Secrets
| Secret Name | Required | Description |
|---|---|---|
| `FTP_SERVER` | **Yes** | Hostinger FTP IP or hostname |
| `FTP_USERNAME` | **Yes** | Hostinger FTP username |
| `FTP_PASSWORD` | **Yes** | Hostinger FTP password |
| `DATABASE_URL` | Recommended | Same MariaDB connection string as Vercel `.env` (bakes live DB blogs & CMS pages into Hostinger HTML) |
| `FTP_SERVER_DIR` | Optional | Default `/public_html/` (set to `/` only if sub-FTP account is already scoped inside `public_html`) |
| `FTP_PROTOCOL` | Optional | `ftps` (default, port `21`), `ftp` (port `21`), or `sftp` (port `65002`) |
| `FTP_PORT` | Optional | Default `21` (FTPS/FTP) or `65002` (SFTP) |

### Repository Variables *(Variables tab)*
| Variable Name | Recommended Value | Purpose |
|---|---|---|
| `ADMIN_BACKEND_URL` | `https://admin.dityagroup.com` or `https://your-project.vercel.app` | Enables automatic 302 redirect from `dityagroup.com/admin` to Vercel Admin + routes Hostinger PHP form submissions into MariaDB |
| `NEXT_PUBLIC_SITE_URL` | `https://www.dityagroup.com` | Canonical & SEO metadata URL |

> Note: Until `ADMIN_BACKEND_URL` is added, `dityagroup.com/admin` serves a branded Executive Portal bridge page (`/admin/index.html`) instead of a 404.

---

## Step 2: Connect Your Vercel Admin URL (Two Ways)
You can keep your existing `https://<project>.vercel.app` domain **or** set up `https://admin.dityagroup.com`:
1. *(Optional, cleanest URL)* In Vercel Project → **Settings → Domains**, add `admin.dityagroup.com`.
2. In your DNS manager (Hostinger / Registrar), add a **`CNAME` record**:
   - **Type:** `CNAME`
   - **Name / Host:** `admin`
   - **Target:** `cname.vercel-dns.com`
3. Set `ADMIN_BACKEND_URL` in GitHub Variables to `https://admin.dityagroup.com` (or your `.vercel.app` URL) and re-run **Deploy Static Frontend to Hostinger**.

---

## Step 3: Enable Auto-Redeploy to Hostinger on Admin Saves
1. Create a **GitHub Fine-grained Personal Access Token** (`github.com → Settings → Developer settings → Fine-grained tokens`):
   - Repository access: `Only select repositories` → `nimethfernando/dityagroup`
   - Repository permissions: **Actions → Read and write**
2. Activate it using **either** method:
   - **In Vercel Dashboard**: Add `GITHUB_DEPLOY_TOKEN` under **Project → Settings → Environment Variables** and redeploy Vercel, **OR**
   - **In Admin Portal UI**: Sign in to Admin and click **`Sync Hostinger`** in the top header bar → paste your token once under **Auto-Sync Configuration** (stored encrypted with AES-256-GCM).

From then on, every blog published (manual or AI Studio) and every CMS page edit automatically rebuilds and pushes fresh HTML to Hostinger `public_html/`.
