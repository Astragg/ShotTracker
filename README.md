# ShotTracker

A mobile-first Progressive Web App for tracking basketball shooting practice. Fully static, offline-capable, installable to the home screen. No frameworks, no build step, no server.

## Files

- `index.html` — app shell / all screens
- `styles.css` — dark-mode sports styling
- `app.js` — IndexedDB storage, navigation, tracking, stats, heatmap
- `manifest.json` — PWA manifest (home-screen install)
- `service-worker.js` — offline caching
- `icon.svg` — app icon

## Run locally

Because it uses a service worker and IndexedDB, open it over HTTP (not `file://`). Any static server works, e.g.:

```
python3 -m http.server 8000
```

Then visit `http://localhost:8000`.

## Deploy to GitHub Pages

1. Create a repo and upload all files to the root (keep the file names as-is).
2. In **Settings → Pages**, set the source to your branch (e.g. `main`) and folder `/ (root)`.
3. Open the published URL on your phone and tap **Add to Home Screen**.

All paths are relative, so it works whether the site is served from the domain root or a `/repo-name/` subpath.

## How it works

Home → pick a shot type → pick a location → tap the giant **MAKE** / **MISS** buttons. Every tap saves instantly to IndexedDB as a session (date, time, shot type, location, makes, attempts, percentage, longest streak). Review your **History**, **Statistics**, and a court **Heatmap** any time.
