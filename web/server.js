// Read-only web page for the recorder's clips. No dependencies.
// Video is sent exactly as stored: nothing is decoded or converted here.
import { createHmac, timingSafeEqual } from 'node:crypto'
import { open, readdir, readFile, stat } from 'node:fs/promises'
import { createServer } from 'node:http'
import path from 'node:path'
import { pipeline } from 'node:stream/promises'
import { fileURLToPath } from 'node:url'
import { checkPassword } from './password.js'

const DAY = /^\d{4}-\d{2}-\d{2}$/
const CLIP = /^\d{2}-\d{2}-\d{2}(-test)?\.mp4$/ // finished clips only, never .part.mp4
const CLIP_URL = /^\/clips\/(\d{4}-\d{2}-\d{2})\/(\d{2}-\d{2}-\d{2}(?:-test)?\.mp4)$/
const COOKIE = 'ring_clips'
const SESSION_DAYS = 30
const STATIC = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/login': ['login.html', 'text/html; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/style.css': ['style.css', 'text/css; charset=utf-8'],
}
const PUBLIC = new Set(['/login', '/style.css'])

export async function listClips(root) {
  const days = await readdir(root, { withFileTypes: true }).catch((e) => {
    if (e.code === 'ENOENT') return []
    throw e
  })
  const clips = []
  for (const d of days) {
    if (!d.isDirectory() || !DAY.test(d.name)) continue
    for (const f of await readdir(path.join(root, d.name), { withFileTypes: true })) {
      if (!f.isFile() || !CLIP.test(f.name)) continue
      // The recorder may delete an old clip while we are listing.
      const s = await stat(path.join(root, d.name, f.name)).catch(() => null)
      if (s) clips.push({ day: d.name, file: f.name, size: s.size })
    }
  }
  const key = (c) => c.day + c.file
  return clips.sort((a, b) => (key(a) < key(b) ? 1 : -1))
}

// Returns null for "send everything", false for "not satisfiable".
export function parseRange(header, size) {
  const m = /^bytes=(\d*)-(\d*)$/.exec(header ?? '')
  if (!m || (!m[1] && !m[2])) return null
  const start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]))
  const end = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1
  if (m[1] && m[2] && Number(m[2]) < start) return null
  return start < size ? { start, end } : false
}

async function readBody(req, limit = 4096) {
  let body = ''
  for await (const chunk of req.setEncoding('utf8')) {
    body += chunk
    if (body.length > limit) return null
  }
  return body
}

export async function createApp({ clipsRoot, passwordHash }) {
  const files = new Map()
  for (const [url, [name, type]] of Object.entries(STATIC)) {
    files.set(url, { type, body: await readFile(new URL(name, import.meta.url)) })
  }

  // Sessions are signed with the password hash, so changing the password signs everyone out.
  const sign = (expires) => createHmac('sha256', passwordHash).update(`session:${expires}`).digest('hex')
  const signedIn = (req) => {
    const m = new RegExp(`(?:^|; )${COOKIE}=(\\d+)\\.([0-9a-f]{64})(?:;|$)`).exec(req.headers.cookie ?? '')
    return !!m && Number(m[1]) > Date.now() && timingSafeEqual(Buffer.from(m[2]), Buffer.from(sign(m[1])))
  }
  const cookie = (value, maxAge) => `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}`
  const redirect = (res, to, headers = {}) => res.writeHead(303, { Location: to, ...headers }).end()
  const text = (res, status, message, headers = {}) =>
    res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8', ...headers }).end(message)

  // One password check at a time, and a pause after a wrong one, to slow down guessing.
  let checking = false
  async function login(req, res) {
    const body = await readBody(req)
    if (body === null) return text(res, 413, 'Too large', { Connection: 'close' })
    if (checking) return redirect(res, '/login#busy')
    checking = true
    try {
      const password = new URLSearchParams(body).get('password') ?? ''
      if (await checkPassword(password, passwordHash)) {
        const maxAge = SESSION_DAYS * 86400
        const expires = Date.now() + maxAge * 1000
        return redirect(res, '/', { 'Set-Cookie': cookie(`${expires}.${sign(expires)}`, maxAge) })
      }
      console.log(`Wrong password from ${req.socket.remoteAddress}`)
      await new Promise((r) => setTimeout(r, 1000))
    } finally {
      checking = false
    }
    redirect(res, '/login#wrong')
  }

  async function sendClip(req, res, day, name, download) {
    const handle = await open(path.join(clipsRoot, day, name)).catch(() => null)
    if (!handle) return text(res, 404, 'This clip no longer exists')
    try {
      const { size } = await handle.stat()
      const range = parseRange(req.headers.range, size)
      if (range === false) return text(res, 416, 'Bad range', { 'Content-Range': `bytes */${size}` })
      const { start, end } = range ?? { start: 0, end: size - 1 }
      const headers = {
        'Content-Type': 'video/mp4',
        'Content-Length': end - start + 1,
        'Accept-Ranges': 'bytes',
        'Cache-Control': 'private, max-age=3600',
      }
      if (range) headers['Content-Range'] = `bytes ${start}-${end}/${size}`
      if (download) headers['Content-Disposition'] = `attachment; filename="ring-${day}_${name}"`
      res.writeHead(range ? 206 : 200, headers)
      if (req.method === 'HEAD' || size === 0) return res.end()
      await pipeline(handle.createReadStream({ start, end, autoClose: false }), res)
    } finally {
      await handle.close()
    }
  }

  async function handle(req, res) {
    res.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'")
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'same-origin')
    res.setHeader('Cache-Control', 'no-store')
    const [url, query] = req.url.split('?')

    if (req.method === 'POST') {
      if (url === '/login') return login(req, res)
      if (url === '/logout') return redirect(res, '/login', { 'Set-Cookie': cookie('', 0) })
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') return text(res, 405, 'Not allowed', { Connection: 'close' })

    if (!PUBLIC.has(url) && !signedIn(req)) {
      return url === '/' ? redirect(res, '/login') : text(res, 401, 'Sign in first')
    }
    const file = files.get(url)
    if (file) return res.writeHead(200, { 'Content-Type': file.type }).end(file.body)
    if (url === '/api/clips') {
      const body = JSON.stringify(await listClips(clipsRoot))
      return res.writeHead(200, { 'Content-Type': 'application/json' }).end(body)
    }
    const clip = CLIP_URL.exec(url)
    if (clip) return sendClip(req, res, clip[1], clip[2], query === 'download')
    text(res, 404, 'Not found')
  }

  const server = createServer((req, res) => {
    handle(req, res).catch((e) => {
      // Browsers drop video requests all the time when seeking.
      if (e.code === 'ERR_STREAM_PREMATURE_CLOSE' || e.code === 'ECONNRESET') return
      console.error(`${req.method} ${req.url.split('?')[0]} failed:`, e.message)
      if (res.headersSent) res.destroy()
      else text(res, 500, 'Something went wrong')
    })
  })
  server.maxConnections = 40
  return server
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const passwordHash = await readFile(new URL('./password-hash', import.meta.url), 'utf8').catch(() => '')
  if (!/^[0-9a-f]{32}:[0-9a-f]{64}$/.test(passwordHash)) {
    console.error('No password set. Run: node set-password.js')
    process.exit(2) // the service doesn't retry on this code
  }
  const port = Number(process.env.PORT ?? 8090)
  const server = await createApp({ clipsRoot: fileURLToPath(new URL('../clips', import.meta.url)), passwordHash })
  server.listen(port, () => console.log(`Clips page on port ${port}`))
}
