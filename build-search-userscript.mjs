import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'

const [repo, version = '1.0.0', channel = 'raw'] = process.argv.slice(2)
if (!repo || !/^[\w.-]+\/[\w.-]+$/.test(repo) || repo.split('/').some((part) => part === '.' || part === '..')) {
  throw new Error('Usage: node scripts/build-search-userscript.mjs OWNER/REPO [VERSION] [raw|greasy-fork]')
}
if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error('Use a three-part numeric version')

if (!['raw', 'greasy-fork'].includes(channel)) throw new Error('Use raw or greasy-fork')

const filename = 'boss-search-filter.user.js'
const rawUrl = 'https://raw.githubusercontent.com/' + repo + '/main/' + filename
const metadata = `// ==UserScript==
// @name         BOSS 直聘岗位标题过滤
// @namespace    urn:bosshelper:search-filter
// @version      ${version}
// @license      MIT
// @homepageURL  https://github.com/${repo}
// @description  在 BOSS 原搜索列表按标题过滤，并在本机保留缓存和日志
// @match        https://www.zhipin.com/web/geek/*
// @run-at       document-start
// @noframes
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_addValueChangeListener
// @grant        GM_addStyle${channel === 'raw' ? `
// @updateURL    ${rawUrl}
// @downloadURL  ${rawUrl}` : ''}
// ==/UserScript==
`
const source = (path) => readFileSync(new URL(path, import.meta.url), 'utf8')
const compile = (path) => stripTypeScriptTypes(source('./' + path), { mode: 'strip' })
  .replace(/^import .*\r?\n/gm, '').replace(/^export (?:default )?/gm, '')
const license = source('./LICENSE').trim().split(/\r?\n/).map((line) => '// ' + line).join('\n')
const out = new URL('./dist-ssr/' + (channel === 'raw' ? 'userscript/' : 'greasy-fork/'), import.meta.url)
mkdirSync(out, { recursive: true })
const shared = compile('search-filter.ts')
const adapter = source('./search-userscript-storage.js')
const content = compile('search-results.content.ts')
const css = source('./search-results.css')
writeFileSync(new URL(filename, out),
  metadata + '\n' + license + '\n\n;(() => {\n' +
  (shared + '\n' + adapter + '\nGM_addStyle(' + JSON.stringify(css) + ')\n' + content)
    .replaceAll('bh-filter-', 'bh-userscript-filter-').replaceAll('data-bh-', 'data-bhu-')
    .replaceAll('dataset.bhResult', 'dataset.bhuResult') + '\n})();\n')


