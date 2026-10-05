// The database host and port overrides: checked the same way where they are typed and where
// they become `docker exec -e` arguments, so nothing with spaces or shell characters gets through
export function isValidDbHost(host: string): boolean {
  return /^[A-Za-z0-9._:-]{1,253}$/.test(host)
}

export function isValidDbPort(port: number): boolean {
  return Number.isInteger(port) && port >= 1 && port <= 65535
}
