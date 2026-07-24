import type { Monaco } from '@monaco-editor/react'

let defined = false

export function defineCatalystMonacoTheme(monaco: Monaco) {
  if (defined) return
  defined = true

  monaco.editor.defineTheme('catalyst', {
    base: 'vs-dark',
    inherit: true,
    rules: [
      { token: 'comment', foreground: '8a96ab', fontStyle: 'italic' },
      { token: 'string', foreground: '6b9eff' },
      { token: 'number', foreground: 'c9a227' },
      { token: 'keyword', foreground: 'c9a227' },
      { token: 'type', foreground: '6b9eff' },
      { token: 'function', foreground: 'e8eef7' },
    ],
    colors: {
      'editor.background': '#0b1018',
      'editor.foreground': '#e8eef7',
      'editorLineNumber.foreground': '#4a5a72',
      'editorLineNumber.activeForeground': '#c9a227',
      'editor.selectionBackground': '#1c274080',
      'editor.lineHighlightBackground': '#101722',
      'editorCursor.foreground': '#c9a227',
      'editorGutter.background': '#0e131e',
      'editorWidget.background': '#121925',
      'editorWidget.border': '#1e2838',
      'scrollbarSlider.background': '#2a354880',
      'scrollbarSlider.hoverBackground': '#2a3548cc',
    },
  })
}
