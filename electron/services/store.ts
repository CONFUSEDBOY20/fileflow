import { app } from 'electron'
import fs from 'fs'
import path from 'path'

export class Store {
  private dataDir: string
  private cache = new Map<string, unknown>()
  private writeTimers = new Map<string, NodeJS.Timeout>()

  constructor() {
    this.dataDir = path.join(app.getPath('userData'), 'data')
    if (!fs.existsSync(this.dataDir)) {
      fs.mkdirSync(this.dataDir, { recursive: true })
    }
  }

  private getFilePath(key: string): string {
    return path.join(this.dataDir, `${key}.json`)
  }

  get<T>(key: string, defaultValue: T): T {
    // Return from in-memory cache if available
    if (this.cache.has(key)) {
      return this.cache.get(key) as T
    }

    const filePath = this.getFilePath(key)
    try {
      if (fs.existsSync(filePath)) {
        const data = fs.readFileSync(filePath, 'utf-8')
        const parsed = JSON.parse(data) as T
        this.cache.set(key, parsed)
        return parsed
      }
    } catch (e) {
      console.error(`Error reading store key "${key}":`, e)
    }
    return defaultValue
  }

  set<T>(key: string, value: T): void {
    this.cache.set(key, value)

    // Debounce disk writes — flush after 300ms of no further writes
    const existing = this.writeTimers.get(key)
    if (existing) clearTimeout(existing)

    this.writeTimers.set(
      key,
      setTimeout(() => {
        this.writeTimers.delete(key)
        const filePath = this.getFilePath(key)
        try {
          fs.writeFileSync(filePath, JSON.stringify(value, null, 2), 'utf-8')
        } catch (e) {
          console.error(`Error writing store key "${key}":`, e)
        }
      }, 300)
    )
  }

  /** Flush all pending writes immediately (call before app quit). */
  flush(): void {
    this.writeTimers.forEach((timer, key) => {
      clearTimeout(timer)
      const value = this.cache.get(key)
      if (value !== undefined) {
        const filePath = this.getFilePath(key)
        try {
          fs.writeFileSync(filePath, JSON.stringify(value, null, 2), 'utf-8')
        } catch (e) {
          console.error(`Error flushing store key "${key}":`, e)
        }
      }
    })
    this.writeTimers.clear()
  }

  delete(key: string): void {
    this.cache.delete(key)
    const existing = this.writeTimers.get(key)
    if (existing) {
      clearTimeout(existing)
      this.writeTimers.delete(key)
    }
    const filePath = this.getFilePath(key)
    try {
      if (fs.existsSync(filePath)) {
        fs.unlinkSync(filePath)
      }
    } catch (e) {
      console.error(`Error deleting store key "${key}":`, e)
    }
  }
}
