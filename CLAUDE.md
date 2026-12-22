# Ring recorder

> **Decommissioned 2026-12-23.** Both services and `/home/tt/ring-recorder` (including all clips, the login token and the private Node) were removed from the Pi. The code remains only in this repo. Everything below describes the setup as it was.
>
> **Why:** clips missed the motion. Over 31 clips, video started 4.4-6.7 seconds (average 5.2) after Ring's alert arrived, plus the unmeasured alert delay, so the subject had usually left the frame.
>
> User lingering (`Linger=yes`) was left on, because Raspberry Pi Connect also runs as a user service.

Records motion clips from the user's Ring Stick Up Cam to their own Raspberry Pi, so they don't need a Ring subscription for video recording. Set up and confirmed working on 2026-12-22.

`ring-recorder-guide.md` is the user's command reference (operations, settings, troubleshooting, removal). Keep it in step with any change to the recorder.

## Current state

- The recorder is live on the Pi as a systemd **user** service, enabled at boot (`Linger=yes`).
- Real motion triggered a saved clip, and the user confirmed it works.
- This repo is the home for the whole project. `app/` is a copy of the code in `/home/tt/ring-recorder/app` on the Pi, without the login token or `node_modules`.
- **Nothing syncs automatically.** After editing `app/` here, copy the changed files to the Pi with `scp` and restart the service. If `config.json` was edited on the Pi, copy it back here.
- The docs and `app/` were not committed when written.

## Devices

| Device | Details |
|---|---|
| Camera | "Front", Ring Stick Up Cam, battery model, `192.168.0.202`, MAC `00:B4:63:8B:FB:FF`. Battery was 87% on 2026-12-22 |
| Pi | Raspberry Pi 2 Model B, `192.168.0.65`, hostname `lennox65pi`, user `tt`, Raspbian 12, armv7l, 921 MB RAM, 29 GB SD card (16 GB free) |
| User's PC | Windows 10, PowerShell 7. SSH key login to the Pi works: `ssh tt@192.168.0.65` |

The Pi also runs **Pi-hole, the home's DNS**, plus Transmission and CUPS. Don't disrupt them. After changes, check that `systemctl is-active pihole-FTL` says `active`.

## How it works

Ring's cloud sends a motion notification, the Pi opens a live stream through the unofficial `ring-client-api`, and ffmpeg saves it. Video is copied without re-encoding; audio becomes AAC. The camera has no usable local access: SSH, telnet, web and RTSP ports all refused connections.

Layout of `/home/tt/ring-recorder` on the Pi:

| Path | Purpose |
|---|---|
| `node/` | Private Node 22.24.0. The library needs 22.19+; the system's Node 20.19.1 is left alone |
| `app/recorder.js` | Main program. `--test` records one clip and exits |
| `app/storage.js` | Clip naming, retention and free-space check |
| `app/storage.test.js` | Tests for the above, including that clean-up deletes only the recorder's own clips |
| `app/token.js`, `app/login.js` | Token storage and interactive Ring login |
| `app/config.json` | Settings |
| `app/ring-recorder.service` | Source copy of the unit; the active one is in `~/.config/systemd/user/` |
| `app/refresh-token` | **Secret**: gives access to the user's Ring account |
| `clips/YYYY-MM-DD/HH-MM-SS.mp4` | Recordings. `-test` marks test clips; `.part.mp4` is one in progress |

Settings: 30-second clips, 60-second cooldown, keep 14 days, 5 GB total cap, skip recording below 3 GB free.

`ring-client-api` is pinned to 15.0.1 and uses the system's `/usr/bin/ffmpeg`.

## Clips web page (`web/`)

Installed on the Pi and running since 2026-12-22, enabled at boot. A read-only page on port 8090 for listing, playing and downloading clips. It goes in `/home/tt/ring-recorder/web` and runs as its own user service, `ring-clips-web`. Install steps are in the guide.

- No dependencies. Clips are sent as stored: don't add transcoding or bulk thumbnails, the Pi 2 is too slow.
- It runs under Node's `--permission`, limited to reading `web/` and `clips/`, so it can't write or read `refresh-token`. Keep those flags.
- `web/password-hash` is created on the Pi by `set-password.js` (run by the user) and is git-ignored. Changing it invalidates all sessions.
- `MemoryMax` in the unit has no effect on this Pi (systemd reports no memory accounting). Measured use was about 50 MB. `--max-old-space-size=64` limits the JavaScript heap either way.
- Tests: `node --test server.test.js` in `web/`.

## Things to know when changing it

- Never print, copy or commit `refresh-token`, and never commit clips. The user does the Ring login themselves.
- Ring replaces the token regularly and `recorder.js` saves each new one. **Stop the service before running `--test` or `login.js`**, so two processes don't clash over it.
- `record()` always stops the session, with a time limit of clip length + 30 seconds. Keep that: a stream left open drains the camera's battery.
- Clips are fragmented MP4 so they still play if the stream drops.
- Over non-interactive SSH, `systemctl --user` worked in testing; the install script also set `XDG_RUNTIME_DIR=/run/user/$(id -u)`.
- To use the private Node: `PATH=~/ring-recorder/node/bin:$PATH`. Run tests in `app/` with `node --test storage.test.js`.
- `sudo` on the Pi may ask for a password, so give the user those commands to run.

## Known issues and limits

- **Missed start:** connecting took about 6-7 seconds in the test, plus Ring's alert delay. The user accepts losing the first few seconds.
- **Damaged frames:** the test clip had at least one H.264 decode error, probably from packet loss. The user didn't report a visible problem.
- **Pi power:** it first showed low voltage (`throttled=0x50005`). After a power change and reboot it read `0x50000`: one dip of about 2 seconds, almost certainly during startup, and none in a 24-second load test. The supply discussed was 5V 1.8A, which is the recommended rating for a Pi 2B.
- **npm audit:** one high-severity `tar` warning remains. Only `ffmpeg-for-homebridge`'s install script loads it, not the recorder. `npm audit fix` didn't clear it.
- **Slow pings to the camera** (500-1000 ms) and occasional no-replies are probably Wi-Fi power saving, not a fault.
- **No alert if recording stops**, and the SD card holds the only copy of the clips.

## Not done yet

- Confirm the service comes back after a real reboot.
- Check the camera's battery about a week after setup. If it's dropping fast, raise `cooldownSeconds` or reduce motion sensitivity in the Ring app.
- Offered, not requested so far: a daily copy of clips to the PC, and an alert if the recorder stops.

## Privacy

These docs contain the home network's addresses, a username and the camera's MAC address. Check whether the repo is public before pushing.
