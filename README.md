# Krint Tufwale Clothing

> **Designed Here. Worn Anywhere.**

**Live site:** [https://krinttufwale-001.web.app](https://krinttufwale-001.web.app)

Krint Tufwale is a contemporary African fashion brand that blends timeless design with modern simplicity. This project is the official website for the brand, built to showcase collections, tell the story behind the label, and create an editorial-inspired shopping experience.

Rather than functioning as a traditional e-commerce website, the goal is to create a digital experience that reflects the identity, craftsmanship, and confidence of the brand.

---

## Deployment

The storefront is hosted on Firebase Hosting. Accounts, the contact form, and orders are served by a Node API on Render’s free tier ([jayderb-github-io.onrender.com](https://jayderb-github-io.onrender.com)). The site used to live only on GitHub Pages (`jayderb.github.io`); the pages now ship from Firebase, and GitHub remains the source of the code.

On the free tier the API sleeps when it is quiet. The first request after that pause can be slow while the service wakes. Each page pings the API health check as it opens so sign-in and checkout are more likely to find it already up.

---

## Vision

Krint Tufwale aims to represent a new generation of African fashion—one that is modern, intentional, and globally relevant while remaining rooted in its heritage.

Every design decision throughout the website prioritizes:

- Editorial storytelling
- Minimalist design
- Premium user experience
- Contemporary African identity
- Responsive and accessible layouts

---

## Project Features

- Editorial-style landing page
- Responsive navigation
- Campaign hero section
- Featured Collections
- Brand Story section
- Latest Arrivals showcase
- Journal & Editorial section
- Newsletter subscription
- Responsive footer
- Smooth animations and transitions

---

## Technologies Used

**Storefront** — static HTML, CSS, and JavaScript, published with Firebase Hosting.

**API** (`src/`)

- Node.js 22 or 23 (`>=22 <25`)
- Express
- SQLite through `better-sqlite3`, with Node’s built-in `node:sqlite` when that native module is unavailable. On Render the same API uses Cloud Firestore instead, because the free disk is wiped on restart
- JSON Web Tokens (`jsonwebtoken`, HS256) for customer sessions and the seller page
- `bcryptjs` for password hashes
- Nodemailer over Gmail for contact messages, order notices, and password-reset mail
- `express-rate-limit`, `cors`, and `dotenv`
- The Have I Been Pwned range API, used when someone chooses a password

An optional delivery pin can use the browser’s geolocation on its own. Choosing a point on a map also uses the Google Maps JavaScript API when `GOOGLE_MAPS_API_KEY` is set in `config.js`.

Git and GitHub hold the source.

---

## Project Structure

```text
.
├── index.html                 Landing page
├── shop.html                  Catalogue, filtering, and sorting
├── product.html               Product detail
├── collections.html
├── cart.html                  Account-gated bag and checkout
├── order-confirmation.html
├── contact.html
├── journal.html
├── our-story.html
├── login.html
├── signup.html
├── forgot-password.html
├── reset-password.html
├── admin.html                 Seller desk (orders and catalogue) at /admin
├── admin-products.js
├── catalog.js                 Live catalogue, falls back to products.js
│
├── style.css
├── products.css
├── storefront-redesign.css
├── script.js
├── products.js
├── cart.js
├── auth.js                    Customer session in the browser
├── admin.js
├── header.js
├── config.js                  API base URL
├── delivery-map.js
├── password-rules.js
├── password-reset.js
│
├── firebase.json              Firebase Hosting config
├── .firebaserc
├── package.json
├── .env.example
├── serve.dev.js               Local site server and /api proxy
│
├── src/
│   ├── index.js               Express app
│   ├── auth.js                Sign and verify JWTs
│   ├── mailer.js
│   ├── notifications.js
│   ├── passwordPolicy.js
│   ├── products-catalog.js    Prices used when an order is placed
│   ├── db/database.js         SQLite or Firestore, chosen from the environment
│   ├── db/sqlite.js           Local SQLite implementation
│   ├── db/firestore-store.js  Cloud Firestore implementation
│   ├── db/migrate.js          One-off copy from SQLite into Firestore
│   ├── middleware/
│   │   ├── requireAuth.js
│   │   └── requireAdmin.js
│   └── routes/
│       ├── auth.js            Signup, login, password reset
│       ├── orders.js          Place and read your own orders
│       ├── contact.js
│       └── admin.js
│
└── images/
    └── products/
```

---

## Local setup

You need Node.js 22 or 23. From the repo root:

```bash
npm install
cp .env.example .env
npm run dev
```

`npm run dev` runs the API (port 4000 unless `PORT` is set). In a second terminal:

```bash
node serve.dev.js
```

Open [http://localhost:8000](http://localhost:8000). That process serves the HTML and forwards `/api` to the API. On localhost, `config.js` already calls `http://localhost:4000/api`. `/admin` on that server opens the seller desk.

---

## Seller desk

The desk is at `/admin` (Firebase Hosting rewrites that to `admin.html`). It lists orders and the catalogue.

Sign-in uses a normal account. The server allows the desk only when that account is an admin:

- `is_admin` on the user row, set with `node scripts/grant-admin.js seller@example.com` (and `--revoke` to remove it). The script talks to the SQLite file in `DATABASE_PATH`. The person must already have signed up.
- or `ADMIN_EMAILS` in the environment, a comma-separated list of account emails. When the API starts, each address that already has an account is marked admin. An address with no account is skipped and logged. Signing up later with that address does not make the new account an admin. Sign up first, then set the variable and restart. Use this on Render, where a script on your laptop cannot see the database.

There is no password in the repository. The old seller passphrase (`ADMIN_PASSWORD`) still opens the desk if it is set. Leave it unset if you only want account admins.

Customers who are signed in but are not admins are sent back to the home page. The header account menu shows an Admin link only for an admin account.

### Catalogue

Pieces live in the SQLite `products` table. The shop, the home selection, the product page and the real cards on the collections page read `GET /api/products`. `products.js` is the fallback when the API is down, and it is what `npm run seo` reads unless you point it at the API.

An empty database is filled from `products.js` when the API starts. To add any static pieces that are missing later, without overwriting edits made in the desk:

```bash
npm run seed
```

Images uploaded in the desk are resized in the browser to about 1200 pixels and compressed to WebP under 300 KB. With Firestore turned on they are stored in an `images` collection and served at `GET /api/images/:id` (long cache, ETag). A file that was already on disk is copied by `npm run migrate:firestore`; if it is large it is split into chunks so each document stays under Firestore’s 1 MB limit. With SQLite they stay in `data/uploads` and are served at `/api/media/…`. Photographs that already live in `images/products/` (including the Cropped Jacket) stay static files on Firebase Hosting. Cloud Storage is not used: the free Spark plan does not include it.

`npm run seo` writes the static `/pieces/` pages, sitemap, JSON-LD and `llms.txt` from `products.js`. It also adds `?v=` to each local CSS and JS link, from a short hash of that file. Firebase Hosting keeps those files for about an hour, so run `npm run seo` after a stylesheet or script edit and deploy Hosting again. Otherwise a visitor can keep the previous file. Saving a piece in the desk does **not** rewrite those files. After catalogue edits that should be in search results, with the API running:

```bash
npm run seo:live
```

That reads `http://localhost:4000/api/products` (or `CATALOG_URL`) and regenerates the static files. Deploy Hosting again for them to go live. Until then, the shop still shows the piece from the API.

### Firebase rules

`firestore.rules` denies every client read and write. The shop never talks to Firestore; the Render API uses the Admin SDK, which bypasses the rules. Deploy the rules and the indexes before the API starts writing:

```bash
npx -y firebase-tools@latest deploy --only firestore:rules,firestore:indexes --project krinttufwale-001
```

Review the rules before you deploy them. `storage.rules` is unused. Do not enable Cloud Storage: that requires the paid Blaze plan.

### Persistence on the free tier

Render’s free disk is wiped whenever the service restarts, so SQLite and `data/uploads` do not last there. A Render persistent disk is paid. Cloud Firestore on the Spark plan is free (50,000 reads, 20,000 writes and 1 GiB a day). The API uses it when `FIREBASE_SERVICE_ACCOUNT` is set. Set `DATA_BACKEND=sqlite` to force the local file (development and `npm run test:orders`). Set `DATA_BACKEND=firestore` to require Firestore even if you also have a SQLite file.

The product list is cached in the API process for a minute, and dropped whenever the desk saves a piece, so a shop page does not read the whole catalogue on every request. Orders are read by user id, not by scanning the collection.

**Create the key**

1. Open [the Firebase console](https://console.firebase.google.com/project/krinttufwale-001) for project `krinttufwale-001`. Stay on the Spark plan. Do not upgrade to Blaze and do not enable Storage.
2. Build → Firestore Database → Create database. Choose production mode and a region close to you (for example `europe-west1`). This is the standard Firestore database the Admin SDK uses. If a database is already there, use that one.
3. Project settings (the gear) → Service accounts → Generate new private key. Download the JSON and keep it off git.
4. Turn it into one line if Render mangles the JSON: `base64 -w 0 the-key.json` on Linux, or `base64 -i the-key.json | tr -d '\n'` on macOS.

**Render**

In the Render service → Environment, set:

| Name | Value |
| --- | --- |
| `FIREBASE_SERVICE_ACCOUNT` | The JSON, or the base64 from the step above |
| `FIREBASE_PROJECT_ID` | `krinttufwale-001` (optional when the JSON includes `project_id`) |
| `DATA_BACKEND` | `firestore` (optional: this is already the choice when the key is set) |

Leave `ADMIN_EMAILS` and `ADMIN_PASSWORD` as they are. `ADMIN_EMAILS` still promotes only accounts that already exist, on startup. `ADMIN_PASSWORD` still opens the desk when it is set. Redeploy or restart the service after saving the variables.

**Copy what you still have**

If a SQLite file survived (a laptop copy, or the file at `DATABASE_PATH` before a restart), from a machine that has that file and the key:

```bash
npm run migrate:firestore
```

That writes users, orders, order history, products, contact messages, password-reset tokens and `data/uploads` into Firestore. Run it again and it overwrites the same documents. A restart on Render that already wiped the disk has nothing left to copy; new signups and orders after the switch are stored in Firestore and survive the next restart.

Deploy the rules and indexes (the command above) once, from a machine where `npx firebase-tools` is logged in (`npx firebase-tools login`). The API does not deploy them itself.

The SQLite file is created at `DATABASE_PATH` (default `./data/krint.db`). The `data/` folder and `.env` are gitignored.

Set these names in `.env`. Keep the values on your machine.

| Name | Purpose |
| --- | --- |
| `PORT` | API port |
| `WEB_PORT` | Port for `serve.dev.js` |
| `ALLOWED_ORIGINS` | Comma-separated front-end origins allowed by CORS |
| `NODE_ENV` | In production, `ALLOWED_ORIGINS` must be set |
| `DATABASE_PATH` | SQLite file path, used when the backend is SQLite |
| `DATA_BACKEND` | `firestore` or `sqlite`. Unset: Firestore when `FIREBASE_SERVICE_ACCOUNT` or the emulator is set, otherwise SQLite |
| `FIREBASE_SERVICE_ACCOUNT` | Service account JSON, or base64 of that JSON. Not committed |
| `FIREBASE_PROJECT_ID` | `krinttufwale-001`. Optional when the key contains `project_id` |
| `FIRESTORE_EMULATOR_HOST` | Set by the Firebase emulator. Leave it unset on Render |
| `JWT_SECRET` | Signs customer and seller tokens |
| `ADMIN_PASSWORD` | Optional seller passphrase. Leave it unset to use account admins only |
| `ADMIN_EMAILS` | On startup, mark these existing accounts as admin |
| `EMAIL_USER` | Gmail address mail is sent from |
| `EMAIL_PASS` | Gmail app password |
| `CONTACT_TO_EMAIL` | Inbox for the contact form |
| `ORDER_NOTIFY_EMAIL` | Inbox for new orders |
| `EMAIL_DISABLED` | Skip SMTP when the host blocks it |
| `FRONTEND_URL` | Site address used in password-reset links |
| `PASSWORD_BREACH_CHECK` | Set to `off` to skip the breach check |

---

## Design Philosophy

This website follows a quiet editorial approach inspired by leading fashion houses while establishing its own identity.

Core principles include:

- Less clutter, more focus
- Photography before decoration
- Story before commerce
- Whitespace as a design element
- Subtle interactions over excessive animations
- Consistent typography and spacing

---

## Brand Philosophy

Krint Tufwale believes clothing should feel effortless, timeless, and thoughtfully made.

Inspired by the rhythm of modern African life, every collection is designed for people who appreciate confidence, simplicity, and quality.

---

## Current Progress

- [x] Navigation
- [x] Hero Section
- [x] Campaign Banner
- [x] Collection Section
- [x] Our Story
- [x] Latest Arrivals
- [x] Journal
- [x] Contact
- [x] Newsletter
- [x] Footer
- [x] Responsive Mobile Layout
- [x] JavaScript Interactions
- [x] Shop catalogue with filtering & sorting
- [x] Product detail pages
- [x] Shopping cart (account-gated)
- [x] User authentication (signup/login, JWT)
- [x] Orders backend with server-side price validation
- [ ] Payment integration (Flutterwave — mobile money + cards)
- [x] Deployed to production

---

## Future Improvements

- Flutterwave payment integration
- Wishlist
- CMS integration
- Dark mode
- Performance optimization
