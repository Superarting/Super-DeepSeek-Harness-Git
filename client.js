/**
 * Client half of the Super-DeepSeek-Harness Git bundle.
 *
 * Settings section "GitHub 同步": account, repo, push/pull with live progress,
 * item checklist, plugin self-update. Compatible with official DeepSeek Harness
 * and community DSH NEXT builds (host resolves DSH_HOME / DSH_PROFILE).
 */

window.__ModuleLoader__.load({
  id: 'super-deepseek-harness-git',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    const STAGE_ZH = {
      start: '准备中', collect: '收集文件', base: '读取远端提交', pack: '打包 tar.gz', unpack: '解压归档',
      blobs: '上传/下载', clean: '清理远端多余文件', 'tree-read': '读取远端树',
      tree: '构建目录树', commit: '创建提交', ref: '更新分支', download: '下载归档',
      deps: '安装依赖', plan: '分析依赖', rewrite: '写入清单', pnpm: 'pnpm install',
      done: '完成', error: '出错', cancelled: '已停止',
    }
    const STAGE_EN = {
      start: 'Preparing', collect: 'Collecting', base: 'Reading remote tip', pack: 'Packing tar.gz', unpack: 'Extracting',
      blobs: 'Transferring', clean: 'Removing stale remote files', 'tree-read': 'Reading remote',
      tree: 'Building tree', commit: 'Committing', ref: 'Updating ref', download: 'Downloading archive',
      deps: 'Installing deps', plan: 'Planning', rewrite: 'Rewriting manifest', pnpm: 'pnpm install',
      done: 'Done', error: 'Error', cancelled: 'Stopped',
    }

    const DICTS = {
      en: {
        nav: 'GitHub sync',
        intro: 'Back up this machine\'s DeepSeek Harness setup to your private GitHub repo. Multi-machine safe: each PC keeps its own snapshot namespace. Works on official and community (DSH NEXT) builds.',
        account: 'GitHub account',
        notSignedIn: 'Not signed in',
        signIn: 'Sign in',
        signOut: 'Sign out',
        tokenLabel: 'Fine-grained personal access token',
        tokenHint: 'Repo access: your sync repo only · Contents: Read and write',
        repoLabel: 'Backup repository',
        repoSave: 'Save',
        repoSaved: 'Repository saved',
        syncNow: 'Push to cloud',
        pullLocal: 'Update local',
        restore: 'Update local',
        restorePick: 'Update local',
        chooseMachine: 'Choose source machine',
        thisMachine: 'This machine',
        noMachines: 'No machine snapshots yet — push from a machine first.',
        restoringFrom: 'Updating local from "{m}"… {p}%',
        syncing: 'Pushing… {p}% · {s}{c}',
        restoring: 'Updating local… {p}% · {s}{c}',
        progressCount: ' · {d}/{t}',
        pushDone: 'Pushed to GitHub ✓',
        pushDoneSummary: 'Pushed ✓ · up {u} · same {s} · del {d} · legacy {l}{pack}',
        pushPackSuffix: ' · pack {b}',
        pushPackParts: ' ×{n}',
        cleanRebuild: 'Clear repo snapshot',
        cleanRebuildHint: 'Fast cleanup: delete stale remote paths for this machine (optional legacy root junk). Does not re-upload files.',
        confirmCleanRebuild: 'Clear stale remote files for THIS machine? Extra paths under machines/<you>/ will be deleted. Files are NOT re-uploaded. Optional purge of pre-v1.3 root junk. Other machines\' folders are kept.',
        purgeLegacyOpt: 'Also purge legacy root files (outside machines/)',
        stop: 'Stop',
        stopped: 'Stopped',
        pullDone: 'Local updated — restart DeepSeek Harness / DSH NEXT to apply',
        pullDoneRestart: 'Please restart the app to load restored config',
        failed: 'Failed',
        whatSync: 'Sync items',
        coreItems: 'Core',
        discoveredItems: 'Auto-discovered',
        showDiscovered: 'Show auto-discovered ({n})',
        hideDiscovered: 'Hide auto-discovered',
        cautionHint: 'Usually skip — cache/logs/runtime',
        reloadItems: 'Rescan',
        scanning: 'Working…',
        scanDone: 'Scan complete · {n} items ({a} auto)',
        scanFailed: 'Scan failed',
        discovered: 'auto',
        lastCommit: 'Remote',
        syncHistory: 'History',
        noHistory: 'No history yet.',
        historyOpPush: 'Push',
        historyOpPull: 'Pull',
        historyStatusOk: 'OK',
        historyStatusErr: 'Error',
        diffPreview: 'Change preview',
        diffAdd: '+ Add',
        diffMod: '~ Modify',
        diffDel: '- Delete',
        confirmOverwrite: 'This will overwrite local files with \"{m}\". Continue?',
        confirmPullTitle: 'Confirm update local',
        confirmPushTitle: 'Confirm push',
        cancel: 'Cancel',
        confirm: 'Confirm',
        needRepo: 'Set the repository first',
        needSignIn: 'Sign in first',
        localRepo: 'Private repo only · credentials never sync',
        confirmSignOut: 'Sign out of GitHub on this machine?',
        tokenExpired: 'Token expired — sign in again.',
        selfUpdate: 'Plugin update',
        curVer: 'Installed',
        checkUpdate: 'Check',
        checking: 'Checking…',
        upToDate: 'Up to date ✓',
        updateAvail: 'Update {c} → {l}',
        applyUpdate: 'Update plugin',
        updating: 'Updating plugin… {p}%',
        updateDone: 'Plugin v{v} ready — toggle plugin or restart',
        updateFail: 'Update failed',
        diffHint: 'Push opens a preview first; confirm to upload.',
        diffNone: 'No changes — local matches this machine\'s remote snapshot.',
        startPush: 'Confirm push',
        peerHint: 'Other machine(s) pushed more recently. Consider Update local first if you need their config.',
        edition: 'Runtime',
        dismiss: 'Dismiss',
        latestMachine: 'Latest',
        pullLatest: 'Update from latest',
        machineEmptyHint: 'Push on at least one machine before updating local.',
        closeMsg: '×',
        depsTitle: 'Install plugins',
        depsIntro: 'Config restore only brings the plugin list. Choose which packages to install into this profile (official / DSH NEXT compatible).',
        depsInstall: 'Install selected',
        depsSkip: 'Skip for now',
        depsOpen: 'Install plugin deps…',
        depsBroken: 'broken link',
        depsBuiltin: 'built-in',
        depsLink: 'local link',
        depsRegistry: 'registry',
        depsInstalling: 'Installing plugins… {p}% · {s}',
        depsDone: 'Plugins installed — restart the app to load them',
        depsFail: 'Plugin install failed',
        depsNone: 'No selectable packages in profile/package.json',
        depsSelectAll: 'Select all installable',
        depsSelectNone: 'Clear',
        depsRemovedHint: 'Unselected / broken link: deps are removed from this machine\'s package.json',
      },
      zh: {
        nav: 'GitHub 同步',
        intro: '把本机 DeepSeek Harness 配置备份到你的私有 GitHub 仓库。多机互不覆盖（每台机器独立命名空间）。兼容官网版与社区版（DSH NEXT）。',
        account: 'GitHub 账户',
        notSignedIn: '未登录',
        signIn: '登录',
        signOut: '退出登录',
        tokenLabel: '细粒度个人访问令牌',
        tokenHint: 'Repository access:仅备份仓库 · Contents:Read and write',
        repoLabel: '备份仓库地址',
        repoSave: '保存',
        repoSaved: '仓库地址已保存',
        syncNow: '推送到云端',
        pullLocal: '同步更新本地',
        restore: '同步更新本地',
        restorePick: '同步更新本地',
        chooseMachine: '选择恢复来源（机器）',
        thisMachine: '本机',
        noMachines: '仓库中还没有任何机器快照，请先在某台机器上「推送到云端」。',
        restoringFrom: '正在从「{m}」更新本地… {p}%',
        syncing: '推送中… {p}% · {s}{c}',
        restoring: '更新本地… {p}% · {s}{c}',
        progressCount: ' · {d}/{t}',
        pushDone: '已推送到 GitHub ✓',
        pushDoneSummary: '已推送 ✓ · 上传 {u} · 未变 {s} · 清理 {d} · 旧残留 {l}{pack}',
        pushPackSuffix: ' · 打包 {b}',
        pushPackParts: ' ×{n}卷',
        cleanRebuild: '清空仓快照',
        cleanRebuildHint: '快速清理：只删除本机远端多余路径（可选根目录旧残留），不会重新上传文件。',
        confirmCleanRebuild: '确定清理本机远端多余文件？将删除 machines/<本机>/ 下已不在勾选项中的路径，不会重新上传。可同时清除 machines/ 之外的旧版残留。其他机器目录保留。',
        purgeLegacyOpt: '同时清理仓库根目录旧版残留（machines/ 以外）',
        stop: '停止',
        stopped: '已停止',
        pullDone: '本地已更新 —— 请重启 DeepSeek Harness / DSH NEXT 生效',
        pullDoneRestart: '请重启应用以加载恢复后的配置',
        failed: '失败',
        whatSync: '同步内容',
        coreItems: '核心项',
        discoveredItems: '自动发现',
        showDiscovered: '展开自动发现（{n}）',
        hideDiscovered: '收起自动发现',
        cautionHint: '一般不同步（缓存/日志/运行时）',
        reloadItems: '重新扫描',
        scanning: '处理中…',
        scanDone: '扫描完成 · 共 {n} 项（自动发现 {a}）',
        scanFailed: '扫描失败',
        discovered: '自动发现',
        lastCommit: '远端',
        syncHistory: '同步历史',
        noHistory: '暂无同步历史。',
        historyOpPush: '推送',
        historyOpPull: '拉取',
        historyStatusOk: '成功',
        historyStatusErr: '失败',
        diffPreview: '变更预览',
        diffAdd: '+ 新增',
        diffMod: '~ 变更',
        diffDel: '- 删除',
        confirmOverwrite: '将用「{m}」的快照覆盖本机已勾选项，确定继续？',
        confirmPullTitle: '确认同步更新本地',
        confirmPushTitle: '确认推送到云端',
        cancel: '取消',
        confirm: '确定',
        needRepo: '请先填写并保存仓库地址',
        needSignIn: '请先登录',
        localRepo: '仅私有仓库 · 凭证永不同步',
        confirmSignOut: '在这台电脑上退出 GitHub 登录？',
        tokenExpired: '令牌已失效，请重新登录。',
        selfUpdate: '插件更新',
        curVer: '已安装',
        checkUpdate: '检查更新',
        checking: '检查中…',
        upToDate: '已是最新 ✓',
        updateAvail: '有更新 {c} → {l}',
        applyUpdate: '一键更新插件',
        updating: '更新插件… {p}%',
        updateDone: '插件已更新到 v{v} —— 请开关插件或重启生效',
        updateFail: '更新失败',
        diffHint: '点击「推送到云端」先预览变更，确认后再上传。',
        diffNone: '无变更，本机与远端本机快照一致。',
        startPush: '确认推送',
        peerHint: '其他机器最近有推送。若需要它们的配置，请先「同步更新本地」。',
        edition: '运行环境',
        dismiss: '关闭',
        latestMachine: '最新',
        pullLatest: '从最新机器更新',
        machineEmptyHint: '请先在至少一台机器上推送，再更新本地。',
        closeMsg: '×',
        depsTitle: '安装插件依赖',
        depsIntro: '「同步更新本地」只恢复插件清单。请勾选要在本机安装的包（兼容官网版与 DSH NEXT）。失效的 link: 路径默认不装，并从本机 package.json 移除。',
        depsInstall: '安装所选',
        depsSkip: '稍后安装',
        depsOpen: '安装插件依赖…',
        depsBroken: '路径失效',
        depsBuiltin: '应用内置',
        depsLink: '本地链接',
        depsRegistry: '仓库包',
        depsInstalling: '正在安装插件… {p}% · {s}',
        depsDone: '插件依赖已安装 —— 请重启应用加载',
        depsFail: '插件安装失败',
        depsNone: 'profile/package.json 中没有可安装的包',
        depsSelectAll: '全选可安装',
        depsSelectNone: '清空',
        depsRemovedHint: '未勾选或失效的 link: 依赖会从本机 package.json / bundles 中移除',
      },
    }

    let currentLocale = 'zh'
    function t(key, params) {
      let text = (DICTS[currentLocale] ?? DICTS.zh)[key] ?? DICTS.en[key] ?? key
      if (params !== undefined) for (const [k, v] of Object.entries(params)) text = text.replaceAll(`{${k}}`, String(v))
      return text
    }
    function stageLabel(stage) {
      const map = currentLocale === 'en' ? STAGE_EN : STAGE_ZH
      return map[stage] || stage || ''
    }

    const S = {
      section: { maxWidth: 640, padding: '4px 0 28px', color: 'var(--dsw-alias-label-primary)', fontSize: 13 },
      intro: { color: 'var(--dsw-alias-label-secondary)', fontSize: 12, lineHeight: '18px', margin: '0 0 14px' },
      block: { border: '1px solid var(--dsw-alias-border-l1)', borderRadius: 10, padding: '14px 16px', marginBottom: 12, background: 'var(--dsw-alias-bg-layer-1)' },
      blockTitle: { fontSize: 13, fontWeight: 600, marginBottom: 10, display: 'flex', alignItems: 'center', gap: 8 },
      acct: { display: 'flex', alignItems: 'center', gap: 10 },
      avatar: { width: 28, height: 28, borderRadius: '50%', flex: 'none' },
      login: { flex: 1, minWidth: 0 },
      name: { fontSize: 13, fontWeight: 600 },
      sub: { fontSize: 11, color: 'var(--dsw-alias-label-secondary)' },
      field: { display: 'flex', flexDirection: 'column', gap: 5, marginBottom: 10 },
      fieldLabel: { fontSize: 11, color: 'var(--dsw-alias-label-secondary)' },
      input: { border: '1px solid var(--dsw-alias-border-l2)', borderRadius: 7, background: 'var(--dsw-alias-bg-base)', color: 'var(--dsw-alias-label-primary)', padding: '7px 9px', fontSize: 12, outline: 'none', width: '100%', boxSizing: 'border-box', height: 'auto', lineHeight: 'normal' },
      btn: (primary, disabled) => ({
        border: primary ? '1px solid var(--dsw-alias-brand-primary)' : '1px solid var(--dsw-alias-border-l2)',
        background: primary ? 'var(--dsw-alias-brand-primary)' : 'transparent',
        color: primary ? '#ffffff' : 'var(--dsw-alias-label-primary)',
        borderRadius: 7, padding: '7px 12px', fontSize: 12, cursor: disabled ? 'default' : 'pointer',
        opacity: disabled ? 0.5 : 1, whiteSpace: 'nowrap', flex: '0 1 auto', lineHeight: '18px', height: 'auto',
        maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis',
      }),
      btnRow: { display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' },
      progress: { height: 4, borderRadius: 2, background: 'var(--dsw-alias-bg-layer-2)', overflow: 'hidden', margin: '10px 0 4px' },
      progressFill: (p) => ({ display: 'block', height: '100%', width: `${Math.max(0, Math.min(100, p))}%`, background: 'var(--dsw-alias-brand-primary)', transition: 'width .25s ease' }),
      items: { display: 'flex', flexDirection: 'column' },
      item: { display: 'flex', alignItems: 'center', gap: 10, padding: '7px 2px', borderBottom: '1px solid var(--dsw-alias-border-l1)', cursor: 'pointer' },
      itemLast: { borderBottom: 'none' },
      checkbox: { accentColor: 'var(--dsw-alias-brand-primary)', width: 14, height: 14, flex: 'none' },
      itemLabel: { flex: 1, minWidth: 0, fontSize: 12 },
      itemSize: { fontSize: 11, color: 'var(--dsw-alias-label-secondary)', flex: 'none' },
      badge: { fontSize: 10, padding: '1px 6px', borderRadius: 8, border: '1px solid var(--dsw-alias-border-l2)', color: 'var(--dsw-alias-label-secondary)', marginLeft: 6 },
      caution: { fontSize: 10, padding: '1px 6px', borderRadius: 8, border: '1px solid var(--dsw-alias-state-warning-primary, #c9a227)', color: 'var(--dsw-alias-state-warning-primary, #c9a227)', marginLeft: 6 },
      msg: (kind) => ({
        fontSize: 12, marginTop: 10, padding: '8px 10px', borderRadius: 8, display: 'flex', alignItems: 'flex-start', gap: 8,
        background: kind === 'ok' ? 'color-mix(in srgb, var(--dsw-alias-state-success-primary) 12%, transparent)' : 'color-mix(in srgb, var(--dsw-alias-state-error-primary) 12%, transparent)',
        color: kind === 'ok' ? 'var(--dsw-alias-state-success-primary)' : 'var(--dsw-alias-state-error-primary)',
        border: `1px solid ${kind === 'ok' ? 'var(--dsw-alias-state-success-primary)' : 'var(--dsw-alias-state-error-primary)'}`,
      }),
      msgOk: { fontSize: 11, marginTop: 8, color: 'var(--dsw-alias-state-success-primary)' },
      msgErr: { fontSize: 11, marginTop: 8, color: 'var(--dsw-alias-state-error-primary)' },
      warn: { fontSize: 11, marginTop: 8, padding: '6px 8px', borderRadius: 7, color: 'var(--dsw-alias-state-warning-primary, #b8860b)', background: 'color-mix(in srgb, #f1c40f 12%, transparent)' },
      foot: { fontSize: 11, color: 'var(--dsw-alias-label-tertiary, var(--dsw-alias-label-secondary))', marginTop: 8, opacity: 0.75 },
      remote: { fontSize: 11, color: 'var(--dsw-alias-label-secondary)' },
      miniBtn: { marginLeft: 'auto', padding: '3px 10px', fontSize: 11 },
      repoDropdown: { position: 'absolute', left: 0, right: 0, top: '100%', zIndex: 20, background: 'var(--dsw-alias-bg-base)', border: '1px solid var(--dsw-alias-border-l2)', borderRadius: 7, marginTop: 2, maxHeight: 180, overflowY: 'auto', boxShadow: '0 4px 12px rgba(0,0,0,.12)' },
      repoDropdownItem: { padding: '7px 10px', fontSize: 11, cursor: 'pointer', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' },
      historyTime: { fontSize: 11, color: 'var(--dsw-alias-label-secondary)', flex: 'none' },
      historyOp: { fontSize: 11, marginLeft: 8, flex: 'none' },
      historyTag: { fontSize: 11, marginLeft: 8, flex: 'none' },
      diffHead: (color) => ({ fontSize: 11, fontWeight: 600, margin: '8px 0 4px', color }),
      diffFile: { fontSize: 11, marginLeft: 14, color: 'var(--dsw-alias-label-secondary)', wordBreak: 'break-all' },
      panel: { marginTop: 10, padding: '10px 12px', borderRadius: 8, border: '1px solid var(--dsw-alias-border-l2)', background: 'var(--dsw-alias-bg-base)' },
      groupTitle: { fontSize: 11, fontWeight: 600, color: 'var(--dsw-alias-label-secondary)', margin: '8px 0 4px' },
      linkBtn: { border: 'none', background: 'transparent', color: 'var(--dsw-alias-brand-primary)', fontSize: 11, cursor: 'pointer', padding: 0 },
    }

    function GitHubIcon(size = 16) {
      return h('svg', { width: size, height: size, viewBox: '0 0 16 16', fill: 'currentColor', 'aria-hidden': true },
        h('path', { d: 'M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27s1.36.09 2 .27c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.28.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z' }))
    }
    function NavIcon({ size }) {
      return GitHubIcon(typeof size === 'number' ? size : 16)
    }

    async function api(op, params = {}) {
      const query = new URLSearchParams({ op, ...Object.fromEntries(Object.entries(params).filter(([, v]) => v !== undefined && v !== '')) })
      const response = await fetch(`api/syncgit?${query}`, { headers: { accept: 'application/json' } })
      const payload = await response.json().catch(() => ({ ok: false, message: `HTTP ${response.status}` }))
      if (!payload.ok) throw new Error(payload.message ?? 'request failed')
      return payload
    }
    async function post(op, body) {
      const response = await fetch(`api/syncgit?op=${op}`, {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body ?? {}),
      })
      const payload = await response.json().catch(() => ({ ok: false, message: `HTTP ${response.status}` }))
      if (!payload.ok) throw new Error(payload.message ?? 'request failed')
      return payload
    }

    function fmtSize(bytes) {
      if (!Number.isFinite(bytes) || bytes <= 0) return '—'
      if (bytes < 1024) return `${bytes} B`
      if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`
      return `${(bytes / 1024 / 1024).toFixed(1)} MB`
    }

    function renderDiffList(diff) {
      const groups = [
        { title: `${t('diffAdd')} ${diff.additions?.length ?? 0}`, color: 'var(--dsw-alias-state-success-primary)', items: diff.additions ?? [], sign: '+' },
        { title: `${t('diffMod')} ${diff.modifications?.length ?? 0}`, color: 'var(--dsw-alias-state-warning-primary, #f1c40f)', items: diff.modifications ?? [], sign: '~' },
        { title: `${t('diffDel')} ${diff.deletions?.length ?? 0}`, color: 'var(--dsw-alias-state-error-primary)', items: diff.deletions ?? [], sign: '-' },
      ]
      const total = groups.reduce((n, g) => n + g.items.length, 0)
      if (total === 0) return h('div', { style: { fontSize: 11, color: 'var(--dsw-alias-label-secondary)', marginTop: 4 } }, t('diffNone'))
      return h('div', { style: { ...S.items, marginTop: 8, maxHeight: 220, overflowY: 'auto' } },
        groups.filter((g) => g.items.length > 0).map((g) => h('div', { key: g.title },
          h('div', { style: S.diffHead(g.color) }, g.title),
          g.items.slice(0, 80).map((key) => h('div', { key, style: S.diffFile }, `${g.sign} ${key}`)),
          g.items.length > 80 && h('div', { style: S.diffFile }, `… +${g.items.length - 80}`))))
    }

    function MsgBanner({ msg, onClose }) {
      if (!msg) return null
      return h('div', { style: S.msg(msg.kind) },
        h('span', { style: { flex: 1, minWidth: 0, wordBreak: 'break-word' } }, msg.text),
        h('button', {
          type: 'button',
          style: { ...S.linkBtn, color: 'inherit', fontSize: 14, lineHeight: 1, flex: 'none' },
          onClick: onClose,
          title: t('dismiss'),
        }, t('closeMsg')))
    }

    function SyncSection() {
      const [state, setState] = React.useState(undefined)
      const [items, setItems] = React.useState([])
      const [token, setToken] = React.useState('')
      const [repo, setRepo] = React.useState('')
      const [busy, setBusy] = React.useState('')
      const [msg, setMsg] = React.useState(undefined)
      const [scanMsg, setScanMsg] = React.useState(undefined)
      const [scanning, setScanning] = React.useState(false)
      const [showToken, setShowToken] = React.useState(false)
      const [previewOpen, setPreviewOpen] = React.useState(false)
      const [diff, setDiff] = React.useState(null)
      const [restoreOpen, setRestoreOpen] = React.useState(false)
      const [machines, setMachines] = React.useState([])
      const [machinesLoading, setMachinesLoading] = React.useState(false)
      const [pendingPull, setPendingPull] = React.useState(null)
      const [lastRestoreSource, setLastRestoreSource] = React.useState(undefined)
      const [updateInfo, setUpdateInfo] = React.useState(undefined)
      const [updateChecking, setUpdateChecking] = React.useState(false)
      const [repoHistoryOpen, setRepoHistoryOpen] = React.useState(false)
      const [showDiscovered, setShowDiscovered] = React.useState(false)
      const [lastDiffSummary, setLastDiffSummary] = React.useState(null)
      const [depsOpen, setDepsOpen] = React.useState(false)
      const [depsPlan, setDepsPlan] = React.useState(null)
      const [depsSelected, setDepsSelected] = React.useState({})
      const msgTimer = React.useRef(null)

      const flash = React.useCallback((next) => {
        setMsg(next)
        if (msgTimer.current) window.clearTimeout(msgTimer.current)
        if (next?.kind === 'ok') {
          msgTimer.current = window.setTimeout(() => setMsg(undefined), 5000)
        }
      }, [])

      const openDepsPlan = React.useCallback(async (planFromPull) => {
        try {
          const plan = planFromPull?.packages ? planFromPull : await post('deps-plan', {})
          setDepsPlan(plan)
          const sel = {}
          for (const p of plan.packages ?? []) {
            if (p.selectable) sel[p.name] = p.defaultSelected !== false && !p.broken
            else sel[p.name] = false
          }
          setDepsSelected(sel)
          setDepsOpen(true)
        } catch (error) {
          flash({ kind: 'err', text: String(error.message ?? error) })
        }
      }, [flash])

      const refresh = React.useCallback((withItems = true) => {
        api('state').then((value) => { setState(value); setRepo(value.repoUrl ?? '') }).catch(() => {})
        if (withItems) api('list').then((value) => setItems(value.items ?? [])).catch(() => {})
      }, [])
      React.useEffect(() => { refresh(); return () => { if (msgTimer.current) window.clearTimeout(msgTimer.current) } }, [refresh])

      React.useEffect(() => {
        const timer = window.setInterval(() => {
          api('state', { light: '1' }).then((value) => {
            let openDepsAfter = null
            setState((prev) => {
              if (prev === undefined) return value
              const wasPush = prev.push?.running === true
              const wasPull = prev.pull?.running === true
              const wasUpdate = prev.update?.running === true
              const wasDeps = prev.deps?.running === true
              if (wasPush && value.push.running === false) {
                if (value.push.stage === 'cancelled') flash({ kind: 'ok', text: t('stopped') })
                else if (value.push.stage === 'error') flash({ kind: 'err', text: `${t('failed')}: ${value.push.error ?? ''}` })
                else {
                  const r = value.push.result
                  flash({
                    kind: 'ok',
                    text: t('pushDoneSummary', {
                      u: r?.uploaded ?? 0,
                      s: r?.unchanged ?? 0,
                      d: r?.deleted ?? 0,
                      l: r?.purgedLegacy ?? 0,
                      pack: r?.pack
                        ? `${t('pushPackSuffix', {
                            b: r?.packBytes ? `${(r.packBytes / 1024 / 1024).toFixed(1)}MB` : 'tar.gz',
                          })}${(r?.packParts > 1) ? t('pushPackParts', { n: r.packParts }) : ''}`
                        : '',
                    }),
                  })
                }
              }
              if (wasPull && value.pull.running === false) {
                if (value.pull.stage === 'cancelled') flash({ kind: 'ok', text: t('stopped') })
                else if (value.pull.stage === 'error') flash({ kind: 'err', text: `${t('failed')}: ${value.pull.error ?? ''}` })
                else {
                  flash({ kind: 'ok', text: `${t('pullDone')} · ${t('pullDoneRestart')}` })
                  refresh(true)
                  if (value.pull?.result?.needsDepsInstall || value.pull?.result?.profileRestored) {
                    openDepsAfter = value.pull?.result?.depsPlan ?? true
                  }
                }
              }
              if (wasDeps && value.deps?.running === false) {
                if (value.deps.stage === 'done') {
                  flash({ kind: 'ok', text: t('depsDone') })
                  setDepsOpen(false)
                  setBusy('')
                } else if (value.deps.stage === 'error') {
                  flash({ kind: 'err', text: `${t('depsFail')}: ${value.deps.error ?? ''}` })
                  setBusy('')
                }
              }
              if (wasUpdate && value.update.running === false) {
                if (value.update.stage === 'done' && value.update.result?.version) {
                  flash({ kind: 'ok', text: t('updateDone', { v: value.update.result.version }) })
                  setBusy('')
                } else if (value.update.stage === 'error') {
                  flash({ kind: 'err', text: `${t('updateFail')}: ${value.update.error ?? ''}` })
                  setBusy('')
                }
                runUpdateCheck()
              }
              return { ...prev, push: value.push, pull: value.pull, update: value.update, deps: value.deps }
            })
            if (openDepsAfter) openDepsPlan(openDepsAfter === true ? undefined : openDepsAfter)
          }).catch(() => {})
        }, 900)
        return () => window.clearInterval(timer)
      }, [refresh, flash, lastDiffSummary, openDepsPlan])

      const account = state?.account
      const signedIn = account?.signedIn === true
      const push = state?.push ?? { running: false, percent: 0 }
      const pull = state?.pull ?? { running: false, percent: 0 }
      const depsProg = state?.deps ?? { running: false, percent: 0 }
      const syncing = push.running === true || pull.running === true || depsProg.running === true
      const active = push.running ? push : (pull.running ? pull : (depsProg.running ? depsProg : undefined))

      const toggleDep = (name, selectable) => {
        if (!selectable) return
        setDepsSelected((prev) => ({ ...prev, [name]: !prev[name] }))
      }
      const selectDeps = (mode) => {
        if (!depsPlan?.packages) return
        const next = { ...depsSelected }
        for (const p of depsPlan.packages) {
          if (!p.selectable) continue
          next[p.name] = mode === 'all'
        }
        setDepsSelected(next)
      }
      const confirmDepsInstall = async () => {
        const names = Object.entries(depsSelected).filter(([, on]) => on).map(([name]) => name)
        if (names.length === 0) { flash({ kind: 'err', text: t('depsNone') }); return }
        setBusy('deps'); flash(undefined)
        try {
          await post('deps-install', { packages: names })
        } catch (error) {
          flash({ kind: 'err', text: String(error.message ?? error) })
          setBusy('')
        }
      }
      const coreItems = items.filter((i) => i.discovered !== true)
      const discoveredItems = items.filter((i) => i.discovered === true)
      const peerHint = state?.peerActivity?.newerPeers > 0

      const doSignIn = async () => {
        setBusy('signin'); flash(undefined)
        try {
          await post('signin', { token: token.trim() })
          setToken(''); setShowToken(false); refresh()
        } catch (error) { flash({ kind: 'err', text: String(error.message ?? error) }) }
        setBusy('')
      }
      const doSignOut = async () => {
        if (!window.confirm(t('confirmSignOut'))) return
        try { await post('signout', {}) } catch { /* ignore */ }
        refresh()
      }
      const saveRepo = async () => {
        setBusy('repo')
        try {
          await post('settings', { repoUrl: repo.trim() })
          flash({ kind: 'ok', text: t('repoSaved') })
          refresh(false)
        } catch (error) { flash({ kind: 'err', text: String(error.message ?? error) }) }
        setBusy('')
      }
      const toggleItem = async (item) => {
        const next = { ...Object.fromEntries(items.map((entry) => [entry.id, entry.enabled])), [item.id]: !item.enabled }
        setItems((prev) => prev.map((entry) => entry.id === item.id ? { ...entry, enabled: !entry.enabled } : entry))
        try { await post('settings', { itemStates: next }) } catch { refresh(true) }
      }
      const rescan = async () => {
        if (scanning) return
        setScanning(true); setScanMsg(undefined)
        try {
          const value = await api('list')
          const list = value.items ?? []
          setItems(list)
          const auto = list.filter((entry) => entry.discovered === true).length
          setScanMsg({ kind: 'ok', text: t('scanDone', { n: list.length, a: auto }) })
        } catch (error) {
          setScanMsg({ kind: 'err', text: `${t('scanFailed')}: ${String(error.message ?? error)}` })
        }
        setScanning(false)
      }
      const openRestore = async () => {
        if (!repo.trim()) { flash({ kind: 'err', text: t('needRepo') }); return }
        if (!signedIn) { flash({ kind: 'err', text: t('needSignIn') }); return }
        flash(undefined); setMachinesLoading(true); setRestoreOpen(true); setPendingPull(null); setPreviewOpen(false)
        try {
          const value = await post('machines', {})
          const list = value.machines ?? []
          setMachines(list)
          // Single snapshot → skip picker noise; still require in-card confirm.
          if (list.length === 1) setPendingPull({ id: list[0].id, name: list[0].name })
        } catch (error) {
          setRestoreOpen(false)
          flash({ kind: 'err', text: String(error.message ?? error) })
        }
        setMachinesLoading(false)
      }
      const confirmPull = async () => {
        if (!pendingPull) return
        const sourceId = pendingPull.id
        const sourceName = pendingPull.name
        setBusy('pull'); flash(undefined); setRestoreOpen(false); setPendingPull(null)
        try {
          await post('pull', { source: sourceId })
          setLastRestoreSource(sourceName ?? sourceId)
        } catch (error) {
          flash({ kind: 'err', text: String(error.message ?? error) })
        }
        setBusy('')
      }
      const runUpdateCheck = async () => {
        setUpdateChecking(true)
        try {
          const value = await post('update-check', {})
          setUpdateInfo(value)
        } catch (error) { flash({ kind: 'err', text: `${t('updateFail')}: ${String(error.message ?? error)}` }) }
        setUpdateChecking(false)
      }
      const runUpdateApply = async () => {
        setBusy('update'); flash(undefined)
        try {
          await post('update-apply', {})
        } catch (error) {
          flash({ kind: 'err', text: String(error.message ?? error) })
          setBusy('')
        }
      }
      const previewSync = async () => {
        if (!repo.trim()) { flash({ kind: 'err', text: t('needRepo') }); return }
        if (!signedIn) { flash({ kind: 'err', text: t('needSignIn') }); return }
        flash(undefined); setBusy('diff'); setRestoreOpen(false); setPendingPull(null)
        try {
          const d = await post('diff', {})
          setDiff(d)
          setPreviewOpen(true)
          setLastDiffSummary({
            a: d.additions?.length ?? 0,
            m: d.modifications?.length ?? 0,
            d: d.deletions?.length ?? 0,
            n: d.total ?? 0,
          })
        } catch (error) { flash({ kind: 'err', text: String(error.message ?? error) }) }
        setBusy('')
      }
      const confirmPush = async (extra = {}) => {
        setPreviewOpen(false)
        setBusy('push'); flash(undefined)
        try {
          await post('push', extra)
          setDiff(null)
          refresh(true)
        } catch (error) {
          flash({ kind: 'err', text: String(error.message ?? error) })
        }
        setBusy('')
      }
      const cleanRebuild = async () => {
        if (!repo.trim()) { flash({ kind: 'err', text: t('needRepo') }); return }
        if (!signedIn) { flash({ kind: 'err', text: t('needSignIn') }); return }
        if (!window.confirm(t('confirmCleanRebuild'))) return
        const purgeLegacy = window.confirm(t('purgeLegacyOpt'))
        // cleanOnly: delete stale/legacy remote paths + meta only — never re-upload ~4000 blobs.
        await confirmPush({ purgeLegacy, cleanOnly: true })
      }
      const stopSync = async () => {
        const kind = push.running ? 'push' : (pull.running ? 'pull' : (depsProg.running ? 'deps' : undefined))
        try {
          await post('cancel', kind ? { kind } : {})
          flash({ kind: 'ok', text: t('stopped') })
          setBusy('')
          refresh(false)
        } catch (error) {
          flash({ kind: 'err', text: String(error.message ?? error) })
        }
      }

      const renderItem = (item, index, list) => h('label', {
        style: { ...S.item, ...(index === list.length - 1 ? S.itemLast : {}) },
        key: item.id,
        title: item.caution ? t('cautionHint') : undefined,
      },
        h('input', { style: S.checkbox, type: 'checkbox', checked: item.enabled === true, onChange: () => toggleItem(item) }),
        h('span', { style: S.itemLabel }, item.label,
          item.discovered === true && h('span', { style: S.badge }, t('discovered')),
          item.caution === true && h('span', { style: S.caution }, '!')),
        h('span', { style: S.itemSize }, fmtSize(item.size)))

      return h('div', { style: S.section },
        h('p', { style: S.intro }, t('intro')),

        // Account
        h('div', { style: S.block },
          h('div', { style: S.blockTitle }, GitHubIcon(15), t('account'),
            state?.edition?.label && h('span', { style: { ...S.badge, marginLeft: 'auto' } }, `${t('edition')}: ${state.edition.label}`)),
          signedIn
            ? h('div', { style: S.acct },
                account.avatarUrl ? h('img', { src: account.avatarUrl, alt: '', style: S.avatar }) : h('span', { style: S.avatar }, GitHubIcon(28)),
                h('div', { style: S.login },
                  h('div', { style: S.name }, account.name ?? account.login ?? ''),
                  h('div', { style: S.sub }, account.login ?? '')),
                h('button', { style: S.btn(false, false), onClick: doSignOut }, t('signOut')))
            : (showToken
                ? h('div', null,
                    h('div', { style: S.field },
                      h('label', { style: S.fieldLabel }, t('tokenLabel')),
                      h('input', { style: S.input, type: 'password', value: token, autoFocus: true, onChange: (e) => setToken(e.target.value),
                        onKeyDown: (e) => { if (e.key === 'Enter' && token.trim().length >= 20 && busy !== 'signin') doSignIn() } }),
                      h('label', { style: S.fieldLabel }, t('tokenHint'))),
                    h('div', { style: S.btnRow },
                      h('button', { style: S.btn(true, busy === 'signin' || token.trim().length < 20), onClick: doSignIn },
                        busy === 'signin' ? '…' : t('signIn'))))
                : h('div', { style: S.btnRow },
                    h('button', { style: S.btn(true, false), onClick: () => setShowToken(true) }, t('signIn')))),
          busy === 'signin' && h(MsgBanner, { msg, onClose: () => setMsg(undefined) })),

        // Repo
        h('div', { style: S.block },
          h('div', { style: { ...S.field, position: 'relative', marginBottom: 0 } },
            h('label', { style: S.fieldLabel }, t('repoLabel')),
            h('div', { style: S.btnRow },
              h('input', { style: { ...S.input, flex: 1, minWidth: 0 }, type: 'text', value: repo, placeholder: 'https://github.com/user/repo',
                onChange: (e) => setRepo(e.target.value),
                onFocus: () => { if ((state?.repoHistory ?? []).length > 0) setRepoHistoryOpen(true) },
                onBlur: () => { window.setTimeout(() => setRepoHistoryOpen(false), 150) },
                onKeyDown: (e) => { if (e.key === 'Enter') { setRepoHistoryOpen(false); saveRepo() } } }),
              h('button', { style: S.btn(false, busy === 'repo' || !repo.trim()), disabled: busy === 'repo' || !repo.trim(), onClick: saveRepo }, t('repoSave'))),
            repoHistoryOpen && (state?.repoHistory ?? []).length > 0 && h('div', { style: S.repoDropdown },
              (state.repoHistory).map((url) => h('div', {
                key: url, style: S.repoDropdownItem,
                onMouseDown: () => { setRepo(url); setRepoHistoryOpen(false) },
                title: url,
              }, url))),
            state?.remote?.sha !== undefined && h('label', { style: { ...S.fieldLabel, marginTop: 6 } }, `${t('lastCommit')}: ${state.remote.sha}`))),

        // Plugin update (moved up)
        h('div', { style: S.block },
          h('div', { style: S.blockTitle }, t('selfUpdate'),
            h('button', { style: { ...S.btn(false, updateChecking || (state?.update?.running === true)), ...S.miniBtn }, disabled: updateChecking || state?.update?.running === true, onClick: runUpdateCheck },
              updateChecking ? t('checking') : t('checkUpdate'))),
          updateInfo && h('div', { style: { fontSize: 11, margin: '4px 0' } },
            updateInfo.upToDate
              ? h('span', { style: S.msgOk, marginTop: 0 }, t('upToDate'))
              : h('span', { style: { color: 'var(--dsw-alias-brand-primary)', fontSize: 11 } }, t('updateAvail', { c: updateInfo.current, l: updateInfo.latest })),
            h('span', { style: { ...S.remote, marginLeft: 10 } }, `${t('curVer')} v${updateInfo.current}${updateInfo.head ? ` · ${updateInfo.head}` : ''}`)),
          state?.update?.running === true && h('div', { style: S.remote }, t('updating', { p: state.update.percent })),
          state?.update?.running === true && h('div', { style: S.progress }, h('i', { style: S.progressFill(state.update.percent) })),
          updateInfo && !updateInfo.upToDate && h('div', { style: S.btnRow },
            h('button', { style: S.btn(true, state?.update?.running === true), disabled: state?.update?.running === true, onClick: runUpdateApply }, t('applyUpdate')))),

        // Primary actions + feedback (always near buttons)
        h('div', { style: S.block },
          h('div', { style: S.btnRow },
            h('button', {
              style: S.btn(true, syncing || !signedIn || busy === 'diff'),
              disabled: syncing || !signedIn || busy === 'diff',
              onClick: previewSync,
              title: t('syncNow'),
            }, t('syncNow')),
            h('button', {
              style: S.btn(false, syncing || !signedIn || busy === 'pull'),
              disabled: syncing || busy === 'pull' || !signedIn,
              onClick: openRestore,
              title: t('pullLocal'),
            }, t('pullLocal')),
            (push.running || pull.running) && h('button', {
              style: S.btn(false, false),
              onClick: stopSync,
              title: t('stop'),
            }, t('stop'))),
          peerHint && h('div', { style: S.warn }, t('peerHint')),
          active !== undefined && h('div', { style: S.progress }, h('i', { style: S.progressFill(active.percent) })),
          active !== undefined && h('div', { style: S.remote }, (() => {
            const count = (active.total > 0)
              ? t('progressCount', { d: active.done ?? 0, t: active.total })
              : ''
            if (push.running) return t('syncing', { p: push.percent, s: stageLabel(push.stage), c: count })
            if (depsProg.running) return t('depsInstalling', { p: depsProg.percent, s: stageLabel(depsProg.stage) })
            if (lastRestoreSource) return `${t('restoringFrom', { m: lastRestoreSource, p: pull.percent })} · ${stageLabel(pull.stage)}${count}`
            return t('restoring', { p: pull.percent, s: stageLabel(pull.stage), c: count })
          })()),
          busy === 'pull' && !active && h('div', { style: S.remote }, t('restoring', { p: 1, s: stageLabel('start'), c: '' })),
          busy === 'diff' && h('div', { style: S.remote }, t('scanning')),
          account?.invalid === true && h('div', { style: S.msgErr }, t('tokenExpired')),
          h(MsgBanner, { msg, onClose: () => setMsg(undefined) }),
          h('div', { style: { ...S.btnRow, marginTop: 8 } },
            h('button', {
              style: S.btn(false, syncing || busy === 'deps'),
              disabled: syncing || busy === 'deps',
              onClick: () => openDepsPlan(),
            }, t('depsOpen')),
            h('button', {
              style: S.btn(false, syncing || !signedIn || busy === 'push'),
              disabled: syncing || !signedIn || busy === 'push',
              title: t('cleanRebuildHint'),
              onClick: cleanRebuild,
            }, t('cleanRebuild'))),

          depsOpen && depsPlan && h('div', { style: S.panel },
            h('div', { style: { ...S.blockTitle, marginBottom: 6, justifyContent: 'space-between' } }, t('depsTitle'),
              h('button', { style: S.btn(false, false), onClick: () => setDepsOpen(false) }, t('cancel'))),
            h('div', { style: { ...S.remote, marginBottom: 8 } }, t('depsIntro')),
            h('div', { style: { ...S.remote, marginBottom: 8 } }, t('depsRemovedHint')),
            h('div', { style: { ...S.btnRow, marginBottom: 8 } },
              h('button', { style: S.linkBtn, type: 'button', onClick: () => selectDeps('all') }, t('depsSelectAll')),
              h('button', { style: S.linkBtn, type: 'button', onClick: () => selectDeps('none') }, t('depsSelectNone'))),
            (depsPlan.packages?.length ?? 0) === 0
              ? h('div', { style: S.remote }, t('depsNone'))
              : h('div', { style: S.items },
                  depsPlan.packages.map((p, idx, arr) => h('label', {
                    key: p.name,
                    style: {
                      ...S.item,
                      ...(idx === arr.length - 1 ? S.itemLast : {}),
                      opacity: p.selectable ? 1 : 0.7,
                      cursor: p.selectable ? 'pointer' : 'default',
                    },
                    title: p.hint,
                  },
                    h('input', {
                      style: S.checkbox,
                      type: 'checkbox',
                      disabled: !p.selectable || depsProg.running,
                      checked: p.selectable ? depsSelected[p.name] === true : true,
                      onChange: () => toggleDep(p.name, p.selectable),
                    }),
                    h('span', { style: S.itemLabel }, p.name,
                      p.kind === 'registry' && h('span', { style: S.badge }, t('depsRegistry')),
                      p.kind === 'link' && h('span', { style: S.badge }, t('depsLink')),
                      p.kind === 'builtin' && h('span', { style: S.badge }, t('depsBuiltin')),
                      p.broken && h('span', { style: S.caution }, t('depsBroken'))),
                    h('span', { style: S.itemSize }, p.spec || p.hint || '—')))),
            depsProg.running && h('div', { style: S.progress }, h('i', { style: S.progressFill(depsProg.percent) })),
            depsProg.running && h('div', { style: S.remote }, t('depsInstalling', { p: depsProg.percent, s: stageLabel(depsProg.stage) })),
            h('div', { style: { ...S.btnRow, marginTop: 10 } },
              h('button', {
                style: S.btn(true, depsProg.running || busy === 'deps'),
                disabled: depsProg.running || busy === 'deps' || !Object.values(depsSelected).some(Boolean),
                onClick: confirmDepsInstall,
              }, t('depsInstall')),
              h('button', { style: S.btn(false, depsProg.running), disabled: depsProg.running, onClick: () => setDepsOpen(false) }, t('depsSkip')))),

          // Inline machine picker / pull confirm
          restoreOpen && h('div', { style: S.panel },
            h('div', { style: { ...S.blockTitle, marginBottom: 6, justifyContent: 'space-between' } }, t('chooseMachine'),
              h('button', { style: S.btn(false, false), onClick: () => { setRestoreOpen(false); setPendingPull(null) } }, t('cancel'))),
            machinesLoading
              ? h('div', { style: S.remote }, t('scanning'))
              : (machines.length === 0
                  ? h('div', { style: S.remote }, t('noMachines'))
                  : h('div', { style: S.items },
                      machines.map((m, idx) => h('label', {
                        key: m.id,
                        style: { ...S.item, ...(idx === machines.length - 1 ? S.itemLast : {}), background: pendingPull?.id === m.id ? 'color-mix(in srgb, var(--dsw-alias-brand-primary) 8%, transparent)' : undefined },
                        onClick: () => setPendingPull({ id: m.id, name: m.name }),
                      },
                        h('span', { style: { ...S.itemLabel, fontWeight: 600 } },
                          m.id === (state?.machine?.id ?? '') ? `${m.name} (${t('thisMachine')})` : m.name,
                          idx === 0 && h('span', { style: S.badge }, t('latestMachine'))),
                        m.platform && h('span', { style: S.itemSize }, m.platform),
                        m.edition && h('span', { style: S.itemSize }, m.edition),
                        m.lastPushAt ? h('span', { style: S.itemSize }, new Date(m.lastPushAt).toLocaleString()) : null,
                        m.items ? h('span', { style: S.itemSize }, `${m.items}`) : null)))),
            pendingPull && h('div', { style: { marginTop: 10 } },
              h('div', { style: { fontSize: 12, marginBottom: 8 } }, t('confirmOverwrite', { m: pendingPull.name })),
              h('div', { style: S.btnRow },
                h('button', { style: S.btn(true, busy === 'pull'), disabled: busy === 'pull', onClick: confirmPull }, t('confirm')),
                h('button', { style: S.btn(false, false), onClick: () => setPendingPull(null) }, t('cancel')))),
            !machinesLoading && machines.length === 0 && h('div', { style: { ...S.remote, marginTop: 6 } }, t('machineEmptyHint'))),

          // Inline push preview + confirm
          previewOpen && diff && h('div', { style: S.panel },
            h('div', { style: { ...S.blockTitle, marginBottom: 4 } }, t('confirmPushTitle')),
            renderDiffList(diff),
            h('div', { style: { ...S.btnRow, marginTop: 10 } },
              h('button', { style: S.btn(true, syncing || busy === 'push'), disabled: syncing || busy === 'push', onClick: () => confirmPush({}) }, t('startPush')),
              h('button', { style: S.btn(false, false), onClick: () => { setPreviewOpen(false); setDiff(null) } }, t('cancel')))),
          !previewOpen && !restoreOpen && h('div', { style: { ...S.remote, marginTop: 8 } }, t('diffHint'))),

        // Sync items
        h('div', { style: S.block },
          h('div', { style: S.blockTitle }, t('whatSync'),
            h('button', { style: { ...S.btn(false, scanning), ...S.miniBtn }, disabled: scanning, onClick: rescan },
              scanning ? t('scanning') : t('reloadItems'))),
          h('div', { style: S.groupTitle }, t('coreItems')),
          h('div', { style: S.items }, coreItems.map((item, index) => renderItem(item, index, coreItems))),
          discoveredItems.length > 0 && h('div', { style: { marginTop: 8 } },
            h('button', { type: 'button', style: S.linkBtn, onClick: () => setShowDiscovered((v) => !v) },
              showDiscovered ? t('hideDiscovered') : t('showDiscovered', { n: discoveredItems.length })),
            showDiscovered && h('div', { style: { ...S.items, marginTop: 6 } },
              discoveredItems.map((item, index) => renderItem(item, index, discoveredItems)))),
          scanMsg !== undefined && h('div', { style: scanMsg.kind === 'ok' ? S.msgOk : S.msgErr }, scanMsg.text)),

        // History
        h('div', { style: S.block },
          h('div', { style: S.blockTitle }, t('syncHistory')),
          (state?.history?.length ?? 0) > 0
            ? h('div', { style: S.items },
                state.history.slice(0, 10).map((rec) => h('div', { key: rec.at, style: { ...S.item, cursor: 'default' } },
                  h('span', { style: S.historyTime }, new Date(rec.at).toLocaleString()),
                  h('span', { style: S.historyOp }, rec.kind === 'push' ? t('historyOpPush') : t('historyOpPull')),
                  rec.error
                    ? h('span', { style: { ...S.historyTag, color: 'var(--dsw-alias-state-error-primary)' } }, t('historyStatusErr'))
                    : h('span', { style: { ...S.historyTag, color: 'var(--dsw-alias-state-success-primary)' } }, t('historyStatusOk')),
                  rec.files !== undefined && h('span', { style: S.remote }, `${rec.files}`),
                  rec.commit !== undefined && h('span', { style: S.remote }, rec.commit))))
            : h('div', { style: { fontSize: 11, color: 'var(--dsw-alias-label-secondary)', marginTop: 4 } }, t('noHistory'))),

        h('div', { style: S.foot }, t('localRepo')),
      )
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(() => {
          const readActive = () => {
            try {
              const snapshot = ctx.locale.getSnapshot()
              const active = snapshot?.active ?? 'zh'
              return String(active).toLowerCase().startsWith('zh') ? 'zh' : 'en'
            } catch { return 'zh' }
          }
          currentLocale = readActive()
          return ctx.locale.subscribe(() => { currentLocale = readActive() })
        }, 'super-dsh-git: locale')
        ctx.effect(() => ctx.slots.inject('settings.section.icon', () => ctx.slots.register({
          name: 'settings.section.icon',
          id: 'super-dsh-git',
        }, NavIcon)), 'super-dsh-git: section icon')
        ctx.effect(() => ctx.slots.inject('settings.section', () => ctx.slots.register({
          name: 'settings.section',
          id: 'super-dsh-git',
          order: 900,
          label: () => t('nav'),
        }, SyncSection)), 'super-dsh-git: settings section')
      },
    }
  },
})
