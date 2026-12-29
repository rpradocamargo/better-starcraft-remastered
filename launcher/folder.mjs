// Finds where StarCraft: Remastered is installed.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

export const ROOT = path.join(os.homedir(), '.sc-smooth-motion')
export const SETTINGS_FILE = path.join(ROOT, 'settings.json')

export const readJson = file => {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8')) ?? {}
  } catch {
    return {}
  }
}

/** The text of a registry value, or nothing if there isn't one. */
export function registry(key, name) {
  try {
    const out = execFileSync('reg', ['query', key, '/v', name], {
      encoding: 'utf8',
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'ignore'],
    })
    return /REG_\w+\s+(.+)/.exec(out)?.[1].trim()
  } catch {
    return undefined
  }
}

export const isStarcraft = folder =>
  !!folder && fs.existsSync(path.join(folder, 'x86_64', 'StarCraft.exe'))

export function findStarcraft() {
  const uninstall = 'SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\StarCraft'
  const places = [
    () => process.env.SC_FOLDER,
    () => readJson(SETTINGS_FILE).folder,
    () => registry(`HKLM\\${uninstall}`, 'InstallLocation'),
    ...[process.env['ProgramFiles(x86)'], process.env.ProgramFiles, 'C:\\Games', 'D:\\Games', 'D:\\', 'E:\\Games']
      .map(x => () => x && path.join(x, 'StarCraft')),
  ]
  for (const place of places) {
    const folder = place()
    if (isStarcraft(folder)) return folder
  }
}
