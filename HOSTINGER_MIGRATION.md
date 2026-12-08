# Ditya Group — 100% Native Hostinger Shared Hosting Architecture (Zero Vercel)

Everything for **Ditya Group** runs directly inside your **Hostinger Shared Hosting** account (`public_html/`) via GitHub Actions CI/CD — **zero Vercel account required**:

- **Public Frontend (`https://dityagroup.com/`)**: Fast static Next.js export (`out/`) deployed to Hostinger `public_html/`, with automatic client hydration for live CMS pages, Header/Footer settings, and newly published blogs.
- **Executive Admin Portal & AI Studio (`https://dityagroup.com/admin`)**: Full Next.js Admin UI bundled directly into `out/admin/` (`/admin/login`, `/admin/inquiries`, `/admin/blogs`, `/admin/pages`, `/admin/ai`, `/admin/ai/setup`).
- **Native PHP 8 + MariaDB API (`https://dityagroup.com/api/*`)**: Apache/LiteSpeed `.htaccess` routes all `/api/*` and `/api/admin/*` endpoints to `api/router.php`, backed by:
  - **MariaDB (`PDO mysql`)** via `DATABASE_URL`
  - **Authenticated Gmail SMTP (`ssl://smtp.gmail.com:465`)** via `EMAIL_USER` & `EMAIL_PASS` (for inquiry lead alerts and Admin OTP password resets)
  - **Native PHP AI Studio (`_ai.php`)**: Supports Gemini, OpenAI, OpenRouter, and OpenAI-compatible custom providers, auto-discovers models, generates structured SEO blogs & cover images, and stores persistent chat history in MariaDB with portable AES-256-GCM encrypted API keys.
- **Automatic Static Rebuild Sync**: Saving a blog or CMS page inside `/admin` automatically triggers `.github/workflows/deploy-hostinger.yml` (via `GITHUB_DEPLOY_TOKEN`) so Hostinger static SEO HTML updates within ~45 seconds — while live PHP API hydration shows changes immediately in the meantime.

---

## Step 1: Configure GitHub Repository Secrets & Variables
Go to **GitHub Repository → Settings → Secrets and variables → Actions**:

### Repository Secrets *(Secrets tab)*
| Secret Name | Required | Description |
|---|---|---|
| `FTP_SERVER` | **Yes** | Hostinger FTP IP or hostname (from hPanel → Files → FTP Accounts) |
| `FTP_USERNAME` | **Yes** | Hostinger FTP username |
| `FTP_PASSWORD` | **Yes** | Hostinger FTP password |
| `DATABASE_URL` | **Yes** | MariaDB connection URL (`mysql://USER:PASS@HOST:PORT/DB_NAME`) — make sure Hostinger's server IP or `%` Remote MySQL access is enabled if using external MariaDB, or use Hostinger's local/remote DB credentials |
| `ADMIN_JWT_SECRET` | **Yes** | Secret key (32+ chars) used to sign Admin session cookies & encrypt AI/GitHub keys (`phpgcm:` AES-256-GCM) |
| `EMAIL_USER` | **Yes** | Gmail sender address for Admin OTP resets & inquiry notifications (e.g. `gnbmailsender@gmail.com`) |
| `EMAIL_PASS` | **Yes** | 16-character Gmail App Password for `EMAIL_USER` |
| `GITHUB_DEPLOY_TOKEN` | Recommended | GitHub Fine-grained PAT (`Actions: Read and write`) so `/admin` can trigger automatic static rebuilds on publish/save *(can also be entered once in Admin → Sync Hostinger)* |
| `FTP_SERVER_DIR` | Optional | Default `/public_html/` (set to `/` only if sub-FTP account is already rooted inside `public_html`) |
| `FTP_PROTOCOL` | Optional | `ftps` (default, port `21`), `ftp` (port `21`), or `sftp` (port `65002`) |
| `FTP_PORT` | Optional | Default `21` (FTPS/FTP) or `65002` (SFTP) |

### Repository Variables *(Variables tab)*
| Variable Name | Recommended Value | Purpose |
|---|---|---|
| `NEXT_PUBLIC_SITE_URL` | `https://www.dityagroup.com` | Canonical & SEO metadata URL |

> **Important Security Note:** Never commit `.env` or `hostinger/api/_config.php` to Git. GitHub Actions builds `out/api/_config.php` securely during deployment and `.htaccess` blocks direct HTTP requests (`403 Forbidden`) to all `_*.php` and `_*.json` files inside `/api/`.

---

## Step 2: Enable Auto-Rebuild on Admin Edits
1. Create a **GitHub Fine-grained Personal Access Token** (`github.com → Settings → Developer settings → Fine-grained tokens`):
   - Repository access: `Only select repositories` → `nimethfernando/dityagroup`
   - Repository permissions: **Actions → Read and write**
2. Activate it using **either** option:
   - Add **`GITHUB_DEPLOY_TOKEN`** to GitHub Repository Secrets and trigger the workflow once, **OR**
   - Sign in at **`https://dityagroup.com/admin/login`**, click **`Sync Hostinger`** in the top admin bar, and paste your token once under **Auto-Sync Configuration** (saved encrypted in MariaDB).
