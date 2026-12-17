import { existsSync } from 'node:fs'

export function load() {
  if (existsSync('.env')) process.loadEnvFile('.env')
}
