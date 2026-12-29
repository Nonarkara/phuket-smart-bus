# Running the system on the Mac Studio

Everything lives on the 7 TB drive: `/Volumes/Data/Projects/phuket/smart-bus`. The only file on the Studio's internal SSD is the launchd plist in `~/Library/LaunchAgents`.

**What this is.** The public site, the live bus relay and the day-by-day record all run on Cloudflare, and they keep running whether or not the Studio is on. The Studio runs a second copy of the server and worker beside them (the Express backend in `server/`). It does not replace the cloud. Making the Studio the only home is a separate decision (it needs a tunnel and the collector moved over).

**Where to open it.** http://localhost:3001 on the Studio itself. It sends you to http://bus.localhost:3001, because the app picks its front page by the name in the address. The research site is http://depa-usdot.localhost:3001. No other machine can open either.

**Where its buses come from.** The live buses, weather and recorded days are read from the public site (`server/services/publicRelay.ts`), so the Studio never keeps a second, different record. Without the internet those parts say they have no answer. They never fall back to simulated buses.

**Secrets.** Never put a token on GitHub. They go in `.env` on the drive (ignored by git). None is needed for the setup above.

## First time (Terminal, one line at a time)

1. `cd /Volumes/Data/Projects/phuket/smart-bus`
2. `git fetch origin && git checkout main && git pull`
3. `node -v` must say v22 or higher. If not: `brew install node@22`
4. `npm ci` (about 15 minutes on this drive)
5. `npm run build`
6. `cp scripts/studio/org.nonarkara.phuket-smart-bus.plist ~/Library/LaunchAgents/`
7. `launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/org.nonarkara.phuket-smart-bus.plist`

The first start after the Studio itself restarts can take about two minutes, because the drive is slow. Later starts take seconds.

## How it stays on

launchd runs `scripts/studio/start.mjs` at login. That starts the web server and the worker, and starts either one again two seconds after it stops. If the starter itself stops, launchd starts it again within about a minute.

It is started with node and not bash, because macOS does not let a background bash read an external drive (it fails with exit code 126).

After a power cut the Studio turns itself on, but everything that starts at login waits until somebody logs in, unless automatic login is on (System Settings > Users & Groups).

- Check: `curl http://localhost:3001/health/ready`
- Logs: `studio-logs/` (`web.log`, `worker.log`, `starter.log`). One old copy of the first two is kept at 20 MB each.
- Restart: `launchctl kickstart -k gui/$(id -u)/org.nonarkara.phuket-smart-bus`
- Stop: `launchctl bootout gui/$(id -u)/org.nonarkara.phuket-smart-bus`

If the drive is not mounted, nothing starts and nothing is written to the internal SSD. launchd tries again every minute.

## Updating

`git pull`, then `npm ci` if `package-lock.json` changed, then `npm run build`, then the restart line above. The server keeps the built pages in memory, so a new build shows only after the restart.

## Security

The server listens on `127.0.0.1` only. Before setting `HOST` to anything else or adding a tunnel, read the routes in `server/app.ts`: the ingest and demand-request routes answer 503 until `PKSB_INGEST_API_KEY` is set, and then need it as a bearer token.
