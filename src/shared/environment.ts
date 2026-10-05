import type { SshEnvironment } from './types'

/** What the project and its database say about where they run */
export interface EnvironmentFacts {
  appEnv: string | null // app()->environment(); null when it could not be read
  host: string | null
  database: string | null
  sshEnvironment?: SshEnvironment | null
  treatAsProduction?: boolean
}

export interface EnvironmentAssessment {
  name: string // what the badges show
  production: boolean
  reasons: string[] // why it counts as production, for the card and the model
}

// "prod" or "production" as a word of its own: db-prod, shop_production, prod.example.com
const PROD_WORD = /(^|[^a-z])prod(uction)?([^a-z]|$)/i

/**
 * Production when any of them says so: APP_ENV, a database host or name, the SSH target, or the
 * project's own switch. Nothing known counts as production too.
 */
export function assessEnvironment(facts: EnvironmentFacts): EnvironmentAssessment {
  const reasons: string[] = []
  if (facts.treatAsProduction) reasons.push('the project is marked production')
  if (facts.appEnv === null) reasons.push('the environment could not be read')
  else if (/^prod(uction)?$/i.test(facts.appEnv)) reasons.push(`APP_ENV is ${facts.appEnv}`)
  if (facts.sshEnvironment === 'production') reasons.push('the SSH target is production')
  if (facts.host && PROD_WORD.test(facts.host)) reasons.push(`the database host is ${facts.host}`)
  if (facts.database && PROD_WORD.test(facts.database)) {
    reasons.push(`the database is ${facts.database}`)
  }
  const production = reasons.length > 0
  const name =
    facts.appEnv === null && reasons.length === 1
      ? 'unknown'
      : production
        ? 'production'
        : facts.appEnv!
  return { name, production, reasons }
}
