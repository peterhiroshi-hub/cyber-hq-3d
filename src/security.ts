import * as crypto from 'node:crypto'
import * as fs from 'node:fs/promises'
import type * as http from 'node:http'
import * as path from 'node:path'

export const REDACTED = '***REDACTED***'

const REX_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,95}$/
const SSH_TARGET_RE = /^(?:[A-Za-z0-9][A-Za-z0-9._-]{0,63}@)?[A-Za-z0-9][A-Za-z0-9.-]{0,127}$/
const BOT_DIR_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,95}$/
const SKILL_NAME_RE = /^[a-z0-9][a-z0-9-]{0,63}$/
const ID_TOKEN_RE = /^[A-Za-z0-9._:-]{2,128}$/
const SHELL_META_RE = /[\0\r\n;|&$`<>\\!{}()[\]*?~#]/

export function isValidRexId(value: unknown): value is string {
  if (typeof value !== 'string') return false
  const s = value.trim()
  return REX_ID_RE.test(s) && !s.includes('..')
}

export function isValidSshTarget(value: unknown): value is string {
  if (typeof value !== 'string') return false
  const s = value.trim()
  return SSH_TARGET_RE.test(s) && !s.startsWith('-') && !s.includes('..')
}

export function isSafeWorkingDir(value: unknown): value is string {
  if (typeof value !== 'string') return false
  const s = value.trim()
  if (!s || s.length > 512) return false
  if (SHELL_META_RE.test(s.replace(/^~/, ''))) return false
  if (s.split('/').includes('..')) return false
  const normalized = path.posix.normalize(s)
  if (normalized.split('/').includes('..')) return false
  return s.startsWith('/') || s === '~' || s.startsWith('~/')
}

export function isValidBotDir(value: unknown): value is string {
  if (typeof value !== 'string') return false
  const s = value.trim()
  return BOT_DIR_RE.test(s) && s !== '.' && s !== '..' && !s.includes('..')
}

export function isValidSkillName(value: unknown): value is string {
  if (typeof value !== 'string') return false
  return SKILL_NAME_RE.test(value.trim())
}

export function isValidEntityId(value: unknown): value is string {
  if (typeof value !== 'string') return false
  const s = value.trim()
  return ID_TOKEN_RE.test(s) && !s.includes('..') && !s.startsWith('-')
}

export function sanitizeSingleLineInput(value: unknown, maxLen = 400): string {
  if (typeof value !== 'string') return ''
  return value
    .replace(/[\0\r\n\t\x01-\x1f\x7f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen)
}

export function posixSingleQuote(arg: string): string {
  return `'${String(arg).replace(/'/g, `'\\''`)}'`
}

const SECRET_PATTERNS: ReadonlyArray<{ name: string; re: RegExp; replace: (m: string) => string }> = [
  {
    name: 'private_key',
    re: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g,
    replace: () => REDACTED
  },
  {
    name: 'aws_key',
    re: /\bAKIA[0-9A-Z]{16}\b/g,
    replace: () => REDACTED
  },
  {
    name: 'github_token',
    re: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b/g,
    replace: () => REDACTED
  },
  {
    name: 'github_pat',
    re: /\bgithub_pat_[A-Za-z0-9_]{20,}\b/g,
    replace: () => REDACTED
  },
  {
    name: 'notion_token',
    re: /\b(?:ntn|secret)_[A-Za-z0-9]{20,}\b/g,
    replace: () => REDACTED
  },
  {
    name: 'openai_anthropic_key',
    re: /\bsk-(?:proj-|ant-|live-|test-)?[A-Za-z0-9_-]{16,}\b/g,
    replace: () => REDACTED
  },
  {
    name: 'slack_token',
    re: /\bxox[baprs]-[A-Za-z0-9-]{12,}\b/g,
    replace: () => REDACTED
  },
  {
    name: 'bearer_header',
    re: /(Bearer\s+)[A-Za-z0-9._~+/=-]{12,}/gi,
    replace: (m) => {
      const idx = m.search(/\s+/)
      return idx >= 0 ? `${m.slice(0, idx + 1)}${REDACTED}` : REDACTED
    }
  },
  {
    name: 'env_secret_assignment',
    re: /((?:API_KEY|ACCESS_TOKEN|AUTH_TOKEN|SECRET_KEY|CLIENT_SECRET|PASSWORD|PRIVATE_KEY|NOTION_TOKEN|GITHUB_TOKEN|OPENAI_API_KEY|ANTHROPIC_API_KEY)\s*[:=]\s*["']?)(?!\*\*\*REDACTED\*\*\*)[^\s"',;]{8,}/gi,
    replace: (m) => {
      const eq = m.search(/[:=]/)
      if (eq < 0) return REDACTED
      const prefix = m.slice(0, eq + 1)
      const rest = m.slice(eq + 1)
      const lead = rest.match(/^\s*["']?/)?.[0] || ''
      return `${prefix}${lead}${REDACTED}`
    }
  }
]

export function redactSecrets(input: string): string {
  if (!input) return ''
  let out = input
  for (const pat of SECRET_PATTERNS) {
    out = out.replace(pat.re, pat.replace)
  }
  return out
}

export function containsUnredactedSecret(input: string): boolean {
  if (!input) return false
  for (const pat of SECRET_PATTERNS) {
    pat.re.lastIndex = 0
    if (pat.re.test(input)) {
      return true
    }
  }
  return false
}

export function redactEnvMap(env: Record<string, unknown> | null | undefined): Record<string, string> {
  const out: Record<string, string> = {}
  if (!env || typeof env !== 'object') return out
  for (const [k, v] of Object.entries(env)) {
    if (typeof k !== 'string') continue
    out[k] = v === undefined || v === null || v === '' ? '' : REDACTED
  }
  return out
}

/**
 * Canonical path-jail resolver: guarantees the resolved path lies strictly
 * inside `jailRoot` (resolving symlinks on existing ancestors).
 */
export async function resolvePathInJail(jailRoot: string, ...relParts: string[]): Promise<string> {
  if (!jailRoot) throw new Error('Empty jail root')
  for (const part of relParts) {
    if (!part || part.includes('\0') || part.includes('\\')) {
      throw new Error('Invalid path component')
    }
    const segs = part.split('/')
    if (segs.some((s) => s === '..' || s === '.')) {
      throw new Error('Path traversal rejected')
    }
  }

  const realRoot = await fs.realpath(jailRoot)
  const candidate = path.resolve(realRoot, ...relParts)
  if (candidate !== realRoot && !candidate.startsWith(realRoot + path.sep)) {
    throw new Error('Path escapes jail root')
  }

  // Walk existing ancestors to ensure no symlink redirects outside jailRoot
  const relFromRoot = path.relative(realRoot, candidate)
  const parts = relFromRoot ? relFromRoot.split(path.sep) : []
  let cur = realRoot
  for (const seg of parts) {
    cur = path.join(cur, seg)
    try {
      const lst = await fs.lstat(cur)
      if (lst.isSymbolicLink()) {
        const realTarget = await fs.realpath(cur)
        if (realTarget !== realRoot && !realTarget.startsWith(realRoot + path.sep)) {
          throw new Error('Symlink escapes jail root')
        }
        cur = realTarget
      }
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code
      if (code === 'ENOENT') {
        // Non-existent tail segments stay lexically inside verified ancestor `cur`
        break
      }
      throw err
    }
  }
  return candidate
}

export function constantTimeTokenEqual(a: string, b: string): boolean {
  if (!a || !b) return false
  const bufA = Buffer.from(a, 'utf8')
  const bufB = Buffer.from(b, 'utf8')
  if (bufA.length !== bufB.length) return false
  return crypto.timingSafeEqual(bufA, bufB)
}

export function isTrustedLoopbackMutation(
  req: http.IncomingMessage,
  expectedToken: string,
  expectedPort: number
): boolean {
  const remote = String(req.socket?.remoteAddress || '')
  if (remote !== '127.0.0.1' && remote !== '::1' && remote !== '::ffff:127.0.0.1') {
    return false
  }
  const rawHdr = req.headers['x-hq-token']
  const hdrTok = Array.isArray(rawHdr) ? rawHdr[0] : rawHdr
  if (typeof hdrTok !== 'string' || !constantTimeTokenEqual(hdrTok, expectedToken)) {
    return false
  }
  const rawSfs = req.headers['sec-fetch-site']
  const sfs = (Array.isArray(rawSfs) ? rawSfs[0] : rawSfs || '').trim().toLowerCase()
  if (sfs && sfs !== 'same-origin' && sfs !== 'none') {
    return false
  }
  const rawOrigin = req.headers.origin
  const origin = (Array.isArray(rawOrigin) ? rawOrigin[0] : rawOrigin || '').trim()
  if (origin) {
    const allowedA = `http://127.0.0.1:${expectedPort}`
    const allowedB = `http://localhost:${expectedPort}`
    if (origin !== allowedA && origin !== allowedB) {
      return false
    }
  }
  return true
}
