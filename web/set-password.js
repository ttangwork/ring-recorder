// Run interactively: node set-password.js   (then restart ring-clips-web)
import { rename, writeFile } from 'node:fs/promises'
import { createInterface } from 'node:readline/promises'
import { Writable } from 'node:stream'
import { hashPassword } from './password.js'

if (!process.stdin.isTTY) {
  console.error('Run this in a terminal (with ssh, use -t).')
  process.exit(1)
}
// Discard readline's output so the password isn't shown while typing.
const rl = createInterface({ input: process.stdin, output: new Writable({ write: (c, e, cb) => cb() }), terminal: true })
rl.on('SIGINT', () => { console.log(); process.exit(1) })
const ask = async (q) => {
  process.stdout.write(q)
  const a = await rl.question('')
  process.stdout.write('\n')
  return a
}
const password = await ask('New password for the clips page (8+ characters, not shown): ')
const again = await ask('Type it again: ')
rl.close()
if (password.length < 8 || password.length > 200) {
  console.error('Use 8 to 200 characters. Nothing was changed.')
  process.exit(1)
}
if (password !== again) {
  console.error("The passwords didn't match. Nothing was changed.")
  process.exit(1)
}
const file = new URL('./password-hash', import.meta.url)
const tmp = new URL('./password-hash.tmp', import.meta.url)
await writeFile(tmp, await hashPassword(password), { mode: 0o600 })
await rename(tmp, file)
console.log('Password saved. Restart ring-clips-web to use it.')
