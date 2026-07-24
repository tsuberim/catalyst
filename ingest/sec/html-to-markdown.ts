import fs from 'node:fs'
import { spawn } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const SEC2MD_SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'sec2md_cli.py')

function resolvePython(): string {
  if (process.env.SEC2MD_PYTHON) return process.env.SEC2MD_PYTHON
  const venvPython = path.join(process.cwd(), '.venv', 'bin', 'python3')
  if (fs.existsSync(venvPython)) return venvPython
  return 'python3'
}

/** SEC EDGAR HTML → markdown via sec2md (Python). Requires project venv: `python3 -m venv .venv && .venv/bin/pip install -r requirements.txt`. */
export async function convertSecHtmlToMarkdown(html: string): Promise<string> {
  const python = resolvePython()

  return new Promise((resolve, reject) => {
    const proc = spawn(python, [SEC2MD_SCRIPT], {
      stdio: ['pipe', 'pipe', 'pipe'],
    })

    let stdout = ''
    let stderr = ''

    proc.stdout.setEncoding('utf8')
    proc.stderr.setEncoding('utf8')
    proc.stdout.on('data', (chunk) => {
      stdout += chunk
    })
    proc.stderr.on('data', (chunk) => {
      stderr += chunk
    })
    proc.on('error', (err) => {
      reject(
        new Error(
          `sec2md spawn failed (${python}): ${err.message}. Install with: pip install -r requirements.txt`,
        ),
      )
    })
    proc.on('close', (code) => {
      if (code === 0) {
        resolve(stdout)
        return
      }
      const detail = stderr.trim() || `exit code ${code ?? 'unknown'}`
      reject(new Error(`sec2md conversion failed: ${detail}`))
    })

    proc.stdin.write(html)
    proc.stdin.end()
  })
}
