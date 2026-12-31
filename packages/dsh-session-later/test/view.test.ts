import { describe, expect, it } from 'vitest'
import { basename, buildRows, collectTags, filterRows, formatRelative } from '../src/view.js'

const items = [
  { sessionId: 'a', markedAt: 100 },
  { sessionId: 'b', markedAt: 200 },
  { sessionId: 'c', markedAt: 300 },
  { sessionId: 'd', markedAt: 400 },
]

const sessions = {
  phase: 'ready',
  byId: {
    a: { id: 'a', title: ' Alpha ', cwd: '/work/proj', updatedAt: 5_000 },
    b: { id: 'b', title: 'Beta', cwd: '/work/other', updatedAt: 9_000 },
    c: { id: 'c', title: 'Gamma', updatedAt: 7_000 },
  },
}

const workspaces = {
  items: [
    { workspaceId: 'w1', title: '工作区一', path: '/work/proj', sessionIds: ['a', 'b'] },
    { workspaceId: 'w2', title: '', path: 'C:\\Users\\me\\docs', sessionIds: [] },
  ],
  archivedSessionIds: ['c'],
}

describe('buildRows', () => {
  it('sorts live sessions by activity, then archived, then missing', () => {
    const statuses = new Map([
      ['a', { running: true }],
      ['b', { pendingInteraction: { kind: 'approval' }, completionUnread: true }],
    ])
    const rows = buildRows(items, sessions, workspaces, statuses)
    expect(rows.map((row) => row.sessionId)).toEqual(['b', 'a', 'c', 'd'])
    expect(rows[0]).toMatchObject({
      title: 'Beta', workspace: '工作区一', updatedAt: 9_000, markedAt: 200,
      running: false, waiting: true, unread: true, archived: false, missing: false,
    })
    expect(rows[1]).toMatchObject({ title: 'Alpha', workspace: '工作区一', running: true, waiting: false, missing: false })
    expect(rows[2]).toMatchObject({ title: 'Gamma', archived: true, missing: false, workspace: '' })
    expect(rows[3]).toMatchObject({ title: '', workspace: '', archived: false, missing: true, updatedAt: null })
  })

  it('does not call a session missing before the session list has loaded', () => {
    expect(buildRows(items, { phase: 'pending', byId: {} }, workspaces, undefined).every((row) => !row.missing)).toBe(true)
    expect(buildRows(items, { phase: 'loading', byId: {} }, workspaces, undefined).every((row) => !row.missing)).toBe(true)
    expect(buildRows(items, { phase: 'error', byId: {} }, workspaces, undefined).every((row) => !row.missing)).toBe(true)
    expect(buildRows(items, undefined, workspaces, undefined).every((row) => !row.missing)).toBe(true)
  })

  it('falls back to the cwd basename when no workspace accounts for the session', () => {
    const rows = buildRows([{ sessionId: 'x', markedAt: 1 }], {
      phase: 'ready',
      byId: { x: { title: '', cwd: 'C:\\Users\\me\\docs', updatedAt: 2 } },
    }, undefined, undefined)
    expect(rows[0]).toMatchObject({ sessionId: 'x', title: '', workspace: 'docs', missing: false, archived: false })
  })

  it('uses the mark time when a session has no activity timestamp', () => {
    const rows = buildRows([{ sessionId: 'x', markedAt: 5000 }], undefined, undefined, undefined)
    // Not missing while the list is unknown; activity falls back to markedAt.
    expect(rows[0]).toMatchObject({ sessionId: 'x', missing: false, updatedAt: null, markedAt: 5000 })
    expect(rows[0].workspace).toBe('')
  })


  it('prefers displayTitle (title, then project directory, then session id) over an absent title', () => {
    const rows = buildRows([{ sessionId: 'x', markedAt: 1 }], {
      phase: 'ready',
      byId: { x: { displayTitle: 'project-folder', cwd: '/w/project-folder', updatedAt: 2 } },
    }, undefined, undefined)
    expect(rows[0]).toMatchObject({ title: 'project-folder', missing: false })
    expect(filterRows(rows, 'project-folder')).toHaveLength(1)
    const both = buildRows([{ sessionId: 'y', markedAt: 1 }], {
      phase: 'ready',
      byId: { y: { title: '自定义标题', displayTitle: '标题', updatedAt: 2 } },
    }, undefined, undefined)
    expect(both[0].title).toBe('标题')
  })

  it('recognizes the pending-interaction descriptor object without treating null as waiting', () => {
    const rows = buildRows([{ sessionId: 'a', markedAt: 1 }, { sessionId: 'b', markedAt: 2 }], {
      phase: 'ready',
      byId: { a: { displayTitle: 'A' }, b: { displayTitle: 'B' } },
    }, undefined, new Map([
      ['a', { pendingInteraction: { kind: 'question' } }],
      ['b', { pendingInteraction: null, running: false }],
    ]))
    expect(rows.find((row) => row.sessionId === 'a')?.waiting).toBe(true)
    expect(rows.find((row) => row.sessionId === 'b')?.waiting).toBe(false)
  })

  it('supports a plain-object status lookup as well as a Map', () => {
    const rows = buildRows([{ sessionId: 'a', markedAt: 1 }], sessions, workspaces, { a: { running: true } })
    expect(rows.find((row) => row.sessionId === 'a')?.running).toBe(true)
  })
})

describe('filterRows', () => {
  const rows = buildRows(items, sessions, workspaces, undefined)
  it('matches title or workspace case-insensitively, ignoring outer whitespace', () => {
    expect(filterRows(rows, 'beta').map((row) => row.sessionId)).toEqual(['b'])
    expect(filterRows(rows, '  工作区一 ').map((row) => row.sessionId)).toEqual(['b', 'a'])
    expect(filterRows(rows, 'proj')).toEqual([])
  })

  it('returns a fresh copy for an empty query and nothing when there is no match', () => {
    const all = filterRows(rows, '   ')
    expect(all).toEqual(rows)
    expect(all).not.toBe(rows)
    expect(filterRows(rows, 'nothing-matches')).toEqual([])
  })
})

describe('formatRelative and basename', () => {
  const now = Date.UTC(2026, 11, 31, 8, 0, 0)
  it('formats recent times in Chinese and English', () => {
    expect(formatRelative(now - 10_000, now, 'zh')).toBe('刚刚')
    expect(formatRelative(now - 10_000, now, 'en')).toBe('just now')
    expect(formatRelative(now - 5 * 60_000, now, 'zh')).toBe('5 分钟前')
    expect(formatRelative(now - 5 * 60_000, now, 'en')).toBe('5m ago')
    expect(formatRelative(now - 3 * 3_600_000, now, 'zh')).toBe('3 小时前')
    expect(formatRelative(now - 3 * 3_600_000, now, 'en')).toBe('3h ago')
    expect(formatRelative(now - 2 * 86_400_000, now, 'zh')).toBe('2 天前')
    expect(formatRelative(now - 2 * 86_400_000, now, 'en')).toBe('2d ago')
  })

  it('falls back to a date for older marks and tolerates clock skew', () => {
    expect(formatRelative(Date.UTC(2026, 11, 20, 0, 0, 0), now, 'zh')).toContain('12月')
    expect(formatRelative(Date.UTC(2026, 11, 20, 0, 0, 0), now, 'en')).toMatch(/Dec/)
    expect(formatRelative(Date.UTC(2025, 0, 2, 0, 0, 0), now, 'zh')).toContain('2025年')
    expect(formatRelative(Date.UTC(2025, 0, 2, 0, 0, 0), now, 'en')).toContain('2025')
    expect(formatRelative(now + 5_000, now, 'zh')).toBe('刚刚')
    expect(formatRelative(Number.NaN, now, 'zh')).toBe('刚刚')
  })

  it('extracts the final path segment on both separator styles', () => {
    expect(basename('/work/proj/')).toBe('proj')
    expect(basename('C:\\Users\\me\\docs')).toBe('docs')
    expect(basename('')).toBe('')
    expect(basename(undefined)).toBe('')
  })
})

describe('tags in the view model', () => {
  const taggedItems = [
    { sessionId: 'a', markedAt: 100, tags: ['工作', 'Deep Work'] },
    { sessionId: 'b', markedAt: 200, tags: ['工作'] },
    { sessionId: 'c', markedAt: 300, tags: ['个人'] },
  ]

  it('exposes tags on rows and defaults old items to an empty list', () => {
    const rows = buildRows(taggedItems, sessions, workspaces, undefined)
    expect(rows.find((row) => row.sessionId === 'a')?.tags).toEqual(['工作', 'Deep Work'])
    expect(buildRows([{ sessionId: 'a', markedAt: 1 }], sessions, workspaces, undefined)[0].tags).toEqual([])
  })

  it('collects tags case-insensitively with counts, ordered by count then name', () => {
    const rows = buildRows([
      { sessionId: 'a', markedAt: 1, tags: ['工作', 'Deep Work'] },
      { sessionId: 'b', markedAt: 2, tags: ['工作', 'Deep Work', '个人'] },
      { sessionId: 'c', markedAt: 3, tags: ['工作'] },
    ], sessions, workspaces, undefined)
    expect(collectTags(rows)).toEqual([
      { key: '工作', tag: '工作', count: 3 },
      { key: 'deep work', tag: 'Deep Work', count: 2 },
      { key: '个人', tag: '个人', count: 1 },
    ])
    const mixed = buildRows([
      { sessionId: 'a', markedAt: 1, tags: ['Deep Work'] },
      { sessionId: 'b', markedAt: 2, tags: ['deep work', 'personal'] },
    ], sessions, workspaces, undefined)
    // The display spelling is the first one encountered in row order (b is more recent).
    expect(collectTags(mixed)).toEqual([
      { key: 'deep work', tag: 'deep work', count: 2 },
      { key: 'personal', tag: 'personal', count: 1 },
    ])
  })

  it('searches tag text and applies selected tags as a case-insensitive AND filter', () => {
    const rows = buildRows(taggedItems, sessions, workspaces, undefined)
    expect(filterRows(rows, 'deep').map((row) => row.sessionId)).toEqual(['a'])
    expect(filterRows(rows, '', ['工作']).map((row) => row.sessionId).sort()).toEqual(['a', 'b'])
    expect(filterRows(rows, '', ['工作', 'deep work']).map((row) => row.sessionId)).toEqual(['a'])
    expect(filterRows(rows, '', ['DEEP WORK']).map((row) => row.sessionId)).toEqual(['a'])
    expect(filterRows(rows, '', ['工作', '个人'])).toEqual([])
    expect(filterRows(rows, 'beta', ['工作']).map((row) => row.sessionId)).toEqual(['b'])
    const copy = filterRows(rows, '')
    expect(copy).not.toBe(rows)
    expect(copy.map((row) => row.sessionId)).toEqual(rows.map((row) => row.sessionId))
  })
})

describe('untagged filter', () => {
  it('keeps only rows without tags and combines with search', () => {
    const rows = buildRows([
      { sessionId: 'a', markedAt: 1, tags: ['工作'] },
      { sessionId: 'b', markedAt: 2 },
      { sessionId: 'c', markedAt: 3, tags: [] },
    ], sessions, workspaces, undefined)
    expect(filterRows(rows, '', [], true).map((row) => row.sessionId).sort()).toEqual(['b', 'c'])
    expect(filterRows(rows, '', ['工作'], true)).toEqual([])
    expect(filterRows(rows, 'beta', [], true).map((row) => row.sessionId)).toEqual(['b'])
    expect(filterRows(rows, '', [], false).map((row) => row.sessionId).sort()).toEqual(['a', 'b', 'c'])
  })
})
