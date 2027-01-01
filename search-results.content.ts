import { browser, defineContentScript } from '#imports'
import './search-results.css'
import { createSearchMatcher, defaultRules, journalKey, rulesKey } from './search-filter'
import type { Rejections, SearchJob, SearchRecord, SearchRules } from './search-filter'

const cardSelector = 'li.job-card-wrapper, .job-card-box'
const titleSelector = '.job-name, .job-title a'
const searchPath = '/web/geek/jobs'

function readJob(card: HTMLElement): SearchJob {
  const link = card.querySelector<HTMLAnchorElement>('a[href*="/job_detail/"]')
  return {
    id: link?.pathname.match(/\/job_detail\/([^/.]+)/)?.[1] || card.dataset.jobId || '',
    title: card.querySelector(titleSelector)?.textContent?.trim() ?? '',
    company: card.querySelector('.company-name, .boss-name .company')?.textContent?.trim() ?? '',
    salary: card.querySelector('.salary, .job-salary')?.textContent?.trim() ?? '',
  }
}

async function request(action: string, data = {}) {
  const response = await browser.runtime.sendMessage({ channel: journalKey, action, ...data })
  if (!response || response.error) throw new Error(response?.error ?? '岗位记录服务无响应')
  return response as { records: SearchRecord[]; logs?: SearchRecord[] }
}

export default defineContentScript({
  matches: ['https://www.zhipin.com/web/geek/*'],
  runAt: 'document_start',
  async main() {
    const data = await browser.storage.local.get([rulesKey, journalKey])
    let rules: SearchRules = { ...defaultRules, ...data[rulesKey] }
    let rejectedCache: Rejections = data[journalKey]?.rejected ?? {}
    let generation = 0
    let scheduled = false
    let currentUrl = ''
    let resultByJob = new Map<string, { reason: string }>()
    let seenCards = new WeakMap<HTMLElement, string>()
    let statusError = ''
    let panel: HTMLElement | undefined
    let status: HTMLElement | undefined

    function reset() {
      generation++
      resultByJob = new Map()
      seenCards = new WeakMap()
      statusError = ''
    }

    function scan() {
      scheduled = false
      if (currentUrl !== location.href) {
        currentUrl = location.href
        reset()
      }
      const onSearch = location.pathname === searchPath
      const enabled = onSearch && rules.enabled
      if (document.documentElement?.hasAttribute('data-bh-filter-on') !== enabled) {
        document.documentElement?.toggleAttribute('data-bh-filter-on', enabled)
      }
      if (onSearch && document.body && !panel?.isConnected) mountPanel()
      if (panel) panel.hidden = !onSearch
      if (!enabled) return

      const match = createSearchMatcher(rules, rejectedCache)
      const items = new Map<string, SearchJob>()
      let visible = 0
      let rejected = 0
      for (const card of document.querySelectorAll<HTMLElement>(cardSelector)) {
        if (card.closest(cardSelector) !== card || card.parentElement?.closest(cardSelector)) continue
        const job = readJob(card)
        if (!job.title) continue
        const key = JSON.stringify(job)
        const result = resultByJob.get(key)
        if (seenCards.get(card) !== key || card.dataset.bhResult === undefined) {
          if (!result) {
            resultByJob.set(key, match(job))
            items.set(key, job)
          }
          seenCards.set(card, key)
          card.dataset.bhResult = resultByJob.get(key)?.reason ? 'reject' : 'pass'
        }
        if (card.dataset.bhResult === 'reject') rejected++
        else visible++
      }
      const query = new URL(currentUrl).searchParams.get('query') || ''
      const summary = '当前搜索：' + (query || '未填写') + ' · 展示 ' + visible +
        ' · 隐藏 ' + rejected + (statusError ? ' · ' + statusError : '')
      if (status && status.textContent !== summary) status.textContent = summary
      if (!items.size) return
      const version = generation
      const keys = [...items.keys()]
      void request('scan', { jobs: [...items.values()], rules, query }).then(({ records }) => {
        if (version !== generation) return
        records.forEach((record, index) => {
          const key = keys[index]
          if (key) resultByJob.set(key, record)
        })
      }).catch(() => {
        if (version !== generation) return
        statusError = '记录保存失败'
        queueScan()
      })
    }

    function queueScan() {
      if (scheduled) return
      scheduled = true
      queueMicrotask(scan)
    }

    function mountPanel() {
      panel = document.createElement('aside')
      panel.className = 'bh-filter-panel'
      const shadow = panel.attachShadow({ mode: 'open' })
      shadow.innerHTML = `
        <style>
          :host{font:14px system-ui,sans-serif;color:#172b30}
          details{background:#fff;border:1px solid #9fbebd;border-radius:10px;box-shadow:0 4px 18px #003b4428;padding:10px 14px;max-width:min(440px,calc(100vw - 56px))}
          summary{cursor:pointer;font-weight:650} form{display:grid;gap:8px;margin:10px 0}
          label{display:block} textarea{box-sizing:border-box;width:100%;resize:vertical;font:inherit}
          button,select{font:inherit} button{cursor:pointer;margin:2px} output{display:block;margin:6px 0}
          ol{max-height:36vh;overflow:auto;padding-left:22px} li{padding:4px 0}
        </style>
        <details>
          <summary>BossHelper 岗位列表过滤</summary>
          <form>
            <label><input name="enabled" type="checkbox"> 启用原列表过滤</label>
            <label>标题包含词（任意命中）<textarea name="include" rows="2" maxlength="500" placeholder="AI全栈，可用逗号或换行分隔"></textarea></label>
            <label>标题排除词（命中即隐藏）<textarea name="exclude" rows="2" maxlength="500" placeholder="实施、算法"></textarea></label>
            <label>淘汰缓存期限 <select name="days"><option value="3">3 天</option><option value="7">7 天</option></select></label>
            <div><button>保存过滤规则</button></div>
          </form>
          <output aria-live="polite"></output>
          <button id="show">查看日志</button><button id="log">清空日志</button>
          <button id="cache">清空淘汰缓存</button>
          <ol hidden></ol>
        </details>`
      const form = shadow.querySelector('form')!
      const enabled = form.elements.namedItem('enabled') as HTMLInputElement
      const include = form.elements.namedItem('include') as HTMLTextAreaElement
      const exclude = form.elements.namedItem('exclude') as HTMLTextAreaElement
      const days = form.elements.namedItem('days') as HTMLSelectElement
      enabled.checked = rules.enabled
      include.value = rules.include
      exclude.value = rules.exclude
      days.value = String(rules.days)
      status = shadow.querySelector('output')!
      form.addEventListener('submit', async (event) => {
        event.preventDefault()
        const next = { enabled: enabled.checked, include: include.value, exclude: exclude.value, days: Number(days.value) }
        try {
          await browser.storage.local.set({ [rulesKey]: next })
          status!.textContent = '规则已保存'
        } catch {
          status!.textContent = '规则保存失败'
        }
      })
      const list = shadow.querySelector('ol')!
      for (const [id, action] of [['show', 'read'], ['log', 'clear-log'], ['cache', 'clear-cache']]) {
        shadow.getElementById(id)!.addEventListener('click', async () => {
          try {
            const { logs } = await request(action)
            if (logs) {
              list.replaceChildren()
              list.hidden = false
              for (const log of logs.slice().reverse()) {
                const item = document.createElement('li')
                item.textContent = [new Date(log.time).toLocaleString(), log.query, log.title,
                  log.company, log.salary, log.reason || '通过', log.cached ? '来自缓存' : ''].filter(Boolean).join(' · ')
                list.append(item)
              }
              status!.textContent = '本地日志 ' + logs.length + ' 条'
            } else if (id === 'log') {
              list.replaceChildren()
              status!.textContent = '日志已清空'
            } else {
              status!.textContent = '淘汰缓存已清空'
            }
          } catch {
            status!.textContent = '操作失败，请重试'
          }
        })
      }
      document.body.append(panel)
    }

    browser.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local') return
      if (changes[journalKey]) rejectedCache = (changes[journalKey].newValue as { rejected?: Rejections })?.rejected ?? {}
      if (!changes[rulesKey]) return
      rules = { ...defaultRules, ...changes[rulesKey].newValue }
      panel?.remove()
      reset()
      queueScan()
    })
    new MutationObserver(queueScan).observe(document, { childList: true, subtree: true, characterData: true })
    window.addEventListener('popstate', queueScan)
    queueScan()
  },
})
