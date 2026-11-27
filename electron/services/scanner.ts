import fs from 'fs'
import path from 'path'
import { BrowserWindow } from 'electron'

export interface ScannedFile {
  name: string
  path: string
  extension: string
  size: number
  modifiedAt: number
  isHidden: boolean
}

export interface ScanOptions {
  includeSubfolders: boolean
  excludeHidden: boolean
  excludeSystem: boolean
  excludedExtensions: string[]
  excludedFolders: string[]
  minFileSize: number | null
  maxFileSize: number | null
}

const SYSTEM_FOLDERS = new Set([
  '$recycle.bin',
  'system volume information',
  'windows',
  'program files',
  'program files (x86)',
  'programdata',
  'node_modules',
  '.git',
  '__pycache__',
])

export async function scanFolder(
  folderPath: string,
  options: ScanOptions,
  window: BrowserWindow
): Promise<ScannedFile[]> {
  const files: ScannedFile[] = []
  let totalFound = 0

  // Pre-compute lowercase excluded sets for O(1) lookups instead of O(n)
  const excludedExtsSet = new Set(options.excludedExtensions)
  const excludedFoldersSet = new Set(
    options.excludedFolders.map(f => f.toLowerCase())
  )

  async function walk(dir: string): Promise<void> {
    let entries: fs.Dirent[]
    try {
      entries = await fs.promises.readdir(dir, { withFileTypes: true })
    } catch {
      return // Skip inaccessible directories
    }

    // Batch directories for sequential recursion, process files in parallel
    const dirs: string[] = []
    const fileEntries: { name: string; fullPath: string }[] = []

    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name)

      if (entry.isDirectory()) {
        if (!options.includeSubfolders) continue
        const dirNameLower = entry.name.toLowerCase()
        if (excludedFoldersSet.has(dirNameLower)) continue
        if (SYSTEM_FOLDERS.has(dirNameLower)) continue
        dirs.push(fullPath)
      } else if (entry.isFile()) {
        if (options.excludeHidden && entry.name.startsWith('.')) continue
        const ext = path.extname(entry.name).toLowerCase()
        if (excludedExtsSet.has(ext)) continue
        fileEntries.push({ name: entry.name, fullPath })
      }
    }

    // Stat files concurrently in batches of 32 for better I/O throughput
    const BATCH_SIZE = 32
    for (let i = 0; i < fileEntries.length; i += BATCH_SIZE) {
      const batch = fileEntries.slice(i, i + BATCH_SIZE)
      const stats = await Promise.allSettled(
        batch.map(f => fs.promises.stat(f.fullPath))
      )

      for (let j = 0; j < batch.length; j++) {
        const result = stats[j]
        if (result.status !== 'fulfilled') continue

        const stat = result.value
        if (options.minFileSize !== null && stat.size < options.minFileSize) continue
        if (options.maxFileSize !== null && stat.size > options.maxFileSize) continue

        const { name, fullPath } = batch[j]
        files.push({
          name,
          path: fullPath,
          extension: path.extname(name).toLowerCase(),
          size: stat.size,
          modifiedAt: stat.mtimeMs,
          isHidden: name.startsWith('.'),
        })
        totalFound++

        // Report progress every 100 files (less IPC overhead)
        if (totalFound % 100 === 0) {
          window.webContents.send('scan-progress', {
            current: totalFound,
            total: 0,
            percentage: -1,
            currentFile: name,
          })
        }
      }
    }

    // Recurse into subdirectories
    for (const subDir of dirs) {
      await walk(subDir)
    }
  }

  await walk(folderPath)

  // Send final progress
  window.webContents.send('scan-progress', {
    current: totalFound,
    total: totalFound,
    percentage: 100,
    currentFile: '',
  })

  return files
}
