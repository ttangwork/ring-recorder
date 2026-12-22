# Ring recorder guide

> **Decommissioned 2026-12-23.** The recorder, web page and all clips were removed from the Pi, so the commands below no longer work unless it's installed again.

The Raspberry Pi at `192.168.0.65` (user `tt`) records a 30-second clip each time the "Front" Ring camera reports motion.

Run every command here in **PowerShell on your PC**. Copy the quotes exactly as shown.

## Quick reference

| To do this | Run this |
|---|---|
| Is it running? | `ssh tt@192.168.0.65 'systemctl --user status ring-recorder --no-pager'` |
| Watch it live (Ctrl+C to stop watching) | `ssh -t tt@192.168.0.65 'journalctl --user -u ring-recorder -f'` |
| Stop (until next reboot) | `ssh tt@192.168.0.65 'systemctl --user stop ring-recorder'` |
| Start | `ssh tt@192.168.0.65 'systemctl --user start ring-recorder'` |
| Restart | `ssh tt@192.168.0.65 'systemctl --user restart ring-recorder'` |
| Copy all clips to this PC | `scp -r tt@192.168.0.65:ring-recorder/clips "$HOME\Downloads\ring-clips"` |

A healthy recorder shows `active (running)`, and its log ends with `Waiting for motion` or `Saved ...`.

## Clips

Clips are stored on the Pi as `~/ring-recorder/clips/DATE/TIME.mp4`, for example `2026-12-22/16-17-15.mp4`. They are deleted after 14 days, or sooner if they pass 5 GB in total. Copy anything important to your PC.

**List the 10 newest clips**

```powershell
ssh tt@192.168.0.65 'find ~/ring-recorder/clips -name ''*.mp4'' | sort | tail -n 10'
```

**Copy one day** (change the date)

```powershell
scp -r tt@192.168.0.65:ring-recorder/clips/2026-12-22 "$HOME\Downloads\"
```

**Copy one clip and open it** (change the date and time)

```powershell
scp tt@192.168.0.65:ring-recorder/clips/2026-12-22/16-17-15.mp4 "$HOME\Downloads\"
Invoke-Item "$HOME\Downloads\16-17-15.mp4"
```

**Check the space used**

```powershell
ssh tt@192.168.0.65 'du -sh ~/ring-recorder/clips; df -h /'
```

## Watch clips in a browser

Open `http://192.168.0.65:8090` on any phone or computer on your home network. You stay signed in for 30 days.

The connection isn't encrypted, so use a password you don't use anywhere else, and don't forward port 8090 on your router.

**Install or update the page.** Run these from the `ring-recorder` folder on your PC. The second command asks you to choose a password; skip it when updating.

```powershell
scp -r web tt@192.168.0.65:ring-recorder/
ssh -t tt@192.168.0.65 'cd ~/ring-recorder/web && ../node/bin/node set-password.js'
ssh tt@192.168.0.65 'cp ~/ring-recorder/web/ring-clips-web.service ~/.config/systemd/user/ && systemctl --user daemon-reload && systemctl --user enable ring-clips-web && systemctl --user restart ring-clips-web'
```

**Change the password.** This also signs out every device.

```powershell
ssh -t tt@192.168.0.65 'cd ~/ring-recorder/web && ../node/bin/node set-password.js'
ssh tt@192.168.0.65 'systemctl --user restart ring-clips-web'
```

**If the page doesn't load, check its log**

```powershell
ssh tt@192.168.0.65 'journalctl --user -u ring-clips-web -n 30 --no-pager'
```

**Turn the page off** (recording carries on)

```powershell
ssh tt@192.168.0.65 'systemctl --user disable --now ring-clips-web'
```

## Change settings

1. Open the settings file. Save with Ctrl+O then Enter, and exit with Ctrl+X.

   ```powershell
   ssh -t tt@192.168.0.65 'nano ~/ring-recorder/app/config.json'
   ```

2. Restart the recorder (see Quick reference), then check its status.

| Setting | Now | Meaning |
|---|---|---|
| `clipSeconds` | 30 | Length of each clip |
| `cooldownSeconds` | 60 | Minimum gap after a clip. Raise it to save camera battery |
| `keepDays` | 14 | Days before a clip is deleted |
| `maxTotalGB` | 5 | Oldest clips are deleted above this total |
| `minFreeGB` | 3 | Recording is skipped if the SD card has less free space than this |
| `cameraMac` | `00:B4:63:8B:FB:FF` | Which camera to record. Change it if you replace the camera |

Lowering `keepDays` or `maxTotalGB` deletes the clips over the new limit as soon as you restart.

## Regular checks

**Weekly: look for problems.** No output means none were logged.

```powershell
ssh tt@192.168.0.65 'journalctl --user -u ring-recorder --since -7days --no-pager | grep -iE ''failed|error|skipped|no usable'''
```

Nothing alerts you if recording stops, so also check that there are recent clips. Check the camera's battery in the Ring app.

**Monthly: check the Pi's health**

```powershell
ssh tt@192.168.0.65 'vcgencmd get_throttled; vcgencmd measure_temp; uptime; free -h'
```

| Power reading | Meaning |
|---|---|
| `0x0` | No problems since the last boot |
| `0x50000` | Low voltage happened earlier but not now. Fine if it was only at startup |
| `0x50005` | Low voltage right now. Check the power supply and cable |

**Every month or two: update the Pi's software.** This also updates Pi-hole's operating system, so home internet may pause briefly.

```powershell
ssh -t tt@192.168.0.65 'sudo apt update && sudo apt upgrade'
```

## Restart or shut down the Pi

The Pi also runs Pi-hole, so websites may not load at home while it is off. Always shut it down before unplugging it.

```powershell
ssh -t tt@192.168.0.65 'sudo reboot'
ssh -t tt@192.168.0.65 'sudo shutdown -h now'
```

After it is back, check the recorder's status and Pi-hole. Pi-hole should say `active`.

```powershell
ssh tt@192.168.0.65 'systemctl is-active pihole-FTL'
```

## Troubleshooting

**Start with the log**

```powershell
ssh tt@192.168.0.65 'journalctl --user -u ring-recorder -n 30 --no-pager'
```

| What you see | What to do |
|---|---|
| Phone gets motion alerts, but no `Motion` in the log | Restart the recorder. If that doesn't help, log in to Ring again |
| No motion alerts on your phone either | Check motion detection, battery and Wi-Fi in the Ring app |
| `Recording failed` or `No usable video` now and then | Usually a weak or dropped connection. Check Device Health in the Ring app |
| `Skipped: SD card is low on space` | Copy clips off the Pi, then lower `maxTotalGB` or free up other space |
| `Configured camera not found` | Set `cameraMac` to one of the IDs listed in the log |
| Login, token or `401` errors | Log in to Ring again |
| SSH can't connect | Check the Pi has power and still has the address `192.168.0.65` |

**Log in to Ring again**

```powershell
ssh tt@192.168.0.65 'systemctl --user stop ring-recorder'
ssh -t tt@192.168.0.65 'cd ~/ring-recorder/app && ../node/bin/node login.js'
ssh tt@192.168.0.65 'systemctl --user start ring-recorder'
```

**Record a test clip now.** Stop the recorder first so the two don't clash over the Ring login.

```powershell
ssh tt@192.168.0.65 'systemctl --user stop ring-recorder'
ssh tt@192.168.0.65 'cd ~/ring-recorder/app && ../node/bin/node recorder.js --test'
ssh tt@192.168.0.65 'systemctl --user start ring-recorder'
```

## Update the Ring library

Only do this if recording stops working and a new login doesn't fix it. Ring changes its service from time to time, and the library is updated to match.

Check for a newer version (no output means you have the latest):

```powershell
ssh tt@192.168.0.65 'cd ~/ring-recorder/app && PATH=~/ring-recorder/node/bin:$PATH npm outdated'
```

Update it, then record a test clip as above:

```powershell
ssh tt@192.168.0.65 'systemctl --user stop ring-recorder'
ssh tt@192.168.0.65 'cd ~/ring-recorder/app && PATH=~/ring-recorder/node/bin:$PATH npm install --save-exact ring-client-api@latest'
```

If the new version causes trouble, go back to the original by running the update again with `@15.0.1` instead of `@latest`.

## Turn it off or remove it

**Turn off, including at boot** (use `enable --now` to turn it back on)

```powershell
ssh tt@192.168.0.65 'systemctl --user disable --now ring-recorder'
```

**Remove completely.** This permanently deletes **all clips on the Pi**, so copy any you want first. Turn off the recorder with the command above, and the web page if you installed it, then run:

```powershell
ssh tt@192.168.0.65 'rm -r ~/ring-recorder; rm -f ~/.config/systemd/user/ring-recorder.service ~/.config/systemd/user/ring-clips-web.service'
```

Then open Control Center > Authorized Devices in the Ring app and remove `pi-ring-recorder`.

## Keep private

`~/ring-recorder/app/refresh-token` on the Pi gives access to your Ring account. Don't copy or share it. If the Pi is lost or stolen, remove `pi-ring-recorder` from Authorized Devices in the Ring app and change your Ring password.
