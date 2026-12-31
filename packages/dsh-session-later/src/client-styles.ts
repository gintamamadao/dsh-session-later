/** Scoped panel styles. Colors come only from DSH theme tokens. */
export const PANEL_CSS = `
.dsl-panel { height: 100%; overflow-y: auto; background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary); }
.dsl-page { max-width: 860px; margin: 0 auto; padding: 36px 32px 48px; box-sizing: border-box; }
.dsl-header { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; }
.dsl-title { margin: 0; font-size: 26px; line-height: 1.25; font-weight: 600; letter-spacing: -0.01em; }
.dsl-title:focus { outline: none; }
.dsl-title:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 4px; border-radius: 4px; }
.dsl-subtitle { margin: 8px 0 0; color: var(--dsw-alias-label-secondary); font-size: 13px; line-height: 1.6; }
.dsl-count { flex: none; display: inline-flex; align-items: center; height: 24px; padding: 0 10px; margin-top: 4px; border-radius: 999px; font-size: 12px; font-variant-numeric: tabular-nums; color: var(--dsw-alias-label-secondary); background: var(--dsw-alias-bg-layer-2); border: 1px solid var(--dsw-alias-border-l1); }
.dsl-toolbar { margin-top: 20px; display: flex; align-items: center; gap: 6px; }
.dsl-search-wrap { position: relative; flex: 1; min-width: 0; }
.dsl-search-icon { position: absolute; left: 11px; top: 50%; transform: translateY(-50%); color: var(--dsw-alias-label-secondary); pointer-events: none; display: inline-flex; }
.dsl-search { width: 100%; box-sizing: border-box; height: 36px; padding: 0 12px 0 34px; border-radius: 10px; border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); font: inherit; font-size: 13px; outline: none; }
.dsl-search::placeholder { color: var(--dsw-alias-label-secondary); }
.dsl-search:focus { border-color: var(--dsw-alias-brand-primary); }
.dsl-tag-filters { margin-top: 12px; display: flex; align-items: center; flex-wrap: wrap; gap: 6px; }
.dsl-tag-filter { display: inline-flex; align-items: center; gap: 6px; max-width: 220px; height: 26px; padding: 0 9px; box-sizing: border-box; border-radius: 999px; border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-secondary); font: inherit; font-size: 12px; line-height: 1; cursor: pointer; }
.dsl-tag-filter:hover { border-color: var(--dsw-alias-border-l2); color: var(--dsw-alias-label-primary); }
.dsl-tag-filter[aria-pressed="true"] { background: var(--dsw-alias-brand-primary); border-color: var(--dsw-alias-brand-primary); color: var(--dsw-alias-bg-base); }
.dsl-tag-filter-text { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dsl-tag-filter-count { flex: none; font-size: 11px; font-variant-numeric: tabular-nums; opacity: .8; }
.dsl-text-button { flex: none; height: 30px; padding: 0 8px; border: none; border-radius: 8px; background: transparent; color: var(--dsw-alias-brand-primary); font: inherit; font-size: 12px; cursor: pointer; }
.dsl-text-button:hover { background: var(--dsw-alias-bg-layer-2); }
.dsl-text-button:disabled { opacity: .45; cursor: default; }
.dsl-banner { margin-top: 16px; display: flex; align-items: center; gap: 10px; padding: 10px 12px; border-radius: 10px; border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-secondary); font-size: 13px; line-height: 1.5; }
.dsl-banner-error { border-color: var(--dsw-alias-state-error-primary); color: var(--dsw-alias-state-error-primary); }
.dsl-banner-text { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.dsl-action { flex: none; height: 28px; padding: 0 10px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 8px; background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); font: inherit; font-size: 12px; cursor: pointer; }
.dsl-action:hover { background: var(--dsw-alias-bg-layer-2); }
.dsl-list { list-style: none; margin: 18px 0 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
.dsl-row { display: flex; flex-direction: column; border: 1px solid var(--dsw-alias-border-l1); border-radius: 12px; background: var(--dsw-alias-bg-layer-1); transition: border-color .15s ease, background .15s ease; }
.dsl-row:hover { border-color: var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-layer-2); }
.dsl-row.is-editing { border-color: var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-layer-2); }
.dsl-row-line { display: flex; align-items: stretch; min-width: 0; }
.dsl-row-main { flex: 1; min-width: 0; display: flex; align-items: center; gap: 12px; padding: 12px 8px 12px 14px; border: none; border-radius: 12px; background: transparent; color: inherit; font: inherit; text-align: left; cursor: pointer; }
.dsl-row-main[aria-disabled="true"] { cursor: default; }
.dsl-row-main:focus-visible, .dsl-icon-button:focus-visible, .dsl-action:focus-visible, .dsl-text-button:focus-visible, .dsl-search:focus-visible, .dsl-tag-filter:focus-visible, .dsl-tag-remove:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: -2px; }
.dsl-row-glyph { flex: none; width: 34px; height: 34px; border-radius: 10px; background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-state-warn-primary); display: inline-flex; align-items: center; justify-content: center; }
.dsl-row.is-archived .dsl-row-glyph, .dsl-row.is-missing .dsl-row-glyph { color: var(--dsw-alias-label-secondary); }
.dsl-row-body { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 4px; }
.dsl-row-title { font-size: 14px; font-weight: 500; line-height: 1.4; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; color: var(--dsw-alias-label-primary); }
.dsl-row.is-missing .dsl-row-title { color: var(--dsw-alias-label-secondary); }
.dsl-row-meta { display: flex; align-items: center; flex-wrap: wrap; gap: 4px 10px; font-size: 12px; line-height: 1.5; color: var(--dsw-alias-label-secondary); min-width: 0; }
.dsl-workspace { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 260px; }
.dsl-chip { display: inline-flex; align-items: center; gap: 4px; padding: 0 6px; height: 18px; border-radius: 5px; font-size: 11px; line-height: 1; background: var(--dsw-alias-bg-layer-1); border: 1px solid var(--dsw-alias-border-l1); color: var(--dsw-alias-label-secondary); white-space: nowrap; }
.dsl-row:hover .dsl-chip { background: var(--dsw-alias-bg-layer-2); }
.dsl-chip-dot { width: 6px; height: 6px; border-radius: 50%; background: currentColor; }
.dsl-chip.is-running { color: var(--dsw-alias-state-success-primary); }
.dsl-chip.is-waiting { color: var(--dsw-alias-state-warn-primary); }
.dsl-chip.is-unread { color: var(--dsw-alias-brand-primary); }
.dsl-chip.is-missing { color: var(--dsw-alias-state-error-primary); }
.dsl-row-tags { display: flex; align-items: center; flex-wrap: wrap; gap: 4px 6px; }
.dsl-row-summary-row { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; }
.dsl-row-summary { font-size: 12px; line-height: 1.55; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; }
.dsl-summary-btn { height: 24px; padding: 0 6px; }
.dsl-edit-summary-btn { height: 24px; padding: 0 6px; }
.dsl-summary-editor { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 8px 12px 12px 60px; border-top: 1px solid var(--dsw-alias-border-l1); cursor: default; }
.dsl-summary-input { flex: 1; min-width: 200px; min-height: 44px; resize: vertical; box-sizing: border-box; padding: 6px 9px; border-radius: 8px; border: 1px solid var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary); font: inherit; font-size: 12px; line-height: 1.5; outline: none; }
.dsl-summary-input:focus { border-color: var(--dsw-alias-brand-primary); }
.dsl-tag { display: inline-flex; align-items: center; gap: 2px; max-width: 180px; min-width: 0; height: 19px; padding: 0 6px; box-sizing: border-box; border-radius: 5px; border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-brand-primary); font-size: 11px; line-height: 1; white-space: nowrap; }
.dsl-row:hover .dsl-tag { background: var(--dsw-alias-bg-layer-1); }
.dsl-tag-text { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.dsl-tag-remove { display: inline-flex; align-items: center; justify-content: center; flex: none; width: 16px; height: 16px; padding: 0; border: none; border-radius: 4px; background: transparent; color: inherit; font: inherit; font-size: 12px; line-height: 1; cursor: pointer; }
.dsl-tag-remove:hover:not(:disabled) { background: var(--dsw-alias-bg-layer-2); }
.dsl-tag-remove:disabled { opacity: .45; cursor: default; }
.dsl-tag-editor { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 8px 12px 12px 60px; border-top: 1px solid var(--dsw-alias-border-l1); cursor: default; }
.dsl-tag-editor-chips { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; }
.dsl-tag-input-row { display: flex; align-items: center; gap: 6px; flex: 1; min-width: 200px; }
.dsl-tag-input { flex: 1; min-width: 0; height: 30px; box-sizing: border-box; padding: 0 9px; border-radius: 8px; border: 1px solid var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary); font: inherit; font-size: 12px; outline: none; }
.dsl-tag-input::placeholder { color: var(--dsw-alias-label-secondary); }
.dsl-tag-input:focus { border-color: var(--dsw-alias-brand-primary); }
.dsl-tag-input:disabled { opacity: .55; cursor: default; }
.dsl-tag-count { flex: none; font-size: 11px; color: var(--dsw-alias-label-secondary); font-variant-numeric: tabular-nums; }
.dsl-tag-error { flex-basis: 100%; margin: 0; font-size: 12px; line-height: 1.5; color: var(--dsw-alias-state-error-primary); }
.dsl-tag-suggestions { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; flex-basis: 100%; }
.dsl-tag-suggest-label { font-size: 11px; color: var(--dsw-alias-label-secondary); }
.dsl-tag-suggest { height: 22px; padding: 0 7px; border-radius: 5px; border: 1px dashed var(--dsw-alias-border-l2); background: transparent; color: var(--dsw-alias-label-secondary); font: inherit; font-size: 11px; line-height: 1; cursor: pointer; }
.dsl-tag-suggest:hover:not(:disabled) { border-color: var(--dsw-alias-brand-primary); color: var(--dsw-alias-brand-primary); }
.dsl-tag-suggest:disabled { opacity: .45; cursor: default; }
.dsl-tag-suggest:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 2px; }
.dsl-tag-manager-toggle { margin-top: 10px; display: flex; align-items: center; }
.dsl-tag-manager { margin-top: 10px; padding: 10px 12px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px; background: var(--dsw-alias-bg-layer-1); display: flex; flex-direction: column; gap: 6px; }
.dsl-tag-manager-row { display: flex; align-items: center; flex-wrap: wrap; gap: 6px 8px; font-size: 12px; min-width: 0; }
.dsl-tag-manager-name { min-width: 0; max-width: 280px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--dsw-alias-brand-primary); }
.dsl-tag-manager-count { margin-right: auto; font-size: 11px; color: var(--dsw-alias-label-secondary); font-variant-numeric: tabular-nums; }
.dsl-tag-manager-input { flex: 1; min-width: 120px; max-width: 240px; height: 28px; box-sizing: border-box; padding: 0 8px; border-radius: 7px; border: 1px solid var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary); font: inherit; font-size: 12px; outline: none; }
.dsl-tag-manager-input:focus { border-color: var(--dsw-alias-brand-primary); }
.dsl-row-check { flex: none; display: flex; align-items: center; padding-left: 10px; }
.dsl-row-check input { width: 15px; height: 15px; margin: 0; accent-color: var(--dsw-alias-brand-primary); cursor: pointer; }
.dsl-row-check input:disabled { cursor: default; opacity: .45; }
.dsl-row-check input:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 2px; border-radius: 3px; }
.dsl-bulk-bar { margin-top: 12px; display: flex; align-items: center; flex-wrap: wrap; gap: 8px; padding: 10px 12px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px; background: var(--dsw-alias-bg-layer-1); }
.dsl-bulk-count { font-size: 12px; color: var(--dsw-alias-label-secondary); white-space: nowrap; }
.dsl-bulk-input { flex: 1; min-width: 160px; max-width: 320px; }
.dsl-pin-retry { margin-top: 8px; display: flex; align-items: center; flex-wrap: wrap; gap: 8px; font-size: 12px; color: var(--dsw-alias-state-warn-primary); }
.dsl-row-side { display: flex; align-items: center; padding-right: 8px; flex: none; }
.dsl-icon-button { display: inline-flex; align-items: center; justify-content: center; width: 30px; height: 30px; padding: 0; border-radius: 8px; border: none; background: transparent; color: var(--dsw-alias-label-secondary); cursor: pointer; }
.dsl-icon-button:hover:not(:disabled) { background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); }
.dsl-icon-button.dsl-remove:hover:not(:disabled) { color: var(--dsw-alias-state-error-primary); }
.dsl-icon-button:disabled { opacity: .45; cursor: default; }
.dsl-empty { margin-top: 28px; display: flex; flex-direction: column; align-items: center; text-align: center; padding: 48px 24px; border: 1px dashed var(--dsw-alias-border-l2); border-radius: 14px; background: var(--dsw-alias-bg-layer-1); }
.dsl-empty-icon { width: 48px; height: 48px; border-radius: 14px; display: flex; align-items: center; justify-content: center; background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-state-warn-primary); margin-bottom: 14px; }
.dsl-empty-title { font-size: 15px; font-weight: 600; margin: 0; }
.dsl-empty-hint { margin: 6px 0 0; max-width: 420px; font-size: 13px; line-height: 1.65; color: var(--dsw-alias-label-secondary); }
.dsl-pin-switch-row { margin-top: 18px; display: flex; align-items: center; justify-content: space-between; gap: 16px; padding: 12px 14px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 12px; background: var(--dsw-alias-bg-layer-1); }
.dsl-pin-switch-text { min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.dsl-pin-switch-title { font-size: 13px; font-weight: 500; line-height: 1.5; color: var(--dsw-alias-label-primary); }
.dsl-pin-switch-hint { font-size: 12px; line-height: 1.55; color: var(--dsw-alias-label-secondary); }
.dsl-removed-toggle-row { margin-top: 10px; display: flex; align-items: center; flex-wrap: wrap; gap: 8px; }
.dsl-removed { margin-top: 18px; }
.dsl-removed-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; }
.dsl-removed-head .dsl-removed-hint { flex: 1; }
.dsl-delete-removed { color: var(--dsw-alias-state-error-primary); }
.dsl-import-preview { flex-wrap: wrap; }
.dsl-removed-hint { margin: 0 0 8px; font-size: 12px; line-height: 1.55; color: var(--dsw-alias-label-secondary); }
.dsl-removed-row .dsl-row-glyph { color: var(--dsw-alias-label-secondary); }
.dsl-data-actions { margin-top: 18px; display: flex; align-items: center; flex-wrap: wrap; gap: 6px; }
.dsl-data-hint { font-size: 12px; line-height: 1.55; color: var(--dsw-alias-label-secondary); }
.dsl-switch { flex: none; position: relative; width: 38px; height: 22px; padding: 0; box-sizing: border-box; border-radius: 999px; border: 1px solid var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-layer-2); cursor: pointer; transition: background .15s ease, border-color .15s ease; }
.dsl-switch:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 2px; }
.dsl-switch[aria-checked="true"] { background: var(--dsw-alias-brand-primary); border-color: var(--dsw-alias-brand-primary); }
.dsl-switch:disabled { opacity: .5; cursor: default; }
.dsl-switch-thumb { position: absolute; top: 2px; left: 2px; width: 16px; height: 16px; border-radius: 50%; background: var(--dsw-alias-bg-base); box-shadow: 0 1px 2px rgba(0, 0, 0, .2); transition: transform .15s ease; }
.dsl-switch[aria-checked="true"] .dsl-switch-thumb { transform: translateX(16px); }
.dsl-footer { margin: 22px 0 0; font-size: 12px; line-height: 1.6; color: var(--dsw-alias-label-secondary); }
.dsl-loading { margin-top: 28px; padding: 36px 24px; text-align: center; color: var(--dsw-alias-label-secondary); font-size: 13px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 14px; background: var(--dsw-alias-bg-layer-1); }
.dsl-spinner { display: inline-block; width: 14px; height: 14px; margin-right: 8px; vertical-align: -2px; border: 2px solid var(--dsw-alias-border-l2); border-top-color: var(--dsw-alias-brand-primary); border-radius: 50%; animation: dsl-spin .8s linear infinite; }
@keyframes dsl-spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .dsl-spinner { animation: none; } .dsl-switch, .dsl-switch-thumb { transition: none; } }
@media (max-width: 640px) { .dsl-page { padding: 22px 16px 36px; } .dsl-workspace { max-width: 160px; } .dsl-tag-editor { padding-left: 12px; } }
`
