import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { hashPassword } from './password.js'
import { createApp, parseRange } from './server.js'

const PASSWORD = 'correct horse & 100%'
async function setup(t) {
  const base = await mkdtemp(path.join(os.tmpdir(), 'ringweb-'))
  const put = async (rel, body = '0123456789') => {
    const f = path.join(base, rel)
    await mkdir(path.dirname(f), { recursive: true })
    await writeFile(f, body)
  }
  await put('app/refresh-token', 'SECRET')
  for (const f of ['2026-01-01/10-00-00.mp4', '2026-01-02/09-00-00-test.mp4', '2026-01-02/11-00-00.mp4',
    '2026-01-02/12-00-00.part.mp4', '2026-01-02/notes.txt', 'other/10-00-00.mp4']) await put(`clips/${f}`)
  const server = await createApp({ clipsRoot: path.join(base, 'clips'), passwordHash: await hashPassword(PASSWORD) })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  t.after(async () => { server.closeAllConnections(); server.close(); await rm(base, { recursive: true }) })
  const { port } = server.address()
  // http.request sends paths as given; fetch would tidy up "..".
  const get = (p, headers = {}, method = 'GET', body) => new Promise((resolve, reject) => {
    const req = http.request({ port, host: '127.0.0.1', path: p, method, headers }, (res) => {
      let out = ''
      res.on('data', (d) => { out += d }).on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: out }))
    })
    req.on('error', reject).end(body)
  })
  const login = (password) => get('/login', {}, 'POST', new URLSearchParams({ password }).toString())
  return { get, login }
}
async function signedIn(t) {
  const { get, login } = await setup(t)
  const res = await login(PASSWORD)
  const Cookie = res.headers['set-cookie'][0].split(';')[0]
  return { get: (p, h = {}, m) => get(p, { Cookie, ...h }, m), Cookie }
}
const CLIP = '/clips/2026-01-02/11-00-00.mp4'

test('nothing is served without signing in', async (t) => {
  const { get, login } = await setup(t)
  assert.equal((await get('/')).headers.location, '/login')
  for (const p of ['/api/clips', CLIP, '/app.js']) assert.equal((await get(p)).status, 401)
  const wrong = await login('nope')
  assert.equal(wrong.headers['set-cookie'], undefined)
  assert.equal(wrong.headers.location, '/login#wrong')
  const forged = `ring_clips=${Date.now() + 1e9}.${'0'.repeat(64)}`
  assert.equal((await get('/api/clips', { Cookie: forged })).status, 401)
})
test('a changed expiry invalidates the session', async (t) => {
  const { get, Cookie } = await signedIn(t)
  assert.equal((await get('/api/clips')).status, 200)
  const later = Cookie.replace(/=\d+/, `=${Date.now() + 1e12}`)
  assert.equal((await get('/api/clips', { Cookie: later })).status, 401)
})
test('lists finished clips only, newest first', async (t) => {
  const { get } = await signedIn(t)
  const clips = JSON.parse((await get('/api/clips')).body)
  assert.deepEqual(clips.map((c) => `${c.day}/${c.file}`),
    ['2026-01-02/11-00-00.mp4', '2026-01-02/09-00-00-test.mp4', '2026-01-01/10-00-00.mp4'])
  assert.equal(clips[0].size, 10)
})
test('only clips can be fetched', async (t) => {
  const { get } = await signedIn(t)
  for (const p of ['/clips/../app/refresh-token', '/clips/%2e%2e/app/refresh-token', '/clips/2026-01-02/../../app/refresh-token',
    '/app/refresh-token', '/password-hash', '/server.js', '/clips/2026-01-02/12-00-00.part.mp4', '/clips/2026-01-02/notes.txt',
    '/clips/other/10-00-00.mp4', '/clips/2026-01-03/11-00-00.mp4']) {
    const r = await get(p)
    assert.equal(r.status, 404, p)
    assert.ok(!r.body.includes('SECRET'))
  }
  assert.equal((await get(CLIP, {}, 'DELETE')).status, 405)
})
test('ranges, HEAD and download', async (t) => {
  const { get } = await signedIn(t)
  assert.equal((await get(CLIP)).body, '0123456789')
  const part = await get(CLIP, { Range: 'bytes=2-4' })
  assert.deepEqual([part.status, part.body, part.headers['content-range']], [206, '234', 'bytes 2-4/10'])
  assert.equal((await get(CLIP, { Range: 'bytes=10-' })).status, 416)
  const head = await get(CLIP, {}, 'HEAD')
  assert.deepEqual([head.status, head.body, head.headers['content-length']], [200, '', '10'])
  assert.match((await get(`${CLIP}?download`)).headers['content-disposition'], /ring-2026-01-02_11-00-00\.mp4/)
})
test('range parsing', () => {
  assert.deepEqual(parseRange('bytes=0-', 10), { start: 0, end: 9 })
  assert.deepEqual(parseRange('bytes=-3', 10), { start: 7, end: 9 })
  assert.deepEqual(parseRange('bytes=5-99', 10), { start: 5, end: 9 })
  assert.equal(parseRange('bytes=-0', 10), false)
  for (const bad of [undefined, 'bytes=-', 'bytes=5-2', 'bytes=0-1,3-4', 'items=0-1']) assert.equal(parseRange(bad, 10), null)
})
