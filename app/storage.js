// Clip storage. Only ever deletes files matching this recorder's own naming pattern.
import { mkdir, readdir, rm, stat, statfs } from 'node:fs/promises'
import path from 'node:path'

const DAY = /^\d{4}-\d{2}-\d{2}$/
const CLIP = /^\d{2}-\d{2}-\d{2}(-test)?\.mp4$/
const PART = /^\d{2}-\d{2}-\d{2}(-test)?\.part\.mp4$/
const GB = 1024 ** 3

async function list(root, pattern) {
  const out = []
  for (const d of await readdir(root, { withFileTypes: true })) {
    if (!d.isDirectory() || !DAY.test(d.name)) continue
    for (const f of await readdir(path.join(root, d.name), { withFileTypes: true })) {
      if (!f.isFile() || !pattern.test(f.name)) continue
      const file = path.join(root, d.name, f.name)
      const s = await stat(file)
      out.push({ file, size: s.size, time: s.mtimeMs })
    }
  }
  return out.sort((a, b) => a.time - b.time)
}

export async function removeStaleParts(root) {
  for (const p of await list(root, PART)) await rm(p.file)
}

export async function cleanup(root, cfg, now = Date.now()) {
  const clips = await list(root, CLIP)
  let total = clips.reduce((n, c) => n + c.size, 0)
  let removed = 0
  for (const c of clips) {
    const old = now - c.time > cfg.keepDays * 86400_000
    if (!old && total <= cfg.maxTotalGB * GB) continue
    await rm(c.file)
    total -= c.size
    removed++
  }
  return { removed, total }
}

export async function hasSpace(root, cfg) {
  const s = await statfs(root)
  return s.bavail * s.bsize >= cfg.minFreeGB * GB
}

export async function newClipPaths(root, test = false, d = new Date()) {
  const p = (n) => String(n).padStart(2, '0')
  const dir = path.join(root, `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`)
  await mkdir(dir, { recursive: true })
  const base = path.join(dir, `${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}${test ? '-test' : ''}`)
  return { part: `${base}.part.mp4`, final: `${base}.mp4` }
}
