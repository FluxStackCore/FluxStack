#!/usr/bin/env bun

/**
 * Version Synchronization Utility
 * Ensures version consistency between package.json and version.ts
 */

import { existsSync, readFileSync, writeFileSync } from 'fs'
import { join } from 'path'
import { buildLogger } from './build-logger'

interface PackageJson {
  version: string
  [key: string]: unknown
}

/**
 * Read version from package.json
 */
function getPackageVersion(): string {
  const packagePath = join(process.cwd(), 'package.json')
  const packageContent = readFileSync(packagePath, 'utf-8')
  const packageJson: PackageJson = JSON.parse(packageContent)
  return packageJson.version
}

function getPackageName(): unknown {
  return (JSON.parse(readFileSync(join(process.cwd(), 'package.json'), 'utf-8')) as PackageJson).name
}

/**
 * Update version.ts with the version from package.json
 */
function updateVersionFile(version: string, silent = false): void {
  const versionPath = join(process.cwd(), 'core/utils/version.ts')
  const versionContent = `/**
 * FluxStack Framework Version
 * Single source of truth for version number
 * Auto-synced with package.json
 */
export const FLUXSTACK_VERSION = '${version}'
`
  // O build chama isto toda vez: com a versão já certa, não regrava um arquivo do framework.
  if (existsSync(versionPath) && readFileSync(versionPath, 'utf-8').replaceAll('\r\n', '\n') === versionContent) return
  writeFileSync(versionPath, versionContent)
  if (!silent) {
    buildLogger.success(`✅ version.ts atualizado para a v${version}`)
  }
}

/**
 * Main sync function
 */
function syncVersion(silent = false): void {
  try {
    // Num projeto criado, o package.json tem a versão do app, não a do framework.
    if (getPackageName() !== 'create-fluxstack') return
    const packageVersion = getPackageVersion()
    updateVersionFile(packageVersion, silent)
    if (!silent) {
      buildLogger.info(`🔄 Versão sincronizada: v${packageVersion}`)
    }
  } catch (error) {
    if (!silent) {
      buildLogger.error('❌ Não foi possível sincronizar a versão:', error)
    }
    process.exit(1)
  }
}

// Run if called directly
if (import.meta.main) {
  syncVersion()
}

export { syncVersion, getPackageVersion }
