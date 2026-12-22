import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, utimes, access, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { cleanup, hasSpace, newClipPaths, removeStaleParts } from './storage.js'
const has = (f) => access(f).then(() => true, () => false)
async function setup(t) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'ringtest-'))
  t.after(() => rm(root, { recursive: true }))
  const put = async (rel, days, size = 1000) => {
    const f = path.join(root, rel); await mkdir(path.dirname(f), { recursive: true })
    await writeFile(f, Buffer.alloc(size)); const d = new Date(Date.now() - days * 86400_000); await utimes(f, d, d); return f
  }
  return { root, put }
}
const cfg = { keepDays: 14, maxTotalGB: 5, minFreeGB: 0 }
test('deletes only old clips, never other files', async (t) => {
  const { root, put } = await setup(t)
  const old = await put('2026-01-01/10-00-00.mp4', 15), fresh = await put('2026-01-02/10-00-00.mp4', 13)
  const others = [await put('2026-01-01/holiday.mp4', 99), await put('keep/10-00-00.mp4', 99), await put('10-00-00.mp4', 99)]
  assert.equal((await cleanup(root, cfg)).removed, 1)
  assert.equal(await has(old), false); assert.equal(await has(fresh), true)
  for (const o of others) assert.equal(await has(o), true)
})
test('over the size cap, deletes oldest first', async (t) => {
  const { root, put } = await setup(t)
  const a = await put('2026-01-01/10-00-00.mp4', 3), b = await put('2026-01-01/11-00-00.mp4', 2), c = await put('2026-01-01/12-00-00.mp4', 1)
  await cleanup(root, { ...cfg, maxTotalGB: 2000 / 1024 ** 3 })
  assert.deepEqual([await has(a), await has(b), await has(c)], [false, true, true])
})
test('stale partial removal leaves clips; low space detected', async (t) => {
  const { root, put } = await setup(t)
  const p = await put('2026-01-01/10-00-00.part.mp4', 0), c = await put('2026-01-01/10-00-00.mp4', 0)
  await removeStaleParts(root)
  assert.deepEqual([await has(p), await has(c)], [false, true])
  assert.equal(await hasSpace(root, { minFreeGB: 1e6 }), false); assert.equal(await hasSpace(root, cfg), true)
})
test('generated names are recognised by cleanup', async (t) => {
  const { root } = await setup(t)
  for (const x of [false, true]) { const { final } = await newClipPaths(root, x); await writeFile(final, 'x'); await utimes(final, 0, 0) }
  assert.equal((await cleanup(root, cfg)).removed, 2)
})
