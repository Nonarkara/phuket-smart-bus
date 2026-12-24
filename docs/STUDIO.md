# Running the system on the Mac Studio

Everything lives on the 7 TB drive: `/Volumes/Data/Projects/phuket/smart-bus`. Nothing is created on the Studio's internal SSD.

**What this is.** The public site, the live bus relay and the day-by-day record all run on Cloudflare, and they keep running whether or not the Studio is on. The Studio runs a second copy of the server and worker beside them (the Express backend in `server/`). It does not replace the cloud. If you later want the Studio to be the only home, that is a separate decision (it needs a tunnel and the collector moved over).

**Secrets.** Never put a token on GitHub. They go in `.env` on the drive (ignored by git). Copy `.env.example` to `.env`, and fill `SMARTBUS_BEARER_TOKEN` and `PKSB_INGEST_API_KEY` only if you set `DATA_MODE=live`. Demo mode (the default) needs neither.

## First time (Terminal, paste one line at a time)

1. `cd /Volumes/Data/Projects/phuket/smart-bus`
2. `git fetch origin && git checkout main && git pull`
3. `node -v` — must say v22 or higher. If not, install it: `brew install node@22`
4. `npm ci`
5. `npm run build`
6. Test by hand: `bash scripts/studio/start.sh` then open http://localhost:3001 in a browser. Press Control-C to stop.

## Start automatically, and after a reboot

1. `cp scripts/studio/org.nonarkara.phuket-smart-bus.plist ~/Library/LaunchAgents/`
2. `launchctl load ~/Library/LaunchAgents/org.nonarkara.phuket-smart-bus.plist`

It now starts at login and restarts itself if it stops. Log in as the Studio's user after a reboot (or turn on automatic login in System Settings > Users & Groups), otherwise it waits.

Check: `curl http://localhost:3001/health/live`
Logs: `/Volumes/Data/Projects/phuket/smart-bus/studio-logs/`
Stop: `launchctl unload ~/Library/LaunchAgents/org.nonarkara.phuket-smart-bus.plist`

## If the drive is missing

`start.sh` prints "The 7 TB drive is not mounted" and stops. Nothing is written to the internal SSD. Plug the drive in, then run `launchctl kickstart -k gui/$(id -u)/org.nonarkara.phuket-smart-bus`.

## Keeping it awake

System Settings > Energy: turn on "Prevent automatic sleeping when the display is off" and "Start up automatically after a power failure".

## Updating

`cd /Volumes/Data/Projects/phuket/smart-bus && git pull && npm ci && npm run build`, then the kickstart line above.

## Security note

The ingest and demand-request routes need `PKSB_INGEST_API_KEY` as a bearer token. Without it set, they answer 503. The server listens on every network address on port 3001; keep the Studio's router from forwarding that port to the internet.
