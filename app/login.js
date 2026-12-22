// Interactive Ring login. Saves the token privately; never prints it.
import { acquireRefreshToken } from './node_modules/ring-client-api/lib/refresh-token.js'
import { saveToken } from './token.js'
process.umask(0o077)
await saveToken(await acquireRefreshToken())
console.log('\nLogged in. Token saved privately on this Pi.')
process.exit(0)
