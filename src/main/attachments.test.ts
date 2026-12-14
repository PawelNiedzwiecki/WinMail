import { mkdtemp, readFile, rm, writeFile } from 'fs/promises'
import { tmpdir } from 'os'
import { join } from 'path'
import { describe, expect, it } from 'vitest'
import { markFromInternet, safeFileName } from './attachments'

describe('safeFileName', () => {
  it('drops folders written with either slash', () => {
    expect(safeFileName('..\\..\\Start Menu\\Programs\\Startup\\run.bat')).toBe('run.bat')
    expect(safeFileName('C:\\Windows\\evil.dll')).toBe('evil.dll')
    expect(safeFileName('../../.bashrc')).toBe('.bashrc')
  })

  it('removes characters that disguise the extension', () => {
    expect(safeFileName('invoice\u202Egpj.exe')).toBe('invoicegpj.exe')
    expect(safeFileName('a\u0000b\r\n.txt')).toBe('ab.txt')
  })

  it('keeps ordinary names, including accents and spaces', () => {
    expect(safeFileName('Umowa najmu – zażółć (2).pdf')).toBe('Umowa najmu – zażółć (2).pdf')
  })

  it('fixes names Windows would refuse or rewrite', () => {
    expect(safeFileName('a<b>:c?.txt')).toBe('a_b__c_.txt')
    expect(safeFileName('setup.exe. . ')).toBe('setup.exe')
    expect(safeFileName('CON.txt')).toBe('_CON.txt')
    expect(safeFileName(`${'a'.repeat(400)}.pdf`)).toMatch(/^a{176}\.pdf$/)
  })

  it('falls back when nothing is left', () => {
    for (const n of [undefined, '', '..', 'folder/', '\u202E']) expect(safeFileName(n)).toBe('attachment')
  })
})

describe('markFromInternet', () => {
  it('writes the Internet zone beside the file on Windows only', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'winmail-test-'))
    const file = join(dir, 'a.txt')
    await writeFile(file, 'x')
    await markFromInternet(file, 'linux')
    await expect(readFile(`${file}:Zone.Identifier`, 'utf8')).rejects.toThrow()
    await markFromInternet(file, 'win32')
    expect(await readFile(`${file}:Zone.Identifier`, 'utf8')).toBe('[ZoneTransfer]\r\nZoneId=3\r\n')
    await rm(dir, { recursive: true, force: true })
  })
})
