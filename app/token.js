import { readFile, rename, writeFile } from 'node:fs/promises'
const file = new URL('./refresh-token', import.meta.url)
const tmp = new URL('./refresh-token.tmp', import.meta.url)
export const loadToken = async () => (await readFile(file, 'utf8')).trim()
export async function saveToken(t) {
  await writeFile(tmp, t, { mode: 0o600 })
  await rename(tmp, file)
}
