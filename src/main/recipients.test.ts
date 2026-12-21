import nodemailer from 'nodemailer'
import { describe, expect, it } from 'vitest'

/** Where nodemailer would really deliver a To line, without sending anything. */
async function envelope(to: string): Promise<string[]> {
  const info = await nodemailer.createTransport({ jsonTransport: true }).sendMail({ from: 'me@example.com', to })
  return info.envelope.to
}

// Recipients of a reply come from the other person's headers (GHSA-88gx, -x4pp, -wwx8).
describe('crafted recipient addresses', () => {
  it.each([
    'Name <a@evil.example> <b@company.example>',
    'victim@example.com"".attacker.example',
    'victim@example.com\r\n.attacker.example'
  ])('never delivers %j somewhere it does not name', async (to) => {
    for (const address of await envelope(to)) {
      expect(['a@evil.example', 'victim@example.com.attacker.example']).not.toContain(address)
    }
  })

  it('still delivers ordinary recipients', async () => {
    expect(await envelope('"Doe, Jane" <jane@example.com>, sam@example.org')).toEqual(['jane@example.com', 'sam@example.org'])
  })
})
