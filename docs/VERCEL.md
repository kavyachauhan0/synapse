# Put Synapse online with Vercel

The app runs on Vercel. MongoDB Atlas stores workspaces, Qdrant Cloud stores and embeds document passages, Groq generates answers, and Redis Cloud caches repeats. Once configured, your laptop can be off. Visitors only need a browser.

No Docker, Ollama, Vercel CLI, AWS account, or database installation is needed for this deployment. Those local tools remain useful for learning and development.

## 1. Create MongoDB Atlas

1. Open [MongoDB Atlas](https://www.mongodb.com/atlas) and create an account/project.
2. Create a **Free** database cluster. Choose a region near your Vercel function.
3. Under **Database Access**, create a database user with a generated password and read/write access to the `synapse` database. This is separate from your Atlas website login.
4. Under **Network Access**, allow your deployment to connect. With ordinary Vercel dynamic outbound IPs, the simple demo option is `0.0.0.0/0` with strong database credentials. This permits network connections from any IP; authentication is still required. Fixed outbound IP allowlisting requires a different hosting/network plan.
5. Choose **Connect → Drivers → Node.js** and copy the URI. Replace the password placeholder and set the database name to `synapse`, for example `mongodb+srv://USER:PASSWORD@CLUSTER.mongodb.net/synapse?retryWrites=true&w=majority`. URL-encode special characters in the password. Save this privately as `MONGO_URI`.

You do not need to create collections manually. Synapse creates its collections and indexes on first startup.

## 2. Create Qdrant Cloud

1. Open [Qdrant Cloud](https://cloud.qdrant.io/) and create a **Free** cluster.
2. Wait for the cluster to become healthy. Copy its HTTPS endpoint as `QDRANT_URL`.
3. Create a **cluster database API key** with read/write/manage access, not the account's cloud-management key. Save it as `QDRANT_API_KEY`. Synapse must be able to create collections and payload indexes.
4. Open the cluster's **Inference** tab. Ensure cloud inference is enabled and `sentence-transformers/all-minilm-l6-v2` appears with **Cost: Free**. New clusters usually have inference enabled by default.

Do not create a vector collection by hand. Synapse creates a model-specific collection with the correct 384-dimensional vectors. In this profile Qdrant performs embedding inference remotely, so Vercel never downloads or runs an embedding model.

## 3. Create a Groq API key

1. Open [Groq Console](https://console.groq.com/) and create an account.
2. Open **API Keys**, create a key for Synapse, and save it privately as `GROQ_API_KEY`.
3. Set `GROQ_MODEL=openai/gpt-oss-20b` to match the model used in this project's evaluation. Check your console's model access and allowance before testing.

Local Ollama models cannot serve Vercel while your laptop is off. This cloud profile deliberately uses hosted chat and hosted embeddings. Your installed Ollama models still work in the local profile.

## 4. Add Redis Cloud

1. Open [Redis Cloud](https://redis.io/try-free/) and create a free database if available for your account.
2. Copy the database's **Redis connection URL**, including username, password, hostname, and port. Use `rediss://` when TLS is enabled, or the exact `redis://` URL provided by the dashboard.
3. Save this as `REDIS_URL`. This app uses the Redis wire protocol; an HTTP/REST token URL is not interchangeable.

Configure this to demonstrate Redis caching. If Redis is unavailable, the deployed app still answers questions without caching. MongoDB and Qdrant remain required; there is no in-memory database/vector substitute.

## 5. Generate the workspace signing value

In PowerShell, run this **yourself** and keep the result private:

```powershell
node -e "console.log(require('node:crypto').randomBytes(48).toString('hex'))"
```

The result becomes `JWT_SECRET`. It lets each visitor have a private workspace without an email/password form. You do not implement a login system or edit authentication code.

## 6. Put the code on GitHub

Create an empty GitHub repository named `synapse`. Upload/commit the project source, including `package-lock.json`, `api/`, `backend/`, `frontend/`, `examples/`, and `vercel.json`.

Exclude `node_modules`, `backend/.env`, database files, recordings, and other private configuration. The included `.gitignore` handles these when using Git. A `.env.cloud.example` contains placeholders only; it is not a file to fill in and commit.

If Git is installed, run the following yourself in PowerShell. Replace `YOUR_USERNAME` first:

```powershell
cd "C:\Downloads 2026\synapse"
git init
git add .
git commit -m "Build Synapse document intelligence demo"
git branch -M main
git remote add origin https://github.com/YOUR_USERNAME/synapse.git
git push -u origin main
```

If the folder already has a repository or remote, use that existing repository instead of repeating `git init`/`git remote add`. GitHub Desktop is an alternative; no command-line Git installation is required for visitors.

## 7. Import the repository in Vercel

1. Open [Vercel](https://vercel.com/new), sign in, and choose **Add New → Project → Import Git Repository**.
2. Select `synapse`.
3. Keep **Root Directory** as the repository root (`.`), not `frontend` or `backend`.
4. Use **Vite** as the framework. The included `vercel.json` sets install command `node scripts/vercel-npm.mjs install`, build command `node scripts/vercel-npm.mjs build`, and output directory `frontend/dist`. If dashboard command overrides are enabled, use these same commands. The npm install step uses the frontend lockfile. The Python function installs its dependencies from root `pyproject.toml`; `requirements.txt` mirrors them for local pip setup.
5. Keep **Node.js 24.x** for the frontend build. The API uses **Python 3.13**, selected by `.python-version` and `pyproject.toml`. Keep the **Vite** framework preset for this combined React + Python-function project. Use Fluid Compute; `api/index.py` is configured for a maximum 300-second function duration. The app imposes a shorter 240-second request timeout.
6. Add these environment variables in Vercel for **Production**. Add them to Preview too only if you want preview deployments to access these databases.

| Name | Value |
| --- | --- |
| `DEPLOYMENT_MODE` | `cloud` |
| `MONGO_URI` | Atlas connection string from step 1 |
| `QDRANT_URL` | HTTPS cluster endpoint from step 2 |
| `QDRANT_API_KEY` | Cluster database key from step 2 |
| `GROQ_API_KEY` | Key from step 3 |
| `REDIS_URL` | Connection URL from step 4; recommended to cover Redis |
| `JWT_SECRET` | Random value from step 5 |

Do not prefix these names with `VITE_`; they must stay on the server. Do not paste keys into chat or GitHub. Leave `APP_ORIGIN`, `OLLAMA_BASE_URL`, `CHAT_MODEL`, and `EMBED_MODEL` unset for this deployment. Vercel supplies its domain automatically. If you later add a custom domain, set `APP_ORIGIN` to its exact `https://...` origin and redeploy.

7. Click **Deploy**. After environment changes, **Redeploy** so the function receives the new values.
8. Use the production `https://...vercel.app` link. Ensure production deployment protection allows visitors to open it without a Vercel account. Test in an incognito window, not just your signed-in Vercel browser.

## 8. Verify the public deployment

1. Open `https://YOUR-PROJECT.vercel.app/api/health/ready`; it should return HTTP 200 and `"status":"ready"`.
2. Open the main link in an incognito window. Click **Start a free demo**, then **Try a sample document** or upload a small text PDF, TXT, or Markdown file.
3. Open **Ask Synapse**, ask “What is the pilot budget?”, and check a cited source. Try **Summarize** and **Action items**.
4. Start a new conversation and repeat the identical question. With Redis connected, you should see a cached answer.
5. Refresh to check history persists. In a second incognito/browser session, verify the first workspace's files are absent.
6. Close your laptop and open the same public URL from a phone or another laptop. Start a new workspace, upload a file, and ask a question. This is the final test of independence from your computer.
7. Add the public URL to the GitHub repository **About → Website** and your resume.

## Limits and troubleshooting

- Each guest workspace lasts 24 hours, allows 3 documents of at most 2 MB each, 25 PDF pages and 50,000 extracted characters per file. Image-only scans need OCR first; OCR is outside this demo.
- Workspace access ends at expiry. Expired guest records/vectors are cleaned in bounded batches when later visitors start workspaces; deletion is not guaranteed at exactly 24 hours.
- Cloud quotas are 20 uncached questions per workspace/day, 100 shared uncached questions/day, 100 new workspaces/day, and 100 uploads/day (UTC). Provider quotas can be lower. Cached answers do not spend a model call. Two model calls are used for each generated answer: analyst and writer.
- A cold function or sleeping database can make the first visit slower. Free tiers can impose quotas, suspend inactive databases, change terms, or have outages. Qdrant documents suspension after one week of inactivity and deletion after four weeks; Atlas free clusters can pause after 30 days without connections. Check dashboards and the public demo before interviews. No free stack guarantees perpetual unattended availability.
- `503` at startup: check Vercel function logs, required environment values, Atlas network access/database credentials, and the Qdrant cluster/key. Failed initialization is retried on a later request.
- Upload fails with an inference error: enable Qdrant cloud inference, confirm the free model name, and check cluster permissions/allowance.
- AI allowance error: wait for the provider window to reset, check Groq's limits, and shorten the question/document. It is not a fake-answer fallback.
- Redis missing: chat continues; the System screen shows uncached mode. Restore `REDIS_URL` and redeploy to restore caching.
- Build warnings: Node is pinned to `24.x`; the exact locked esbuild version has its install script approved in `package.json`. The Vercel npm wrapper removes the unsupported `npm_config_cache_dir` setting before starting npm and preserves the supported cache setting. No blanket script approval is needed.
- PDF extraction uses Python `pypdf`; the former Node canvas/worker packages have been removed. After the Python migration, deploy the latest commit without the old build cache and test a real PDF upload.

References: [Vercel Python runtime](https://vercel.com/docs/functions/runtimes/python), [function limits](https://vercel.com/docs/functions/limitations), [duration](https://vercel.com/docs/functions/configuring-functions/duration), [Qdrant native cloud inference](https://qdrant.tech/documentation/inference/cloud-inference/), [free embedding models](https://qdrant.tech/documentation/cloud/inference/), [Groq models](https://console.groq.com/docs/models), [Groq limits](https://console.groq.com/docs/rate-limits), [Atlas free-cluster limits](https://www.mongodb.com/docs/atlas/reference/free-shared-limitations/), [Qdrant free-cluster lifecycle](https://qdrant.tech/documentation/cloud/create-cluster/).

## Updating an existing Synapse deployment to Python

Keep the repository root, Vite preset, frontend output directory and current private environment variables. The tracked `vercel.json` routes `/api/*` to `api/index.py`; Python dependencies are in root `requirements.txt`. Push the migration, then check the new deployment. If Vercel does not deploy automatically, open Deployments and redeploy the latest commit with the build cache disabled. The readiness JSON now includes `"language":"Python"`. No database migration or new service key is required.
