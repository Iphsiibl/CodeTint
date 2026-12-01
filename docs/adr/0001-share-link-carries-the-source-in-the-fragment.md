# The Source travels in the URL fragment

**Status**: accepted

A share link carries the Source, the Palette and the Language in the fragment of the
URL, compressed with the platform's `CompressionStream` and written as base64url.
Nothing is sent to a server: a browser does not put a fragment on the wire. A
snippet whose fragment would exceed 32,768 characters is refused with an explicit
message rather than producing a link that fails to open.

**Why:** the tool has no backend by decision, and a link that needs no server is
also a link that cannot leak the Source to one. The cost is a hard length limit
and a link that is too long for some chat and issue fields.

**Considered Options:** a short link backed by a server (needs an account system
and a store of user code — both out of scope); storing the payload in `localStorage`
(a link would not work for the person who receives it).

**Consequences:** the fragment is not encrypted — anyone holding the link has the
Source, so the link must be treated as the code itself. The payload carries a
format version, so a future format can be told from the current one.
