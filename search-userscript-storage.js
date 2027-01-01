const defineContentScript = (entry) => { void entry.main() }

const browser = {
  storage: {
    local: {
      async get(keys) {
        return Object.fromEntries(keys.map((key) => [key, GM_getValue(key)]))
      },
      async set(values) {
        for (const [key, value] of Object.entries(values)) GM_setValue(key, value)
      },
    },
    onChanged: {
      addListener(listener) {
        for (const key of [rulesKey, journalKey]) {
          GM_addValueChangeListener(key, (_, oldValue, newValue) => {
            listener({ [key]: { oldValue, newValue } }, 'local')
          })
        }
      },
    },
  },
  runtime: {
    async sendMessage({ action, jobs, rules, query }) {
      const update = () => {
        const journal = GM_getValue(journalKey, { rejected: {}, logs: [] })
        if (action === 'clear-log') journal.logs = []
        if (action === 'clear-cache') journal.rejected = {}
        const records = action === 'scan'
          ? applySearchRules(jobs, rules, query, journal)
          : applySearchRules([], defaultRules, '', journal)
        GM_setValue(journalKey, journal)
        return { records, logs: action === 'read' ? journal.logs : undefined }
      }
      return navigator.locks ? navigator.locks.request(journalKey, update) : update()
    },
  },
}
