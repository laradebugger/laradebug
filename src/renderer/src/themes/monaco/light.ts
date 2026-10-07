/**
 * Monaco Editor Light Theme
 */
import type { MonacoTheme } from '../types'
import { zinc, syntaxLight } from '../colors'

export const monacoLightTheme: MonacoTheme = {
  base: 'vs',
  inherit: true,
  rules: [
    // Comments - gray italic
    { token: 'comment.php', foreground: syntaxLight.comment.replace('#', ''), fontStyle: 'italic' },

    // Variables - red/rose
    { token: 'variable.php', foreground: syntaxLight.variable.replace('#', '') },

    // Classes/Types - blue
    { token: 'type.identifier.php', foreground: syntaxLight.type.replace('#', '') },
    { token: 'type.php', foreground: syntaxLight.type.replace('#', '') },

    // Default identifiers - dark gray
    { token: 'identifier.php', foreground: zinc[800].replace('#', '') },

    // Function calls - orange
    { token: 'function.php', foreground: syntaxLight.function.replace('#', '') },

    // Keywords - purple
    { token: 'keyword.php', foreground: syntaxLight.keyword.replace('#', '') },

    // Numbers - amber
    { token: 'number.php', foreground: syntaxLight.number.replace('#', '') },
    { token: 'number.float.php', foreground: syntaxLight.number.replace('#', '') },
    { token: 'number.hex.php', foreground: syntaxLight.number.replace('#', '') },
    { token: 'number.binary.php', foreground: syntaxLight.number.replace('#', '') },
    { token: 'number.octal.php', foreground: syntaxLight.number.replace('#', '') },

    // Strings - green
    { token: 'string.php', foreground: syntaxLight.string.replace('#', '') },
    { token: 'string.escape.php', foreground: syntaxLight.string.replace('#', '') },

    // Operators - gray
    { token: 'operator.php', foreground: zinc[600].replace('#', '') },

    // Delimiters - gray
    { token: 'delimiter.php', foreground: syntaxLight.delimiter.replace('#', '') },
    { token: 'delimiter.parenthesis.php', foreground: syntaxLight.delimiter.replace('#', '') }
  ],
  colors: {
    'editor.background': '#ffffff',
    'editor.foreground': zinc[800],
    'editor.lineHighlightBackground': zinc[100],
    'editor.selectionBackground': zinc[200],
    'editor.inactiveSelectionBackground': zinc[200] + '80',
    'editorLineNumber.foreground': '#62626b',
    'editorLineNumber.activeForeground': zinc[900],
    'editorCursor.foreground': zinc[900],
    'editorWhitespace.foreground': zinc[300],
    'editorIndentGuide.background': zinc[200],
    'editorIndentGuide.activeBackground': zinc[400],
    'editor.wordHighlightBackground': zinc[200] + '80',
    'editor.wordHighlightStrongBackground': zinc[300] + '80',
    'editorBracketMatch.background': zinc[200],
    'editorBracketMatch.border': zinc[900]
  }
}
