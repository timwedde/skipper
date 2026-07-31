# Skipper

Skipper is a touch-friendly UI for Klipper-based printers using the Moonraker API.

## PWA Support

Skipper can be installed as a Progressive Web App. After the first successful load, the app shell is cached locally so the installed app can reopen without the Skipper web server being available.

Offline support has an important limit: printer control is still network-dependent. Moonraker HTTP and WebSocket requests are never served from cache, so each configured printer must still be reachable over the network for status, control, file access, and commands.

Use HTTPS in production, or `localhost` during development. Service workers and installability require a secure context.

## Setup

```sh
bun install
```

## Development

```sh
bun dev
```

## Production Build

```sh
bun run build
```

Set `VITE_BASE_PATH` when deploying below a domain subpath. The value must begin
and end with `/`:

```sh
VITE_BASE_PATH=/skipper/ bun run build
```

## GitHub Pages

The GitHub Actions workflow in `.github/workflows/deploy-pages.yml` builds and
deploys `master` to:

```text
https://timwedde.github.io/skipper/
```

To enable it, open the repository on GitHub, go to **Settings → Pages**, and set
**Source** to **GitHub Actions**. Push to `master` or run the workflow manually
from the **Actions** tab. The workflow also creates `404.html` from the app shell
so direct links to Vue routes work on GitHub Pages.

For printers accessed from this hosted site, add its origin to Moonraker. The
origin does not include `/skipper/`:

```ini
[authorization]
cors_domains:
  https://timwedde.github.io
```

Keep any existing `cors_domains` entries when adding this one, then restart
Moonraker. The browser may ask for permission to access devices on the local
network the first time it connects.

## Moonraker CORS

When Skipper is hosted on a public domain, each Moonraker instance must allow that origin:

```ini
[authorization]
cors_domains:
  https://skipper.com
```

If you already have other `cors_domains` entries, add Skipper's origin as another entry instead of replacing the section.

Authentication does not bypass CORS; the browser must be allowed before login or API-key requests can complete.

## Linting and Formatting

```sh
bun lint
```

```sh
bun format
```
