// Password hashing. The file holds "salt:hash" in hex, never the password itself.
import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
const derive = promisify(scrypt)

export async function hashPassword(password) {
  const salt = randomBytes(16)
  return `${salt.toString('hex')}:${(await derive(password, salt, 32)).toString('hex')}`
}

export async function checkPassword(password, stored) {
  const [salt, hash] = stored.split(':').map((s) => Buffer.from(s, 'hex'))
  return timingSafeEqual(await derive(password, salt, 32), hash)
}
