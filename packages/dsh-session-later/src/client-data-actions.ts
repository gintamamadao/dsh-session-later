import React from 'react'
import {
  MAX_IMPORT_FILE_BYTES,
  normalizeState,
  planImport,
  pruneRemoved,
  type LaterState,
} from './shared.js'
import { errorMessage } from './later-client-store.js'
import { fill } from './client-dict.js'

const h = React.createElement

/**
 * Export button + import file picker with size limit, client-side validation,
 * add/skip preview and explicit merge / replace choice.
 */
export function DataActions(props: any): React.ReactNode {
  const { store, snapshot, t, notify } = props
  const [pendingImport, setPendingImport] = React.useState<{ incoming: LaterState; added: number; skipped: number; fileName: string } | null>(null)
  const [confirmReplaceImport, setConfirmReplaceImport] = React.useState(false)
  const fileInputRef = React.useRef<HTMLInputElement | null>(null)

  const exportJson = (): void => {
    try {
      const data = store.exportState()
      const blob = new Blob([`${JSON.stringify(data, null, 2)}\n`], { type: 'application/json' })
      const url = typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function' ? URL.createObjectURL(blob) : ''
      const anchor = document.createElement('a')
      const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
      anchor.href = url || `data:application/json;charset=utf-8,${encodeURIComponent(JSON.stringify(data))}`
      anchor.download = `session-later-${stamp}.json`
      anchor.style.display = 'none'
      anchor.click()
      if (url.length > 0) {
        try { URL.revokeObjectURL(url) } catch { /* ignore */ }
      }
    } catch (error) {
      notify(errorMessage(error), false)
    }
  }

  const importFile = (event: React.ChangeEvent<HTMLInputElement>): void => {
    const input = event.target
    const file = input.files && input.files[0] ? input.files[0] : null
    if (file === null) return
    input.value = ''
    if (file.size > MAX_IMPORT_FILE_BYTES) {
      notify(fill(t('importTooLarge'), { mb: MAX_IMPORT_FILE_BYTES / (1024 * 1024) }), false)
      return
    }
    const readText = typeof file.text === 'function'
      ? file.text()
      : new Promise<string>((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '')
        reader.onerror = () => reject(reader.error ?? new Error('读取文件失败'))
        reader.readAsText(file)
      })
    void readText.then((text) => {
      let parsed: unknown
      try {
        parsed = JSON.parse(text)
      } catch {
        notify(t('importInvalid'), false)
        return
      }
      let normalized: LaterState
      try {
        normalized = pruneRemoved(normalizeState(parsed), Date.now())
      } catch (error) {
        notify(errorMessage(error), false)
        return
      }
      const plan = planImport(store.exportState(), normalized)
      setConfirmReplaceImport(false)
      setPendingImport({ incoming: normalized, added: plan.added, skipped: plan.skipped, fileName: file.name })
    }, (error) => {
      notify(errorMessage(error), false)
    })
  }

  const confirmImport = (mode: 'merge' | 'replace'): void => {
    const pending = pendingImport
    if (pending === null) return
    if (mode === 'replace' && !confirmReplaceImport) {
      setConfirmReplaceImport(true)
      return
    }
    void store.importState(pending.incoming, mode).then((ok: boolean) => {
      if (!ok) return
      setPendingImport(null)
      setConfirmReplaceImport(false)
      if (mode === 'replace') {
        notify(fill(t('importReplacedToast'), { count: pending.added + pending.skipped }), true)
      } else {
        notify(fill(t('importDoneToast'), { added: pending.added }), true)
      }
    })
  }

  const importPreview = pendingImport !== null
    ? h('div', { className: 'dsl-banner dsl-import-preview', role: 'status' },
      h('span', { className: 'dsl-banner-text' }, fill(t('importPreview'), {
        file: pendingImport.fileName, added: pendingImport.added, skipped: pendingImport.skipped,
      })),
      h('button', {
        type: 'button', className: 'dsl-action',
        disabled: snapshot.importPending || snapshot.phase !== 'ready',
        onClick: () => confirmImport('merge'),
      }, t('importMerge')),
      h('button', {
        type: 'button', className: 'dsl-action',
        disabled: snapshot.importPending || snapshot.phase !== 'ready',
        onClick: () => confirmImport('replace'),
      }, confirmReplaceImport
        ? fill(t('importReplaceConfirm'), { count: pendingImport.added + pendingImport.skipped })
        : t('importReplace')),
      h('button', {
        type: 'button', className: 'dsl-action',
        onClick: () => { setPendingImport(null); setConfirmReplaceImport(false) },
      }, t('bulkCancel')))
    : null

  const dataActions = h('div', { className: 'dsl-data-actions', role: 'group', 'aria-label': t('dataActionsLabel') },
    h('button', {
      type: 'button', className: 'dsl-text-button',
      disabled: snapshot.phase !== 'ready',
      onClick: exportJson,
    }, t('exportJson')),
    h('button', {
      type: 'button', className: 'dsl-text-button',
      disabled: snapshot.importPending || snapshot.phase !== 'ready',
      title: t('importHint'),
      onClick: () => {
        const input = fileInputRef.current
        if (input !== null) input.click()
      },
    }, t('importJson')),
    h('input', {
      ref: fileInputRef, type: 'file', accept: 'application/json,.json',
      'aria-label': t('importJson'), style: { display: 'none' }, onChange: importFile,
    }),
    h('span', { className: 'dsl-data-hint' }, t('importHint')))

  return h(React.Fragment, null, importPreview, dataActions)
}
