// Reading the first sheet of an .xlsx — for the rota upload only, server only.
//
// An .xlsx is a zip of XML files. This reads four of them (the content types,
// the workbook, the shared strings, the first sheet) and nothing else, so a
// macro is never loaded and a formula is never worked out: a cell is the
// value Excel last saved in it. The file is untrusted, so every size is
// capped and anything unexpected is refused with a sentence.

import { inflateRawSync } from 'zlib'

/** The biggest file taken, and the most any one part may unpack to. */
export const MAX_UPLOAD_BYTES = 3 * 1024 * 1024
const MAX_PART_BYTES = 25 * 1024 * 1024
const MAX_PARTS = 2000

/** A problem with the file itself, worded for the person uploading it. */
export class WorkbookError extends Error {}

/** A cell as saved: its text, or `formula: true` when Excel never saved a value for it. */
export interface CellValue { text: string; numeric: boolean; unsaved?: true }
export interface Sheet { name: string; cells: Map<string, CellValue> }

const NOT_XLSX = 'This isn’t an Excel .xlsx file. In Excel, use Save As and choose “Excel Workbook (.xlsx)”.'

// ─── The zip ───────────────────────────────────────────────────

function readZip(buf: Buffer): (name: string) => Buffer | null {
  if (buf.length < 22 || buf.readUInt32LE(0) !== 0x04034b50) throw new WorkbookError(NOT_XLSX)
  // The directory's end record, in the last 64 KB.
  let end = -1
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { end = i; break }
  }
  if (end < 0) throw new WorkbookError(NOT_XLSX)
  const count = buf.readUInt16LE(end + 10)
  let at = buf.readUInt32LE(end + 16)
  if (count > MAX_PARTS) throw new WorkbookError('This workbook has too many parts to read safely.')

  const entries = new Map<string, { method: number; flags: number; packed: number; offset: number }>()
  for (let i = 0; i < count; i++) {
    if (buf.readUInt32LE(at) !== 0x02014b50) throw new WorkbookError(NOT_XLSX)
    const nameLen = buf.readUInt16LE(at + 28)
    const name = buf.toString('utf8', at + 46, at + 46 + nameLen)
    entries.set(name.replace(/^\//, ''), {
      flags: buf.readUInt16LE(at + 8), method: buf.readUInt16LE(at + 10),
      packed: buf.readUInt32LE(at + 20), offset: buf.readUInt32LE(at + 42),
    })
    at += 46 + nameLen + buf.readUInt16LE(at + 30) + buf.readUInt16LE(at + 32)
  }

  return name => {
    const e = entries.get(name)
    if (!e) return null
    if (e.flags & 1) throw new WorkbookError('This workbook is password protected. Save a copy without a password.')
    if (buf.readUInt32LE(e.offset) !== 0x04034b50) throw new WorkbookError(NOT_XLSX)
    const start = e.offset + 30 + buf.readUInt16LE(e.offset + 26) + buf.readUInt16LE(e.offset + 28)
    if (start + e.packed > buf.length) throw new WorkbookError('This file is incomplete. Try uploading it again.')
    const data = buf.subarray(start, start + e.packed)
    if (e.method === 0) return data
    if (e.method !== 8) throw new WorkbookError(NOT_XLSX)
    try {
      return inflateRawSync(data, { maxOutputLength: MAX_PART_BYTES })
    } catch {
      throw new WorkbookError('This workbook is damaged, or too big to read safely.')
    }
  }
}

// ─── The XML ───────────────────────────────────────────────────

const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }

function decode(s: string): string {
  return s.replace(/&(#x[0-9a-fA-F]{1,6}|#\d{1,7}|\w{2,4});/g, (whole, e: string) => {
    if (e[0] !== '#') return NAMED[e] ?? whole
    const n = e[1] === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)
    return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : ''
  })
}

type Handler = {
  open?(tag: string, attrs: string, selfClosed: boolean): void
  text?(t: string): void
  close?(tag: string): void
}

/** A straight walk through the tags: no entities beyond the five, no doctype. */
function walkXml(xml: string, h: Handler) {
  let i = 0
  while (i < xml.length) {
    const lt = xml.indexOf('<', i)
    if (lt < 0) break
    if (lt > i) h.text?.(decode(xml.slice(i, lt)))
    if (xml.startsWith('<!--', lt)) {
      const e = xml.indexOf('-->', lt)
      i = e < 0 ? xml.length : e + 3
      continue
    }
    if (xml.startsWith('<![CDATA[', lt)) {
      const e = xml.indexOf(']]>', lt)
      h.text?.(xml.slice(lt + 9, e < 0 ? xml.length : e))
      i = e < 0 ? xml.length : e + 3
      continue
    }
    if (xml.startsWith('<!', lt)) throw new WorkbookError(NOT_XLSX)
    const gt = xml.indexOf('>', lt)
    if (gt < 0) break
    i = gt + 1
    if (xml[lt + 1] === '?') continue
    const closing = xml[lt + 1] === '/'
    const selfClosed = !closing && xml[gt - 1] === '/'
    const body = xml.slice(lt + (closing ? 2 : 1), selfClosed ? gt - 1 : gt)
    const space = body.search(/\s/)
    const full = space < 0 ? body : body.slice(0, space)
    const tag = full.slice(full.indexOf(':') + 1)
    if (closing) h.close?.(tag)
    else {
      h.open?.(tag, space < 0 ? '' : body.slice(space), selfClosed)
      if (selfClosed) h.close?.(tag)
    }
  }
}

const attr = (attrs: string, name: string): string | null => {
  const m = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(attrs)
  return m ? decode(m[1] ?? m[2]) : null
}

// ─── The sheet ─────────────────────────────────────────────────

/** The workbook's first sheet, whatever it is called. Throws WorkbookError. */
export function readFirstSheet(buf: Buffer): Sheet {
  if (buf.length > MAX_UPLOAD_BYTES) throw new WorkbookError('This file is too big. The limit is 3 MB.')
  try {
    return read(buf)
  } catch (e) {
    if (e instanceof WorkbookError) throw e
    // A length or an offset pointing outside the file.
    throw new WorkbookError('This workbook could not be read. Open it in Excel, save it again and retry.')
  }
}

function read(buf: Buffer): Sheet {
  const part = readZip(buf)
  const text = (name: string) => part(name)?.toString('utf8') ?? null

  const types = text('[Content_Types].xml')
  if (!types) throw new WorkbookError(NOT_XLSX)
  if (/macroEnabled/i.test(types)) throw new WorkbookError('This workbook contains macros. Save it as a plain .xlsx and upload that.')
  if (!/spreadsheetml\.sheet\.main\+xml/.test(types)) throw new WorkbookError(NOT_XLSX)

  const workbook = text('xl/workbook.xml')
  const rels = text('xl/_rels/workbook.xml.rels')
  if (!workbook || !rels) throw new WorkbookError(NOT_XLSX)

  let first: { name: string; id: string } | null = null
  walkXml(workbook, {
    open(tag, attrs) {
      if (tag === 'sheet' && !first) first = { name: attr(attrs, 'name') ?? '', id: attr(attrs, '(?:\\w+:)?id') ?? '' }
    },
  })
  const sheet = first as { name: string; id: string } | null
  if (!sheet) throw new WorkbookError(NOT_XLSX)
  let target: string | null = null
  walkXml(rels, {
    open(tag, attrs) { if (tag === 'Relationship' && attr(attrs, 'Id') === sheet.id) target = attr(attrs, 'Target') },
  })
  if (!target) throw new WorkbookError(NOT_XLSX)
  const path = (target as string).startsWith('/') ? (target as string).slice(1) : `xl/${target}`
  const xml = text(path)
  if (!xml) throw new WorkbookError(NOT_XLSX)

  const strings = readStrings(text('xl/sharedStrings.xml'))
  const cells = new Map<string, CellValue>()
  let ref = '', type = '', value = '', formula = false, taking = false, phonetic = false, hasValue = false
  walkXml(xml, {
    open(tag, attrs) {
      if (tag === 'c') {
        ref = attr(attrs, 'r') ?? ''; type = attr(attrs, 't') ?? 'n'
        value = ''; formula = false; hasValue = false
      } else if (tag === 'f') formula = true
      else if (tag === 'rPh') phonetic = true
      else if (tag === 'v' || (tag === 't' && !phonetic)) { taking = true; hasValue = true }
    },
    text(t) { if (taking) value += t },
    close(tag) {
      if (tag === 'v' || tag === 't') taking = false
      else if (tag === 'rPh') phonetic = false
      else if (tag === 'c' && ref) {
        if (formula && (!hasValue || (value === '' && type !== 'str'))) cells.set(ref, { text: '', numeric: false, unsaved: true })
        else if (hasValue) {
          const out = type === 's' ? strings[Number(value)] ?? '' : value
          if (out !== '') cells.set(ref, { text: out, numeric: type === 'n' })
        }
        ref = ''
      }
    },
  })
  return { name: sheet.name, cells }
}

function readStrings(xml: string | null): string[] {
  const out: string[] = []
  if (!xml) return out
  let cur = '', taking = false, phonetic = false
  walkXml(xml, {
    open(tag) {
      if (tag === 'si') cur = ''
      else if (tag === 'rPh') phonetic = true
      else if (tag === 't' && !phonetic) taking = true
    },
    text(t) { if (taking) cur += t },
    close(tag) {
      if (tag === 't') taking = false
      else if (tag === 'rPh') phonetic = false
      else if (tag === 'si') out.push(cur)
    },
  })
  return out
}
