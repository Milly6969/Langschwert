# Langschwert v8 — GitHub Pages PWA

This folder is the **website root**. Upload its contents, not the containing folder.

## Publishing with GitHub Pages

1. Sign in to GitHub and create a new repository named `langschwert`. Use **Public** to access GitHub Pages with a free account. The website is publicly accessible; only private room codes distinguish multiplayer rooms.
2. In the repository, select **Add file → Upload files**. Unzip the supplied package and upload **the contents** of this folder. Confirm `index.html`, `sw.js`, `manifest.webmanifest`, `assets/`, and the JavaScript files are at the repository top level.
3. Commit the upload. Go to **Settings → Pages → Build and deployment**. Choose **Deploy from a branch**, branch `main`, folder `/(root)`, and **Save**.
4. After GitHub reports a successful Pages deployment, open `https://YOUR-GITHUB-USERNAME.github.io/langschwert/`. Share this with the second phone.
5. On Android Chrome: open the link and use Chrome menu **Install app** (or **Add to Home screen** if offered). Repeat on the other phone.

## Multiplayer back end: Firebase

The client connects to the existing Firebase project configured in `firebase-config.js`; GitHub Pages hosts only the front-end. Before online multiplayer, confirm **Anonymous** sign-in is enabled under Firebase Authentication → Sign-in method, add `YOUR-GITHUB-USERNAME.github.io` under Authentication → Settings → Authorized domains as required, and **publish Realtime Database security rules** from the original project's `database.rules.json` (merge carefully rather than overwriting existing games). **Uploading this folder to GitHub does not publish Firebase database rules.**

## Notes

- The built-in AI and Pass & Play do not require Firebase.
- PWA offline caching includes all game art, but online multiplayer requires Internet access.
- Static site assets and JavaScript are public. Don't put secrets in this repository.
- The PWA has not yet been live-tested via GitHub Pages or with two devices.


## v11.2 fixes
- Restore illustrated manuscript parchment backgrounds to all menu buttons (text remains visible).
- Show "Two Schools · One Hall" in the bottom footer instead of underneath the animated logo.
- Slightly contract hall artwork horizontally to bring the corner tables into the frame.
- Move home menu up and finish the light sweep before the title retreats.
- Ensure game menu buttons for Home, concession, and controls are visible with parchment backgrounds.
- Increment visible build number in Settings and service worker cache key.
