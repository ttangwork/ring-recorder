const $ = (id) => document.getElementById(id)
const video = $('video')
let clips = [] // newest first
let current = null

const id = (c) => `${c.day}/${c.file}`
const mb = (n) => `${(n / 1048576).toFixed(n < 10485760 ? 1 : 0)} MB`
// Names hold the Pi's local time, so show them as they are, without time zone conversion.
const time = (c) => c.file.slice(0, 8).replaceAll('-', ':')
const localDay = (d) => [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-')

function dayName(day) {
  const now = new Date()
  if (day === localDay(now)) return 'Today'
  if (day === localDay(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1))) return 'Yesterday'
  const [y, m, d] = day.split('-').map(Number)
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })
}

function el(tag, props = {}, ...children) {
  const e = Object.assign(document.createElement(tag), props)
  e.append(...children)
  return e
}

function mark() {
  for (const b of document.querySelectorAll('[data-id]')) {
    if (b.dataset.id === current) b.setAttribute('aria-current', 'true')
    else b.removeAttribute('aria-current')
  }
  const i = clips.findIndex((c) => id(c) === current)
  $('newer').disabled = i <= 0
  $('older').disabled = i < 0 || i === clips.length - 1
}

function play(clip) {
  current = id(clip)
  $('player').hidden = false
  $('now').textContent = `${dayName(clip.day)}, ${time(clip)}`
  $('download').href = `/clips/${current}?download`
  video.src = `/clips/${current}`
  video.play().catch(() => {}) // the browser may want a click on the video first
  mark()
}

function render() {
  const byDay = Map.groupBy ? Map.groupBy(clips, (c) => c.day) : clips.reduce((m, c) => m.set(c.day, [...(m.get(c.day) ?? []), c]), new Map())
  $('days').replaceChildren(...[...byDay].map(([day, list]) => {
    const items = list.map((c) => {
      const b = el('button', { className: 'clip', onclick: () => { play(c); $('player').scrollIntoView({ block: 'start' }) } },
        el('span', { className: 'time' }, time(c)),
        el('span', { className: 'meta' }, `${c.file.includes('-test') ? 'Test, ' : ''}${mb(c.size)}`))
      b.dataset.id = id(c)
      return el('li', {}, b)
    })
    const count = `${list.length} ${list.length === 1 ? 'clip' : 'clips'}`
    return el('section', {}, el('h2', {}, dayName(day), ' ', el('small', {}, count)), el('ul', {}, ...items))
  }))
  const total = clips.reduce((n, c) => n + c.size, 0)
  $('status').textContent = clips.length
    ? `${clips.length} ${clips.length === 1 ? 'clip' : 'clips'}, ${mb(total)} in total`
    : 'No clips yet. They appear here after the camera sees motion.'
  mark()
}

async function load() {
  try {
    const res = await fetch('/api/clips')
    if (res.status === 401) return location.assign('/login')
    if (!res.ok) throw new Error(res.status)
    clips = await res.json()
    render()
  } catch {
    $('status').textContent = "Couldn't load the clips. Check that the Pi is on, then reload this page."
  }
}

const step = (by) => {
  const next = clips[clips.findIndex((c) => id(c) === current) + by]
  if (next) play(next)
}
$('older').onclick = () => step(1)
$('newer').onclick = () => step(-1)
video.onerror = () => { $('now').textContent = "This clip can't be played. It may have been deleted." }
// Pick up new clips when you come back to the page, rather than polling the Pi.
document.addEventListener('visibilitychange', () => { if (!document.hidden) load() })
load()
