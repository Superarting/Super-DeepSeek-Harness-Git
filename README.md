# super-deepseek-harness-git

DeepSeek Harness (DSH) 插件 — **A 电脑**的会话、记忆、插件与配置推到私有 GitHub；**B 电脑**（官网版或社区 DSH NEXT）拉下来即可继续聊。每台机器独立命名空间，互不覆盖。

**特色：推送/恢复走 GitHub REST API（打包分卷 tar.gz）** — 不依赖 git 协议；4000+ 文件也不会逐文件打爆 API。

## 功能

- 设置里「GitHub 同步」：登录 PAT、仓库、推送/同步更新本地、停止、清空仓快照、实时进度
- 本地打 `tar.gz` 分卷上传（每卷 ≤12MB，遇 400 自动再拆），拉取自动解压
- 默认同步：配置、技能、会话(`.zstd`/jsonl)、插件数据、工作区索引等；可勾选自动发现项
- 密钥防线：`.credentials.yaml`、token、age.key 等禁止上传
- 令牌存入 DSH 加密凭证库；兼容官网版与 DSH NEXT 交叉推送/还原
- 恢复后可安装插件依赖（registry / 可用 link）


## 安装

安装脚本全程自动探测 DeepSeek Harness 的实际安装位置(数据目录、运行时 node、pnpm),
无需手工指定路径;找不到时按顺序回退(环境变量 → DSH 运行时 → 应用内置 Electron → 系统 PATH)。

### 方式 A:一键脚本(推荐)

**macOS / Linux(Terminal):**

```bash
git clone https://github.com/Superarting/Super-DeepSeek-Harness-Git.git
cd Super-DeepSeek-Harness-Git
./install.sh
```

**Windows(PowerShell):**

```powershell
git clone https://github.com/Superarting/Super-DeepSeek-Harness-Git.git
cd Super-DeepSeek-Harness-Git\super-dsh-git
.\install.ps1
```

> 若执行策略限制,先用 `Set-ExecutionPolicy -Scope Process Bypass` 放行当前会话。

脚本自动:定位 DSH 环境与 profile → 链接插件到当前 profile → 安装依赖 → 注册到
`dsh.profile.bundles` 或 `cordis.patch.yml`(双通道去重,不会重复注册)。完成后重启 DeepSeek Harness。

可选环境变量(一般无需设置,自动探测失败时才用):`DSH_HOME`、`DSH_PROFILE`、
`DSH_NODE_EXECUTABLE`、`DSH_PNPM_SCRIPT`、`DSH_APP_DIR`(应用安装目录)。

### 方式 B:手动(跨平台)

```bash
git clone https://github.com/Superarting/Super-DeepSeek-Harness-Git.git
cd Super-DeepSeek-Harness-Git/super-dsh-git
# 用 DSH 运行时的 pnpm 安装依赖
ELECTRON_RUN_AS_NODE=1 "$DSH_NODE_EXECUTABLE" \
  ~/.dsh/dsh-runtimes/dsh-primary-runtime/dependencies/pnpm/bin/pnpm.cjs install
```

然后在 profile 的 `package.json` 中加入:

```json
"super-deepseek-harness-git": "link:/path/to/Super-DeepSeek-Harness-Git/super-dsh-git"
```

并在 `cordis.patch.yml` 追加:

```yaml
- insert:
    - id: super-dsh-git
      name: super-deepseek-harness-git
      config: {}
```

重启 DSH,在 插件管理 里启用该 bundle。

## 使用

1. 设置 → GitHub 同步 → 粘贴 GitHub fine-grained PAT 登录
   (令牌需勾选:Repository access 选定你的备份仓库 + Permissions → Contents: Read and write)
2. 填写备份仓库地址(建议私有仓库,如 `https://github.com/<你>/<备份仓库名>`)
3. 勾选要同步的内容 → 点「立即同步」
4. 换新电脑:装好本插件 → 登录同一账号 → 点「从仓库恢复」→ 重启 DSH

## 版本

| 版本 | 说明 |
|---|---|
| 1.4.4 | 修复启动失败: `BUNDLE_CHUNKS_DIR` 在 `BUNDLE_DIR` 初始化前引用导致 TDZ |
| 1.4.3 | 超大单文件(如 session.zstd)自动裸分片上传/拉取拼接，不再因「单文件超过 12MB」失败；单文件体积实际上不设业务上限 |
| 1.4.2 | 修复分卷上传 400(base64 JSON 过大):每卷降至 ≤12MB;400/413 自动再拆重试;补会话格式/桌面偏好同步;明确跨机会话续聊目标 |
| 1.4.1 | 打包超过上限时自动分卷(`snapshot.part000+.tar.gz`) |
| 1.4.0 | **打包同步**:本地 tar.gz 分卷上传,拉取自动解压;兼容旧版逐文件快照 |
| 1.3.10 | 「清空仓快照」改为只删远端多余路径+更新 meta(不再遍历上传 4000+ 文件);普通推送远端 SHA 相同仍跳过 |
| 1.3.9 | 修复官网端进度卡住:兼容无 AbortSignal.any 的运行时(超时不再丢失)、网络/超时自动重试、传输进度按文件刷新并显示 d/t、并发降至 4 |
| 1.3.8 | 「重建干净快照」改名为「清空仓快照」;推送/拉取可随时「停止」(AbortController 中断 GitHub 请求) |
| 1.3.7 | 修复官方版 client.js 括号不匹配导致 `__ModuleLoader__.load` 未注册（插件同步失败） |
| 1.3.6 | 推送/拉取 8 路并发 + SHA 缓存跳过未改文件 + API 限流重试;推送自动删除本机命名空间多余文件;「重建干净快照」可清理旧版根目录残留;修复机器布局拉取路径 |
| 1.3.5 | 恢复配置后可选安装插件依赖(勾选 registry/可用 link);失效 link: 提示并从本机清单移除;profile 内 pnpm install(官网/DSH NEXT 运行时);可随时「安装插件依赖…」 |
| 1.3.4 | 交互全面优化:「推送到云端 / 同步更新本地」文案与布局;反馈贴在操作区;机器选择内嵌确认;自动发现折叠与危险项标记;插件更新上移;进度阶段中文;推送摘要;多机 peer 提示;运行环境检测(官网/社区 DSH NEXT);meta 记录 edition/pluginVersion |
| 1.3.3 | 修复恢复/同步/检查更新报 `unknown op`(前端 GET 与后端 POST 不一致);读操作双方法兼容;修复自更新版本检测(raw package.json);同步预览后可确认推送;更新后自动尝试 pnpm install;install.sh 支持 DSH NEXT.app |
| 1.3.2 | 仓库地址输入框历史记录(最近5条,聚焦即出下拉);修复恢复时误跳过 wb-market/meta.json;修复推送 sanitizeKey 引用错误;核心功能全面审计 28 项通过 |
| 1.3.1 | 插件自更新:设置里新增「插件更新」卡片,一键检查/应用源码仓库的新版本(带进度),其他机器可远程获取更新 |
| 1.3.0 | 多机共用一仓:仓库布局改为 machines/<机器ID>/ 命名空间,多机推送互不覆盖;恢复时可选来源机器;profile 绝对路径推送自动脱敏(__DSH_HOME__),新机恢复自动映射本机路径;兼容官方/社区版(DSH_HOME/DSH_PROFILE 环境变量);恢复全程进度条;兼容旧版仓库布局 |
| 1.2.0 | 登录/仓库地址持久化到 profile 外的 settings.json 镜像(升级/重建 profile 免重填);网络抖动时登录状态不再闪退;「重新扫描」增加 loading 与结果反馈;底部增加微信号 |
| 1.1.2 | 安装脚本跨平台自动探测:自动定位 DSH 数据目录/profile/运行时 node/pnpm(含应用内 Electron),新增 Windows install.ps1;注册双通道去重,不再重复写入 |
| 1.1.1 | 移除自动发布实验(改为手动版本控制) |
| 1.1.0 | 推送/恢复引擎切换到 GitHub REST API(绕开 git 协议封锁);修复成功后进度条卡 99%;补充 armory/our-free-model 缓存文件同步 |
| 1.0.0 | 首版:设置分区 UI、git 协议推送、逐项勾选、自动发现 |

## 文档

- **[完整使用指南(中)](docs/GUIDE.zh.md)** — 安装、令牌创建、日常使用、同步明细、安全说明、FAQ、迁移流程
- [Full Guide (EN)](docs/GUIDE.md)
- [设计细节(中)](docs/DETAIL.zh.md) / [Design details (EN)](docs/DETAIL.md)

## License

MIT
