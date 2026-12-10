# THEE — MT5 Backtest & Research Journal (v2)

Same look as the original Antigravity site, rebuilt so it's easier to keep updated.

## Files

| File | What it is |
| :--- | :--- |
| `index.html` | The public site visitors see |
| `admin.html` | Your writing studio (open it on your Mac) |
| `assets/` | Shared look (`style.css`) and code (`journal.js`, `studio.js`) |
| `data/posts.json` | All published articles; the site reads this file |
| `uploads/` | Screenshots and reports attached to articles |
| `.nojekyll` | Tells GitHub Pages to serve files as they are |

## What's new compared with the old site

- **Articles live in `data/posts.json`**, not inside `index.html`, so publishing never replaces the page itself.
- **Publish to GitHub in one click** from the studio (after a one-time connection, see below). Screenshots and reports go into `uploads/` automatically.
- **No GitHub key? Use "Download posts.json"** and upload that one file into the `data` folder on github.com.
- **Import your old site**: Studio → 📂 Import → the old site's address or its `index.html`. Articles written in the old studio on this Mac are brought over automatically.
- **Tags, verdicts (Promising / Mixed / Failed) and private drafts.** Drafts never leave your computer.
- **Autosave** while writing, word count and reading time, paste screenshots straight into the text.
- **Better MT5 report reading**: handles MT5's UTF-16 files, the "Balance Drawdown Maximal" line, input parameters, and draws the **real balance curve** from the Deals table (the old site drew a made-up curve).
- **Fixes**: losses now show as red negative numbers (the old site always showed "+$"), currencies like THB, tables in articles display properly, links, numbered lists, images, code blocks.
- **Site**: summary numbers at the top, tag filter, search inside article text, "Oldest first" sort, direct links to articles, back button closes an article.

## First-time setup on GitHub

1. Upload everything in this folder **except `admin.html`** to your site's repository (drag the whole folder contents onto GitHub's "Upload files" page; folders are kept).
   You *can* also upload `admin.html` if you want to write from another computer: it holds no secrets.
2. In the repository: Settings → Pages → Branch `main` → Save.

## Connecting the studio to GitHub (one time, optional)

1. On GitHub: Settings → Developer settings → Personal access tokens → **Fine-grained tokens** → Generate new token.
2. Repository access: **Only select repositories** → your site's repository. Permissions → **Contents: Read and write**.
3. In `admin.html`, click **⚙️ GitHub**, fill in your username, repository and the key, then **Test connection** and **Save**.

The key stays in this browser only.

## Writing

1. Open `admin.html` and click **+ Write Article / Study** (drop an MT5 `.html` report to fill numbers automatically).
2. **Save Article**, then **⬆️ Publish to GitHub**. The site updates in about a minute.
