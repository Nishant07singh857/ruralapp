#!/usr/bin/env node
// Guard: never serialize a full User row via Prisma `user: true` /
// `actor: true` includes — the User model carries passwordHash, otpHash,
// passwordResetToken, fcmToken, failedLoginAttempts and lockedUntil.
// Use `user: { select: safeUserSelect }` from src/lib/safe-user.ts instead.
//
// Scans src/ (or a directory passed as argv[2]) recursively, prints
// file:line for every match, exits 1 if any are found, 0 if clean.
// Matches inside // line comments are ignored (e.g. the explanatory
// comment in src/lib/safe-user.ts itself).

import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const scanRoot = process.argv[2] ? resolve(process.argv[2]) : join(repoRoot, 'src')
const PATTERN = /\b(?:user|actor):\s*true\b/
const EXTENSIONS = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs'])
const SKIP_DIRS = new Set(['node_modules', '.next', '.git'])

function* walk(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) yield* walk(join(dir, entry.name))
    } else if (entry.isFile()) {
      const dot = entry.name.lastIndexOf('.')
      if (dot !== -1 && EXTENSIONS.has(entry.name.slice(dot))) {
        yield join(dir, entry.name)
      }
    }
  }
}

const violations = []

for (const file of walk(scanRoot)) {
  const lines = readFileSync(file, 'utf8').split('\n')
  lines.forEach((line, index) => {
    const match = PATTERN.exec(line)
    if (!match) return
    // Ignore matches that only appear inside a // line comment.
    const commentStart = line.indexOf('//')
    if (commentStart !== -1 && commentStart < match.index) return
    violations.push(`${relative(repoRoot, file)}:${index + 1}: ${line.trim()}`)
  })
}

if (violations.length > 0) {
  console.error(
    `check-no-user-true: ${violations.length} forbidden user/actor include(s) found. ` +
      'Use { select: safeUserSelect } from @/lib/safe-user instead.'
  )
  for (const violation of violations) console.error(violation)
  process.exit(1)
}

console.log('check-no-user-true: clean, no `user: true` / `actor: true` includes found.')
process.exit(0)
