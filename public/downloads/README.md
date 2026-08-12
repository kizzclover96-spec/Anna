# Desktop installer goes here

The "Bring Anna to desktop" fallback link in the app points at:

```
/downloads/anna-companion-setup.exe
```

Vite serves everything in `public/` as-is at the site root, so whatever
file you put in this folder with that exact name is what people will
download.

## How to produce that file

From your own Windows machine (this has to be built on Windows — it
can't be produced from this chat):

```powershell
cd desktop
npm install
npm run dist
```

That creates an installer at:

```
desktop/dist/Anna Companion Setup 1.0.0.exe
```

Copy (and rename) that file into this folder:

```powershell
copy "desktop\dist\Anna Companion Setup 1.0.0.exe" "public\downloads\anna-companion-setup.exe"
```

## Keeping it updated

Every time you change the desktop app and want a new version live,
re-run `npm run dist` and repeat the copy step. There's nothing
automatic wiring this together — it's a manual step until you set up
a proper release pipeline.

## Note on Windows SmartScreen

Since this installer isn't signed with a purchased code-signing
certificate, Windows will show an "Unrecognized app" warning the first
time someone runs it. They'll need to click "More info" → "Run
anyway." This is normal for small/independent apps and goes away once
(if) you get the app code-signed.
