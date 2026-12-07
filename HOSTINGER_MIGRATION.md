# Migrating Ditya Group Frontend from Vercel to Hostinger (GitHub Actions CI/CD)

This repository is configured to automatically build a static Next.js export (`out/`) and deploy it to **Hostinger Shared Hosting** via **GitHub Actions** using non-admin **FTP / FTPS / SFTP** credentials.

---

## What Runs on Hostinger Shared Hosting
- **All public website pages**: Home, About Us, Services, all 7 Ditya Houses (Global Business Network, Wealth, Astroverse, Math, Business, Trading, Tech), Blog & all Blog Posts, Contact Us, Privacy Policy, Terms & Conditions, `sitemap.xml`, `robots.txt`, and `404.html`.
- **Clean URLs & HTTPS**: Automatically configured via `out/.htaccess`.
- **Working Contact, Consultation & Newsletter Forms**: Powered by Hostinger's built-in PHP runtime (`out/api/inquiries.php` and `out/api/newsletter.php`), emailing submissions to `groupditya@gmail.com`.
- **Disabled on FTP-only static hosting**: `/admin/*`, AI Studio, and Next.js Node.js API routes require a Node.js runtime and are automatically excluded from `out/` (while remaining preserved in Git if you later upgrade to Hostinger Node.js Web Hosting or VPS).

---

## Step 1: Request Non-Admin FTP Credentials from the Hostinger Account Owner
Since you are not the Hostinger account admin, ask the account owner to create a scoped FTP account in **Hostinger hPanel**:
1. Open **hPanel → Websites → Manage (`dityagroup.com`) → Files → FTP Accounts**.
2. Create a **New FTP Account** (e.g., `deploy`) with Directory set directly to **`public_html`** (or share the existing FTP IP, username, and password).
3. Ask them for:
   - **FTP Hostname / IP** (e.g., `ftp.dityagroup.com` or `147.93.x.x`)
   - **FTP Username** (e.g., `u123456789.deploy`)
   - **FTP Password**
   - **Port** (`21` for FTP/FTPS, or `65002` for SFTP)
   - **Whether the FTP account starts inside `public_html` (`/`), or above it (`/public_html/`)**

---

## Step 2: Add GitHub Repository Secrets
Go to your GitHub Repository → **Settings → Secrets and variables → Actions → New repository secret** and add:

| Secret Name | Required | Example / Notes |
|---|---|---|
| `FTP_SERVER` | **Yes** | Hostinger FTP IP or hostname (e.g., `147.93.xxx.xxx` or `ftp.dityagroup.com`) |
| `FTP_USERNAME` | **Yes** | Hostinger FTP username (e.g., `u123456789.deploy`) |
| `FTP_PASSWORD` | **Yes** | Password for the FTP account |
| `FTP_SERVER_DIR` | Optional | Default `/` (use `/` if the sub-FTP account is already scoped to `public_html`; use `/public_html/` if using the main account) |
| `FTP_PROTOCOL` | Optional | `ftps` (default, port `21`), `ftp` (port `21`), or `sftp` (port `65002`) |
| `FTP_PORT` | Optional | Default `21` for `ftps`/`ftp`, or `65002` for `sftp` |
| `DATABASE_URL` | Optional | If added, GitHub Actions will pull your latest published database blogs & CMS page edits at build time and bake them into the static HTML |

*(Optional)* Under **Settings → Secrets and variables → Actions → Variables**, you can also set:
- `NEXT_PUBLIC_SITE_URL` = `https://www.dityagroup.com`

---

## Step 3: Trigger Your First Deployment
- Push any commit to `main`, **or**
- Go to **GitHub → Actions → Deploy Static Frontend to Hostinger → Run workflow**.

The workflow automatically:
1. Installs dependencies (`npm ci`).
2. Builds the static export (`npm run build:hostinger` -> `./out/`).
3. Bundles `.htaccess` and PHP form handlers (`api/inquiries.php`, `api/newsletter.php`).
4. Syncs `./out/` to Hostinger while preserving `.well-known/` (SSL certificates) and `cgi-bin/`.

---

## Step 4: Switch Domain DNS from Vercel to Hostinger (Zero Downtime)
Once the first GitHub Actions deploy succeeds:
1. Verify the files are present in Hostinger's `public_html/`.
2. Have the Hostinger / domain admin update DNS records for `dityagroup.com`:
   - Change the root **`A` record (`@`)** from Vercel (`76.76.21.21`) to your **Hostinger server IP**.
   - Change **`www` `CNAME`** from `cname.vercel-dns.com` to `dityagroup.com` (or an `A` record to the Hostinger IP).
3. Ensure Hostinger's free **SSL Certificate** is active in **hPanel → Security → SSL**.
4. Once `https://www.dityagroup.com` loads cleanly from Hostinger, you can disconnect/pause the project in Vercel.

---

## Local Verification
To test the exact Hostinger static build locally on your machine:
```bash
npm run build:hostinger
```
This builds `./out/` cleanly and automatically restores your working tree when done.
