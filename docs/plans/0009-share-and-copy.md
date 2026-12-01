# Implementation plan — issue #9 "Share a link and copy the code"

## What the ticket asks for

- [x] A Copy button puts the analysed source on the clipboard, and the page
      says whether the copy worked. A browser without the clipboard API, or one
      that refuses the write, falls back to the old copy command and reports a
      total failure instead of showing a tick that means nothing.
- [x] A Share link puts the source and the selected palette into the URL
      fragment, and opening it in a new tab shows the same code, read as the
      same language and coloured with the same palette.
- [x] The fragment is the only place the source lives. No request carries it,
      no query string holds it, and the page takes it out of the address bar
      after reading it, so the history does not keep a second copy.
- [x] The payload is compressed with the platform's own `CompressionStream`
      and written as base64url, with an uncompressed fallback a reader can still
      decode when compression is unavailable or fails.
- [x] A snippet too large for a link is refused with an explicit message that
      names the size and the limit. No broken link is offered.
- [x] A malformed payload is a diagnostic, never a crash: the page opens, says
      what was wrong, and removes the broken fragment.
- [x] Unit tests cover the codec and the copy fallback; the browser suite
      covers the Copy button and opening a shared link in a new page.
- [x] Every new control has an English and a Chinese string, and the README
      says what the ticket delivered.

## Measured facts that shape the work

- **The link is `#s=<marker><base64url>`.** The payload is the JSON
  `{"v":1,"s":<source>,"p":<palette id>,"l":<language id>}`, encoded as UTF-8.
  The marker is `z` when the bytes were deflated and `u` when they went in
  plain, so a reader knows which form it has without guessing. Base64url is
  used without padding. The fragment is the whole carrier: a browser never
  sends it in an HTTP request, and `replaceState` removes it after the page has
  read it.
- **The cap is 32,768 characters of fragment.** Browsers accept far more, but
  the link has to survive chat clients, issue trackers and mail; 32 KiB is
  below the 64 KiB the narrowest of those handles and above any snippet worth
  sending. The cap is checked on the encoded fragment, not the source, because
  compression makes the source length a poor predictor of the link length.
- **Compression earns its place on real code and not on noise.** Measured with
  `encodeShareLink` against `https://example.test/`: an 80-character sample
  (`export function greet…`, with Chinese text and an emoji) becomes a
  183-character fragment; a 4,419-character file of repeated TypeScript
  functions becomes 559 characters, 7.9× smaller. 60,000 characters of
  incompressible text encode to a 67,466-character fragment and are refused —
  so the refusal is reachable, and an honest size limit matters more than the
  average case.
- **`navigator.clipboard` is secure-context only.** Served over plain HTTP it is
  absent; with the permission denied, `writeText` rejects. Both are normal
  browser states, so the copy path has to fall back and, if the fallback also
  fails, say so. Chromium's clipboard read in the browser test needs
  `clipboard-read`/`clipboard-write` permissions, which is itself evidence that
  the API is gated.
- **The page already has a place for this.** The formatter's bar — a button, a
  `role="status"` span and a diagnostic span — is the pattern the copy and
  share controls follow, so feedback is announced where a reader already
  expects it.
- **A language id restored from a link is untrusted input.** The payload's `l`
  is checked against `LANGUAGE_IDS` and its `p` against the palette list;
  anything else keeps the page's default rather than setting state to an id no
  palette exists for.

## The work

1. `src/share/link.ts` — new, pure. `encodeShareLink(input, baseHref)` builds
   the JSON payload, deflates it when `CompressionStream` exists (falling back
   to the plain marker when the constructor throws or the API is missing),
   base64url-encodes it, checks `MAX_FRAGMENT_LENGTH`, and puts the fragment on
   a `URL` built from `baseHref`, so the deployed path and any query string
   survive. `decodeShareFragment(fragment)` accepts the fragment with or without
   its `#`, reports `absent`, `too-large`, `malformed` or `unsupported` as
   values, and never throws. No DOM, no history, no clipboard.
2. `src/share/clipboard.ts` — new, the side-effecting half of copying. Tries
   `navigator.clipboard.writeText`, then a hidden textarea and
   `document.execCommand('copy')`, and returns either the method that worked or
   the reason both failed, with the clipboard API's own message kept.
3. `src/App.tsx` — the Copy and Share buttons in a `.share-bar` under the
   formatter bar, their status spans, the read-only link input (visible after a
   successful share, selected on focus), and a share notice for a restored or
   unreadable payload. A mount effect reads `window.location.hash` once, restores
   source, language and palette, and calls a `stripFragment` helper backed by
   `history.replaceState`. Copy and share state reset when the source, language
   or palette changes, because the old verdict and the old link describe text
   that is no longer there.
4. `src/i18n/messages.ts` — thirteen `share.*` keys in both locales, including
   the too-large message with `{length}` and `{limit}`, and one notice key per
   decode failure.
5. `src/styles.css` — `.share-bar`, `.share-url` (one line, monospace,
   horizontally scrollable) and `.share-notice` with its error variant.
6. `tests/share.test.ts` — fifteen tests over the pure codec: Unicode and emoji
   round-trip, palette and language round-trip, fragment-only URL shape, hash
   replacement, compressed and fallback paths, a compression API that throws,
   decompression absence, the size cap on both paths, and nine malformed
   payloads.
7. `tests/clipboard.test.ts` — six tests with a fake document: modern API,
   fallback when the API is missing, fallback after a permission rejection,
   honest failure when both paths refuse, a synchronous throw, and no browser
   support at all.
8. `e2e/share.spec.ts` — four browser tests: Copy reads back exactly the pasted
   source; Share produces a fragment-only link that restores source, language,
   palette and tint in a new page, with no request carrying the payload; a
   too-large snippet is refused with no link; a malformed payload is reported
   and removed.
9. `README.md` — the #9 bullet, and sharing removed from "Still to come".

## What it measured

The codec tests are the proof of the encoding, not a smoke test around it. The
compressed and fallback paths are both asserted to round-trip and to set the
`compressed` flag the other way; the fallback is also asserted not to contain
the source as readable text. The size refusal is asserted at both ends: an
incompressible 60,000-character source reports `too-large` with the length it
reached and the limit it crossed, and the uncompressed path refuses a
25,000-character source too, so the cap holds without compression as well.
Each of the nine malformed payloads (empty, unknown marker, non-base64url,
non-UTF-8, non-JSON, empty object, wrong version, non-object JSON, garbage
behind the compressed marker) returns `malformed` with a non-empty detail, and
a fragment that merely shares its `#` with another parameter still decodes.

The size numbers in the facts above come from the same module: 80 characters
of source became a 183-character fragment, 4,419 characters became 559, and
60,000 incompressible characters became 67,466 and were refused. The last one
is the point of the cap: it is reachable with text a reader might genuinely
have, and the page says so rather than handing out a link that fails to open.

The browser tests are run by the merger on the shared preview server. The Copy
test grants clipboard permissions and asserts both the visible "Copied to the
clipboard." status and the clipboard's contents; the Share test records every
request from the context, opens the link in a second page, and asserts the
source, language, palette select and `data-variant` all match, that the
fragment is gone from the address bar, and that no recorded request contains
the fragment.
