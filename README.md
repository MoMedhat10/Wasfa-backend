# 🍳 Wasfa Backend

Wasfa (وصفة) is a robust, feature-rich backend API for a modern recipe management platform. Built with **TypeScript**, **Node.js**, and **Express**, it provides a scalable and secure foundation for users to discover, share, and manage recipes.

[![Node.js Version](https://img.shields.io/badge/node-%3E%3D20.x-green.svg)](https://nodejs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.x-blue.svg)](https://www.typescriptlang.org/)
[![License: ISC](https://img.shields.io/badge/License-ISC-yellow.svg)](https://opensource.org/licenses/ISC)

---

## ✨ Key Features

-   **🔐 Secure Authentication**: 
    -   JWT-based authentication with cookie support.
    -   Password hashing using `bcryptjs`.
    -   Secure password reset flow via email (Brevo integration).
-   **📖 Recipe Management**:
    -   Full CRUD operations for recipes.
    -   Image uploads integrated with **Cloudinary**.
    -   Advanced filtering and search capabilities.
    -   **Daily ingredient-search limits**: guests 3, Free 10, Basic 30, Pro 60, admins unlimited. Each distinct ingredient set counts once per day; the count resets at midnight Cairo time. Guests are counted by a `wasfa_gid` cookie **and** by IP.
-   **💬 Social Interactions**:
    -   Commenting system for recipes.
    -   User activity tracking (likes, saves, etc.).
-   **👤 Profile Management**:
    -   Detailed user profiles with avatar management.
    -   Subscription state tracking.
-   **💳 Payments & Subscriptions**:
    -   Fully integrated with **Stripe**.
    -   Support for multiple pricing tiers (Basic, Pro).
    -   Webhook handling for asynchronous payment status updates.
-   **🛡️ Enterprise-Grade Security**:
    -   **Helmet**: Security headers.
    -   **XSS Sanitization**: Prevention of cross-site scripting.
    -   **Rate Limiting**: Protect against brute-force and DoS attacks.
    -   **HPP**: Protection against HTTP Parameter Pollution.
-   **📊 Analytics**:
    -   Basic statistics and activity tracking.

---

## 🚀 Tech Stack

-   **Language**: [TypeScript](https://www.typescriptlang.org/)
-   **Framework**: [Express.js (v5)](https://expressjs.com/)
-   **Database**: [MongoDB](https://www.mongodb.com/) with [Mongoose](https://mongoosejs.com/)
-   **Validation**: [Zod](https://zod.dev/)
-   **File Handling**: [Multer](https://github.com/expressjs/multer) & [Cloudinary](https://cloudinary.com/)
-   **Email**: [Brevo](https://www.brevo.com/) (formerly Sendinblue)
-   **Payments**: [Stripe](https://stripe.com/)
-   **Security**: Helmet, Express-rate-limit, HPP, XSS-sanitizer

---

## 🛠️ Installation & Setup

### 1. Prerequisite
-   Make sure you have [Node.js](https://nodejs.org/) installed (v20+ recommended).
-   A running [MongoDB](https://www.mongodb.com/) instance.

### 2. Clone the Repository
```bash
git clone https://github.com/Mohamedbeko443/Wasfa-backend.git
cd Wasfa-backend
```

### 3. Install Dependencies
```bash
npm install
```

### 4. Environment Variables
Create a `.env` file in the root directory and fill in the required values based on `.env.example`:
```bash
cp .env.example .env
```

### 5. Running the Application

**Development Mode (with auto-reload):**
```bash
npm run dev
```

**Production Build:**
```bash
npm run build
npm start
```

**Local Webhook Testing (Stripe):**
To test payments locally, use the Stripe CLI:
```bash
stripe listen --forward-to localhost:3000/api/webhooks/stripe
```
Then update `STRIPE_WEBHOOK_SECRET` in your `.env` with the key provided by the CLI.

---

## 📂 Project Structure

The code is organised by feature: each module under `src/modules` owns its routes, controllers, services, validation and models.

```text
src/
├── index.ts          # Entry point: loads env, connects to MongoDB, starts the server
├── app.ts            # Express app: global middleware, Stripe webhook, module routers
├── config/           # Environment validation and database connection
├── shared/
│   ├── middlewares/  # Auth guards, validateBody, error handler, logger, ObjectId check, image upload
│   ├── integrations/ # Cloudinary client
│   ├── errors/       # HttpError, thrown by services for 4xx responses
│   ├── utils/        # validationError(), objectId schema
│   └── types/        # AuthUser, query types, Express Request augmentation
├── modules/
│   ├── auth/         # /api/auth: register, login, refresh/logout, email verification
│   ├── password/     # /api/password: reset link, reset
│   ├── verification/ # One-time email-link tokens (purpose + 24h expiry), no routes
│   ├── email/        # Brevo client, email templates, account emails, no routes
│   ├── users/        # /api/profile, /api/users: profiles and admin user management
│   ├── recipes/      # /api/recipes: CRUD, favourites, ingredient matching
│   ├── comments/     # /api/comments
│   ├── billing/      # /api/payments, /api/webhooks/stripe: Stripe checkout, portal, plan rules
│   ├── usage/        # Daily search limits (per-day usage documents, guest cookie), no routes
│   ├── shopping/     # /api/shopping-list: each user's shopping list (merged by name, 150 items max)
│   ├── seo/          # /api/share/recipe/:id, /api/sitemap.xml, /api/robots.txt: link previews and crawl files
│   ├── activity/     # /api/activities: activity log (logActivity)
│   └── stats/        # /api/stats: admin dashboard counts
└── scripts/          # Seed script
```

Inside a module:

| File | Role |
| :--- | :--- |
| `*.routes.ts` | URL → middleware → controller |
| `*.controller.ts` | Reads the request, calls the service, sends the response. Plain `async` functions: Express 5 passes a rejected promise to `errorHandler` itself, so no wrapper is needed |
| `*.service.ts` | Business logic and database queries (existence, ownership, plan limits); throws `HttpError` |
| `*.validation.ts` | Zod schemas for request bodies, applied on the route with `validateBody(schema)`; the service receives the parsed input |
| `*.model.ts` | Mongoose schema and model |

Modules may import another module's model or service file, never its controllers or routes. `shared/` never imports from `modules/`.

---

## 📜 API Endpoints (Brief)

| Route | Description |
| :--- | :--- |
| `/api/auth` | Login, Register, Logout |
| `/api/password` | Reset & Forgot Password |
| `/api/recipes` | Recipe CRUD & Interactions |
| `/api/recipes/match?have=a,b` | Ingredient search; counts against the daily limit, returns `{ recipes, quota }`, 429 `{ code: "SEARCH_LIMIT", quota }` once used up |
| `/api/shopping-list` | The caller's shopping list: `GET /`, `POST /items`, `PATCH`/`DELETE /items/:itemId`, `DELETE /` (`?checked=true` clears ticked items only) |
| `/api/share/recipe/:id` | Link-preview HTML (Open Graph / Twitter tags) for bots that don't run JavaScript; Vercel sends only those bots here |
| `/api/sitemap.xml`, `/api/robots.txt` | Served at the site root through Vercel rewrites; URLs are built from the first `CLIENT_DOMAIN` origin |
| `/api/recipes/match/quota` | Today's search usage `{ quota: { plan, limit, used, remaining, resetAt } }`; counts nothing |
| `/api/profile` | User Profile Management |
| `/api/comments` | Recipe Comments |
| `/api/payments` | Stripe Subscriptions |
| `/api/users` | User Management (Admin) |

---

## ⚖️ License

Distributed under the ISC License. See `LICENSE` for more information.

---

Created with ❤️ by [MoMedhat10](https://github.com/MoMedhat10)
