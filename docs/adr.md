# Architecture Decision Records — FlyFree Glide

Only the "why" goes here — not what the code does, but why this approach was chosen, what was tried and rejected, and what would break if changed.

---

## X text injection

### Adopted: ClipboardEvent + Object.defineProperty

React reads `event.clipboardData.getData('text/plain')` from the `paste` event to update its internal state, which activates the post button.

```ts
const event = new ClipboardEvent('paste', { clipboardData: dt, ... })
Object.defineProperty(event, 'clipboardData', { get: () => dt })
textarea.dispatchEvent(event)
```

`Object.defineProperty` is required because Firefox ignores the `clipboardData` option in the ClipboardEvent constructor — the property is never set as an own property, so defining a getter on the instance makes it work consistently across both browsers. Chrome also accepts `defineProperty` without issue (the catch branch never actually runs).

### Rejected alternatives

| Approach | Reason |
|---|---|
| InputEvent (innerHTML mutation) | DOM changes but React's internal state is not updated; post button stays disabled |
| execCommand('insertText') | Duplicates content on multiline text |
| navigator.clipboard + execCommand('paste') | execCommand('paste') cannot be called from a content script |
| ClipboardEvent without defineProperty | Firefox gets an empty clipboardData, so React reads an empty string |

### What would break this

- X changes React's paste handler
- The `[data-testid="tweetTextarea_0"]` selector changes

---

## X image injection

### Adopted: Object.defineProperty + change event

`input.files` is read-only and cannot be assigned directly. The workaround is to override it with `Object.defineProperty` and then dispatch a `change` event.

```ts
Object.defineProperty(input, 'files', { value: dt.files, writable: true, configurable: true })
input.dispatchEvent(new Event('change', { bubbles: true }))
```

### Rejected alternatives

| Approach | Reason |
|---|---|
| DragEvent (drag and drop) | Firefox's React handler on x.com does not process drop events |
| ClipboardEvent paste (image) | Untested, but expected to hit the same empty clipboardData issue as text on Firefox |

### What would break this

- The `[data-testid="fileInput"]` / `input[type="file"]` selector changes

---

## X alt injection

### Adopted: route editor + native value setter + structural nav

Alt text has no API — it is set by driving X's image editor. `altTextWrapper`
(`<a href="/compose/post/media">`) opens the editor directly on the ALT tab (SPA navigation;
the compose view stays mounted behind it).

The alt field is a plain `<textarea>`, so value injection uses the React-controlled-input
technique — native value setter + `input` event — not the ClipboardEvent used for the tweet box.

```ts
const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set
setter?.call(el, value)
el.dispatchEvent(new Event('input', { bubbles: true }))
```

Multiple images are one editor carousel: navigate with "Next image", wait for `altTextInput`
to remount, set each, then `endEditingButton` commits all and `app-bar-back` returns.

### Rejected alternatives

| Approach | Reason |
|---|---|
| ClipboardEvent paste (as for text) | alt is a plain `<textarea>`; a synthetic paste inserts nothing |
| `input.value = x` directly | React's value tracker is bypassed; onChange never fires, Save stays disabled |
| `[aria-label="Next image"]` for the nav button | aria-label is localized — breaks on non-English X |
| `document.querySelector` for editor controls | the compose carousel (`ScrollSnap-next`) stays in the DOM during editing and gets grabbed instead |

### Locale-independent next-image button

"Next image" has no testid and a localized aria-label. It is found structurally: within the
editor header (the ancestor of Save that also contains `app-bar-back`), the order is
`[app-bar-back, Previous image, Next image, Save]`, so the button immediately before
`endEditingButton` is Next image — see `altNextImageButton()`. To re-derive after an X change:

```js
const save = document.querySelector('[data-testid="endEditingButton"]')
const back = document.querySelector('[data-testid="app-bar-back"]')
let h = save; while (h && !h.contains(back)) h = h.parentElement
;[...h.querySelectorAll('button')].forEach((b, i) => console.log(i, b.getAttribute('data-testid'), b.getAttribute('aria-label')))
```

### What would break this

- testid changes: `altTextWrapper` / `altTextInput` / `endEditingButton` / `app-bar-back`
- editor header button order changes (re-check `altNextImageButton()`)
- the editor stops being a route, or compose unmounts during editing (scoping assumes both coexist)
- React stops updating on the `input` event for the alt textarea

### Alt length

One alt value is sent to both platforms. The field is capped at 1000 (X's limit; Bluesky allows 2000), so the shared value never exceeds X's.

---

## Injection order and error isolation

### Text before image

Text injection (ClipboardEvent) focuses the compose area. Without this step, the file input does not appear in the DOM on `x.com/home`, causing image injection to time out. On `/compose/post` the order matters less, but the current order is preserved for consistency.

### Separate try-catch blocks

Wrapping both injections in a single try-catch would cause image injection to be skipped whenever text injection fails. Keeping them independent lets each succeed or fail on its own.

---

## Content script world split

| Script | World | Reason |
|---|---|---|
| content/index.ts | isolated | `browser.runtime.sendMessage` is only available in the isolated world |
| injector.content/index.ts | MAIN | ClipboardEvent must be dispatched from the MAIN world to reach React's handlers |

Data flows from isolated → MAIN via `window.postMessage`.

---

## Firefox MV3

Firefox MV2 does not have `browser.action` (the toolbar button API) — MV2 uses `browserAction`, which WXT's polyfill does not cover. Firefox has supported MV3 since version 109, so building with MV3 resolves this.

Both `dev:firefox` and `build:firefox` require the `--mv3` flag. Omitting it from either command causes the extension to fail to start on Firefox.

---

## E2E testing and fixture update mode

### Problem

E2E tests that hit real x.com require an X account, are slow, flaky, and cannot run in CI without credentials. At the same time, x.com's DOM structure (DraftJS, React portals) is complex enough that mocking it by hand would diverge from reality quickly.

### Adopted: recorded fixture + Playwright

The approach splits into two phases:

**Phase 1 — fixture update** (`npm run test:e2e:update-fixture`)

Run once manually when x.com's DOM changes. Starts a local recording server (port 7331) and a WXT dev build with `VITE_FIXTURE_UPDATE=1`. The developer performs a Dry Run via the extension on real x.com; the extension captures the DOM before/after text injection and after image injection, then POSTs it to the recording server, which generates `tests/e2e/fixtures/x-composer.html`.

**Phase 2 — E2E tests** (`npm run test:e2e`)

Playwright loads the static fixture HTML (no x.com, no account needed) and drives the built extension against it. Runs in CI on ubuntu and windows.

### Why VITE_FIXTURE_UPDATE, not VITE_RECORD_MODE

`RECORD_MODE` sounds like surveillance software and would raise concerns during browser store review. `FIXTURE_UPDATE` describes intent (updating test fixtures) without that connotation. The env var is a compile-time flag; dead code elimination removes all recording code from production builds.

### Limitations

The fixture reflects the DOM at the time it was recorded. If x.com changes its DOM structure, the fixture must be re-recorded with `npm run test:e2e:update-fixture`. The E2E tests verify that the injection logic works against the recorded structure — they do not guarantee the live x.com DOM still matches.

The fixture reproduces DOM **structure and mutations**, but not the page's React **event-handling semantics**. Whether a field accepts a synthetic `paste` vs. requires a native-setter `input` event, or whether a control coexists with a duplicate elsewhere in the DOM, can only be confirmed against live x.com — these were the two bugs the alt injection hit that the fixture initially could not surface. The alt-editor harness in `generate-fixture.mjs` is therefore hand-modeled to match observed real behavior (the alt textarea responds only to `input`; the editor header order is `[back, prev, next, save]`). The E2E then guards regressions against that model, but live verification stays the source of truth for injection behavior.

---

## hooks/ vs lib/

| Directory | What goes there |
|---|---|
| `src/hooks/` | Anything that uses SolidJS primitives (`createSignal`, `createEffect`, etc.) |
| `src/lib/` | Pure functions and type definitions with no dependency on SolidJS or the DOM |

### Decision rule

If the function can be called outside a SolidJS reactive root (e.g. in a plain unit test without `createRoot`), it belongs in `lib/`. If it cannot, it belongs in `hooks/`.

### What breaks if ignored

- Putting pure functions in `hooks/` makes it unclear whether a reactive root is needed, complicating test setup
- Putting signals in `lib/` triggers "owner not found" warnings when called outside a component
