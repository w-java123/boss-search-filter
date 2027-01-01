export interface SearchRules {
  enabled: boolean
  include: string
  exclude: string
  days: number
}

export interface SearchJob {
  id: string
  title: string
  company: string
  salary: string
}

export interface SearchRecord extends SearchJob {
  time: number
  query: string
  reason: string
  cached: boolean
}

export const rulesKey = 'bossHelperSearchRules'
export const journalKey = 'bossHelperSearchJournal'
export const defaultRules: SearchRules = { enabled: false, include: '', exclude: '', days: 3 }
export type Rejections = Record<string, { reason: string; until: number }>

export const day = 86400000

const normalize = (value: string) => value.normalize('NFKC').toLowerCase().replace(/\s/g, '')
const terms = (value: string) => value.split(/[,，、\n]+/).map(normalize).filter(Boolean)

export function createSearchMatcher(rules: SearchRules, rejected: Rejections, now = Date.now()) {
  const include = terms(rules.include)
  const exclude = terms(rules.exclude)
  const prefix = JSON.stringify([include, exclude, rules.days])
  return (job: SearchJob) => {
    const title = normalize(job.title)
    const key = JSON.stringify([prefix, job.id, title])
    const previous = job.id && rejected[key]?.until > now ? rejected[key] : undefined
    const blocked = !previous && exclude.find((term) => title.includes(term))
    const reason = previous?.reason || (blocked ? '标题命中排除词：' + blocked :
      include.length && !include.some((term) => title.includes(term)) ? '标题未命中包含词' : '')
    return { key, reason, cached: Boolean(previous) }
  }
}

export function applySearchRules(
  jobs: SearchJob[],
  rules: SearchRules,
  query: string,
  journal: { rejected: Rejections; logs: SearchRecord[] },
  now = Date.now(),
) {
  for (const [key, value] of Object.entries(journal.rejected)) {
    if (value.until <= now) delete journal.rejected[key]
  }

  const match = createSearchMatcher(rules, journal.rejected, now)
  const records = jobs.map((job) => {
    const { key, reason, cached } = match(job)
    if (job.id && reason && !cached) {
      journal.rejected[key] = { reason, until: now + (rules.days === 7 ? 7 : 3) * day }
    }
    return { ...job, time: now, query, reason, cached }
  })

  journal.rejected = Object.fromEntries(Object.entries(journal.rejected).slice(-1200))
  journal.logs = journal.logs.concat(records).slice(-2000)
  return records
}
