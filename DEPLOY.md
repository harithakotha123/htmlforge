# Deploying HTMLForge to Render (free tier)

End-state: a public `https://htmlforge-xxx.onrender.com` URL that works 24/7 without your laptop. ~20 minutes of clicking.

## Step 1 — Create a GitHub repo

1. Go to https://github.com/new (sign up if you don't have an account — it's free).
2. **Repository name:** `htmlforge` (anything you want).
3. **Public** is fine for a demo. Don't tick "Initialize with README" — your local repo already has those files.
4. Click **Create repository**.
5. Copy the **HTTPS clone URL** GitHub shows you (looks like `https://github.com/<you>/htmlforge.git`).

## Step 2 — Push your code

From the project root in PowerShell or Git Bash:

```bash
git init
git branch -M main
git add .
git commit -m "Initial commit: HTMLForge"
git remote add origin https://github.com/<you>/htmlforge.git
git push -u origin main
```

If git asks for credentials, use a [personal access token](https://github.com/settings/tokens) (classic, `repo` scope) as the password.

## Step 3 — Sign up for Render

1. Go to https://dashboard.render.com.
2. Click **Get Started** → sign up with **GitHub** (easiest — auto-connects).
3. Approve Render's GitHub access when prompted. You can scope it to just the `htmlforge` repo if you prefer.

## Step 4 — Deploy with the Blueprint

1. In the Render dashboard, click **New** → **Blueprint**.
2. Select your `htmlforge` repo.
3. Render reads `render.yaml`, shows one service called **htmlforge**, free plan, Docker runtime.
4. Click **Apply**.
5. Render starts the build. First build is **~7–10 min** (downloads Chromium, builds image). Subsequent deploys are ~2–3 min thanks to layer caching.
6. When status flips to **Live**, click the service → copy the URL at the top (e.g. `https://htmlforge-xxx.onrender.com`).

Put that URL in your LinkedIn post.

## What to expect on the free tier

| Limit | Effect on the demo |
| ----- | ------------------ |
| **Spins down after 15 min idle** | First visitor after a quiet period waits **~30 s** for cold start. They'll see a brief blank page or the server warming up. Subsequent visitors are fast (< 200 ms). |
| **512 MB RAM** | Tight for Chromium + FFmpeg. **`render.yaml` caps concurrent renders at 1** (via `RENDER_CONCURRENCY=1`) so a burst of requests queues instead of OOM-ing. **JPG works fine.** Short MP4s (≤ 5 s @ 480p) usually work. Long/large MP4s may still OOM and fail with a `500` — visitor can retry with smaller dims. |
| **0.1 CPU** | MP4 rendering takes longer than on your laptop. A 3-sec 480×270 MP4 might take 10–15 s instead of 2–3 s. |
| **Ephemeral disk** | The SQLite DB and saved conversion files **reset on every redeploy and on instance restarts**. Fine for a demo (visitors will just register fresh). For real use, add a Postgres + persistent disk (~$7/mo). |
| **Auto-deploy on push** | Every `git push` to `main` triggers a new deploy. Convenient, but expect ~3 min downtime mid-deploy. |
| **750 hours/mo** | More than enough for one always-on service. |

## What's already configured

Once Render deploys, your URL automatically has:
- **`/` — public landing page** Google can crawl (the home page is not behind auth)
- **`/app` — auth-gated dashboard** for signed-in users
- **`/robots.txt` + `/sitemap.xml`** wired up for Search Console
- **Rate limiting** on `/api/auth/login` (10/5min), `/api/auth/register` (5/hr), `/api/convert/*` (30/min)
- **Concurrency cap** of 1 render at a time (queues the rest — no OOM)
- **HTTPS** on `htmlforge-xxx.onrender.com`

## How many users can the free tier handle?

| Scenario | Verdict |
| -------- | ------- |
| 100 registered, light/occasional use | ✅ Fine. Most traffic is just GETs against static pages and the DB. |
| 100 daily-active, sequential conversions | ✅ Works. Rate limit + queue absorb bursts. |
| 5–10 concurrent JPG renders | ⚠ Will queue — only one renders at a time. Latency a few seconds per user. |
| 5–10 concurrent MP4 renders (large) | ❌ May OOM. Consider Render Starter ($7/mo) for 1 GB RAM and `RENDER_CONCURRENCY=2`. |

For a free-tier launch targeting ~100 users with mostly JPG and short MP4: this is fine.

## After the demo

When the LinkedIn buzz dies down:

- **Suspend the service** in the Render dashboard to stop using free hours — won't be charged anyway, but it's tidy.
- Or delete the service entirely.

## If you outgrow the free tier

Two upgrade paths:

1. **Render Starter ($7/mo)** — same code, no spin-down, 512 MB → 1 GB RAM, persistent disk available. Just upgrade in the dashboard, no code changes.
2. **Move to Oracle Cloud Always-Free** — 4 ARM cores + 24 GB RAM total, free forever. Best long-term home for a Puppeteer app, but ~1–2 hours of Linux server setup. Ask me when you're ready.
