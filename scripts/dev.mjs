import { execSync, spawn } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const npx = process.platform === 'win32' ? 'npx.cmd' : 'npx'
const apiPort = Number(process.env.SEC_API_PORT ?? 8787)

function freePort(port) {
  try {
    const pids = execSync(`lsof -ti :${port}`, { encoding: 'utf8' }).trim()
    if (!pids) return
    for (const pid of pids.split('\n')) {
      try {
        process.kill(Number(pid), 'SIGTERM')
      } catch {
        // already exited
      }
    }
  } catch {
    // port already free
  }
}

/** @type {import('node:child_process').ChildProcess[]} */
const children = []
let shuttingDown = false

function spawnDev(name, args) {
  const child = spawn(npx, args, {
    cwd: root,
    env: process.env,
    stdio: 'inherit',
  })
  child.on('exit', (code, signal) => {
    if (shuttingDown) return
    const detail = signal ? `signal ${signal}` : `code ${code ?? 0}`
    console.error(`[dev] ${name} exited (${detail})`)
    shutdown(signal ? 128 + (signal === 'SIGTERM' ? 15 : 2) : (code ?? 1))
  })
  children.push(child)
}

function shutdown(exitCode = 0) {
  if (shuttingDown) return
  shuttingDown = true
  for (const child of children) {
    if (child.exitCode === null && !child.killed) {
      child.kill('SIGTERM')
    }
  }
  setTimeout(() => process.exit(exitCode), 300)
}

process.on('SIGINT', () => shutdown(0))
process.on('SIGTERM', () => shutdown(143))

freePort(apiPort)
spawnDev('api', ['tsx', 'watch', 'ingest/sec/server.ts'])
spawnDev('vite', ['vite', '--clearScreen', 'false'])
