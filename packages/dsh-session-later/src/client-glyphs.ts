import React from 'react'

const h = React.createElement


export function BookmarkGlyph({ size = 16, filled = false }: { size?: number; filled?: boolean }): React.ReactNode {
  // A bookmark ribbon: empty outline when not marked, solid amber when marked.
  // It reads as "save for later" and stays distinct from Schedules' clock,
  // pinning's thumbtack and the star used by favorite plugins.
  return h('svg', {
    width: size, height: size, viewBox: '0 0 24 24', fill: 'none',
    'aria-hidden': 'true', focusable: 'false', style: { display: 'block', flex: 'none' },
  }, h('path', {
    d: 'M6.75 4.5h10.5c.69 0 1.25.56 1.25 1.25v13.75l-6.5-4.05-6.5 4.05V5.75c0-.69.56-1.25 1.25-1.25Z',
    stroke: 'currentColor', strokeWidth: 1.8, strokeLinejoin: 'round',
    fill: filled ? 'currentColor' : 'none', fillOpacity: filled ? 0.9 : 0,
  }))
}

export function SearchGlyph({ size = 15 }: { size?: number }): React.ReactNode {
  return h('svg', {
    width: size, height: size, viewBox: '0 0 24 24', fill: 'none',
    'aria-hidden': 'true', focusable: 'false', style: { display: 'block' },
  },
  h('circle', { cx: 10.8, cy: 10.8, r: 6.6, stroke: 'currentColor', strokeWidth: 1.8 }),
  h('path', { d: 'M15.8 15.8l4.4 4.4', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round' }))
}

export function RemoveGlyph({ size = 14 }: { size?: number }): React.ReactNode {
  return h('svg', {
    width: size, height: size, viewBox: '0 0 24 24', fill: 'none',
    'aria-hidden': 'true', focusable: 'false', style: { display: 'block' },
  },
  h('path', {
    d: 'M7 7l10 10M17 7L7 17', stroke: 'currentColor', strokeWidth: 1.9,
    strokeLinecap: 'round',
  }))
}

export function TagGlyph({ size = 15 }: { size?: number }): React.ReactNode {
  return h('svg', {
    width: size, height: size, viewBox: '0 0 24 24', fill: 'none',
    'aria-hidden': 'true', focusable: 'false', style: { display: 'block' },
  },
  h('path', {
    d: 'M4.2 5.6v5.3l8.9 8.9 7.1-7.1-8.9-8.9H5.6a1.4 1.4 0 0 0-1.4 1.4Z',
    stroke: 'currentColor', strokeWidth: 1.8, strokeLinejoin: 'round',
  }),
  h('circle', { cx: 8.4, cy: 8.4, r: 1.25, fill: 'currentColor' }))
}

export function chip(kind: string, label: string, dot: boolean): React.ReactNode {
  return h('span', { key: kind, className: `dsl-chip ${kind}` },
    dot ? h('span', { className: 'dsl-chip-dot', 'aria-hidden': 'true' }) : null,
    label)
}

export function BookmarkMenuIcon(): React.ReactNode {
  return h('span', {
    style: { display: 'inline-flex', alignItems: 'center', justifyContent: 'center', color: 'currentColor' },
  }, h(BookmarkGlyph, { size: 16 }))
}
