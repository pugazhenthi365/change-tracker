# Change Tracker

A small internal web app for tracking Power Platform changes (tables, forms, flows, portal settings, and so on) from **logged → committed to git → deployed to each environment**. It runs on Supabase (free) and GitHub Pages (free), with no domain and no server.

## One-time setup (about 10 minutes)

### 1. Supabase database
1. Go to https://supabase.com, sign in, and create a **New project**. A separate project from your portfolio is recommended (the free plan allows 2).
2. Open **SQL Editor → New query**, paste the whole of `supabase/schema.sql` and click **Run**. You should see "Success". The file is safe to run again later.
3. Go to **Authentication → Sign In / Providers → Email**:
   - make sure Email is **enabled**
   - turn **"Confirm email" OFF**, so teammates can sign in right after creating an account. This is safe, because only emails on your team list can see any data.

### 2. Connect the app
1. In Supabase open **Project Settings → API** (called "Data API" or "API Keys" in newer dashboards).
2. Copy the **Project URL** and the **anon public** key. The newer "publishable" key `sb_publishable_…` also works.
3. Paste both into `js/config.js`.

The anon key is designed to be public. The database rules in `schema.sql` (Row Level Security) are what keep the data private to your team.

### 3. Host on GitHub Pages
1. Create a GitHub repo, for example `change-tracker`, and push the contents of this folder to it.
2. In the repo, go to **Settings → Pages → Build and deployment → Source: Deploy from a branch**, then choose **Branch: `main`, folder: `/ (root)`** and click **Save**.
3. After about a minute it will be live at `https://<your-username>.github.io/change-tracker/`.

### 4. First sign-in
1. Open the link, choose **Create account**, and use your email and a password.
   **The first person to sign in becomes the admin automatically.**
2. Create your first project. Keep **"Start with the Power Platform template"** ticked to get:
   - environments **Dev → UAT → Stage → Prod**
   - solutions **Application / Flows / Portal**, with common categories

   You can rename, reorder or delete any of these in Settings.
3. In **Settings → Team members**, add each teammate's email. Then send them the link. They choose **Create account** with that same email.

## Daily workflow

| When | Who | Where | What |
|---|---|---|---|
| While working | Everyone | **Changes** | Log each change: solution, category (pick one or type a new one), component, Added/Modified/Deleted, notes |
| Before you git commit | Whoever commits | **Commit** | See every uncommitted change, grouped by solution, so nothing is missed. **Copy as commit message** gives you the text for git. Commit, then **Record commit** (the hash is optional). |
| After the pipeline runs | Whoever deploys | **Deployments** | Pick the environment and "deployed up to commit #N", then mark it Succeeded or Failed. Everything up to #N counts as deployed there. **Copy checklist** gives you the list of what is going out. |
| Anytime | Everyone | **Dashboard** | Last commit date, changes waiting (red warning after the reminder days), each environment's commit and how far behind it is, and daily activity |

Notes:
- You can deselect changes on the Commit page that aren't ready. They stay waiting for the next commit.
- A change can be edited or deleted by its author (or an admin) only until it is committed.
- **Undo commit** (in commit history) puts the changes back to "Not committed", for example if a commit was recorded by mistake. It's only allowed before that commit has been deployed.
- The commit reminder (default 3 days) is set per project in Settings.
- Screens refresh automatically every minute and whenever you switch back to the tab.

## Several projects
Use the project dropdown in the header. Each project has its own environments, solutions, categories, changes, commits and deployments. Team members are shared across projects.

## Run it locally (optional)
The app uses JavaScript modules, so it must be served over http rather than opened as a file:
```
cd path\to\this\folder
python -m http.server 8080
```
Then open http://localhost:8080.

## Good to know
- **Free plan pause:** Supabase pauses a free project after about a week with no activity. Daily use keeps it awake. If it ever pauses, open the Supabase dashboard and click **Restore**.
- **Backup:** Settings → Backup → **Export JSON** downloads everything in the current project.
- **Roles:** Admins manage projects, environments, solutions, categories and members. Members log changes (and can add new categories by typing them), record commits and record deployments.
- **No build step:** plain HTML, CSS and JavaScript. `js/vendor.js` is a bundled copy of Preact, htm and supabase-js, so nothing is loaded from external CDNs.

## Files
```
index.html            app entry
css/style.css         blue & white theme
js/config.js          ← your Supabase URL + key
js/app.js             sign-in, layout, navigation, data loading
js/model.js           works out env status, pending changes, grouping
js/views/*.js         Dashboard, Changes, Commit, Deployments, Settings
js/vendor.js          bundled libraries (Preact, htm, supabase-js)
supabase/schema.sql   database tables + security rules (run once)
```
