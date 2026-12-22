// node recorder.js          record on motion
// node recorder.js --test   record one clip now, then exit
import { mkdir, readFile, rename, rm, stat } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { RingApi } from 'ring-client-api'
import { cleanup, hasSpace, newClipPaths, removeStaleParts } from './storage.js'
import { loadToken, saveToken } from './token.js'

process.umask(0o077)
const TEST = process.argv.includes('--test')
const MOTION = 'com.ring.pn.live-event.motion'
const cfg = JSON.parse(await readFile(new URL('./config.json', import.meta.url), 'utf8'))
const root = fileURLToPath(new URL('../clips', import.meta.url))
const log = (...a) => console.log(new Date().toLocaleString('sv'), ...a)
const mac = (s) => String(s ?? '').toLowerCase().replace(/[^0-9a-f]/g, '')

await mkdir(root, { recursive: true })
const ring = new RingApi({
  refreshToken: await loadToken(),
  ffmpegPath: '/usr/bin/ffmpeg',
  controlCenterDisplayName: 'pi-ring-recorder',
})
// Ring replaces the token regularly; writes are queued so the newest one wins.
let saving = Promise.resolve()
ring.onRefreshTokenUpdated.subscribe(({ newRefreshToken }) => {
  saving = saving.then(() => saveToken(newRefreshToken)).catch((e) => log('TOKEN SAVE FAILED:', e.message))
})

const cameras = await ring.getCameras()
const camera = cameras.find((c) => mac(c.data.device_id) === mac(cfg.cameraMac))
if (!camera) {
  log('Configured camera not found. Cameras on this account:')
  for (const c of cameras) log(` - ${c.name} (${c.model}) id ${c.data.device_id}`)
  await saving
  process.exit(2)
}
log(`Camera: ${camera.name} (${camera.model}), battery ${camera.batteryLevel ?? 'n/a'}%`)

const wait = (ms) => new Promise((r) => setTimeout(r, ms))

async function record(test) {
  if (!(await hasSpace(root, cfg))) return log('Skipped: SD card is low on space'), false
  const { part, final } = await newClipPaths(root, test)
  let session, expired = false
  const work = (async () => {
    session = await camera.startLiveCall()
    if (expired) return session.stop()
    const ended = new Promise((r) => session.onCallEnded.subscribe(r))
    await session.startTranscoding({
      // Fragmented MP4 stays playable even if the stream drops part-way.
      output: ['-t', String(cfg.clipSeconds), '-movflags', '+frag_keyframe+empty_moov+default_base_moof', '-f', 'mp4', part],
    })
    await ended
  })()
  work.catch(() => {})
  const limit = wait((cfg.clipSeconds + 30) * 1000).then(() => { expired = true })
  try {
    await Promise.race([work, limit])
  } finally {
    session?.stop() // never leave the camera streaming: it drains the battery
  }
  await wait(1500) // let ffmpeg finish writing
  const size = (await stat(part).catch(() => null))?.size ?? 0
  if (size < 50_000) {
    await rm(part, { force: true })
    log(`No usable video (${size} bytes)`)
    return false
  }
  await rename(part, final)
  log(`Saved ${final} (${(size / 1048576).toFixed(1)} MB)`)
  return true
}

if (TEST) {
  const ok = await record(true).catch((e) => (log('Recording failed:', e.message), false))
  await saving
  process.exit(ok ? 0 : 1)
}

let busy = false, readyAt = 0
camera.onNewNotification.subscribe(async (n) => {
  if (n.android_config?.category !== MOTION || busy || Date.now() < readyAt) return
  busy = true
  log('Motion')
  try {
    await cleanup(root, cfg)
    await record(false)
  } catch (e) {
    log('Recording failed:', e.message)
  } finally {
    readyAt = Date.now() + cfg.cooldownSeconds * 1000
    busy = false
  }
})
const tidy = () => cleanup(root, cfg).then((r) => r.removed && log(`Deleted ${r.removed} old clips`)).catch((e) => log('Cleanup failed:', e.message))
await removeStaleParts(root)
await tidy()
setInterval(tidy, 3600_000)
for (const s of ['SIGTERM', 'SIGINT']) process.on(s, async () => { await saving; ring.disconnect(); process.exit(0) })
log('Waiting for motion')
