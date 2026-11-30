/**
 * Free a TCP port, so a stale preview server cannot serve an old build.
 *
 * The end-to-end suite runs against the built site. If a preview server from
 * an earlier run is still listening on the port, the suite would test that
 * server's build rather than the current one - a green run that proves
 * nothing. The suite refuses to reuse a server (see `playwright.config.ts`),
 * so the port has to be free before it starts.
 *
 *   node scripts/free-port.mjs 4173
 */
import { execFileSync } from 'node:child_process'

const port = process.argv[2] ?? '4173'

/**
 * The processes listening on `port`, as their process ids.
 *
 * @returns {string[]}
 */
function listeners() {
  try {
    if (process.platform === 'win32') {
      const lines = execFileSync('netstat', ['-ano', '-p', 'TCP'], { encoding: 'utf8' })
        .split('\n')
        .filter((line) => line.includes(`:${port}`) && line.includes('LISTENING'))
      return lines.map((line) => line.trim().split(/\s+/).at(-1) ?? '')
    }
    const output = execFileSync('lsof', ['-ti', `tcp:${port}`], { encoding: 'utf8' })
    return output.split('\n').map((line) => line.trim())
  } catch {
    // No lsof, or no netstat: nothing to free.
    return []
  }
}

const pids = listeners().filter((pid) => pid !== '')
if (pids.length === 0) {
  console.log(`port ${port} is free`)
} else {
  for (const pid of pids) {
    try {
      if (process.platform === 'win32') execFileSync('taskkill', ['/F', '/PID', pid])
      else process.kill(Number(pid), 'SIGKILL')
      console.log(`stopped the process ${pid} on port ${port}`)
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error)
      console.error(`could not stop the process ${pid}: ${reason}`)
    }
  }
}
