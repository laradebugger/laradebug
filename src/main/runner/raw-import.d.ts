// Vite inlines a file imported with `?raw` as a string; tsc needs to be told.
declare module '*.php?raw' {
  const source: string
  export default source
}
