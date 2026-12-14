# Technical Specifications — Ditya Group (`dityagroup`)

**Live Website:** `https://www.dityagroup.com`  
**Copyright:** `© 2027 Ditya Group. All rights reserved.`

---

## 1. Project Overview
Ditya Group is a corporate advisory, six-house ecosystem, and executive networking web platform comprising a high-speed public marketing website, a full dynamic CMS (Headless Page & Navigation Editor, Blog Manager, Lead/Inquiry Manager), and an integrated AI Studio (blog writer, AI cover generator, custom image uploader, and persistent chat history).

---

## 2. Core Languages, Frameworks & UI Stack
| Layer | Technology / Library | Version / Notes |
|---|---|---|
| **Primary Languages** | **TypeScript**, **React (TSX)**, **PHP**, **SQL**, **HTML5**, **CSS3**, **JavaScript (ESM)** | TypeScript `^5`; PHP `8.3` (`PHP/8.3.37` on Hostinger) |
| **Frontend Framework** | **Next.js** (App Router, Turbopack) + **React** | `next` `16.3.4`, `react` `19.2.8`, `react-dom` `19.2.8` |
| **Styling & Design System** | **Tailwind CSS** (`@tailwindcss/postcss`) | Tailwind CSS `^4`, Google Fonts (`Inter`, `Heebo`) |
| **Animations & Icons** | **Framer Motion**, **Lucide React**, **React Icons** | `framer-motion` `^13.2.0`, `lucide-react` `^1.42.0`, `react-icons` `^5.7.0` |
| **UI State & Internationalization** | **React Context API** | `ThemeContext` (Dark/Light mode), `LanguageContext` (`en` English & `ka` Georgian via `localStorage`), `ConsultationContext` |
| **Utility Libraries** | `clsx`, `tailwind-merge`, HTML5 `<canvas>` | Conditional class composition & client-side image compression (`1280px` JPEG upload pipeline) |

---

## 3. Architecture & Runtime Methods
| Component | Method / Implementation | Source Files |
|---|---|---|
| **Production Web Hosting** | **Hostinger Shared Hosting** (Apache / LiteSpeed) serving Next.js Static Export (`output: 'export'`, `trailingSlash: true`) | `next.config.mjs`, `hostinger/.htaccess` |
| **Production API Backend** | **Unified Native PHP 8 Front-Controller** behind `.htaccess` rewrite (`/api/*` → `/api/router.php?__route=$1`) | `hostinger/api/router.php`, `hostinger/api/_lib.php` |
| **Node.js SSR / Dev Mode** | Next.js App Router Route Handlers (`src/app/api/**`) + `src/proxy.ts` edge/middleware guard | `src/app/api/**`, `src/proxy.ts` |
| **Live Client Hydration** | Static pages fetch `/api/header`, `/api/footer`, and `/api/blogs` dynamically on mount so live CMS edits and newly published AI blogs appear immediately before rebuilds finish | `Navbar.tsx`, `Footer.tsx`, `HomeClient.tsx`, `BlogListingClient.tsx`, `BlogPostClient.tsx` |
| **Dynamic URL Fallbacks** | `.htaccess` rewrites non-prerendered `/blog/*` and `/admin/pages/*` routes to shell HTML pages that hydrate live via `/api/*` | `hostinger/.htaccess` |

---

## 4. Database Architecture & Access Methods
| Item | Specification |
|---|---|
| **Database Engine** | **MySQL / MariaDB** (configured via `DATABASE_URL`) |
| **Node.js ORM & Driver** | **Prisma ORM `^7.10.0`** (`@prisma/client`, `@prisma/adapter-mariadb`, `mariadb` `^3.5.4`) |
| **PHP Database Driver** | **PHP PDO (`pdo_mysql`)** with prepared parameterized queries & UTF-8 (`utf8mb4`) |

### Database Tables (`prisma/schema.prisma`)
1. **`PageContent`** (`id`, `slug` [unique], `title`, `data` [`LongText` JSON], `updatedAt`)
   - Stores all editable CMS pages (`home`, `about`, `services`, `contact`, `global-business-network`, `privacy-policy`, `terms-and-conditions`, 6 Houses, `header`, `footer`, custom pages `custom_*`), plus `admin_security`, `admin_ai_config`, `admin_ai_chat_index`, `admin_ai_chat_*`, `admin_ai_img_*`, and `admin_deploy_config`.
2. **`Blog`** (`id`, `title`, `slug` [unique], `excerpt`, `content` [`LongText`], `takeaways`, `image` [`LongText`], `category`, `readTime`, `authorName`, `authorRole`, `published`, `featured`, `createdAt`, `updatedAt`)
   - Stores editorial articles, SEO slugs, and cover media.
3. **`Inquiry`** (`id`, `name`, `phone`, `email`, `service`, `message`, `source`, `status`, `createdAt`, `updatedAt`)
   - Captures consultation modal & website lead submissions.
4. **`Subscriber`** (`id`, `email` [unique], `createdAt`)
   - Stores newsletter email subscribers.
5. **`ContactSubmission`** (`id`, `fullName`, `email`, `phone`, `service`, `subject`, `message`, `status`, `createdAt`, `updatedAt`)
   - Stores structured contact form entries.

---

## 5. Authentication, Security & Encryption Methods
| Feature | Technology / Protocol |
|---|---|
| **Session Auth** | Stateless **HS256 JWT** (`jose` `^6.2.12` in Node; `hash_hmac('sha256')` JWT in PHP) in `HttpOnly`, `SameSite=Lax`, `Secure` cookie (`ditya_admin_session`, 24-hour TTL) |
| **Password Security** | `PASSWORD_BCRYPT` (`cost: 11`) hashed credentials in MariaDB + email-verified **6-digit OTP** reset flow + IP login brute-force rate limiting |
| **At-Rest Secret Encryption** | Cross-compatible **AES-256-GCM** (`phpgcm:<iv>:<tag>:<cipher>`) using **PBKDF2-SHA256** (`10,000` iterations, 32-byte key derived from `ADMIN_JWT_SECRET`) across `src/lib/aiStorage.ts` and `hostinger/api/_lib.php` |
| **File & Config Protection** | Build-generated `api/_config.php` & `api/_defaults.json` excluded from Git (`.gitignore`), blocked from direct HTTP access (`403 Forbidden`) via root & `api/.htaccess`, plus PHP `SCRIPT_FILENAME` self-guard |
| **Security Headers** | `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, Gzip/Deflate compression |

---

## 6. External Services, Email & AI Integrations
| Integration | Protocol / Method | Details |
|---|---|---|
| **Email Notifications & OTP** | **Gmail SMTP over SSL (`smtp.gmail.com:465`, `AUTH LOGIN`)** | Zero-dependency socket client in `hostinger/api/_smtp.php` (with PHP `mail()` fallback) and **Nodemailer `^10.0.1`** in `src/lib/email.ts` |
| **AI Content & Image Studio** | **REST HTTPS APIs (PHP cURL / Node `fetch`)** | Supports **Google Gemini** (live `/v1beta/models` discovery, `:generateContent`, Imagen `:predict`, `503`/`429` auto-failover & DB model self-healing), **OpenAI**, **OpenRouter**, and **Custom OpenAI-Compatible** endpoints, plus custom image uploads |

---

## 7. Build System & CI/CD Deployment Pipeline
- **Static + PHP Build Script (`scripts/build-hostinger.mjs`):** Runs `npx prisma generate` and `npx next build` (`STATIC_EXPORT=true`), compiles TypeScript defaults (`PAGE_DEFINITIONS`, `DEFAULT_PAGE_CONTENTS`, `BLOG_POSTS`) into `api/_defaults.json` using the TypeScript compiler API + Node `vm`, and injects CI secrets into `out/api/_config.php`.
- **GitHub Actions CI/CD (`.github/workflows/deploy-hostinger.yml`):** Automatically builds and deploys `./out/` on push to `main`, manual dispatch, or Admin UI `Sync Hostinger` webhook (`hostinger/api/_sync.php` → GitHub Actions `workflow_dispatch` API).
- **Transfer Protocols:** **FTPS / FTP** via `SamKirkland/FTP-Deploy-Action@v4.3.5` with automatic retry + **`lftp` mirror** fallback (and optional **SFTP** on port `65002`).
