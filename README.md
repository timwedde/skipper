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

## Linting and Formatting

```sh
bun lint
```

```sh
bun format
```
