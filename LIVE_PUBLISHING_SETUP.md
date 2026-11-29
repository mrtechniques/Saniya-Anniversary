# Live Website Publishing Setup Guide

This anniversary website uses a **database-free live publishing architecture**:

- **GitHub (`public/data/anniversary.json`)** — Source of truth for all published website configuration and revision history.
- **Vercel Blob (Public Store)** — Persistent cloud storage for uploaded photographs and videos.
- **Vercel Functions (`/api/*`)** — Server-side owner authentication, signed HTTP-only session cookies, Blob client-upload tokens, GitHub commits, and deployment status polling.
- **Vercel Git Integration** — Automatically builds and deploys production updates whenever `/edit` publishes a commit.

---

## 1. Create & Connect a Vercel Blob Store

1. Open your project in the **Vercel Dashboard**.
2. Go to the **Storage** tab → **Create Database / Store** → select **Blob**.
3. Choose **Public** access (required so visitors can view photos and videos on `/`).
4. Connect the Blob store to your project (`Production`, `Preview`, and `Development` environments).
   - Vercel will automatically add `BLOB_READ_WRITE_TOKEN` to your project's Environment Variables.

---

## 2. Create a GitHub Fine-Grained Personal Access Token

1. Go to **GitHub → Settings → Developer settings → Personal access tokens → Fine-grained tokens**.
2. Click **Generate new token**.
3. Set **Repository access** to **Only select repositories** → select `mrtechniques/Saniya-Anniversary`.
4. Under **Repository permissions**, grant:
   - **Contents**: **Read and write**
5. Copy the generated token (`github_pat_...`).

---

## 3. Configure Environment Variables in Vercel

Go to **Vercel Project Settings → Environment Variables** and add:

### Required
| Variable | Value |
| --- | --- |
| `ADMIN_PASSWORD` | A strong password for signing into `/edit` |
| `SESSION_SECRET` | A random string of 32+ characters for signing HTTP-only session cookies |
| `GITHUB_TOKEN` | Your GitHub fine-grained personal access token |
| `GITHUB_OWNER` | `mrtechniques` |
| `GITHUB_REPO` | `Saniya-Anniversary` |
| `GITHUB_BRANCH` | `main` (your Vercel production branch) |
| `BLOB_READ_WRITE_TOKEN` | Automatically added when connecting your Vercel Blob store |

### Optional (For Live Deployment Progress Polling)
| Variable | Value |
| --- | --- |
| `VERCEL_TOKEN` | Vercel Account Token (Settings → Tokens) |
| `VERCEL_PROJECT_ID` | Found in Vercel Project Settings → General |
| `VERCEL_TEAM_ID` | Only needed if your project is under a Vercel Team |

> **Security Note:** Never prefix any of these variables with `VITE_` and never commit real values to the repository.

---

## 4. Redeploy After Adding Environment Variables

1. In Vercel, go to **Deployments** → open the latest deployment menu → click **Redeploy** so the new environment variables take effect in all Vercel Functions.

---

## 5. Test the Live Publishing Workflow

1. Visit `/` and verify the public anniversary website loads from `/data/anniversary.json`.
2. Visit `/edit` and sign in using your `ADMIN_PASSWORD`.
3. Update couple names, wedding date, hero image position, gallery photos (minimum 8 required), videos (0 or more allowed), or the letter.
4. Upload new photos or videos in `/edit` — files upload directly to **Vercel Blob** with progress tracking.
5. Open **Preview & Publish** and click **Publish Changes**.
6. Watch the live status steps:
   - Validating configuration → Saving to GitHub → Deployment triggered → Building production website → **Your anniversary website has been successfully updated.**
7. Refresh `/` (or open it on another device) and confirm all updates are live.
