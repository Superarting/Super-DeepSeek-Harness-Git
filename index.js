/**
 * Host half of the Super-DeepSeek-Harness Git bundle.
 *
 * Product goal: mirror one machine's DeepSeek Harness setup (sessions / memory /
 * plugins / profile) to a private GitHub repo so another machine — official or
 * community (DSH NEXT) — can restore and continue the same work.
 *
 * Engine: GitHub REST git-data API (not git smart-HTTP), so corporate networks
 * that block github.com git but allow api.github.com still work.
 *
 * v1.4+ pack mode: stage → tar.gz volume(s) under machines/<id>/bundle/, upload
 * a few blobs (not one API call per file). Volumes stay small enough that
 * base64 JSON bodies are accepted by GitHub (≈12MB/part; auto-resplit on 400).
 * Pull extracts all parts. Legacy per-file snapshots remain readable.
 * The token lives in the DSH credential store.
 */

const { default: Schema } = await import('@deepseek-ai/schemastery')
const crypto = await import('node:crypto')

const NS = 'super-dsh-git'
const TOKEN_KEY = `${NS}/github-token`
const STAGING = `${NS}/staging`
/** Non-secret settings mirrored outside the profile so a DSH upgrade or a
 * rebuilt profile does not force the user to re-enter the repo URL / login. */
const SETTINGS_FILE = `${NS}/settings.json`
/** Sync history (local audit trail) stored outside the profile. */
const HISTORY_FILE = `${NS}/history.json`
const BRANCH = 'main'
const MAX_HISTORY = 30
const BACKUP_DIR = `${NS}/backups`
const BACKUP_MAX = 20
const API = 'https://api.github.com'
/** Soft skip for absurd locals; real GitHub upload uses 12MB chunks (no per-file cap for users). */
const MAX_BLOB_BYTES = 2 * 1024 * 1024 * 1024
/**
 * Max bytes per GitHub create-blob request body payload (raw, before base64).
 * Large JSON bodies return HTTP 400 with empty body — keep each request small.
 * Oversized single files are split into raw chunks instead of failing.
 */
const PACK_PART_MAX_BYTES = 12 * 1024 * 1024
const DISCOVER_MAX = 40
/** Concurrent GitHub blob upload/download workers (keeps API usable without hammering). */
const TRANSFER_CONCURRENCY = 4
const REQUEST_TIMEOUT_MS = 90_000
const SHA_CACHE_FILE = `${NS}/sha-cache.json`
/** Pack many files into tar.gz volume(s) so push/pull is a few API calls instead of thousands. */
const BUNDLE_DIR = 'bundle'
const BUNDLE_ARCHIVE = `${BUNDLE_DIR}/snapshot.tar.gz`
const BUNDLE_MANIFEST = `${BUNDLE_DIR}/manifest.json`
const BUNDLE_CHUNKS_DIR = `${BUNDLE_DIR}/chunks`
/** Always pack on push (local tar is fast; REST-per-file is the bottleneck). */
const USE_BUNDLE_PACK = true

export const Config = Schema.object({
  repoUrl: Schema.string().default(''),
  accountLogin: Schema.string().default(''),
  /** Per-item enable overrides; absent ids use the item's default. */
  itemStates: Schema.dict(Schema.boolean()).default({}),
})

export const name = 'super-dsh-git'
export const inject = ['connection', 'credentials', 'configEditor']

// ---------- node utilities ----------

async function nodeModules() {
  return {
    fs: (await import('node:fs')).default,
    path: (await import('node:path')).default,
    os: (await import('node:os')).default,
    childProcess: await import('node:child_process'),
  }
}

function spawnOnce(command, args, opts = {}) {
  return new Promise((resolve, reject) => {
    import('node:child_process').then(({ spawn }) => {
      const child = spawn(command, args, { stdio: ['ignore', 'pipe', 'pipe'], ...opts })
      let stderr = ''
      child.stderr?.on('data', (chunk) => { stderr += String(chunk) })
      child.on('error', reject)
      child.on('close', (code) => {
        if (code === 0) resolve()
        else reject(new Error(`${command} exited ${code}: ${stderr.slice(0, 240)}`))
      })
    }).catch(reject)
  })
}

function home() {
  return process.env.HOME ?? process.env.USERPROFILE ?? ''
}

function dshDir() {
  // DSH_HOME / DSH_PROFILE overrides keep this compatible with official and
  // community DSH builds that install outside ~/.dsh or use another profile.
  const dir = process.env.DSH_HOME || `${home()}/.dsh`
  const profile = process.env.DSH_PROFILE ?? 'desktop'
  return { dir, profileDir: `${dir}/profiles/${profile}`, profile }
}

/** Detect official DeepSeek Harness vs community DSH NEXT (best-effort). */
async function detectEdition() {
  const { fs } = await nodeModules()
  const exec = String(process.execPath ?? '')
  const envEdition = String(process.env.DSH_EDITION ?? process.env.DSH_CHANNEL ?? '').toLowerCase()
  const hm = home()
  const appHints = [
    { id: 'community-next', label: 'DSH NEXT / 社区版', paths: [`/Applications/DSH NEXT.app`, `${hm}/Applications/DSH NEXT.app`] },
    { id: 'official', label: 'DeepSeek Harness 官网版', paths: [`/Applications/DeepSeek Harness.app`, `${hm}/Applications/DeepSeek Harness.app`, `/Applications/SuperAPP/DeepSeek Harness.app`] },
  ]
  if (/dsh.?next/i.test(exec) || envEdition.includes('next') || envEdition.includes('community')) {
    return { id: 'community-next', label: 'DSH NEXT / 社区版', home: dshDir().dir, profile: dshDir().profile }
  }
  if (/DeepSeek Harness/i.test(exec) || envEdition.includes('official')) {
    return { id: 'official', label: 'DeepSeek Harness 官网版', home: dshDir().dir, profile: dshDir().profile }
  }
  for (const hint of appHints) {
    for (const p of hint.paths) {
      try {
        await fs.promises.access(p)
        return { id: hint.id, label: hint.label, home: dshDir().dir, profile: dshDir().profile }
      } catch { /* try next */ }
    }
  }
  return { id: 'unknown', label: 'DeepSeek Harness', home: dshDir().dir, profile: dshDir().profile }
}

/** Auto-discovered entries that are usually unsafe / useless to sync. */
const CAUTION_DISCOVERED = new Set([
  'electron-user-data', 'logs', 'recovery', 'prompt-inject.md', 'redteam',
  'settings.yaml.imported', 'dsh-purge', 'dsh-purge-community', 'dsh-session-archive',
  'remote-web-ui-relay-bridge.json', 'desktop-window-state.json',
])

// ---------- persistent, profile-independent settings mirror ----------

function settingsPath() {
  return `${dshDir().dir}/${SETTINGS_FILE}`
}

async function readMirror(fs) {
  try {
    const raw = await fs.promises.readFile(settingsPath(), 'utf8')
    const parsed = JSON.parse(raw)
    return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}
  } catch {
    return {}
  }
}

/** Merge live profile config with the persistent mirror. The profile value
 * wins when present; the mirror fills anything missing (e.g. after upgrade). */
async function withMirror(fs, config) {
  const mirror = await readMirror(fs)
  return {
    ...config,
    repoUrl: config.repoUrl || mirror.repoUrl || '',
    accountLogin: config.accountLogin || mirror.accountLogin || '',
    itemStates: { ...(mirror.itemStates ?? {}), ...(config.itemStates ?? {}) },
  }
}

async function writeMirror(fs, patch) {
  const current = await readMirror(fs)
  const next = { ...current, ...patch }
  await fs.promises.mkdir(dshDir().dir, { recursive: true })
  await fs.promises.writeFile(settingsPath(), JSON.stringify(next, null, 2))
  return next
}

// ---------- local backup (before push/pull) ----------

function backupPath() {
  return `${dshDir().dir}/${BACKUP_DIR}`
}

async function ensureBackupDir(fs) {
  await fs.promises.mkdir(backupPath(), { recursive: true })
}

async function readBackupList(fs) {
  await ensureBackupDir(fs)
  const names = await fs.promises.readdir(backupPath()).catch(() => [])
  const out = []
  for (const name of names) {
    const stat = await fs.promises.stat(`${backupPath()}/${name}`).catch(() => undefined)
    if (!stat?.isFile() || !name.endsWith('.json')) continue
    try {
      const content = JSON.parse(await fs.promises.readFile(`${backupPath()}/${name}`, 'utf8'))
      out.push(content)
    } catch { /* skip corrupt */ }
  }
  out.sort((a, b) => (b.at ?? 0) - (a.at ?? 0))
  return out.slice(0, BACKUP_MAX)
}

async function writeBackup(fs, entry) {
  await ensureBackupDir(fs)
  const at = Date.now()
  const name = `${at}-${Math.random().toString(36).slice(2, 8)}.json`
  await fs.promises.writeFile(`${backupPath()}/${name}`, JSON.stringify({ ...entry, at }, null, 2))
  const list = await readBackupList(fs)
  for (const stale of list.slice(BACKUP_MAX)) {
    await fs.promises.rm(`${backupPath()}/${stale.id ?? stale.at}.json`).catch(() => {})
  }
}

// ---------- sync history ----------

function historyPath() {
  return `${dshDir().dir}/${HISTORY_FILE}`
}

async function readHistory(fs) {
  try {
    const raw = await fs.promises.readFile(historyPath(), 'utf8')
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

async function writeHistory(fs, entries) {
  await fs.promises.mkdir(dshDir().dir, { recursive: true })
  await fs.promises.writeFile(historyPath(), JSON.stringify(entries.slice(-MAX_HISTORY), null, 2))
}

async function recordHistory(fs, op, summary) {
  const list = await readHistory(fs)
  list.push({ at: Date.now(), op, ...summary })
  await writeHistory(fs, list)
}

// ---------- machine identity (multi-machine repo layout) ----------
//
// Repo layout v3:
//   machines/<machineId>/meta.json   { name, platform, home, lastPushAt, dsh }
//   machines/<machineId>/<item key>  per-machine snapshot (no cross-machine clobber)
//   (legacy v1.2.0 root layout still readable as source machine "legacy")
//
// All repo keys are machine-relative logical keys (profile/..., skills/...,
// .dsh/..., sessions/...). Local absolute paths never enter the repo: text
// files have the local HOME replaced with __DSH_HOME__ on push and back on
// restore, so any machine can restore any other machine's snapshot.

const MACHINES_PREFIX = 'machines'
const HOME_PLACEHOLDER = '__DSH_HOME__'
const TEXT_EXTS = new Set(['.yml', '.yaml', '.json', '.md', '.sh', '.txt', '.toml', '.env', '.xml', '.plist'])
const TEXT_MAX_BYTES = 2 * 1024 * 1024

function machineFilePath() {
  return `${dshDir().dir}/${NS}/machine.json`
}

async function machineInfo(fs) {
  const os = await import('node:os')
  const p = machineFilePath()
  try {
    const parsed = JSON.parse(await fs.promises.readFile(p, 'utf8'))
    if (parsed?.id && typeof parsed.id === 'string') return parsed
  } catch { /* first run */ }
  const created = {
    id: crypto.randomUUID().slice(0, 8),
    name: os.default.hostname().split('.')[0] || 'unknown-host',
    createdAt: Date.now(),
  }
  await fs.promises.mkdir(`${dshDir().dir}/${NS}`, { recursive: true })
  await fs.promises.writeFile(p, JSON.stringify(created, null, 2))
  return created
}

function isTextPath(key, size) {
  if (size !== undefined && size > TEXT_MAX_BYTES) return false
  const ext = key.slice(key.lastIndexOf('.')).toLowerCase()
  return TEXT_EXTS.has(ext)
}

/** Replace the local HOME with a placeholder (push direction). */
function sanitizeText(text) {
  const hm = home()
  return hm ? text.split(hm).join(HOME_PLACEHOLDER) : text
}

/** Restore real paths for the current machine (pull direction). */
function unsanitizeText(text) {
  const hm = home()
  return text.split(HOME_PLACEHOLDER).join(hm)
}

function repoSlug(repoUrl) {
  const match = /github\.com\/([^/]+)\/([^/]+?)(?:\.git)?\/?$/.exec(repoUrl ?? '')
  return match === null ? undefined : `${match[1]}/${match[2]}`
}

// ---------- secrets that must never sync ----------

const FORBIDDEN_PATTERNS = ['.credentials.yaml', 'openai-gateway', 'token-ledger', 'age.key', 'AGE-SECRET', 'dsh-runtimes']

function pathIsForbidden(relKey) {
  return FORBIDDEN_PATTERNS.some((needle) => relKey.includes(needle))
}

// ---------- item model ----------

const RESERVED_TOP = new Set([
  'profiles', 'sessions', 'cache', 'dsh-runtimes', 'attachments', 'storages', 'node_modules',
  'armory', 'our-free-model', 'task-board', 'skin-center-active.json', 'pet.json', 'wb-market',
  'channel-pack', 'mcp-runtime', '.plugin-manager', 'super-dsh-git', '.credentials.yaml',
  'openai-gateway', 'dsh-session-manager', 'dsh-claude-style',
])

function buildItems() {
  const { dir, profileDir } = dshDir()
  const hm = home()
  const items = []
  const files = (id, group, label, rels, enabledDefault = true) => items.push({
    id, group, label, enabledDefault,
    entries: rels.map((rel) => ({ from: `${hm}/${rel}`, key: rel })),
  })
  items.push({
    id: 'profile', group: 'profile', label: '配置(模型、代理、MCP、界面)', enabledDefault: true,
    entries: ['cordis.patch.yml', 'package.json', 'pnpm-lock.yaml'].map((f) => ({ from: `${profileDir}/${f}`, key: `profile/${f}` })),
  })
  items.push({
    id: 'skills', group: 'skills', label: '技能(~/.agents/skills)', enabledDefault: true,
    entries: [{ from: `${hm}/.agents/skills`, key: 'skills' }],
  })
  files('armory', 'plugin-data', 'Armory(技能市场安装状态)', ['.dsh/armory/install-state.json', '.dsh/armory/marketplaces.json', '.dsh/armory/github-meta.json', '.dsh/armory/npm-downloads.json', '.dsh/armory/awesome-market'])
  files('our-free-model', 'plugin-data', 'Our Free Model 设置', ['.dsh/our-free-model/settings.json', '.dsh/our-free-model/availability.json', '.dsh/our-free-model/catalog.json', '.dsh/our-free-model/stats.json', '.dsh/our-free-model/feed.json'])
  files('task-board', 'plugin-data', '任务板', ['.dsh/task-board'])
  files('workspace-index', 'plugin-data', '工作区与会话索引', ['.dsh/storages/workspace.json'])
  files('skin', 'plugin-data', '皮肤中心', ['.dsh/skin-center-active.json', '.dsh/dsh-claude-style'])
  files('pet', 'plugin-data', '桌宠', ['.dsh/pet.json'])
  files('mcp-runtime', 'plugin-data', 'MCP runtime(mastergo 等)', ['.dsh/mcp-runtime'])
  files('channel-pack', 'plugin-data', '渠道包状态(不含账本)', ['.dsh/channel-pack/state.json', '.dsh/channel-pack/auto-checkin.json'])
  files('wb-market', 'plugin-data', 'WorkBuddy 专家配置', ['.dsh/wb-market/experts', '.dsh/wb-market/meta.json'])
  items.push({
    id: 'sessions', group: 'sessions', label: '会话历史(聊天记录/记忆载体)', enabledDefault: true,
    entries: [{
      from: `${dir}/sessions`,
      key: 'sessions',
      // Keep transcript formats used by official + community builds.
      filter: (p) => /\.(zstd|json|jsonl|jsonl\.zstd)$/i.test(p) || /session\.(v\d+\.)?jsonl(\.zstd)?$/i.test(p),
    }],
  })
  files('session-archive', 'sessions', '会话归档', ['.dsh/dsh-session-archive'], false)
  files('desktop-prefs', 'profile', '桌面偏好(语言/窗口外设置)', [
    '.dsh/desktop-locale.json',
    '.dsh/desktop-preferences.json',
    '.dsh/desktop-preferences-extra.json',
  ])
  return items
}

async function discoverItems() {
  const { fs } = await nodeModules()
  const top = dshDir().dir
  const found = []
  let entries
  try { entries = await fs.promises.readdir(top, { withFileTypes: true }) } catch { return found }
  for (const entry of entries) {
    if (RESERVED_TOP.has(entry.name) || entry.name.startsWith('.')) continue
    const caution = CAUTION_DISCOVERED.has(entry.name)
    found.push({
      id: `d:${entry.name}`, group: 'discovered', label: entry.name, discovered: true, enabledDefault: false,
      caution,
      hint: caution ? 'cache/logs/runtime — usually skip' : undefined,
      entries: [{ from: `${top}/${entry.name}`, key: `.dsh/${entry.name}` }],
    })
    if (found.length >= DISCOVER_MAX) break
  }
  return found
}

function itemEnabled(config, item) {
  const override = config.itemStates?.[item.id]
  return typeof override === 'boolean' ? override : item.enabledDefault === true
}

async function dirSize(fs, dir, depth = 0, budget = { count: 4000, bytes: 0 }) {
  if (depth > 6) return budget
  let entries
  try { entries = await fs.promises.readdir(dir, { withFileTypes: true }) } catch { return budget }
  for (const entry of entries) {
    if (budget.count-- <= 0) return budget
    const full = `${dir}/${entry.name}`
    if (entry.isDirectory()) await dirSize(fs, full, depth + 1, budget)
    else {
      try { budget.bytes += (await fs.promises.stat(full)).size } catch { /* skip */ }
    }
  }
  return budget
}

async function itemSize(fs, item) {
  let total = 0
  for (const entry of item.entries) {
    const stat = await fs.promises.stat(entry.from).catch(() => undefined)
    if (stat === undefined) continue
    if (stat.isDirectory()) total += (await dirSize(fs, entry.from)).bytes
    else total += stat.size
  }
  return total
}

async function effectiveItems(config, withSizes = false) {
  const { fs } = await nodeModules()
  const all = [...buildItems(), ...(await discoverItems())]
  const enabled = []
  for (const item of all) {
    if (!itemEnabled(config, item)) continue
    if (item.entries.some((entry) => pathIsForbidden(entry.key))) continue
    if (withSizes) item.size = await itemSize(fs, item)
    enabled.push(item)
  }
  return { all, enabled }
}

// ---------- credentials ----------

async function readToken(ctx) {
  const credentials = ctx.credentials
  if (credentials === undefined) return undefined
  try {
    const record = await credentials.readRecord(TOKEN_KEY)
    if (record?.kind === 'api-key' && typeof record.key === 'string' && record.key.length > 0) return record.key
  } catch { /* absent */ }
  return undefined
}

async function writeToken(ctx, token) {
  const credentials = ctx.credentials
  if (credentials === undefined) throw new Error('credential store unavailable')
  if (token === '') {
    await credentials.deleteRecord(TOKEN_KEY).catch(() => {})
    return
  }
  await credentials.modifyRecord(TOKEN_KEY, async () => ({ kind: 'api-key', key: token }))
}

// ---------- progress + cancel ----------

const progress = new Map()
/** @type {Map<string, AbortController>} */
const abortControllers = new Map()

function setProgress(kind, patch) {
  const current = progress.get(kind) ?? { running: false, percent: 0, stage: '', error: undefined }
  progress.set(kind, { ...current, ...patch })
}

function makeAbortError(message = '已停止') {
  const err = new Error(message)
  err.name = 'AbortError'
  return err
}

function makeTimeoutError(label = '') {
  const err = new Error(label ? `GitHub 请求超时 @ ${label}` : 'GitHub 请求超时')
  err.name = 'TimeoutError'
  return err
}

function throwIfAborted(signal) {
  if (signal?.aborted) throw makeAbortError()
}

function isTimeoutError(error) {
  const msg = String(error?.message ?? error ?? '')
  return error?.name === 'TimeoutError'
    || /timeout|timed out|请求超时/i.test(msg)
}

function isAbortError(error) {
  if (isTimeoutError(error)) return false
  return error?.name === 'AbortError' || /已停止|aborted|AbortError/i.test(String(error?.message ?? error ?? ''))
}

/** AbortSignal.timeout polyfill — official DSH Electron may miss newer APIs. */
function timeoutSignal(ms, label = '') {
  if (typeof AbortSignal?.timeout === 'function') {
    try { return AbortSignal.timeout(ms) } catch { /* fall through */ }
  }
  const ac = new AbortController()
  const timer = setTimeout(() => {
    try { ac.abort(makeTimeoutError(label)) } catch { ac.abort() }
  }, ms)
  // Prevent unhandled timer after abort via other signals (best-effort).
  ac.signal.addEventListener('abort', () => clearTimeout(timer), { once: true })
  return ac.signal
}

/**
 * Combine abort signals. Critical: without AbortSignal.any (older runtimes),
 * a naive fallback that picks only the job signal drops the request timeout
 * and GitHub fetches can hang forever — progress looks "stuck".
 */
function combineSignals(...signals) {
  const list = signals.filter(Boolean)
  if (list.length === 0) return undefined
  if (list.length === 1) return list[0]
  if (typeof AbortSignal?.any === 'function') {
    try { return AbortSignal.any(list) } catch { /* fall through */ }
  }
  const ac = new AbortController()
  const forwardFrom = (signal) => {
    if (ac.signal.aborted) return
    const reason = signal?.reason !== undefined ? signal.reason : makeAbortError()
    try { ac.abort(reason) } catch {
      try { ac.abort() } catch { /* ignore */ }
    }
  }
  for (const signal of list) {
    if (signal.aborted) {
      forwardFrom(signal)
      break
    }
    signal.addEventListener('abort', () => forwardFrom(signal), { once: true })
  }
  return ac.signal
}

function beginJob(kind) {
  const prev = abortControllers.get(kind)
  if (prev) prev.abort()
  const ac = new AbortController()
  abortControllers.set(kind, ac)
  return ac
}

function endJob(kind, ac) {
  if (abortControllers.get(kind) === ac) abortControllers.delete(kind)
}

function cancelJob(kind) {
  const ac = abortControllers.get(kind)
  if (ac) ac.abort()
  const cur = progress.get(kind)
  if (cur?.running === true) {
    setProgress(kind, {
      running: false,
      percent: cur.percent ?? 0,
      stage: 'cancelled',
      error: '已停止',
      finishedAt: Date.now(),
      result: undefined,
    })
  }
  return Boolean(ac) || cur?.running === true
}

// ---------- GitHub REST client ----------

function gh(token, outerSignal) {
  /** call('path', { method, body }) — JSON in/out; raw=true returns an ArrayBuffer. */
  async function call(path, { method = 'GET', body, raw = false, label = path, retries = 4, signal } = {}) {
    let attempt = 0
    for (;;) {
      throwIfAborted(outerSignal)
      throwIfAborted(signal)
      const combined = combineSignals(timeoutSignal(REQUEST_TIMEOUT_MS, label), outerSignal, signal)
      let response
      try {
        response = await fetch(`${API}${path}`, {
          method,
          headers: {
            authorization: `Bearer ${token}`,
            accept: 'application/vnd.github+json',
            'user-agent': 'super-deepseek-harness-git',
            ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
          },
          body: body !== undefined ? JSON.stringify(body) : undefined,
          signal: combined,
        })
      } catch (error) {
        if (outerSignal?.aborted || signal?.aborted) throw makeAbortError()
        const timedOut = isTimeoutError(error) || isTimeoutError(error?.cause) || isTimeoutError(combined?.reason)
        if (timedOut && attempt < retries) {
          attempt += 1
          await abortableSleep(Math.min(8_000, 400 * (2 ** attempt)), outerSignal)
          continue
        }
        if (timedOut) throw makeTimeoutError(label)
        if (isAbortError(error)) throw makeAbortError()
        // undici "fetch failed" / transient network — retry
        if (/fetch failed|network|ECONNRESET|ETIMEDOUT|ENOTFOUND|socket/i.test(String(error?.message ?? error)) && attempt < retries) {
          attempt += 1
          await abortableSleep(Math.min(8_000, 400 * (2 ** attempt)), outerSignal)
          continue
        }
        throw error
      }
      if (response.ok) {
        if (response.status === 204) return undefined
        if (raw) return response.arrayBuffer()
        const type = response.headers.get('content-type') ?? ''
        if (type.includes('json')) return response.json()
        return response.arrayBuffer()
      }
      const text = await response.text().catch(() => '')
      const retryable = response.status === 403 || response.status === 429 || response.status >= 500
      if (retryable && attempt < retries) {
        attempt += 1
        const ra = Number(response.headers.get('retry-after'))
        const waitMs = Number.isFinite(ra) && ra > 0 ? ra * 1000 : Math.min(16_000, 500 * (2 ** attempt))
        await abortableSleep(waitMs, outerSignal)
        continue
      }
      let hint = ''
      if (response.status === 404 || response.status === 403) {
        hint = '(请检查令牌:Repository access 已选此仓库,且 Contents 为 Read and write；若频繁 403 可能触发了 API 限流)'
      } else if (response.status === 400 || response.status === 413) {
        hint = '(请求体过大或格式无效；打包分卷会自动拆更小后重试)'
      }
      const detail = (text || '').trim() || '(empty body)'
      const err = new Error(`GitHub API ${response.status} @ ${label}: ${detail.slice(0, 200)} ${hint}`)
      if (response.status === 400 || response.status === 413) err.code = 'GITHUB_PAYLOAD'
      throw err
    }
  }
  return call
}

function isPayloadTooLargeError(error) {
  if (error?.code === 'GITHUB_PAYLOAD') return true
  const msg = String(error?.message ?? error ?? '')
  return /API 400|API 413|payload|too large|request entity|empty body|请求体过大/i.test(msg)
}

function abortableSleep(ms, signal) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms)
    const onAbort = () => { clearTimeout(timer); reject(makeAbortError()) }
    if (!signal) return
    if (signal.aborted) return onAbort()
    signal.addEventListener('abort', onAbort, { once: true })
  })
}

/** Run async work over items with a fixed concurrency pool. */
async function mapPool(items, limit, worker, signal) {
  if (items.length === 0) return []
  const results = new Array(items.length)
  let next = 0
  async function workerLoop() {
    for (;;) {
      throwIfAborted(signal)
      const idx = next
      next += 1
      if (idx >= items.length) return
      results[idx] = await worker(items[idx], idx)
    }
  }
  const n = Math.min(Math.max(1, limit), items.length)
  await Promise.all(Array.from({ length: n }, () => workerLoop()))
  return results
}

async function loadShaCache(fs) {
  try {
    const raw = await fs.promises.readFile(`${dshDir().dir}/${SHA_CACHE_FILE}`, 'utf8')
    const parsed = JSON.parse(raw)
    return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}
  } catch {
    return {}
  }
}

async function saveShaCache(fs, cache) {
  await fs.promises.mkdir(`${dshDir().dir}/${NS}`, { recursive: true })
  // Cap cache size to avoid unbounded growth.
  const entries = Object.entries(cache)
  const trimmed = entries.length > 20_000 ? Object.fromEntries(entries.slice(-20_000)) : cache
  await fs.promises.writeFile(`${dshDir().dir}/${SHA_CACHE_FILE}`, JSON.stringify(trimmed))
}

function gitSha1(kind, content) {
  const body = Buffer.isBuffer(content) ? content : Buffer.from(content, 'utf8')
  const header = Buffer.from(`${kind} ${body.length}\0`, 'utf8')
  return crypto.createHash('sha1').update(header).update(body).digest('hex')
}

// ---------- staging: collect files ----------

async function collectFiles(fs, path, config) {
  const { enabled } = await effectiveItems(config)
  if (enabled.length === 0) throw new Error('no sync items enabled')
  const files = [] // { key, abs, size }
  for (const item of enabled) {
    for (const entry of item.entries) {
      const stat = await fs.promises.stat(entry.from).catch(() => undefined)
      if (stat === undefined) continue
      if (stat.isFile()) {
        if (entry.filter !== undefined && !entry.filter(entry.from)) continue
        files.push({ key: entry.key, abs: entry.from, size: stat.size })
      } else {
        await walk(fs, path, entry, entry.from, files)
      }
    }
  }
  // Defensive secret scan on final keys.
  const violations = files.filter((file) => pathIsForbidden(file.key))
  if (violations.length > 0) throw new Error(`refusing to sync secret files: ${violations.map((v) => v.key).join(', ')}`)
  return files
}

async function walk(fs, path, entry, dir, files) {
  let entries
  try { entries = await fs.promises.readdir(dir, { withFileTypes: true }) } catch { return }
  for (const item of entries) {
    if (item.name === '.git' || item.name === 'node_modules' || item.name === '.DS_Store') continue
    const full = `${dir}/${item.name}`
    const relKey = `${entry.key}${full.slice(entry.from.length)}`
    if (item.isDirectory()) await walk(fs, path, { ...entry, key: relKey, from: full }, full, files)
    else if (item.isFile()) {
      if (entry.filter !== undefined && !entry.filter(full)) continue
      const stat = await fs.promises.stat(full).catch(() => undefined)
      if (stat === undefined) continue
      files.push({ key: relKey, abs: full, size: stat.size })
    }
  }
}

// ---------- diff preview (push/pull dry-run, no writes) ----------

async function runDiff(ctx, config) {
  const { fs, path } = await nodeModules()
  const slug = repoSlug(config.repoUrl)
  if (slug === undefined) throw new Error('invalid repository URL')
  const token = await readToken(ctx)
  if (token === undefined) throw new Error('not signed in')
  const call = gh(token)
  const { enabled } = await effectiveItems(config)

  const localFiles = (await collectFiles(fs, path, config)).filter((file) => file.size <= MAX_BLOB_BYTES)
  const localKeys = new Set(localFiles.map((file) => normalizeKey(file.key)))
  const localSha = new Map()
  for (const file of localFiles) {
    let content = await fs.promises.readFile(file.abs).catch(() => undefined)
    if (content === undefined) continue
    // Compare against sanitized remote blobs (push stores HOME-masked text).
    if (isTextPath(normalizeKey(file.key), content.length)) {
      content = Buffer.from(sanitizeText(content.toString('utf8')), 'utf8')
    }
    localSha.set(normalizeKey(file.key), gitSha1('blob', content))
  }

  // Remote tree snapshot, scoped to THIS machine's namespace (empty repo or
  // first push → everything is an addition).
  const machine = await machineInfo(fs)
  const prefix = `${MACHINES_PREFIX}/${machine.id}/`
  const remoteSha = new Map()
  try {
    const ref = await call(`/repos/${slug}/git/ref/heads/${BRANCH}`)
    const commit = await call(`/repos/${slug}/git/commits/${ref.object.sha}`)
    const tree = await call(`/repos/${slug}/git/trees/${commit.tree.sha}?recursive=1`)
    for (const entry of tree.tree) {
      if (entry.type !== 'blob') continue
      if (!entry.path.startsWith(prefix)) continue
      remoteSha.set(entry.path.slice(prefix.length), entry.sha)
    }
  } catch { /* empty repo → everything is an addition */ }

  // Keys within enabled items' scope (both local and remote views).
  const inScope = (key) => enabled.some((item) => item.entries.some((entry) => {
    const norm = normalizeKey(entry.key)
    return key === norm || key.startsWith(`${norm}/`)
  }))

  const additions = []
  const modifications = []
  const deletions = []
  for (const [key, sha] of remoteSha) {
    if (!inScope(key)) continue
    if (!localKeys.has(key)) { deletions.push(key); continue }
    if (localSha.get(key) !== sha) modifications.push(key)
  }
  for (const key of localKeys) {
    if (!remoteSha.has(key)) additions.push(key)
  }
  return {
    additions: additions.sort(),
    modifications: modifications.sort(),
    deletions: deletions.sort(),
    total: additions.length + modifications.length + deletions.length,
  }
}

// ---------- bundle pack (tar.gz) ----------

async function writeSanitizedStaging(fs, pathMod, files, stagingRoot, onProgress) {
  await fs.promises.rm(stagingRoot, { recursive: true, force: true })
  await fs.promises.mkdir(stagingRoot, { recursive: true })
  let done = 0
  const total = files.length
  for (const file of files) {
    const rel = normalizeKey(file.key).replace(/^\/+/, '')
    if (!rel || rel.includes('..')) continue
    const dest = pathMod.join(stagingRoot, rel)
    await fs.promises.mkdir(pathMod.dirname(dest), { recursive: true })
    let content = await fs.promises.readFile(file.abs)
    if (isTextPath(rel, content.length)) {
      const text = content.toString('utf8')
      const sanitized = sanitizeText(text)
      if (sanitized !== text) content = Buffer.from(sanitized, 'utf8')
    }
    await fs.promises.writeFile(dest, content)
    done += 1
    if (onProgress && (done === total || done % 50 === 0)) onProgress(done, total)
  }
}

async function createTarGz(stagingRoot, archivePath) {
  await spawnOnce('tar', ['-czf', archivePath, '-C', stagingRoot, '.'])
}

async function createTarGzFromList(stagingRoot, archivePath, listFile, relPaths) {
  const { fs } = await nodeModules()
  await fs.promises.writeFile(listFile, relPaths.map((p) => p.replace(/^\.\//, '')).join('\n') + '\n', 'utf8')
  await spawnOnce('tar', ['-czf', archivePath, '-C', stagingRoot, '-T', listFile])
}

async function extractTarGz(archivePath, destRoot) {
  await fsMkdir(destRoot)
  await spawnOnce('tar', ['-xzf', archivePath, '-C', destRoot])
}

function partArchiveRel(index) {
  return `${BUNDLE_DIR}/snapshot.part${String(index).padStart(3, '0')}.tar.gz`
}

function chunkIdForKey(key) {
  return crypto.createHash('sha1').update(key).digest('hex').slice(0, 16)
}

function splitBuffer(buf, maxBytes) {
  const out = []
  for (let off = 0; off < buf.length; off += maxBytes) {
    out.push(Buffer.from(buf.subarray(off, Math.min(off + maxBytes, buf.length))))
  }
  return out.length ? out : [Buffer.alloc(0)]
}

/**
 * Build tar.gz volumes (<= maxBytes) plus optional raw-chunk entries for huge singles
 * (e.g. large session.zstd that won't shrink under gzip).
 */
async function buildPackVolumes(fs, pathMod, files, stagingRoot, workDir, maxBytes, onProgress) {
  const relOf = (file) => normalizeKey(file.key).replace(/^\/+/, '')
  const packSubset = async (subset, tag) => {
    const archivePath = pathMod.join(workDir, `${tag}.tar.gz`)
    const listFile = pathMod.join(workDir, `${tag}.list`)
    const rels = subset.map(relOf).filter(Boolean)
    if (rels.length === 0) return Buffer.alloc(0)
    await createTarGzFromList(stagingRoot, archivePath, listFile, rels)
    return fs.promises.readFile(archivePath)
  }

  const asChunked = async (file) => {
    const key = relOf(file)
    const staged = pathMod.join(stagingRoot, key)
    const raw = await fs.promises.readFile(staged)
    return {
      type: 'chunks',
      key,
      files: [file],
      chunks: splitBuffer(raw, maxBytes),
      bytes: raw.length,
    }
  }

  const fit = async (subset, tag) => {
    const buf = await packSubset(subset, tag)
    if (buf.length <= maxBytes) return [{ type: 'tar', buf, files: subset }]
    if (subset.length <= 1) {
      // Single file too big for one blob — raw-chunk instead of failing.
      return [await asChunked(subset[0])]
    }
    const mid = Math.ceil(subset.length / 2)
    const left = await fit(subset.slice(0, mid), `${tag}a`)
    const right = await fit(subset.slice(mid), `${tag}b`)
    return [...left, ...right]
  }

  // Huge files go straight to chunking; small ones batch into tar volumes.
  const huge = []
  const normal = []
  for (const file of files) {
    if (file.size > maxBytes) huge.push(file)
    else normal.push(file)
  }

  const volumes = []
  for (const file of huge) {
    volumes.push(await asChunked(file))
  }

  const targetRaw = Math.max(8 * 1024 * 1024, Math.floor(maxBytes * 1.6))
  const batches = []
  let batch = []
  let batchSize = 0
  for (const file of normal) {
    if (batch.length > 0 && batchSize + file.size > targetRaw) {
      batches.push(batch)
      batch = []
      batchSize = 0
    }
    batch.push(file)
    batchSize += file.size
  }
  if (batch.length) batches.push(batch)

  for (let i = 0; i < batches.length; i += 1) {
    const fitted = await fit(batches[i], `vol${i}`)
    volumes.push(...fitted)
    if (onProgress) onProgress(i + 1, Math.max(1, batches.length))
  }
  return volumes
}

async function fsMkdir(dir) {
  const { fs } = await nodeModules()
  await fs.promises.mkdir(dir, { recursive: true })
}

async function putBlob(call, slug, existing, repoPath, content, label) {
  const sha = gitSha1('blob', content)
  if (existing.get(repoPath) === sha) {
    return { sha, uploaded: 0, entry: undefined }
  }
  if (content.length > PACK_PART_MAX_BYTES) {
    const err = new Error(`blob ${Math.round(content.length / 1024 / 1024)}MB exceeds pack part limit`)
    err.code = 'GITHUB_PAYLOAD'
    throw err
  }
  await call(`/repos/${slug}/git/blobs`, {
    method: 'POST',
    body: { content: content.toString('base64'), encoding: 'base64' },
    label,
  })
  return { sha, uploaded: 1, entry: { path: repoPath, mode: '100644', type: 'blob', sha } }
}

/**
 * Upload pack volumes; on 400/too-large automatically re-split the failing volume
 * and continue so a single oversized part cannot abort the whole sync.
 */
async function uploadPackVolumesResilient({
  call, slug, existing, prefix, volumes, treeEntries, stagingRoot, workDir, fs, pathMod, onStage, signal,
}) {
  const queue = volumes.map((v, i) => ({
    type: v.type || (v.chunks ? 'chunks' : 'tar'),
    buf: v.buf,
    files: v.files,
    chunks: v.chunks,
    key: v.key,
    bytes: v.bytes,
    tag: `up${i}`,
  }))
  const partMeta = []
  const chunkedFiles = []
  let uploaded = 0
  let unchanged = 0
  let partIndex = 0
  const totalHint = Math.max(queue.length, 1)

  const relOf = (file) => normalizeKey(file.key).replace(/^\/+/, '')
  const rebuild = async (subset, tag) => {
    const archivePath = pathMod.join(workDir, `${tag}.tar.gz`)
    const listFile = pathMod.join(workDir, `${tag}.list`)
    const rels = subset.map(relOf).filter(Boolean)
    await createTarGzFromList(stagingRoot, archivePath, listFile, rels)
    return fs.promises.readFile(archivePath)
  }

  const uploadChunkedFile = async (key, chunks, bytes) => {
    const id = chunkIdForKey(key)
    const parts = []
    for (let i = 0; i < chunks.length; i += 1) {
      throwIfAborted(signal)
      const repoRel = `${BUNDLE_CHUNKS_DIR}/${id}/${String(i).padStart(3, '0')}.bin`
      const put = await putBlob(call, slug, existing, `${prefix}${repoRel}`, chunks[i], `chunk ${key} ${i + 1}/${chunks.length}`)
      if (put.entry) { treeEntries.push(put.entry); uploaded += 1 }
      else unchanged += 1
      parts.push(repoRel)
    }
    chunkedFiles.push({ key, id, parts, bytes: bytes ?? chunks.reduce((n, c) => n + c.length, 0) })
  }

  while (queue.length > 0) {
    throwIfAborted(signal)
    const vol = queue.shift()

    if (vol.type === 'chunks') {
      const key = vol.key || (vol.files?.[0] ? relOf(vol.files[0]) : '')
      const chunks = vol.chunks || splitBuffer(vol.buf || Buffer.alloc(0), PACK_PART_MAX_BYTES)
      if (!key || chunks.length === 0) continue
      await uploadChunkedFile(key, chunks, vol.bytes)
      onStage(55 + Math.min(14, Math.round(((partIndex + chunkedFiles.length) / Math.max(totalHint, 1)) * 14)), 'blobs', {
        done: partIndex + chunkedFiles.length,
        total: Math.max(totalHint, partIndex + chunkedFiles.length + queue.length),
      })
      continue
    }

    if (!vol.files?.length) continue

    if (vol.buf.length > PACK_PART_MAX_BYTES) {
      if (vol.files.length <= 1) {
        // Fall back to raw file chunks (session.zstd etc. already compressed).
        const key = relOf(vol.files[0])
        const staged = pathMod.join(stagingRoot, key)
        const raw = await fs.promises.readFile(staged)
        await uploadChunkedFile(key, splitBuffer(raw, PACK_PART_MAX_BYTES), raw.length)
        continue
      }
      const mid = Math.ceil(vol.files.length / 2)
      const leftFiles = vol.files.slice(0, mid)
      const rightFiles = vol.files.slice(mid)
      queue.unshift(
        { type: 'tar', buf: await rebuild(leftFiles, `${vol.tag}L`), files: leftFiles, tag: `${vol.tag}L` },
        { type: 'tar', buf: await rebuild(rightFiles, `${vol.tag}R`), files: rightFiles, tag: `${vol.tag}R` },
      )
      continue
    }

    const repoRel = partArchiveRel(partIndex)
    const repoPath = `${prefix}${repoRel}`

    try {
      const put = await putBlob(call, slug, existing, repoPath, vol.buf, `bundle part ${partIndex + 1}`)
      if (put.entry) { treeEntries.push(put.entry); uploaded += 1 }
      else unchanged += 1
      partMeta.push({
        path: repoRel,
        sha: put.sha,
        bytes: vol.buf.length,
        fileCount: vol.files.length,
      })
      partIndex += 1
      onStage(55 + Math.min(14, Math.round((partIndex / Math.max(totalHint, partIndex)) * 14)), 'blobs', {
        done: partIndex + chunkedFiles.length,
        total: Math.max(totalHint, partIndex + chunkedFiles.length + queue.length),
      })
    } catch (error) {
      if (isPayloadTooLargeError(error) && vol.files.length > 1) {
        const mid = Math.ceil(vol.files.length / 2)
        const leftFiles = vol.files.slice(0, mid)
        const rightFiles = vol.files.slice(mid)
        queue.unshift(
          { type: 'tar', buf: await rebuild(leftFiles, `${vol.tag}a`), files: leftFiles, tag: `${vol.tag}a` },
          { type: 'tar', buf: await rebuild(rightFiles, `${vol.tag}b`), files: rightFiles, tag: `${vol.tag}b` },
        )
        continue
      }
      if (isPayloadTooLargeError(error) && vol.files.length === 1) {
        const key = relOf(vol.files[0])
        const staged = pathMod.join(stagingRoot, key)
        const raw = await fs.promises.readFile(staged)
        await uploadChunkedFile(key, splitBuffer(raw, Math.floor(PACK_PART_MAX_BYTES * 0.75)), raw.length)
        continue
      }
      throw error
    }
  }

  return { partMeta, chunkedFiles, uploaded, unchanged }
}

function bundlePaths(prefix) {
  return {
    archive: `${prefix}${BUNDLE_ARCHIVE}`,
    manifest: `${prefix}${BUNDLE_MANIFEST}`,
  }
}

function isBundlePath(prefix, remotePath) {
  return remotePath === `${prefix}meta.json`
    || remotePath.startsWith(`${prefix}${BUNDLE_DIR}/`)
}

async function commitTreeAndRef(call, slug, {
  baseCommitSha, baseTreeSha, treeEntries, message, onStage, signal,
}) {
  throwIfAborted(signal)
  if (treeEntries.length === 0) return { commitSha: baseCommitSha, noop: true }
  onStage(72, 'tree')
  const treeBody = baseTreeSha !== undefined
    ? { base_tree: baseTreeSha, tree: treeEntries }
    : { tree: treeEntries.filter((entry) => entry.sha !== null) }
  const tree = await call(`/repos/${slug}/git/trees`, { method: 'POST', body: treeBody, label: 'create tree' })
  throwIfAborted(signal)
  onStage(86, 'commit')
  const commit = baseCommitSha !== undefined
    ? await call(`/repos/${slug}/git/commits`, { method: 'POST', body: { message, tree: tree.sha, parents: [baseCommitSha] }, label: 'create commit' })
    : await call(`/repos/${slug}/git/commits`, { method: 'POST', body: { message, tree: tree.sha }, label: 'create commit' })
  throwIfAborted(signal)
  onStage(94, 'ref')
  if (baseCommitSha !== undefined) {
    await call(`/repos/${slug}/git/refs/heads/${BRANCH}`, { method: 'PATCH', body: { sha: commit.sha }, label: 'update ref' })
  } else {
    await call(`/repos/${slug}/git/refs`, { method: 'POST', body: { ref: `refs/heads/${BRANCH}`, sha: commit.sha }, label: 'create ref' })
  }
  return { commitSha: commit.sha, noop: false }
}

// ---------- push via REST ----------

/**
 * @param {{ purgeLegacy?: boolean, forceAll?: boolean, cleanOnly?: boolean, signal?: AbortSignal }} [opts]
 * - purgeLegacy: also delete repo-root files outside machines/ (old v1.2 layout junk)
 * - forceAll: ignore local sha cache and re-hash; still skip upload when remote blob SHA matches
 * - cleanOnly:「清空仓快照」fast path — only delete stale/legacy remote paths + refresh meta; no blob uploads
 */
async function runPush(ctx, config, token, onStage, opts = {}) {
  const { fs, path, os } = await nodeModules()
  const purgeLegacy = opts.purgeLegacy === true
  const forceAll = opts.forceAll === true
  const cleanOnly = opts.cleanOnly === true
  const signal = opts.signal
  throwIfAborted(signal)
  await writeBackup(fs, { op: 'push', configSnapshot: { repoUrl: config.repoUrl, accountLogin: config.accountLogin } })
  const slug = repoSlug(config.repoUrl)
  if (slug === undefined) throw new Error('invalid repository URL')
  const call = gh(token, signal)
  const machine = await machineInfo(fs)
  const prefix = `${MACHINES_PREFIX}/${machine.id}/`
  const metaPath = `${prefix}meta.json`
  onStage(3, 'collect')
  const allCollected = await collectFiles(fs, path, config)
  const files = allCollected.filter((file) => file.size <= MAX_BLOB_BYTES)
  const skipped = allCollected.length - files.length
  onStage(6, 'collect', { done: 0, total: files.length })

  onStage(8, 'base')
  let baseCommitSha
  let baseTreeSha
  try {
    const ref = await call(`/repos/${slug}/git/ref/heads/${BRANCH}`)
    baseCommitSha = ref.object.sha
    const commit = await call(`/repos/${slug}/git/commits/${baseCommitSha}`)
    baseTreeSha = commit.tree.sha
  } catch {
    baseCommitSha = undefined
    baseTreeSha = undefined
  }

  const existing = new Map()
  if (baseTreeSha !== undefined) {
    onStage(14, 'tree-read')
    await readTreeFlat(call, slug, baseTreeSha, '', existing)
  }

  const treeEntries = []
  const packed = USE_BUNDLE_PACK
  const paths = bundlePaths(prefix)
  const remoteHasBundle = [...existing.keys()].some((p) => p.startsWith(`${prefix}${BUNDLE_DIR}/`))

  let deleted = 0
  // Under pack mode (or cleaning a pack snapshot): keep only meta + bundle/*, drop loose per-file leftovers.
  if (packed || remoteHasBundle || cleanOnly) {
    for (const [remotePath] of existing) {
      if (!remotePath.startsWith(prefix)) continue
      if (isBundlePath(prefix, remotePath)) continue
      treeEntries.push({ path: remotePath, mode: '100644', type: 'blob', sha: null })
      deleted += 1
    }
  } else {
    const localKeys = new Set(files.map((file) => prefix + normalizeKey(file.key)))
    localKeys.add(metaPath)
    for (const [remotePath] of existing) {
      if (!remotePath.startsWith(prefix)) continue
      if (!localKeys.has(remotePath)) {
        treeEntries.push({ path: remotePath, mode: '100644', type: 'blob', sha: null })
        deleted += 1
      }
    }
  }

  let purgedLegacy = 0
  if (purgeLegacy) {
    for (const [remotePath] of existing) {
      if (remotePath.startsWith(`${MACHINES_PREFIX}/`)) continue
      treeEntries.push({ path: remotePath, mode: '100644', type: 'blob', sha: null })
      purgedLegacy += 1
    }
  }

  // Fast path for「清空仓快照」: deletions + meta only.
  if (cleanOnly) {
    onStage(40, 'clean', { done: deleted + purgedLegacy, total: deleted + purgedLegacy })
    let uploaded = 0
    const edition = await detectEdition()
    const pluginVersion = await localPackageVersion(fs).catch(() => '0.0.0')
    const meta = {
      id: machine.id,
      name: machine.name,
      platform: `${os.platform()}-${os.arch()}`,
      home: HOME_PLACEHOLDER,
      items: files.length,
      lastPushAt: Date.now(),
      edition: edition.id,
      editionLabel: edition.label,
      pluginVersion,
      profile: dshDir().profile,
      pack: remoteHasBundle || packed,
      cleanOnly: true,
    }
    const metaPut = await putBlob(call, slug, existing, metaPath, Buffer.from(JSON.stringify(meta, null, 2), 'utf8'), 'meta blob')
    if (metaPut.entry) { treeEntries.push(metaPut.entry); uploaded += metaPut.uploaded }
    const committed = await commitTreeAndRef(call, slug, {
      baseCommitSha, baseTreeSha, treeEntries,
      message: `clean[${machine.name}] (${[purgeLegacy ? 'purge-legacy' : '', 'clean'].filter(Boolean).join(',')}) from DeepSeek Harness (${new Date().toISOString()})`,
      onStage, signal,
    })
    onStage(100, 'done')
    return {
      ok: true,
      commit: committed.commitSha ? String(committed.commitSha).slice(0, 8) : undefined,
      files: files.length, skipped, uploaded, unchanged: files.length,
      deleted: committed.noop ? 0 : deleted, purgedLegacy: committed.noop ? 0 : purgedLegacy,
      machine: machine.name, noop: committed.noop, cleanOnly: true,
    }
  }

  // ---- Pack mode: stage → tar.gz volume(s) → few blob uploads (vs thousands) ----
  if (packed) {
    onStage(18, 'pack', { done: 0, total: files.length })
    const workRoot = path.join(os.tmpdir(), `${NS}-pack-${machine.id}-${Date.now()}`)
    const stagingRoot = path.join(workRoot, 'stage')
    let uploaded = 0
    let unchanged = 0
    try {
      await fs.promises.mkdir(workRoot, { recursive: true })
      await writeSanitizedStaging(fs, path, files, stagingRoot, (done, total) => {
        onStage(18 + Math.round((done / Math.max(1, total)) * 20), 'pack', { done, total })
      })
      throwIfAborted(signal)
      onStage(40, 'pack')
      const volumes = await buildPackVolumes(
        fs, path, files, stagingRoot, workRoot, PACK_PART_MAX_BYTES,
        (done, total) => onStage(40 + Math.round((done / Math.max(1, total)) * 12), 'pack', { done, total }),
      )
      throwIfAborted(signal)
      onStage(55, 'blobs', { done: 0, total: volumes.length })
      const up = await uploadPackVolumesResilient({
        call, slug, existing, prefix, volumes, treeEntries,
        stagingRoot, workDir: workRoot, fs, pathMod: path, onStage, signal,
      })
      uploaded += up.uploaded
      unchanged += up.unchanged
      const partMeta = up.partMeta
      const chunkedFiles = up.chunkedFiles || []
      const totalBytes = partMeta.reduce((n, p) => n + (p.bytes || 0), 0)
        + chunkedFiles.reduce((n, c) => n + (c.bytes || 0), 0)

      const keepBundle = new Set([`${prefix}${BUNDLE_MANIFEST}`])
      for (const p of partMeta) keepBundle.add(`${prefix}${p.path}`)
      for (const cf of chunkedFiles) {
        for (const part of cf.parts || []) keepBundle.add(`${prefix}${part}`)
      }
      for (const [remotePath] of existing) {
        if (!remotePath.startsWith(`${prefix}${BUNDLE_DIR}/`)) continue
        if (keepBundle.has(remotePath)) continue
        treeEntries.push({ path: remotePath, mode: '100644', type: 'blob', sha: null })
        deleted += 1
      }

      const manifest = {
        format: 'tar.gz.parts',
        version: 3,
        fileCount: files.length,
        archiveBytes: totalBytes,
        parts: partMeta,
        chunkedFiles,
        createdAt: Date.now(),
        purpose: 'dsh-cross-machine-session-plugin-sync',
      }
      const manPut = await putBlob(call, slug, existing, paths.manifest, Buffer.from(JSON.stringify(manifest, null, 2), 'utf8'), 'bundle manifest')
      if (manPut.entry) { treeEntries.push(manPut.entry); uploaded += manPut.uploaded }

      const edition = await detectEdition()
      const pluginVersion = await localPackageVersion(fs).catch(() => '0.0.0')
      const meta = {
        id: machine.id,
        name: machine.name,
        platform: `${os.platform()}-${os.arch()}`,
        home: HOME_PLACEHOLDER,
        items: files.length,
        lastPushAt: Date.now(),
        edition: edition.id,
        editionLabel: edition.label,
        pluginVersion,
        profile: dshDir().profile,
        pack: true,
        packFormat: manifest.format,
        packBytes: totalBytes,
        packParts: partMeta.length + chunkedFiles.length,
        chunkedFiles: chunkedFiles.length,
      }
      const metaPut = await putBlob(call, slug, existing, metaPath, Buffer.from(JSON.stringify(meta, null, 2), 'utf8'), 'meta blob')
      if (metaPut.entry) { treeEntries.push(metaPut.entry); uploaded += metaPut.uploaded }

      const volLabel = partMeta.length + chunkedFiles.length
      const flags = [purgeLegacy ? 'purge-legacy' : '', `pack×${volLabel}`].filter(Boolean).join(',')
      const committed = await commitTreeAndRef(call, slug, {
        baseCommitSha, baseTreeSha, treeEntries,
        message: `sync[${machine.name}] pack ${files.length} files / ${volLabel} vol (${flags}) from DeepSeek Harness (${new Date().toISOString()})`,
        onStage, signal,
      })
      onStage(100, 'done')
      return {
        ok: true,
        commit: committed.commitSha ? String(committed.commitSha).slice(0, 8) : undefined,
        files: files.length,
        skipped,
        uploaded: committed.noop ? 0 : uploaded,
        unchanged: committed.noop ? files.length : unchanged,
        deleted: committed.noop ? 0 : deleted,
        purgedLegacy: committed.noop ? 0 : purgedLegacy,
        machine: machine.name,
        pack: true,
        packBytes: totalBytes,
        packParts: volLabel,
        noop: committed.noop,
      }
    } finally {
      await fs.promises.rm(workRoot, { recursive: true, force: true }).catch(() => {})
    }
  }

  // ---- Legacy per-file push (disabled unless USE_BUNDLE_PACK=false) ----
  onStage(20, 'blobs', { done: 0, total: files.length })
  const shaCache = forceAll ? {} : await loadShaCache(fs)
  const nextCache = { ...shaCache }
  let done = 0
  const total = files.length
  let lastProgressAt = 0

  const transferResults = await mapPool(files, TRANSFER_CONCURRENCY, async (file) => {
    throwIfAborted(signal)
    const norm = prefix + normalizeKey(file.key)
    const stat = await fs.promises.stat(file.abs).catch(() => undefined)
    const cacheKey = stat ? `${file.abs}|${stat.size}|${Math.floor(stat.mtimeMs)}` : file.abs
    let sha = (!forceAll && shaCache[cacheKey]) || undefined
    let content

    const finishProgress = () => {
      done += 1
      const now = Date.now()
      if (done === total || done <= 20 || done % 3 === 0 || now - lastProgressAt > 250) {
        lastProgressAt = now
        onStage(20 + Math.round((done / Math.max(1, total)) * 45), 'blobs', { done, total })
      }
    }

    if (sha && existing.get(norm) === sha) {
      finishProgress()
      return { unchanged: 1, uploaded: 0, entry: undefined, cacheKey, sha }
    }

    content = await fs.promises.readFile(file.abs)
    if (isTextPath(norm, content.length)) {
      const text = content.toString('utf8')
      const sanitized = sanitizeText(text)
      if (sanitized !== text) content = Buffer.from(sanitized, 'utf8')
    }
    sha = gitSha1('blob', content)

    if (existing.get(norm) === sha) {
      finishProgress()
      return { unchanged: 1, uploaded: 0, entry: undefined, cacheKey, sha }
    }

    await call(`/repos/${slug}/git/blobs`, {
      method: 'POST',
      body: { content: content.toString('base64'), encoding: 'base64' },
      label: 'create blob',
    })
    finishProgress()
    return {
      unchanged: 0,
      uploaded: 1,
      entry: { path: norm, mode: '100644', type: 'blob', sha },
      cacheKey,
      sha,
    }
  }, signal)

  let uploaded = 0
  let unchanged = 0
  for (const row of transferResults) {
    if (!row) continue
    uploaded += row.uploaded
    unchanged += row.unchanged
    if (row.cacheKey && row.sha) nextCache[row.cacheKey] = row.sha
    if (row.entry) treeEntries.push(row.entry)
  }

  await saveShaCache(fs, nextCache).catch(() => {})

  const edition = await detectEdition()
  const pluginVersion = await localPackageVersion(fs).catch(() => '0.0.0')
  const meta = {
    id: machine.id,
    name: machine.name,
    platform: `${os.platform()}-${os.arch()}`,
    home: HOME_PLACEHOLDER,
    items: files.length,
    lastPushAt: Date.now(),
    edition: edition.id,
    editionLabel: edition.label,
    pluginVersion,
    profile: dshDir().profile,
  }
  const metaPut = await putBlob(call, slug, existing, metaPath, Buffer.from(JSON.stringify(meta, null, 2), 'utf8'), 'meta blob')
  if (metaPut.entry) { treeEntries.push(metaPut.entry); uploaded += metaPut.uploaded }

  const committed = await commitTreeAndRef(call, slug, {
    baseCommitSha, baseTreeSha, treeEntries,
    message: `sync[${machine.name}] ${[purgeLegacy ? 'purge-legacy' : '', forceAll ? 'rebuild' : ''].filter(Boolean).join(',') || 'files'} from DeepSeek Harness (${new Date().toISOString()})`,
    onStage, signal,
  })
  onStage(100, 'done')
  return {
    ok: true,
    commit: committed.commitSha ? String(committed.commitSha).slice(0, 8) : undefined,
    files: files.length,
    skipped,
    uploaded: committed.noop ? 0 : uploaded,
    unchanged: committed.noop ? unchanged : unchanged,
    deleted: committed.noop ? 0 : deleted,
    purgedLegacy: committed.noop ? 0 : purgedLegacy,
    machine: machine.name,
    noop: committed.noop,
  }
}

async function readTreeFlat(call, slug, treeSha, prefix, out) {
  const tree = await call(`/repos/${slug}/git/trees/${treeSha}?recursive=1`)
  for (const entry of tree.tree) {
    if (entry.type === 'blob') out.set(`${prefix}${entry.path}`, entry.sha)
  }
}

function normalizeKey(key) {
  // Repo layout mirrors local keys directly; legacy layouts collapse in.
  return key
}

// ---------- pull via REST ----------

function legacyAltKey(normKey) {
  // Map new layout keys to the older dsh-dotfiles layout when reading.
  if (normKey.startsWith('.dsh/')) return `plugin-data/${normKey.slice(5)}`
  if (normKey === 'sessions') return 'plain/sessions'
  return undefined
}

async function downloadRawBlob(token, slug, repoPath, signal, label = 'download') {
  const encoded = repoPath.split('/').map(encodeURIComponent).join('/')
  const combined = combineSignals(timeoutSignal(REQUEST_TIMEOUT_MS, label), signal)
  let raw
  try {
    raw = await fetch(`${API}/repos/${slug}/contents/${encoded}?ref=${BRANCH}`, {
      headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github.raw', 'user-agent': 'super-deepseek-harness-git' },
      signal: combined,
    })
  } catch (error) {
    if (signal?.aborted) throw makeAbortError()
    if (isTimeoutError(error)) throw makeTimeoutError(label)
    if (isAbortError(error)) throw makeAbortError()
    throw error
  }
  if (!raw.ok) throw new Error(`GitHub API ${raw.status} @ ${label}`)
  return Buffer.from(await raw.arrayBuffer())
}

async function runPull(ctx, config, token, onStage, sourceId, signal) {
  const { fs, path, os } = await nodeModules()
  throwIfAborted(signal)
  await writeBackup(fs, { op: 'pull', configSnapshot: { repoUrl: config.repoUrl, accountLogin: config.accountLogin } })
  const slug = repoSlug(config.repoUrl)
  if (slug === undefined) throw new Error('invalid repository URL')
  const call = gh(token, signal)
  const { enabled } = await effectiveItems(config)
  // Source namespace: a machine id (machines/<id>/…) or 'legacy' for the
  // pre-v1.3 root layout (profile/… at repo root).
  const srcPrefix = sourceId && sourceId !== 'legacy' ? `${MACHINES_PREFIX}/${sourceId}/` : ''
  onStage(8, 'tree-read')
  let ref
  try {
    ref = await call(`/repos/${slug}/git/ref/heads/${BRANCH}`)
  } catch {
    throw new Error('repository is empty — nothing to restore')
  }
  const commit = await call(`/repos/${slug}/git/commits/${ref.object.sha}`)
  const full = new Map()
  await readTreeFlat(call, slug, commit.tree.sha, '', full)

  const wanted = []
  for (const item of enabled) {
    for (const entry of item.entries) wanted.push({ entry, norm: normalizeKey(entry.key) })
  }

  const mapKeyToDest = (key) => {
    let target
    let sub = ''
    for (const { entry, norm } of wanted) {
      if (key === norm || key.startsWith(`${norm}/`)) { target = entry; sub = key.slice(norm.length); break }
      const alt = legacyAltKey(norm)
      if (alt !== undefined && (key === alt || key.startsWith(`${alt}/`))) { target = entry; sub = key.slice(alt.length); break }
    }
    if (target === undefined) return undefined
    const dest = sub === '' ? target.from : `${target.from}/${sub}`
    if (pathIsForbidden(dest) || pathIsForbidden(key) || sub === '') return undefined
    return dest
  }

  // Pack snapshot: single archive or multi-part volumes (+ manifest).
  const bundleManifestPath = srcPrefix ? `${srcPrefix}${BUNDLE_MANIFEST}` : ''
  const bundleArchivePath = srcPrefix ? `${srcPrefix}${BUNDLE_ARCHIVE}` : ''
  const hasPack = Boolean(
    (bundleManifestPath && full.has(bundleManifestPath))
    || (bundleArchivePath && full.has(bundleArchivePath))
    || [...full.keys()].some((p) => srcPrefix && (
      p.startsWith(`${srcPrefix}${BUNDLE_DIR}/snapshot.part`)
      || p.startsWith(`${srcPrefix}${BUNDLE_CHUNKS_DIR}/`)
    )),
  )
  if (hasPack && srcPrefix) {
    let partRels = []
    let chunkedFiles = []
    if (bundleManifestPath && full.has(bundleManifestPath)) {
      try {
        const rawMan = await downloadRawBlob(token, slug, bundleManifestPath, signal, 'bundle manifest')
        const man = JSON.parse(rawMan.toString('utf8'))
        if (Array.isArray(man.parts) && man.parts.length > 0) {
          partRels = man.parts.map((p) => p.path).filter(Boolean)
        } else if (man.format === 'tar.gz') {
          partRels = [BUNDLE_ARCHIVE]
        }
        if (Array.isArray(man.chunkedFiles)) chunkedFiles = man.chunkedFiles
      } catch { /* fall through to path sniffing */ }
    }
    if (partRels.length === 0 && chunkedFiles.length === 0) {
      if (full.has(bundleArchivePath)) partRels = [BUNDLE_ARCHIVE]
      else {
        partRels = [...full.keys()]
          .filter((p) => p.startsWith(`${srcPrefix}${BUNDLE_DIR}/snapshot.part`) && p.endsWith('.tar.gz'))
          .map((p) => p.slice(srcPrefix.length))
          .sort()
      }
    }
    if (partRels.length === 0 && chunkedFiles.length === 0) throw new Error('pack snapshot missing archive parts')

    const downloadTotal = partRels.length + chunkedFiles.reduce((n, c) => n + (c.parts?.length || 0), 0)
    onStage(20, 'download', { done: 0, total: Math.max(1, downloadTotal) })
    const tmpRoot = path.join(os.tmpdir(), `${NS}-pull-${Date.now()}`)
    const extractRoot = path.join(tmpRoot, 'tree')
    const actions = []
    try {
      await fs.promises.mkdir(extractRoot, { recursive: true })
      for (let i = 0; i < partRels.length; i += 1) {
        throwIfAborted(signal)
        const repoPath = `${srcPrefix}${partRels[i]}`
        const archiveBuf = await downloadRawBlob(token, slug, repoPath, signal, `bundle part ${i + 1}/${partRels.length}`)
        const archiveFile = path.join(tmpRoot, `part-${i}.tar.gz`)
        await fs.promises.writeFile(archiveFile, archiveBuf)
        onStage(20 + Math.round(((i + 0.5) / Math.max(1, downloadTotal)) * 25), 'download', { done: i + 1, total: downloadTotal })
        await extractTarGz(archiveFile, extractRoot)
        onStage(45 + Math.round(((i + 1) / Math.max(1, partRels.length)) * 15), 'unpack', { done: i + 1, total: partRels.length })
      }
      const walk = async (dir, rel = '') => {
        const entries = await fs.promises.readdir(dir, { withFileTypes: true })
        for (const ent of entries) {
          const nextRel = rel ? `${rel}/${ent.name}` : ent.name
          const fullPath = path.join(dir, ent.name)
          if (ent.isDirectory()) await walk(fullPath, nextRel)
          else if (ent.isFile()) {
            const key = nextRel.replace(/^\.\//, '')
            const dest = mapKeyToDest(key)
            if (!dest) continue
            let content = await fs.promises.readFile(fullPath)
            if (isTextPath(key, content.length) && content.includes(HOME_PLACEHOLDER)) {
              content = Buffer.from(unsanitizeText(content.toString('utf8')), 'utf8')
            }
            await fs.promises.mkdir(path.dirname(dest), { recursive: true })
            await fs.promises.writeFile(dest, content)
            actions.push(key)
            if (actions.length % 50 === 0) onStage(65 + Math.min(20, Math.round(actions.length / 100)), 'unpack', { done: actions.length, total: actions.length })
          }
        }
      }
      if (partRels.length > 0) await walk(extractRoot)

      // Reassemble oversized singles (session.zstd etc.) from raw chunks.
      for (let ci = 0; ci < chunkedFiles.length; ci += 1) {
        throwIfAborted(signal)
        const cf = chunkedFiles[ci]
        if (!cf?.key || !Array.isArray(cf.parts) || cf.parts.length === 0) continue
        const dest = mapKeyToDest(cf.key)
        if (!dest) continue
        const pieces = []
        for (let pi = 0; pi < cf.parts.length; pi += 1) {
          const piece = await downloadRawBlob(token, slug, `${srcPrefix}${cf.parts[pi]}`, signal, `chunk ${cf.key} ${pi + 1}/${cf.parts.length}`)
          pieces.push(piece)
        }
        let content = Buffer.concat(pieces)
        if (isTextPath(cf.key, content.length) && content.includes(HOME_PLACEHOLDER)) {
          content = Buffer.from(unsanitizeText(content.toString('utf8')), 'utf8')
        }
        await fs.promises.mkdir(path.dirname(dest), { recursive: true })
        await fs.promises.writeFile(dest, content)
        actions.push(cf.key)
        onStage(85 + Math.round(((ci + 1) / chunkedFiles.length) * 10), 'unpack', { done: ci + 1, total: chunkedFiles.length })
      }
    } finally {
      await fs.promises.rm(tmpRoot, { recursive: true, force: true }).catch(() => {})
    }
    onStage(100, 'done')
    const profileRestored = actions.some((key) => key === 'profile/package.json' || key.startsWith('profile/'))
    let depsPlan
    if (profileRestored) {
      try { depsPlan = await analyzeProfileDeps(fs) } catch { /* optional */ }
    }
    return {
      ok: true,
      actions,
      restartRequired: actions.length > 0,
      source: sourceId ?? 'legacy',
      profileRestored,
      needsDepsInstall: Boolean(depsPlan?.packages?.some((p) => p.selectable)),
      depsPlan,
      pack: true,
      packParts: partRels.length,
    }
  }

  // Legacy per-file restore.
  const registryMetaPath = `${srcPrefix}meta.json`
  const remote = new Map()
  for (const [repoPath, sha] of full) {
    if (repoPath === registryMetaPath) continue
    if (repoPath.includes(`/${BUNDLE_DIR}/`)) continue
    const logical = srcPrefix ? (repoPath.startsWith(srcPrefix) ? repoPath.slice(srcPrefix.length) : null) : repoPath
    if (logical !== null && logical !== '') remote.set(logical, sha)
  }
  if (remote.size === 0) {
    throw new Error(sourceId ? `machine "${sourceId}" has no snapshot in the repository` : 'repository has no restorable files')
  }

  const list = [...remote.keys()].filter((key) => {
    if (wanted.some(({ norm }) => key === norm || key.startsWith(`${norm}/`))) return true
    return wanted.some(({ norm }) => legacyAltKey(norm) !== undefined && (key === legacyAltKey(norm) || key.startsWith(`${legacyAltKey(norm)}/`)))
  })
  const total = list.length
  let done = 0
  onStage(15, 'blobs', { done: 0, total })
  let lastPullProgressAt = 0
  const pullResults = await mapPool(list, TRANSFER_CONCURRENCY, async (key) => {
    throwIfAborted(signal)
    const dest = mapKeyToDest(key)
    if (dest === undefined) {
      done += 1
      return undefined
    }
    const blobPath = srcPrefix ? `${srcPrefix}${key}` : key
    try {
      let content = await downloadRawBlob(token, slug, blobPath, signal, 'pull blob')
      if (isTextPath(key, content.length) && content.includes(HOME_PLACEHOLDER)) {
        content = Buffer.from(unsanitizeText(content.toString('utf8')), 'utf8')
      }
      await fs.promises.mkdir(path.dirname(dest), { recursive: true })
      await fs.promises.writeFile(dest, content)
    } catch {
      done += 1
      return undefined
    }
    done += 1
    const now = Date.now()
    if (done === total || done <= 20 || done % 3 === 0 || now - lastPullProgressAt > 250) {
      lastPullProgressAt = now
      onStage(15 + Math.round((done / Math.max(1, total)) * 80), 'blobs', { done, total })
    }
    return key
  }, signal)
  const actions = pullResults.filter(Boolean)
  onStage(100, 'done')
  const profileRestored = actions.some((key) => key === 'profile/package.json' || key.startsWith('profile/'))
  let depsPlan
  if (profileRestored) {
    try { depsPlan = await analyzeProfileDeps(fs) } catch { /* optional */ }
  }
  return {
    ok: true,
    actions,
    restartRequired: actions.length > 0,
    source: sourceId ?? 'legacy',
    profileRestored,
    needsDepsInstall: Boolean(depsPlan?.packages?.some((p) => p.selectable)),
    depsPlan,
  }
}

// ---------- profile dependency install (after restore) ----------

async function resolveDshPnpm(fs, pathMod) {
  const { dir: dshHome } = dshDir()
  const hm = home()
  const candidates = []
  const appRoots = [
    '/Applications/DSH NEXT.app/Contents/Resources',
    `${hm}/Applications/DSH NEXT.app/Contents/Resources`,
    '/Applications/DeepSeek Harness.app/Contents/Resources',
    `${hm}/Applications/DeepSeek Harness.app/Contents/Resources`,
    '/Applications/SuperAPP/DeepSeek Harness.app/Contents/Resources',
  ]
  for (const root of appRoots) {
    for (const arch of ['x64', 'arm64', '']) {
      const base = arch
        ? pathMod.join(root, 'runtime', arch, 'primary-runtime/dependencies')
        : pathMod.join(root, 'runtime/primary-runtime/dependencies')
      candidates.push({
        node: pathMod.join(base, 'node/bin/node'),
        pnpm: pathMod.join(base, 'pnpm/bin/pnpm.cjs'),
      })
    }
  }
  candidates.push({
    node: pathMod.join(dshHome, 'dsh-runtimes/dsh-primary-runtime/dependencies/node/bin/node'),
    pnpm: pathMod.join(dshHome, 'dsh-runtimes/dsh-primary-runtime/dependencies/pnpm/bin/pnpm.cjs'),
  })
  for (const c of candidates) {
    if (await fs.promises.access(c.node).then(() => true, () => false)
      && await fs.promises.access(c.pnpm).then(() => true, () => false)) {
      return c
    }
  }
  return undefined
}

async function runPnpmInDir(cwd, args = ['install']) {
  const { fs, path } = await nodeModules()
  const runtime = await resolveDshPnpm(fs, path)
  if (!runtime) throw new Error('找不到 DSH 运行时 node/pnpm（请确认已安装官网版或 DSH NEXT）')
  const { spawn } = await import('node:child_process')
  await new Promise((resolve, reject) => {
    const child = spawn(runtime.node, [runtime.pnpm, ...args], {
      cwd,
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
      stdio: 'ignore',
    })
    child.on('error', reject)
    child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`pnpm ${args.join(' ')} exited ${code}`))))
  })
  return runtime
}

/** Inspect profile package.json: registry / link / builtin bundles. */
async function analyzeProfileDeps(fs) {
  const { profileDir, profile } = dshDir()
  const pkgPath = `${profileDir}/package.json`
  const raw = await fs.promises.readFile(pkgPath, 'utf8')
  const pkg = JSON.parse(raw)
  const deps = pkg.dependencies && typeof pkg.dependencies === 'object' ? pkg.dependencies : {}
  const bundles = Array.isArray(pkg.dsh?.profile?.bundles) ? pkg.dsh.profile.bundles : []
  const packages = []
  for (const [name, spec] of Object.entries(deps)) {
    const specStr = String(spec ?? '')
    if (specStr.startsWith('link:') || specStr.startsWith('file:')) {
      const target = specStr.replace(/^(link|file):/, '')
      const exists = await fs.promises.access(target).then(() => true, () => false)
      packages.push({
        name,
        spec: specStr,
        kind: 'link',
        broken: !exists,
        selectable: exists,
        defaultSelected: exists,
        hint: exists ? `本地链接 → ${target}` : `失效路径（本机不存在）→ ${target}`,
        target,
      })
    } else {
      packages.push({
        name,
        spec: specStr,
        kind: 'registry',
        broken: false,
        selectable: true,
        defaultSelected: true,
        hint: `npm/registry · ${specStr || 'latest'}`,
      })
    }
  }
  for (const name of bundles) {
    if (packages.some((p) => p.name === name)) continue
    packages.push({
      name,
      spec: '',
      kind: 'builtin',
      broken: false,
      selectable: false,
      defaultSelected: true,
      hint: '由 DSH 应用内置提供，无需单独安装',
    })
  }
  return {
    profileDir,
    profile,
    packages,
    brokenCount: packages.filter((p) => p.broken).length,
    selectableCount: packages.filter((p) => p.selectable).length,
  }
}

/**
 * Rewrite profile package.json to keep only selected installable deps,
 * drop broken/unselected link entries from deps+bundles, then pnpm install.
 */
async function installSelectedProfileDeps(selectedNames, onStage) {
  const { fs, path } = await nodeModules()
  const { profileDir } = dshDir()
  const pkgPath = `${profileDir}/package.json`
  onStage(5, 'plan')
  const plan = await analyzeProfileDeps(fs)
  const selected = new Set((selectedNames ?? []).map(String))
  const pkg = JSON.parse(await fs.promises.readFile(pkgPath, 'utf8'))
  const prevDeps = pkg.dependencies && typeof pkg.dependencies === 'object' ? { ...pkg.dependencies } : {}
  const nextDeps = {}
  const skipped = []
  const installed = []
  const removed = []

  for (const [name, spec] of Object.entries(prevDeps)) {
    const specStr = String(spec ?? '')
    const isLink = specStr.startsWith('link:') || specStr.startsWith('file:')
    if (!selected.has(name)) {
      removed.push({ name, spec: specStr, reason: 'unselected' })
      continue
    }
    if (isLink) {
      const target = specStr.replace(/^(link|file):/, '')
      const exists = await fs.promises.access(target).then(() => true, () => false)
      if (!exists) {
        skipped.push({ name, spec: specStr, reason: 'broken-link' })
        removed.push({ name, spec: specStr, reason: 'broken-link' })
        continue
      }
    }
    nextDeps[name] = spec
    installed.push({ name, spec: specStr, kind: isLink ? 'link' : 'registry' })
  }

  pkg.dependencies = nextDeps
  if (pkg.dsh?.profile && Array.isArray(pkg.dsh.profile.bundles)) {
    pkg.dsh.profile.bundles = pkg.dsh.profile.bundles.filter((name) => {
      // Keep app builtins (not listed in previous deps); drop removed marketplace/link deps.
      if (!(name in prevDeps)) return true
      return name in nextDeps
    })
  }

  onStage(20, 'rewrite')
  await fs.promises.writeFile(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`)

  onStage(35, 'pnpm')
  await runPnpmInDir(profileDir, ['install'])
  onStage(100, 'done')
  return {
    ok: true,
    profileDir,
    installed,
    removed,
    skipped,
    restartRequired: true,
  }
}

/** List machine snapshots available in the repository (for the restore picker). */
async function listRemoteMachines(config, token) {
  const slug = repoSlug(config.repoUrl)
  if (slug === undefined) throw new Error('invalid repository URL')
  const call = gh(token)
  let tree
  try {
    const ref = await call(`/repos/${slug}/git/ref/heads/${BRANCH}`)
    const commit = await call(`/repos/${slug}/git/commits/${ref.object.sha}`)
    tree = await call(`/repos/${slug}/git/trees/${commit.tree.sha}?recursive=1`)
  } catch {
    return []
  }
  const machines = new Map()
  for (const entry of tree.tree) {
    if (entry.type !== 'blob') continue
    const match = new RegExp(`^${MACHINES_PREFIX}/([^/]+)/(.*)$`).exec(entry.path)
    if (match === null) {
      // Legacy root layout (pre-v1.3): offer as one source.
      if (!machines.has('legacy') && !entry.path.startsWith(`${MACHINES_PREFIX}/`)) {
        machines.set('legacy', { id: 'legacy', name: '旧版布局(v1.2.0 仓库)', platform: '', lastPushAt: 0, items: 0 })
      }
      continue
    }
    const [, id, rest] = match
    if (!machines.has(id)) machines.set(id, { id, name: id, platform: '', lastPushAt: 0, items: 0 })
    const m = machines.get(id)
    if (rest === 'meta.json') {
      try {
        const raw = await fetch(`${API}/repos/${slug}/contents/${encodeURI(entry.path)}?ref=${BRANCH}`, {
          headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github.raw', 'user-agent': 'super-deepseek-harness-git' },
          signal: timeoutSignal(30_000),
        })
        if (raw.ok) {
          const meta = JSON.parse(Buffer.from(await raw.arrayBuffer()).toString('utf8'))
          m.name = meta.name ?? m.name
          m.platform = meta.platform ?? ''
          m.lastPushAt = meta.lastPushAt ?? 0
          m.edition = meta.editionLabel ?? meta.edition ?? ''
          m.pluginVersion = meta.pluginVersion ?? ''
          m.profile = meta.profile ?? ''
        }
      } catch { /* meta optional */ }
    } else {
      m.items += 1
    }
  }
  return [...machines.values()].sort((a, b) => (b.lastPushAt ?? 0) - (a.lastPushAt ?? 0))
}

// ---------- plugin self-update (source repo → local clone) ----------

const UPDATE_REPO = 'Superarting/Super-DeepSeek-Harness-Git'
const UPDATE_EXCLUDE = new Set(['.git', 'node_modules', '.DS_Store'])

const { fileURLToPath } = await import('node:url')

function localPluginDir() {
  // Running module lives in the installed clone (link: install), so updating
  // files here updates the plugin in place. fileURLToPath keeps Windows paths
  // correct (avoids a leading "/" before the drive letter).
  return fileURLToPath(new URL('.', import.meta.url)).replace(/[\\/]+$/, '')
}

async function localPackageVersion(fs) {
  try {
    const pkg = JSON.parse(await fs.promises.readFile(`${localPluginDir()}/package.json`, 'utf8'))
    return pkg.version ?? '0.0.0'
  } catch {
    return '0.0.0'
  }
}

function compareVersions(a, b) {
  const pa = String(a).split('.').map(Number)
  const pb = String(b).split('.').map(Number)
  for (let i = 0; i < 3; i += 1) {
    const d = (pa[i] || 0) - (pb[i] || 0)
    if (d !== 0) return d
  }
  return 0
}

/** Check the source repo for a newer release. Works unauthenticated for
 * public repos; falls back to the stored token for private ones. */
async function checkForUpdate(ctx, config) {
  const { fs } = await nodeModules()
  const current = await localPackageVersion(fs)
  const token = await readToken(ctx)
  const headers = {
    accept: 'application/vnd.github+json',
    'user-agent': 'super-deepseek-harness-git',
    ...(token ? { authorization: `Bearer ${token}` } : {}),
  }
  // Must request raw bytes — the default JSON envelope has no `.version` field,
  // which previously made every check look like "0.0.0 available".
  const meta = await fetch(`${API}/repos/${UPDATE_REPO}/contents/package.json?ref=${BRANCH}`, {
    headers: { ...headers, accept: 'application/vnd.github.raw' },
    signal: timeoutSignal(30_000),
  })
  if (!meta.ok) throw new Error(`GitHub API ${meta.status}: cannot read the source repository`)
  const pkg = JSON.parse(Buffer.from(await meta.arrayBuffer()).toString('utf8'))
  const latest = pkg.version ?? '0.0.0'
  const ref = await fetch(`${API}/repos/${UPDATE_REPO}/git/ref/heads/${BRANCH}`, {
    headers, signal: timeoutSignal(30_000),
  })
  const head = ref.ok ? (await ref.json()).object.sha.slice(0, 8) : undefined
  return { current, latest, upToDate: compareVersions(current, latest) >= 0, head }
}

/** Apply the update: mirror the source repo tree into the local plugin dir. */
async function applyUpdate(ctx, config, onStage) {
  const { fs, path } = await nodeModules()
  const target = localPluginDir()
  const token = await readToken(ctx)
  const headers = {
    accept: 'application/vnd.github+json',
    'user-agent': 'super-deepseek-harness-git',
    ...(token ? { authorization: `Bearer ${token}` } : {}),
  }
  onStage(8, 'tree-read')
  const ref = await fetch(`${API}/repos/${UPDATE_REPO}/git/ref/heads/${BRANCH}`, { headers, signal: timeoutSignal(30_000) })
  if (!ref.ok) throw new Error(`GitHub API ${ref.status}: cannot read the source repository`)
  const head = (await ref.json()).object.sha
  const commit = await (await fetch(`${API}/repos/${UPDATE_REPO}/git/commits/${head}`, { headers, signal: timeoutSignal(30_000) })).json()
  const tree = await (await fetch(`${API}/repos/${UPDATE_REPO}/git/trees/${commit.tree.sha}?recursive=1`, { headers, signal: timeoutSignal(30_000) })).json()
  const blobs = tree.tree.filter((entry) => entry.type === 'blob' && !entry.path.split('/').some((seg) => UPDATE_EXCLUDE.has(seg)))
  const total = blobs.length
  let done = 0
  let updated = 0
  onStage(15, 'download')
  for (const entry of blobs) {
    const dest = path.join(target, entry.path)
    const raw = await fetch(`${API}/repos/${UPDATE_REPO}/contents/${encodeURI(entry.path)}?ref=${BRANCH}`, {
      headers: { ...headers, accept: 'application/vnd.github.raw' }, signal: timeoutSignal(60_000),
    })
    if (!raw.ok) continue
    const content = Buffer.from(await raw.arrayBuffer())
    // Skip unchanged files (same size + same hash).
    const old = await fs.promises.readFile(dest).catch(() => undefined)
    if (old === undefined || old.length !== content.length || gitSha1('blob', old) !== gitSha1('blob', content)) {
      await fs.promises.mkdir(path.dirname(dest), { recursive: true })
      await fs.promises.writeFile(dest, content)
      updated += 1
    }
    done += 1
    if (done % 5 === 0 || done === total) onStage(15 + Math.round((done / Math.max(1, total)) * 80), 'download')
  }
  // Reinstall deps when package.json / lockfile changed so other machines
  // pick up dependency bumps after "一键更新".
  const pkgTouched = blobs.some((entry) => entry.path === 'package.json' || entry.path === 'pnpm-lock.yaml')
  if (pkgTouched) {
    onStage(92, 'deps')
    try {
      await reinstallPluginDeps(fs, path, target)
    } catch (error) {
      // Non-fatal: source files are already updated; user can re-run install.sh.
      console.warn('[super-dsh-git] post-update pnpm install failed:', error?.message ?? error)
    }
  }
  onStage(100, 'done')
  const version = await localPackageVersion(fs)
  return { ok: true, updated, total, version, restartRequired: updated > 0 }
}

/** Best-effort pnpm install inside the plugin dir using DSH's bundled runtime. */
async function reinstallPluginDeps(fs, path, target) {
  await runPnpmInDir(target, ['install'])
}

// ---------- account state ----------

async function accountState(token, fallbackLogin) {
  if (token === undefined) return { signedIn: false }
  // Cached identity when the network is down: a known login + a stored token
  // is a reasonable "still signed in" signal; never flash a false sign-out.
  const cached = typeof fallbackLogin === 'string' && fallbackLogin.length > 0
    ? { signedIn: true, login: fallbackLogin, name: fallbackLogin, cached: true }
    : { signedIn: false, network: true }
  try {
    const response = await fetch(`${API}/user`, {
      headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json', 'user-agent': 'super-deepseek-harness-git' },
      signal: timeoutSignal(15_000),
    })
    if (response.status === 401) return { signedIn: false, invalid: true }
    if (!response.ok) return cached
    const body = await response.json()
    return { signedIn: true, login: body.login, name: body.name ?? body.login, avatarUrl: body.avatar_url }
  } catch {
    return cached
  }
}

async function remoteHead(config, token) {
  if (token === undefined) return undefined
  const slug = repoSlug(config.repoUrl)
  if (slug === undefined) return undefined
  try {
    const body = await gh(token)(`/repos/${slug}/commits/${BRANCH}`)
    return { sha: String(body.sha).slice(0, 8), date: body.commit?.committer?.date, message: body.commit?.message }
  } catch {
    return undefined
  }
}

async function saveConfig(ctx, patch) {
  const { fs } = await nodeModules()
  const entry = ctx.fiber?.entry
  const editor = ctx.configEditor
  if (entry !== undefined && editor !== undefined) {
    await editor.edit(entry, (current) => ({ ...current, ...patch }))
  }
  // Always mirror non-secret settings so they survive a profile rebuild.
  // If the profile editor was unavailable, the mirror still keeps the value.
  const mirrorPatch = {}
  if (patch.repoUrl !== undefined) mirrorPatch.repoUrl = patch.repoUrl
  if (patch.accountLogin !== undefined) mirrorPatch.accountLogin = patch.accountLogin
  if (patch.itemStates !== undefined) mirrorPatch.itemStates = patch.itemStates
  if (Object.keys(mirrorPatch).length > 0) await writeMirror(fs, mirrorPatch)
  if (entry === undefined || editor === undefined) {
    // No editor but mirror written: report success so the UI does not loop retrying.
    return
  }
}

// ---------- routes ----------

/** Ops that only read state: accept both GET and POST so older/newer clients
 * do not hit "unknown op" when the HTTP method disagrees. */
const READ_OPS = new Set(['list', 'state', 'diff', 'history', 'backup-list', 'update-check', 'machines', 'deps-plan'])

async function routeRequest(ctx, config, request) {
  const url = new URL(request.url)
  const op = url.searchParams.get('op') ?? ''
  const method = request.method ?? 'GET'
  let body = {}
  if (method === 'POST') {
    try { body = await request.json() } catch { /* empty ok */ }
  } else if (method !== 'GET' && method !== 'HEAD') {
    return Response.json({ ok: false, message: `method ${method} not allowed` }, { status: 405 })
  }

  // ---- mutating ops: POST only ----
  if (method === 'POST') {
    if (op === 'signin') {
      const token = String(body.token ?? '').trim()
      if (token.length < 20) return Response.json({ ok: false, message: 'token looks too short' }, { status: 400 })
      const state = await accountState(token)
      if (!state.signedIn) return Response.json({ ok: false, message: state.invalid ? 'GitHub rejected the token(令牌无效或已被撤销)' : 'GitHub unreachable(网络不可达)' }, { status: 401 })
      await writeToken(ctx, token)
      await saveConfig(ctx, { accountLogin: state.login ?? '' }).catch(() => {})
      return Response.json({ ok: true, login: state.login, name: state.name, avatarUrl: state.avatarUrl })
    }
    if (op === 'signout') {
      await writeToken(ctx, '')
      await saveConfig(ctx, { accountLogin: '' }).catch(() => {})
      return Response.json({ ok: true })
    }
    if (op === 'settings') {
      const patch = { repoUrl: String(body.repoUrl ?? '').trim() }
      if (body.itemStates !== undefined && typeof body.itemStates === 'object' && !Array.isArray(body.itemStates)) {
        patch.itemStates = Object.fromEntries(Object.entries(body.itemStates).filter(([, v]) => typeof v === 'boolean'))
      }
      await saveConfig(ctx, patch)
      if (patch.repoUrl) {
        const { fs } = await nodeModules()
        const mirror = await readMirror(fs)
        const history = [patch.repoUrl, ...(mirror.repoHistory ?? []).filter((u) => u !== patch.repoUrl)].slice(0, 5)
        await writeMirror(fs, { repoHistory: history })
      }
      return Response.json({ ok: true })
    }
    if (op === 'update-apply') {
      if (progress.get('update')?.running === true) return Response.json({ ok: false, message: 'update already running' }, { status: 409 })
      setProgress('update', { running: true, percent: 1, stage: 'start', error: undefined })
      const onStage = (percent, stage) => setProgress('update', { percent: Math.max(1, Math.min(99, percent)), stage })
      try {
        const result = await applyUpdate(ctx, config, onStage)
        setProgress('update', { running: false, percent: 100, stage: 'done', result: { ...result, doneAt: Date.now() } })
      } catch (error) {
        setProgress('update', { running: false, percent: 100, stage: 'error', error: String(error?.message ?? error), finishedAt: Date.now() })
      }
      return Response.json({ ok: true, started: true })
    }
    if (op === 'deps-install') {
      if (progress.get('deps')?.running === true) return Response.json({ ok: false, message: 'deps install already running' }, { status: 409 })
      const selected = Array.isArray(body.packages) ? body.packages.map(String) : []
      if (selected.length === 0) return Response.json({ ok: false, message: '未选择任何可安装插件' }, { status: 400 })
      setProgress('deps', { running: true, percent: 1, stage: 'start', error: undefined, result: undefined })
      const onStage = (percent, stage) => setProgress('deps', { percent: Math.max(1, Math.min(99, percent)), stage })
      try {
        const result = await installSelectedProfileDeps(selected, onStage)
        setProgress('deps', { running: false, percent: 100, stage: 'done', result: { ...result, doneAt: Date.now() } })
      } catch (error) {
        setProgress('deps', { running: false, percent: 100, stage: 'error', error: String(error?.message ?? error), finishedAt: Date.now(), result: undefined })
      }
      return Response.json({ ok: true, started: true })
    }
    if (op === 'cancel') {
      const kinds = body.kind ? [String(body.kind)] : ['push', 'pull', 'deps', 'update']
      const stopped = kinds.filter((k) => cancelJob(k))
      return Response.json({ ok: true, stopped })
    }
    if (op === 'push' || op === 'pull') {
      const kind = op
      if (progress.get(kind)?.running === true) return Response.json({ ok: false, message: 'another sync is running' }, { status: 409 })
      const token = await readToken(ctx)
      if (token === undefined) return Response.json({ ok: false, message: 'not signed in' }, { status: 401 })
      if (!config.repoUrl) return Response.json({ ok: false, message: 'repository not configured' }, { status: 400 })
      const sourceId = kind === 'pull' ? String(body.source ?? 'legacy').trim() : undefined
      if (kind === 'pull' && !sourceId) return Response.json({ ok: false, message: 'source machine not selected' }, { status: 400 })
      const ac = beginJob(kind)
      setProgress(kind, { running: true, percent: 1, stage: 'start', error: undefined, result: undefined, done: 0, total: 0 })
      const onStage = (percent, stage, extra = {}) => {
        if (ac.signal.aborted) return
        setProgress(kind, {
          percent: Math.max(1, Math.min(99, percent)),
          stage,
          ...(extra.done !== undefined ? { done: extra.done } : {}),
          ...(extra.total !== undefined ? { total: extra.total } : {}),
          heartbeatAt: Date.now(),
        })
      }
      // Fire-and-forget so cancel can interrupt via a separate request on hosts
      // that serialize long-running handlers; progress lives in the module Map.
      ;(async () => {
        const { fs } = await nodeModules()
        try {
          const result = kind === 'push'
            ? await runPush(ctx, config, token, onStage, {
                purgeLegacy: body.purgeLegacy === true,
                forceAll: body.forceAll === true,
                cleanOnly: body.cleanOnly === true,
                signal: ac.signal,
              })
            : await runPull(ctx, config, token, onStage, sourceId, ac.signal)
          if (ac.signal.aborted) return
          const summary = {
            kind,
            files: result.files ?? (result.actions?.length ?? 0),
            skipped: result.skipped ?? 0,
            uploaded: result.uploaded,
            unchanged: result.unchanged,
            deleted: result.deleted,
            purgedLegacy: result.purgedLegacy,
            commit: result.commit,
            source: result.source ?? sourceId,
          }
          await recordHistory(fs, 'sync', summary)
          setProgress(kind, {
            running: false, percent: 100, stage: 'done', error: undefined,
            result: { ...result, doneAt: Date.now() },
          })
        } catch (error) {
          if (isAbortError(error) || ac.signal.aborted) {
            setProgress(kind, {
              running: false,
              percent: progress.get(kind)?.percent ?? 0,
              stage: 'cancelled',
              error: '已停止',
              finishedAt: Date.now(),
              result: undefined,
            })
            await recordHistory(fs, 'sync', { kind, error: '已停止' }).catch(() => {})
            return
          }
          const message = isTimeoutError(error)
            ? String(error?.message ?? 'GitHub 请求超时，请重试')
            : String(error?.message ?? error)
          await recordHistory(fs, 'sync', { kind, error: message }).catch(() => {})
          setProgress(kind, { running: false, percent: 100, stage: 'error', error: message, finishedAt: Date.now(), result: undefined })
        } finally {
          endJob(kind, ac)
        }
      })()
      return Response.json({ ok: true, started: true })
    }
  }

  // ---- read ops: GET or POST ----
  if (READ_OPS.has(op)) {
    if (op === 'list') {
      const { all } = await effectiveItems(config, true)
      return Response.json({
        ok: true,
        items: all.map((item) => ({
          id: item.id, group: item.group, label: item.label, size: item.size ?? 0,
          discovered: item.discovered === true,
          caution: item.caution === true,
          hint: item.hint,
          enabled: itemEnabled(config, item),
        })),
      })
    }
    if (op === 'state') {
      const push = progress.get('push') ?? { running: false, percent: 0 }
      const pull = progress.get('pull') ?? { running: false, percent: 0 }
      const update = progress.get('update') ?? { running: false, percent: 0 }
      const deps = progress.get('deps') ?? { running: false, percent: 0 }
      if (url.searchParams.get('light') === '1') {
        return Response.json({ ok: true, account: { signedIn: Boolean(config.accountLogin) }, repoUrl: config.repoUrl, push, pull, update, deps })
      }
      const token = await readToken(ctx)
      const account = await accountState(token, config.accountLogin)
      const remote = account.signedIn ? await remoteHead(config, token) : undefined
      const { fs } = await nodeModules()
      const selfMachine = await machineInfo(fs)
      const edition = await detectEdition()
      let peerActivity = { newerPeers: 0, peers: [] }
      if (account.signedIn && config.repoUrl && token) {
        try {
          const machines = await listRemoteMachines(config, token)
          const selfMeta = machines.find((m) => m.id === selfMachine.id)
          const selfAt = selfMeta?.lastPushAt ?? 0
          const peers = machines.filter((m) => m.id !== selfMachine.id && (m.lastPushAt ?? 0) > selfAt)
          peerActivity = { newerPeers: peers.length, peers: peers.map((p) => ({ id: p.id, name: p.name, lastPushAt: p.lastPushAt })) }
        } catch { /* optional */ }
      }
      return Response.json({
        ok: true, account, repoUrl: config.repoUrl, push, pull, update, deps, remote, profile: dshDir().profile,
        history: await readHistory(fs), backups: await readBackupList(fs),
        repoHistory: (await readMirror(fs)).repoHistory ?? [],
        machine: { id: selfMachine.id, name: selfMachine.name },
        edition,
        peerActivity,
        pluginVersion: await localPackageVersion(fs),
      })
    }
    if (op === 'diff') {
      const token = await readToken(ctx)
      if (token === undefined) return Response.json({ ok: false, message: 'not signed in' }, { status: 401 })
      if (!config.repoUrl) return Response.json({ ok: false, message: 'repository not configured' }, { status: 400 })
      const preview = await runDiff(ctx, config)
      return Response.json({ ok: true, ...preview })
    }
    if (op === 'history') {
      const { fs } = await nodeModules()
      return Response.json({ ok: true, history: await readHistory(fs) })
    }
    if (op === 'backup-list') {
      const { fs } = await nodeModules()
      return Response.json({ ok: true, backups: await readBackupList(fs) })
    }
    if (op === 'update-check') {
      const status = await checkForUpdate(ctx, config)
      return Response.json({ ok: true, ...status })
    }
    if (op === 'machines') {
      const token = await readToken(ctx)
      if (token === undefined) return Response.json({ ok: false, message: 'not signed in' }, { status: 401 })
      if (!config.repoUrl) return Response.json({ ok: false, message: 'repository not configured' }, { status: 400 })
      const { fs } = await nodeModules()
      const self = await machineInfo(fs)
      const machines = await listRemoteMachines(config, token)
      const recommended = machines[0] ?? null
      return Response.json({
        ok: true,
        machines,
        self: { id: self.id, name: self.name },
        recommended: recommended ? { id: recommended.id, name: recommended.name } : null,
        single: machines.length === 1,
      })
    }
    if (op === 'deps-plan') {
      const { fs } = await nodeModules()
      try {
        const plan = await analyzeProfileDeps(fs)
        return Response.json({ ok: true, ...plan })
      } catch (error) {
        return Response.json({ ok: false, message: String(error?.message ?? error) }, { status: 400 })
      }
    }
  }

  return Response.json({ ok: false, message: 'unknown op' }, { status: 400 })
}

// ---------- apply ----------

export async function apply(ctx, config) {
  const handler = async (request) => {
    const { fs } = await nodeModules()
    const entry = ctx.fiber?.entry
    return routeRequest(ctx, await withMirror(fs, entry?.config ?? config), request)
  }
  if (ctx.connection?.fetch?.register !== undefined) {
    ctx.effect(() => ctx.connection.fetch.register({
      path: '/api/syncgit', methods: ['GET', 'POST'], requestBody: 'buffered',
      fetch: handler,
    }), `${NS}: /api/syncgit route`)
  }
  const { fs, os, path } = await nodeModules()
  try {
    const tmp = os.tmpdir()
    const now = Date.now()
    for (const name of await fs.promises.readdir(tmp)) {
      if (!name.startsWith(`${NS}-`)) continue
      const full = path.join(tmp, name)
      const stat = await fs.promises.stat(full).catch(() => undefined)
      if (stat === undefined) continue
      if (now - stat.mtimeMs > 3_600_000) await fs.promises.rm(full, { recursive: true, force: true })
    }
  } catch { /* best effort */ }
}
