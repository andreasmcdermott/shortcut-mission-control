# SC-69 Mission Console

A toy Shortcut client built as a 1960s mission control console: a CRT, illuminated push
buttons, a caution-and-warning panel, a rotary estimate dial, and a numeric keypad for recalling
stories by number. It is a design project, not a replacement for Shortcut, but every control
does real work against the Shortcut REST API.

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

The hosted relay is public. It holds no token of its own, so it gives nobody access to a
workspace, but anyone can send their own token through it. Browsers on other sites cannot,
because the relay answers no CORS preflight.

## What the controls do

| Control                    | Key             | Action                                                             |
| -------------------------- | --------------- | ------------------------------------------------------------------ |
| MY WORK                    | `M`             | Your unfinished stories, work in flight first                      |
| ITERATIONS                 | `I`             | Active, upcoming, then recent iterations; open one for its stories |
| EPICS                      | `E`             | Epics in progress for your teams; open one for its stories         |
| SEARCH                     | `/`             | Story search using Shortcut's search operators                     |
| NEW STORY                  | `N`             | File a story in a team's default workflow state                    |
| Cursor                     | `↑` `↓` `J` `K` | Move the selection, or scroll an open story                        |
| OPEN / XMIT                | `Return`        | Open the selection, or transmit what you typed                     |
| BACK                       | `Esc`           | Go back one screen                                                 |
| PREV STATE / NEXT STATE    | `[` `]`         | Step the story through its workflow                                |
| Workflow state buttons     |                 | Move the story straight to that state                              |
| ASSIGN ME                  | `T`             | Add or remove yourself as an owner                                 |
| COMMENT                    | `C`             | Write a comment on the story                                       |
| RESYNC                     | `R`             | Reload the current screen                                          |
| EXT VIEW                   | `O`             | Open the selection in Shortcut                                     |
| ESTIMATE dial              |                 | Set the story's points from the workspace estimate scale           |
| STORY RECALL keypad        | `0`-`9`         | Key a story number, then ENTR, to open it                          |
| MASTER ALARM               | `Return`        | Reset the alarm after a fault                                      |
| PHOSPHOR / AUDIO / HOUSING |                 | Tube colour, sound effects, and light or dark cabinet              |
| EJECT                      |                 | Forget the access key and return to the boot screen                |

The controls act on the open story, or on the row under the cursor in a list. Checklist items on
a story can be clicked to tick them.

## How it works

- `src/server.ts` is a Bun server that serves the bundled page and relays `/api/v3/*` to
  `api.app.shortcut.com` (`src/proxy.ts`). The relay exists because the Shortcut API does not
  answer CORS preflight requests, so a browser cannot call it directly. It binds to `127.0.0.1`
  and relays only `GET`, `POST`, and `PUT`.
- The access key lives in the browser's `localStorage` and is sent with each request. The server
  never stores it.
- `src/store.ts` holds all console state and behaviour, with no React in it. `src/api/sim.ts` is
  an in-memory stand-in for the API, used by the simulation and by the tests.
- `src/hardware.tsx` is the physical kit (buttons, lamps, readouts, meter, dial, switches).
  `src/screens.tsx` is what the tube shows. The layout is drawn on a fixed 160 x 100 grid that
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
- There is no polling. Press RESYNC to see changes made elsewhere.
