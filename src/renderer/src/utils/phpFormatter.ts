export interface FormatResult {
  success: boolean
  code: string
  error?: string
}

export async function formatPhpCode(code: string): Promise<FormatResult> {
  if (!code.trim()) {
    return { success: true, code }
  }

  try {
    return await window.electronAPI.formatPhpCode(code)
  } catch (err: any) {
    return {
      success: false,
      code,
      error: err?.message || 'Failed to format PHP code'
    }
  }
}
