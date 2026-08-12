# Anna — Form Fill (browser extension)

A separate package from the main Vite app — a Chrome extension
(Manifest V3), loaded independently. It's what actually fills fields
on a real page; the web app's screen-share flow can only look and
suggest.

## Load it

1. `chrome://extensions`
2. Enable **Developer mode** (top right)
3. **Load unpacked** → select this `extension/` folder
4. Note the extension's ID shown on its card — put it in the web
   app's `.env` as `VITE_ANNA_EXTENSION_ID` (see the repo root's
   `.env.example`)
5. Click the Anna icon → **Set up your info & API key** → add a
   Gemini API key (your profile fields here are optional now — see
   "One Anna" below)

## Use it

Open any page with a form, click the Anna icon, click **Fill this
page**.

## One Anna, not two

The web app is the source of truth for who the user is — the
extension doesn't maintain a separate identity. Whenever the profile
is saved, or files are saved permanently in the workspace, the web app
pushes them to the extension via `chrome.runtime.sendMessage` to the
extension ID, which only works because the extension's manifest
explicitly allows that origin (`externally_connectable`).

```
Anna Web App                              Extension
─────────────                             ─────────
saveProfile() / persistFiles()
        │
        ▼
syncToExtension()  ──────────────────►  onMessageExternal
 { profile, files }                       stores into
                                           chrome.storage.local
```

This is one-way and best-effort:

- If the extension isn't installed, or `VITE_ANNA_EXTENSION_ID` isn't
  set, `syncToExtension()` just quietly resolves `false` — nothing in
  the app treats that as an error.
- Only **text** file content is sent (files created/edited directly
  in the workspace). Real binary files (PDF/image) are listed by name
  so the extension knows they exist, but their bytes stay local to
  that tab — same boundary as everywhere else this limitation shows
  up in the project.
- The options page still has manual profile fields — a fallback for
  when the web app isn't open, or an explicit override. Saving there
  overwrites whatever was synced, so treat it as one or the other,
  not both at once.

## Anna's browser hands

Gemini doesn't get to run arbitrary JavaScript on the page — it plans
a list of typed actions, and the extension is the only thing that
executes them:

```ts
type BrowserAction =
  | { type: "fill";   field: string; value: string }               // text/textarea
  | { type: "select"; field: string; value: string }               // dropdown
  | { type: "check";  field: string; checked: boolean }            // one checkbox
  | { type: "choose"; field: string; optionId: string }            // one radio group
  | { type: "upload"; field: string; fileId: string };             // file input
```

`fill` and `select` apply immediately — getting a text field wrong
costs nothing, the user just retypes it. `check`, `choose`, and
`upload` always stop in the popup for an explicit yes first: Anna
shows what she'd do ("Check 'I accept the terms and conditions'",
"Upload passport.pdf to Upload ID") with an unchecked box next to
each, and only touches the page once you tick it and hit **Apply
selected**. Nothing here guesses at how "consequential" a given
checkbox is — the rule is simpler and more predictable than that:
these three action types are reviewed every time, full stop.

```
popup.js
  │ 1. injects scanFormFieldsInPage() into the active tab
  ▼
scanFormFieldsInPage()                    runs INSIDE the page
  │ finds text/select/textarea, checkboxes, grouped radios, and file
  │ inputs; tags each with data-anna-field-id; returns field
  │ descriptors (label, kind, options, current checked state, …)
  ▼
popup.js
  │ 2. sends fields to background.js
  ▼
background.js
  │ 3. calls Gemini with the fields + synced profile + authorized
  │    files, gets back a BrowserAction[]
  ▼
popup.js
  │ 4. splits actions: fill/select → inject immediately
  │              check/choose/upload → render for review
  │ 5. (on "Apply selected") injects only the approved ones
  ▼
applyAutoActionsInPage() / applyConfirmedActionsInPage()   IN the page
     sets values, dispatches input/change events, checks/unchecks
     boxes, selects radios, and — for uploads — builds a real File
     and assigns it via the DataTransfer API (the one script-legal
     way to populate a file input; nothing here bypasses browser
     file-picker security)
```

## Known limitations

- File uploads only work for files whose content synced as text (see
  "One Anna" above) — a real PDF passport scan still needs to be
  picked by hand in the file dialog. Getting binary bytes into the
  sync payload safely is the natural next step if this matters to you.
- Only plain `input`/`select`/`textarea`/checkbox/radio/file fields
  are scanned. Custom component libraries that don't use real form
  elements under the hood (a lot of React design systems) won't be
  picked up — they'd need their own detection logic.
- Fields inside a same-origin `<iframe>` aren't scanned. Cross-origin
  iframes (common for embedded payment/identity forms) are worth
  handling deliberately given they usually involve someone else's
  security boundary — not blindly extended to for now.
- The sync payload is a single message, not a live connection — if
  you save a file in the workspace while the extension's popup is
  already open, it won't see the update until the next time you click
  "Fill this page" (which re-reads `chrome.storage.local` fresh).

## Landing point for phone → PC transfers

This is the other half of the Anna Device Network (see the main
repo's `supabase/schema.sql` and `src/devices.ts`/`src/deviceFiles.ts`).
A phone (or any other device) sends a file by uploading it to Supabase
Storage and dropping a row in `device_files` addressed to this PC's
device ID. A browser tab alone can't reach out and write that file to
disk — this extension is what actually can.

### Setup

1. In `extension/manifest.json`, replace `YOUR_PROJECT_REF` in
   `host_permissions` with your real Supabase project ref (from your
   project URL, `https://<ref>.supabase.co`). This is a static JSON
   file — it can't read an env var, so this edit is manual.
2. Sign into the Anna web app's Settings → Connect device. That push
   (`ANNA_SYNC` with a `device` payload) is what gives this extension
   the Supabase URL, anon key, and a live access token — nothing here
   needs its own separate sign-in.
3. Send a file to this device's ID from another signed-in device.

### How it lands

```
chrome.alarms                              every 1 minute
  │                                         (or immediately after a
  ▼                                          fresh sync, or the
checkForIncomingFiles()                      popup's "Check now")
  │  GET .../rest/v1/device_files
  │    ?destination_device=eq.<this device's row id>
  │    &status=eq.pending
  ▼
for each pending file:
  │  POST .../storage/v1/object/sign/anna-files/<path>
  │    → a short-lived signed download URL
  ▼
chrome.downloads.download({ url, filename: "Anna/<name>" })
  │
  ▼
PATCH .../rest/v1/device_files?id=eq.<id>  { status: "delivered" }
```

Straight REST over `fetch`, not the `supabase-js` client — this
package has no bundler, so a browser-ready UMD build would have to be
committed as a binary blob, and that's worse than a handful of plain
HTTP calls the extension already knows how to make (see how
`background.js` talks to Gemini the same way).

### Landing-point limitations, specifically

- **Files are marked "delivered" the moment the download starts, not
  once it finishes.** `chrome.downloads` doesn't guarantee this
  service worker survives long enough to hear about completion later
  — MV3 service workers can be killed and restarted at any time. A
  download that's canceled or fails after that point won't retry on
  its own; you'd need to re-send it.
- **The access token goes stale.** It's only as fresh as the last
  time the web app synced it (roughly hourly, whenever Supabase
  auto-refreshes the session in that tab). If a check comes back
  "unauthorized," reopening the web app resyncs it — the extension's
  own popup will say exactly that.
- **Every file lands in `Downloads/Anna/`**, not wherever you'd
  actually want it — Chrome's `downloads` API can't target an
  arbitrary folder without `saveAs: true` prompting the user every
  time, so this trades precision for not interrupting you constantly.
