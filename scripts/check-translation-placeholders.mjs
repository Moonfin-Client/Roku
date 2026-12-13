// Checks that every translation keeps the placeholders of its English string: {name}, ^N and %N.
// They're filled in by name or number at runtime, so a translated or invented one shows on screen
// as typed. Run with: node scripts/check-translation-placeholders.mjs
import { readdirSync, readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'

const dir = 'locale'
const entities = { '&apos;': "'", '&quot;': '"', '&lt;': '<', '&gt;': '>', '&amp;': '&' }
const decode = (s) => s.replace(/&(apos|quot|lt|gt|amp);/g, (m) => entities[m])

const placeholders = (s) => {
  const out = []
  for (const m of s.matchAll(/\{\s*(\w+)\s*\}|\^\d+|%\d+/g)) {
    const name = m[1] !== undefined ? `{${m[1]}}` : m[0]
    if (!out.includes(name)) out.push(name)
  }
  return out
}

// Each message's source, translation and the line its source is on.
const messagesOf = (text) => {
  const out = []
  let line = 1
  let counted = 0
  for (const m of text.matchAll(/<message>[\s\S]*?<source>([\s\S]*?)<\/source>[\s\S]*?<translation[^>]*?(?:\/>|>([\s\S]*?)<\/translation>)/g)) {
    const at = m.index + m[0].indexOf('<source>')
    for (let i = counted; i < at; i++) if (text.charCodeAt(i) === 10) line++
    counted = at
    out.push({ source: decode(m[1]), translation: decode(m[2] ?? ''), line })
  }
  return out
}

// A source written as a key, like NO_ITEMS, has its English text in en_US.
const isKey = (source) => /^[A-Z0-9_]+$/.test(source)

const check = () => {
  const english = new Map(messagesOf(readFileSync(join(dir, 'en_US', 'translations.ts'), 'utf8')).map((m) => [m.source, m.translation]))
  let errors = 0
  let warnings = 0
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const file = join(dir, entry.name, 'translations.ts')
    if (!entry.isDirectory() || !existsSync(file)) continue
    for (const { source, translation, line } of messagesOf(readFileSync(file, 'utf8'))) {
      if (!translation) continue
      const want = placeholders(isKey(source) && english.get(source) ? english.get(source) : source)
      const got = placeholders(translation)
      const unknown = got.filter((n) => !want.includes(n))
      const missing = want.filter((n) => !got.includes(n))
      if (unknown.length) {
        errors++
        console.log(`::error file=${file},line=${line}::"${source}" uses ${unknown.join(', ')}, which the English string doesn't have, so it shows on screen as typed. Fix the string in Weblate.`)
      } else if (missing.length) {
        warnings++
        console.log(`::warning file=${file},line=${line}::"${source}" leaves out ${missing.join(', ')}, so this language shows less than English does.`)
      }
    }
  }
  console.log(`${errors} strings with unknown placeholders, ${warnings} missing some`)
  return errors
}

const selfCheck = () => {
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
  if (!same(placeholders('{0} of {1}, ^0 and %1 at {0} { name }'), ['{0}', '{1}', '^0', '%1', '{name}'])) throw new Error('placeholders')
  if (!same(placeholders('100% done'), [])) throw new Error('a plain percent sign')
  const parsed = messagesOf('<message>\n<source>A &apos;{0}&apos;</source>\n<translation type="unfinished"/>\n</message>\n<message>\n<source>B</source>\n<translation>b</translation>\n</message>')
  if (!same(parsed, [{ source: "A '{0}'", translation: '', line: 2 }, { source: 'B', translation: 'b', line: 6 }])) throw new Error('messagesOf')
}

selfCheck()
process.exit(check() ? 1 : 0)
