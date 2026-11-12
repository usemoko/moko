import { ENV } from './env.server'
import { createServer } from './server'

// Workers entry point — the only module permitted to read the Workers
// runtime env (`cloudflare:workers`). All other modules receive env
// explicitly through the composition root.
export default createServer(ENV)
