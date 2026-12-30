# Job scanner — CLAUDE.md

Red-flag checker for job ads and freelance posts. Live: https://job-scanner.julietous.workers.dev

README.md has the structure, how to run it, the tests and the version history.

## Purpose and customer needs

Main customer confirmed by the owner on 30 Dec 2026. The rest is inferred from the docs and not yet tested with users. A change should serve the goal or a need below. If it does not, say so before building it. If it touches "Not for", ask first.

- **Goal:** help someone decide in a minute whether a job ad or freelance post deserves an application.
- **Customer:** job seekers and freelancers, especially those less used to spotting scams. The public scanner is the main product; the private `/inbox/` comes second.
- **Needs:** a clear warning with the reason; questions to ask; privacy; no account.
- **Not for:** sending ads from the public scanner to a server or an AI, or declaring an ad safe. The private `/inbox/` is separate and does use a server.
