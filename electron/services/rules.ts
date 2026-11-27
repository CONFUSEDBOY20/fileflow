import path from 'path'

export interface SmartRule {
  id: string
  enabled: boolean
  condition: {
    type: 'extension' | 'filename-contains' | 'filename-starts' | 'filename-ends' | 'size-gt' | 'size-lt'
    value: string
  }
  destination: string
  priority: number
}

// Cache sorted/filtered rules to avoid re-sorting on every file
let cachedRulesRef: SmartRule[] | null = null
let sortedEnabledRules: SmartRule[] = []

function getSortedRules(rules: SmartRule[]): SmartRule[] {
  if (cachedRulesRef === rules) return sortedEnabledRules
  sortedEnabledRules = rules
    .filter(r => r.enabled)
    .sort((a, b) => a.priority - b.priority)
  cachedRulesRef = rules
  return sortedEnabledRules
}

export function applyRules(
  fileName: string,
  fileSize: number,
  rules: SmartRule[]
): { matched: boolean; destination: string } | null {
  const sorted = getSortedRules(rules)
  if (sorted.length === 0) return null

  const nameLower = fileName.toLowerCase()
  const ext = path.extname(fileName).toLowerCase()
  // Lazy — only computed if needed
  let nameNoExt: string | null = null

  for (const rule of sorted) {
    const { type, value } = rule.condition
    const valueLower = value.toLowerCase()
    let matched = false

    switch (type) {
      case 'extension': {
        const normalizedValue = valueLower.startsWith('.') ? valueLower : `.${valueLower}`
        matched = ext === normalizedValue
        break
      }
      case 'filename-contains':
        matched = nameLower.includes(valueLower)
        break
      case 'filename-starts':
        matched = nameLower.startsWith(valueLower)
        break
      case 'filename-ends': {
        if (nameNoExt === null) nameNoExt = path.parse(fileName).name.toLowerCase()
        matched = nameNoExt.endsWith(valueLower)
        break
      }
      case 'size-gt':
        matched = fileSize > parseInt(value, 10)
        break
      case 'size-lt':
        matched = fileSize < parseInt(value, 10)
        break
    }

    if (matched) {
      return { matched: true, destination: rule.destination }
    }
  }

  return null
}
