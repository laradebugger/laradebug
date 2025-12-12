/**
 * Monaco Editor Dark Theme
 */
import type { MonacoTheme } from '../types'
import { zinc, amber, syntaxDark } from '../colors'

export const monacoDarkTheme: MonacoTheme = {
  base: 'vs-dark',
  inherit: true,
  rules: [
    // Comments - gray/muted italic
    { token: 'comment.php', foreground: syntaxDark.comment.replace('#', ''), fontStyle: 'italic' },

    // Variables - pink/coral (like $user, $wasAdded)
    { token: 'variable.php', foreground: syntaxDark.variable.replace('#', '') },

    // Classes/Types - sky blue (like User, Mail, Foobar)
    { token: 'type.identifier.php', foreground: syntaxDark.type.replace('#', '') },
    { token: 'type.php', foreground: syntaxDark.type.replace('#', '') },

    // Default identifiers - light gray
    { token: 'identifier.php', foreground: zinc[200].replace('#', '') },

    // Function calls - orange
    { token: 'function.php', foreground: syntaxDark.function.replace('#', '') },

    // Keywords - purple (like new, class, function)
    { token: 'keyword.php', foreground: syntaxDark.keyword.replace('#', '') },

    // Numbers - amber
    { token: 'number.php', foreground: syntaxDark.number.replace('#', '') },
    { token: 'number.float.php', foreground: syntaxDark.number.replace('#', '') },
    { token: 'number.hex.php', foreground: syntaxDark.number.replace('#', '') },
    { token: 'number.binary.php', foreground: syntaxDark.number.replace('#', '') },
    { token: 'number.octal.php', foreground: syntaxDark.number.replace('#', '') },

    // Strings - green
    { token: 'string.php', foreground: syntaxDark.string.replace('#', '') },
    { token: 'string.escape.php', foreground: '86efac' },

    // Operators - light gray
    { token: 'operator.php', foreground: zinc[400].replace('#', '') },

    // Delimiters - subtle gray
    { token: 'delimiter.php', foreground: syntaxDark.delimiter.replace('#', '') },
    { token: 'delimiter.parenthesis.php', foreground: syntaxDark.delimiter.replace('#', '') },
  ],
  colors: {
    'editor.background': zinc[900],
    'editor.foreground': zinc[200],
    'editor.lineHighlightBackground': zinc[800],
    'editor.selectionBackground': zinc[700],
    'editor.inactiveSelectionBackground': zinc[700] + '80',
    'editorLineNumber.foreground': zinc[600],
    'editorLineNumber.activeForeground': zinc[400],
    'editorCursor.foreground': amber[400],
    'editorWhitespace.foreground': zinc[700],
    'editorIndentGuide.background': zinc[800],
    'editorIndentGuide.activeBackground': zinc[700],
    'editor.wordHighlightBackground': zinc[700] + '80',
    'editor.wordHighlightStrongBackground': zinc[600] + '80',
    'editorBracketMatch.background': zinc[700],
    'editorBracketMatch.border': amber[400],
  },
}
