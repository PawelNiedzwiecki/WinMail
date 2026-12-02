import { describe, expect, it } from 'vitest'
import { rankContacts, suggestionList } from './contacts'

const emails = (list: { email: string }[]) => list.map((c) => c.email)

describe('rankContacts', () => {
  it('adds up scores per address and keeps the first name', () => {
    const list = rankContacts([
      { name: 'Ann (book)', email: 'ann@example.com', score: 1 },
      { name: 'Bob', email: 'bob@example.com', score: 5 },
      { name: 'ann', email: 'ANN@example.com', score: 5 }
    ])
    expect(list).toEqual([
      { name: 'Ann (book)', email: 'ann@example.com' },
      { name: 'Bob', email: 'bob@example.com' }
    ])
  })

  it('fills a missing name and breaks ties by name', () => {
    const list = rankContacts([
      { name: '', email: 'zed@example.com', score: 1 },
      { name: 'Zed', email: 'zed@example.com', score: 0 },
      { name: 'Amy', email: 'amy@example.com', score: 1 }
    ])
    expect(list).toEqual([
      { name: 'Amy', email: 'amy@example.com' },
      { name: 'Zed', email: 'zed@example.com' }
    ])
  })

  it('leaves out skipped addresses', () => {
    expect(rankContacts([{ name: '', email: 'X@example.com', score: 1 }], new Set(['x@example.com']))).toEqual([])
  })
})

describe('suggestionList', () => {
  const own = [
    { name: 'Me at work', email: 'me@work.example' },
    { name: 'Me at home', email: 'me@home.example' }
  ]

  it('puts the From account first, other accounts after, own addresses last', () => {
    const list = suggestionList({
      from: [{ name: 'Low', email: 'low@example.com', score: 1 }],
      others: [
        { name: 'High', email: 'high@example.com', score: 50 },
        { name: 'Low again', email: 'LOW@example.com', score: 50 }
      ],
      own,
      hidden: new Set()
    })
    expect(list).toEqual([
      { name: 'Low', email: 'low@example.com' },
      { name: 'High', email: 'high@example.com' },
      { name: 'Me at work', email: 'me@work.example', own: true },
      { name: 'Me at home', email: 'me@home.example', own: true }
    ])
  })

  it('never offers own addresses as ordinary contacts', () => {
    const list = suggestionList({
      from: [{ name: 'Me', email: 'ME@work.example', score: 5 }],
      others: [{ name: 'Me', email: 'me@home.example', score: 5 }],
      own,
      hidden: new Set()
    })
    expect(list.filter((c) => !c.own)).toEqual([])
    expect(emails(list)).toEqual(['me@work.example', 'me@home.example'])
  })

  it("leaves out the From account's hidden addresses wherever they come from", () => {
    const list = suggestionList({
      from: [{ name: '', email: 'typo@exmaple.com', score: 5 }],
      others: [{ name: '', email: 'Typo@exmaple.com', score: 5 }],
      own,
      hidden: new Set(['typo@exmaple.com', 'me@home.example'])
    })
    expect(emails(list)).toEqual(['me@work.example'])
  })
})
