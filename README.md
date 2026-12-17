# SC-69 Mission Console

A toy Shortcut client built as a 1960s mission control console: a CRT, illuminated push
buttons, a caution-and-warning panel, a rotary estimate dial, and a numeric keypad for recalling
stories by number. It is a design project, not a replacement for Shortcut, but every control
does real work against the Shortcut REST API.

![The console showing an iteration's stories, with its burndown on the scope](docs/console.png)

![A story open on the tube, with its links, description and checklist](docs/story.png)

## Run it

```sh
bun install
bun run start
```

Then open <http://127.0.0.1:1969>. Set `PORT` to use a different port. `bun run dev` serves the
same thing with hot reload.

At the boot screen, type a [Shortcut API token](https://app.shortcut.com/settings/account/api-tokens)
and press Return. With no token, choose **RUN THE SIMULATION** (or press the SIM button) to fly
the console against a built-in fake workspace.

## Deploy to Cloudflare

```sh
bunx wrangler login   # once
bun run deploy
```

This builds the page into `dist/` and deploys it with `src/worker.ts` as a Cloudflare Worker
named `mission-control` (see `wrangler.jsonc`), reachable at
`mission-control.<your-subdomain>.workers.dev`. Cloudflare serves the static files itself; the
Worker only runs the API relay.

### Deploy from GitHub

GitHub Actions runs [checks](.github/workflows/check.yml) on pull requests.
[Cloudflare Workers Builds](https://developers.cloudflare.com/workers/ci-cd/builds/#connect-an-existing-worker)
checks and deploys pushes to `main`. In the Cloudflare dashboard, open **Workers & Pages →
mission-control → Settings → Builds → Connect** and select the GitHub repository.
Use the repository root and let Cloudflare generate the build token. GitHub needs no
Cloudflare secrets.

| Setting | Value |
| --- | --- |
| Production branch | `main` |
| Build command | `bun run lint && bun run ts && bun test && bun run build` |
| Deploy command | `npx wrangler deploy` |
| Preview builds | Disabled |

### The public relay

The hosted relay is public, so it is kept narrow:

- It holds no token of its own. Callers send their own Shortcut token, and it is never stored.
- It relays only the calls the console makes (see `ROUTES` in `src/proxy.ts`): reading the
  member, teams, workflows, labels, iterations, epics, stories and search, and writing stories,
  comments and checklist items. Everything else is answered `404` or `405` without touching
  Shortcut.
- Request bodies are capped at 256 KB and a slow upstream is abandoned after 20 seconds.
- Each Cloudflare location applies approximate limits of 120 requests per minute per address
  and 600 across all addresses. The relay answers `429` when either limit is reached.
  See the `ratelimits` bindings in `wrangler.jsonc`.
- Browsers on other sites cannot use it, because it answers no CORS preflight.

On cost: static files are free and unmetered on Cloudflare. Only requests that reach the Worker
count, and on the Workers Free plan those stop at 100,000 a day with an error rather than a
bill. The rate limits protect Shortcut and the Worker's CPU time, but a refused request still
counts as a Worker request, so staying on the Free plan is what caps the spend.

## What the controls do

| Control                 | Key             | Action                                                             |
| ----------------------- | --------------- | ------------------------------------------------------------------ |
| MY WORK                 | `M`             | Your unfinished stories, work in flight first                      |
| ITERATIONS              | `I`             | Active, upcoming, then recent iterations; open one for its stories |
| EPICS                   | `E`             | Epics in progress for your teams; open one for its stories         |
| SEARCH                  | `/`             | Story search using Shortcut's search operators                     |
| NEW STORY               | `N`             | File a story in a team's default workflow state                    |
| Cursor                  | `↑` `↓` `J` `K` | Move the selection, or scroll an open story                        |
| OPEN / XMIT             | `Return`        | Open the selection, or transmit what you typed                     |
| BACK                    | `Esc`           | Go back one screen                                                 |
| PREV STATE / NEXT STATE | `[` `]`         | Step the story through its workflow                                |
| Workflow state buttons  |                 | Move the story straight to that state                              |
| ASSIGN ME               | `T`             | Add or remove yourself as an owner                                 |
| COMMENT                 | `C`             | Write a comment on the story                                       |
| AMEND: TITLE            | `W`             | Rewrite the story's title                                          |
| AMEND: DESCR            | `D`             | Edit the description as Markdown; `Ctrl+Return` transmits          |
| AMEND: LABELS           | `L`             | Add a label, or remove one the story has; `Tab` completes          |
| RESYNC                  | `R`             | Reload the current screen                                          |
| EXT VIEW                | `O`             | Open the selection in Shortcut                                     |
| ESTIMATE dial           |                 | Set the story's points from the workspace estimate scale           |
| STORY RECALL keypad     | `0`-`9`         | Key a story number, then ENTR, to open it                          |
| MASTER ALARM            | `Return`        | Reset the alarm after a fault                                      |
| SCOPE                   |                 | Work remaining over time for the epic or iteration in view         |
| TUBE: phosphor dial     |                 | Tube colour                                                        |
| TUBE: BRIGHT, V-HOLD    |                 | Drag, scroll or use the arrow keys; double-click to re-centre      |
| TUBE: DEGAUSS           |                 | Does what it says                                                  |
| AUDIO / HOUSING / SYNC  |                 | Sound effects, light or dark cabinet, background refresh           |
| EJECT                   |                 | Forget the access key and return to the boot screen                |

The controls act on the open story, or on the row under the cursor in a list. Checklist items on
a story can be clicked to tick them. An open story also lists its linked stories (blocks, blocked
by, duplicates, relates to), which open when clicked, and its pull requests and branches, which
open on the code host.

With SYNC on AUTO the console quietly reloads the current screen every 30 seconds, and when the
window regains focus. A background reload never raises the alarm, and it is thrown away if you
changed something while it was in flight.

The scope plots an iteration burning down from its story count against a dashed ideal line, and
an epic from its first story to now: up a step when a story is added, down a step when one is
completed. Rest the cursor on an epic or iteration and the scope fetches its stories.

## How it works

- `src/server.ts` is a Bun server that serves the bundled page and relays `/api/v3/*` to
  `api.app.shortcut.com` (`src/proxy.ts`). The relay exists because the Shortcut API does not
  answer CORS preflight requests, so a browser cannot call it directly. It binds to `127.0.0.1`
  and relays only the calls the console makes. `src/worker.ts` is the same relay as a Cloudflare
  Worker, with rate limits in front.
- The access key lives in the browser's `localStorage` and is sent with each request. The server
  never stores it.
- `src/store.ts` holds all console state and behaviour, with no React in it. `src/api/sim.ts` is
  an in-memory stand-in for the API, used by the simulation and by the tests.
- `src/hardware.tsx` is the physical kit (buttons, lamps, readouts, meter, dials, knobs,
  switches), `src/scope.tsx` the oscilloscope, and `src/burndown.ts` the arithmetic behind its
  trace. `src/screens.tsx` is what the tube shows. The layout is drawn on a fixed 160 x 100 grid that
  scales with the window, so it is meant for a desktop-sized landscape window.
- Sounds are synthesised with the Web Audio API. The two tones around every write are the
  Quindar tones that bracketed Apollo ground transmissions.

## Checks

```sh
bun test
bun run ts
bun run lint
```

## Limits

- Lists are capped rather than paged: 100 stories per search, 40 iterations, and one page of
  epics per team for up to four of your teams.
- Descriptions and comments are shown as plain text with light Markdown structure. Images,
  tables, and links are not rendered.
- The background refresh covers story lists, the epic list and the open story. The iteration
  list is large and rarely changes, so it reloads only on RESYNC.
- The API does not say when a story joined an iteration, so the scope treats every story as
  present from the iteration's first day.
- Editing covers the title, description, labels, state, owner (yourself), estimate, comments and
  checklist ticks. Story links, pull requests and branches are read-only.
