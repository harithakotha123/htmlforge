# Deploying HTMLForge to Oracle Cloud Always-Free

End state: `https://your-domain.com` (or just the public IP) serving HTMLForge 24/7, with a real Linux VM, full Puppeteer + FFmpeg, a Let's Encrypt cert, and an `htmlforge` systemd service that restarts on crash.

Cost: **$0/month forever**. Optional domain ~$10/year.
Time: **~45–90 min** start to finish.

---

## Step 1 — Sign up for Oracle Cloud (5–10 min)

1. Go to https://signup.cloud.oracle.com.
2. **Pick a region with Always-Free Ampere A1 capacity** — Phoenix, Frankfurt, and Tokyo usually have stock. Avoid us-ashburn-1 (always full).
3. Enter a credit card for identity verification — **you will not be charged** as long as you only use Always-Free shapes.
4. After sign-up, you land in the OCI console.

## Step 2 — Create an Always-Free VM (5 min)

1. **Menu → Compute → Instances → Create instance**.
2. **Name**: `htmlforge`.
3. **Image**: change → **Canonical Ubuntu 22.04**.
4. **Shape**: change → **Ampere → VM.Standard.A1.Flex** → **4 OCPUs, 24 GB memory**.
   - This is the **Always-Free** allocation. Stay within it and you're never charged.
5. **Networking**: keep defaults. Make sure **"Assign a public IPv4 address"** is enabled.
6. **SSH keys**: paste your **public key** (`~/.ssh/id_rsa.pub` on Linux/Mac, `%USERPROFILE%\.ssh\id_rsa.pub` on Windows). Or download the generated pair.
7. **Create**. Wait ~1 minute for the instance to spin up. Note the **public IP**.

## Step 3 — Open ports 80 and 443 (5 min)

Oracle has TWO layers of firewall — both need to be opened.

### 3a. VCN security list (cloud-side)

1. **Menu → Networking → Virtual Cloud Networks**.
2. Click your VCN → **Security Lists** → **Default Security List**.
3. **Add Ingress Rules**:
   - Source CIDR `0.0.0.0/0`, Protocol TCP, Destination Port `80`
   - Source CIDR `0.0.0.0/0`, Protocol TCP, Destination Port `443`

### 3b. iptables (host-side; Ubuntu's default rules block these)

SSH in: `ssh ubuntu@<your-public-ip>` (or `-i path/to/key`).

```bash
sudo iptables -I INPUT 6 -p tcp -m state --state NEW -m tcp --dport 80 -j ACCEPT
sudo iptables -I INPUT 6 -p tcp -m state --state NEW -m tcp --dport 443 -j ACCEPT
sudo netfilter-persistent save
```

(If `netfilter-persistent` isn't installed: `sudo apt install -y iptables-persistent`, accept all prompts.)

## Step 4 — (Optional) Point a domain at the VM (15 min, can skip)

If you bought a domain (Namecheap, Cloudflare Registrar, etc.):

1. At your DNS provider, create an **A record**:
   - **Name**: `@` (or whatever subdomain, e.g. `htmlforge`)
   - **Value**: your VM's public IP
   - **TTL**: 300 (or default)
2. Wait 1–10 min for DNS to propagate. Verify with `nslookup your-domain.com`.

Skip this and you can still launch on `http://<public-ip>`. Add a domain later.

## Step 5 — Clone the repo on the VM (2 min)

SSH'd in as `ubuntu`:

```bash
sudo apt update && sudo apt install -y git
git clone https://github.com/<you>/htmlforge.git
cd htmlforge
```

(Or `scp` your local working copy up if you haven't pushed to GitHub yet.)

## Step 6 — Run the setup script (10–20 min — installs Node, Chrome deps, nginx, certbot)

**Without a domain** (HTTP only, for first launch):

```bash
sudo bash deploy/oracle-setup.sh
```

**With a domain + HTTPS** (recommended for prod):

```bash
DOMAIN=your-domain.com \
LETSENCRYPT_EMAIL=you@example.com \
sudo bash deploy/oracle-setup.sh
```

The script:
- Installs apt packages (Node 20, nginx, certbot, Chromium runtime libs).
- Runs `npm install --omit=dev` in `backend/`.
- Generates a fresh `SESSION_SECRET` and writes `backend/.env`.
- Installs the `htmlforge` systemd unit and starts it on port 3000 (loopback only).
- Installs an nginx reverse proxy from `0.0.0.0:80` (and `:443` if HTTPS) → `127.0.0.1:3000`.
- Obtains a Let's Encrypt cert and configures auto-renew (only when DOMAIN + email are set).

## Step 7 — Smoke test

```bash
# Service running?
systemctl status htmlforge

# Logs streaming?
journalctl -u htmlforge -f
# (Ctrl-C to exit)

# Local hit?
curl http://127.0.0.1:3000/health

# Public hit (HTTPS if you set DOMAIN+email, else HTTP)?
curl https://your-domain.com/health
# OR
curl http://<public-ip>/health
```

Open the URL in a browser → you should see the landing page. Click "Get started · free" → register → land on `/app` and run a test conversion.

## Step 8 — Submit to Google (5 min, do this after the URL is live)

1. Go to https://search.google.com/search-console.
2. **Add property** → **URL prefix** → paste `https://your-domain.com/`.
3. Verify ownership (easiest: pick "HTML tag" verification, paste the `<meta>` into your landing page's `<head>`, redeploy, click verify).
4. Submit the sitemap: `Sitemaps` → enter `sitemap.xml` → submit.
5. Indexing typically completes in **1–4 weeks** for a brand-new site.

## Routine ops

| Task | Command |
| ---- | ------- |
| Restart the app | `sudo systemctl restart htmlforge` |
| Tail logs | `journalctl -u htmlforge -f` |
| Update from git | `cd ~/htmlforge && git pull && cd backend && npm install --omit=dev && sudo systemctl restart htmlforge` |
| Renew Let's Encrypt cert | Automatic via `/etc/cron.d/certbot`. Force: `sudo certbot renew` |
| Backup the SQLite DB | `cp ~/htmlforge/backend/data/htmlforge.db ~/backups/htmlforge-$(date +%F).db` |
| Watch concurrent renders | `journalctl -u htmlforge -f \| grep -i convert` |

## Tuning for 100 active users

The defaults in `backend/.env` (after the script runs) are tuned for the Oracle Always-Free 4 OCPU / 24 GB box:

| Setting | Default | Reason |
| ------- | ------- | ------ |
| `RENDER_CONCURRENCY` | `3` | Allows 3 simultaneous Puppeteer renders; ~750 MB per render + overhead is safely under 24 GB |
| Convert throttle | 30 req/min/IP | Friendly; legit users won't hit it |
| Login throttle | 10 attempts/5 min/IP | Stops brute force; doesn't bother real users |
| Register throttle | 5/hour/IP | Stops sign-up spam |

Bump `RENDER_CONCURRENCY` higher if you see queueing under load (check `journalctl`). The CPU usually pegs at 4 cores before RAM is the bottleneck.

## If something goes wrong

| Symptom | Fix |
| ------- | --- |
| `curl http://<public-ip>` times out | Port 80 not open. Check both VCN security list (cloud) AND iptables (host) per Step 3. |
| `systemctl status htmlforge` shows failed | `journalctl -u htmlforge -n 200` — usually a missing env var or a Chromium-launch error from missing apt deps. |
| Puppeteer fails to launch Chrome | `cd ~/htmlforge/backend && npx puppeteer browsers install chrome` — re-downloads Chromium. |
| Let's Encrypt cert fails | DNS hasn't propagated yet, or port 80 isn't reachable from the public internet. Re-check Step 3. Run `sudo certbot --nginx -d your-domain.com` manually to see the exact error. |
| Out of memory | Lower `RENDER_CONCURRENCY` in `backend/.env`, then `sudo systemctl restart htmlforge`. |
