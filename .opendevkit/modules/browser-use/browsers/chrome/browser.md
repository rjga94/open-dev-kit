# Chrome browser integration

Use installed Google Chrome with the dedicated persistent AI profile, separate
from the user's ordinary Chrome profile. A single profile owner coordinates the
project windows. Do not launch competing browser instances against the same
profile or create a substitute profile when the owner cannot be reached.
`profile-lock.cjs` reports the lock's recorded host and process status; a
missing lock, an absent process, or a live PID alone does not establish that
the profile is safe to launch or that a CDP endpoint owns it.

Chrome DevTools Protocol target and window identifiers can distinguish windows
inside a shared context. Treat tab indexes as transient and recheck ownership
before selecting or closing a tab. A site popup may use a separate window;
associate it with its originating task without changing the project's main
window ownership.

The local popup observer must remain connected while task targets exist.
It tracks opener relationships and workers reconcile its snapshot under the
coordination lock before acting. If the observer disconnects, its history
cannot be assumed complete: stop and report the blocker. Never remove an
observer or operation lock merely because its process has exited. Observer
directory protection has not been verified on Windows; report that platform
as unverified rather than claiming the observer is ready.

The machine-storage helper checks directory modes, ownership and ACLs before
using shared storage. On Linux it requires `getfacl`; unsupported platforms or
unverifiable ACLs are blockers.

The Chrome startup helper can initialize or reattach to a verified profile
owner. After a confirmed browser and observer exit, it creates a new ownership
epoch and retains the previous observer marker. It never removes abandoned
operation locks or guesses ownership. An interrupted launch or an unverified
owner remains a blocker. The bridge uses this helper for its automatic setup;
the intended Copilot session must still verify the approved configuration.
