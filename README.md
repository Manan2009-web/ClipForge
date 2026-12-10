# ClipForge

Turn long YouTube videos and live-stream recordings into vertical Shorts and Reels — powered by **Firebase** (Auth, Cloud Firestore, Firebase Storage, optional Firebase Analytics), **Express + Node.js**, **React + Vite**, `ffmpeg-static`, `yt-dlp-exec`, and **Gemini**.

---

## Run locally in 5 minutes

### Prerequisites
- Node.js 20+ and npm 10+ (no Python, Docker, Redis, MongoDB, or system ffmpeg required — `ffmpeg-static` and `yt-dlp-exec` are installed by npm)
- A [Firebase](https://console.firebase.google.com) project (Spark or Blaze plan)
- A [Gemini API](https://aistudio.google.com/app/apikey) key

### 1. Install dependencies

```bash
cd clipforge
npm install
```

### 2. Set up Firebase

1. Create a project at [console.firebase.google.com](https://console.firebase.google.com).
2. Enable **Authentication** → Sign-in methods: **Email/Password** and (optional) **Google**.
3. Enable **Cloud Firestore** (Native mode).
4. Enable **Firebase Storage** (creates `<project-id>.firebasestorage.app`).
5. Deploy or paste the rules and indexes from `firebase/`:
   - `firebase/firestore.rules` (Firestore → Rules)
   - `firebase/firestore.indexes.json` (or via `firebase deploy --only firestore,storage` using `firebase.json`)
   - `firebase/storage.rules` (Storage → Rules)
6. Register a **Web App** in Project Settings → General → copy the `firebaseConfig` values into `apps/web/.env`.
7. Generate a **Service Account** key in Project Settings → Service Accounts → Generate new private key → set `FIREBASE_SERVICE_ACCOUNT_JSON` (path or JSON) or `FIREBASE_PROJECT_ID` / `FIREBASE_CLIENT_EMAIL` / `FIREBASE_PRIVATE_KEY` in `apps/api/.env`.

### 3. Configure environment variables

```bash
cp apps/api/.env.example apps/api/.env
cp apps/web/.env.example apps/web/.env
```

- **Web (`apps/web/.env`)**: `VITE_API_URL`, `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_STORAGE_BUCKET`, `VITE_FIREBASE_MESSAGING_SENDER_ID`, `VITE_FIREBASE_APP_ID`, and optional `VITE_FIREBASE_MEASUREMENT_ID` (enables Firebase Analytics).
- **API (`apps/api/.env`)**: `FIREBASE_*`, `GEMINI_API_KEY`, and `TOKEN_ENCRYPTION_KEY` (64 hex chars: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`).

### 4. Start both servers

```bash
npm run dev
```

- Web app: `http://localhost:5173`
- API server + embedded Firestore queue worker: `http://localhost:4000`
- Health check: `GET http://localhost:4000/health` (and `GET http://localhost:4000/api/health`)

---

## Project structure

```
clipforge/
├── apps/
│   ├── api/                  # Express + TypeScript + Firestore queue worker (port 4000)
│   │   └── src/
│   │       ├── routes/       # health, jobs, clips, publish, automations
│   │       ├── controllers/  # zod-validated request handlers
│   │       ├── services/     # ytdlp, transcriber, highlighter, subtitles, clipper, uploader, youtube, instagram, automations
│   │       ├── repositories/ # typed Cloud Firestore data access
│   │       ├── lib/          # firebase-admin, Firestore transaction queue, AES-256-GCM crypto, cleanup
│   │       └── jobs/         # clipping pipeline + worker runner
│   └── web/                  # React 18 + Vite + Tailwind + Radix UI + Firebase Web SDK (port 5173)
│       └── vercel.json       # SPA fallback rewrite
├── firebase/
│   ├── firestore.rules       # Strict per-user Firestore security rules
│   ├── firestore.indexes.json# Composite query indexes
│   └── storage.rules         # Per-user Firebase Storage rules
├── firebase.json             # Firebase CLI rules/index config
└── render.yaml               # Render web service + background worker blueprint
```

## Root scripts

| Command | Description |
|---|---|
| `npm run dev` | Start API (with embedded Firestore worker) and Web concurrently |
| `npm run build` | Compile API TypeScript and bundle Vite frontend |
| `npm run typecheck` | Run strict `tsc --noEmit` across both apps |
| `npm run lint` | Run ESLint with `--max-warnings 0` across both apps |

---

## Deploying to Production

### 1. Firebase (Auth, Firestore, Storage, Analytics)
- Deploy `firebase/firestore.rules`, `firebase/firestore.indexes.json`, and `firebase/storage.rules`.
- Add your production Vercel domain under **Authentication → Settings → Authorized domains**.

### 2. Vercel (Frontend)
- Import repository with **Root Directory** set to `apps/web`.
- Framework Preset: **Vite** (`apps/web/vercel.json` handles SPA routing).
- Add `VITE_API_URL` and your `VITE_FIREBASE_*` environment variables.

### 3. Render (Backend Web + Background Worker)
- Use `render.yaml` Blueprint at the repo root (`clipforge-api` web service + `clipforge-worker` background worker).
- Build command: `npm ci && npm run build -w apps/api`
- API start: `node apps/api/dist/index.js` (`RUN_EMBEDDED_WORKER=false`)
- Worker start: `node apps/api/dist/worker.js`
- **Important notes**:
  - The background worker uses a paid instance (`standard` recommended) because 1080p `ffmpeg` encoding needs more RAM than the free tier allows.
  - Set `YTDLP_COOKIES` in Render env vars (file path or raw Netscape cookies text) if YouTube challenges datacenter IPs.
