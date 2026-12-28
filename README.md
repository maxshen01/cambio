# Cambio

Cambio is a four-player memory card game. Remember your facedown cards, swap high cards for lower ones and race to match the discard pile. The React/Vite client connects to a Node.js server over Socket.IO. The server keeps one shared room in memory and controls which cards each player can see.

## Quick start

Install [Node.js and npm](code/Development.md#stack-and-setup). Run these commands in two PowerShell terminals, each starting at the repository root.

**Server** (an empty local `.env` uses the defaults)

```powershell
Set-Location code/server
npm.cmd install
if (!(Test-Path .env)) { New-Item .env -ItemType File }
npm.cmd start
```

**Client**

```powershell
Set-Location code/client
npm.cmd install
npm.cmd run dev
```

Open the URL Vite prints (usually `http://localhost:5173`) in four tabs. Join with different names and ready all four players. Memorize your bottom two cards, then ready up again to begin.

## Where to look

- [Implementation](IMPLEMENTATION.md) describes playable features, limitations and automated coverage.
- [Development](code/Development.md) covers setup, diagnostics, [manual gameplay checks](code/Development.md#manual-gameplay-checks) and [verification commands](code/Development.md#commands-and-checks). See also the [client](code/client/README.md) and [server](code/server/README.md) guides.
- [MVP](project-managment/MVP.md), [Game Rules](project-managment/Game%20Rules.md) and [UI Rules](project-managment/designs/UI%20Rules.md) describe the intended game. [Test Scenarios](project-managment/Test%20Scenarios.md) defines acceptance criteria.
- [Game Data Model](project-managment/Game%20Data%20Model.md) and [Events Contract](project-managment/Events%20Contract.md) describe the intended state and protocol.
- [GitHub issues](https://github.com/maxshen01/cambio/issues) track planned work, decisions and progress.
