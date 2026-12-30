/**
 * dsh-github-desk — host half.
 *
 * 本地存 GitHub PAT，全部仓库操作只走 api.github.com（github.com 在部分网络不可达）：
 *   GET  /github-desk/status                      -> { ok, hasToken, login, avatar, configPath }
 *   POST /github-desk/token        body {token}   -> 校验并保存
 *   POST /github-desk/token/clear                 -> 清除
 *   GET  /github-desk/repos                       -> 我的仓库（最近更新 100 个）
 *   GET  /github-desk/branches?owner&repo         -> 分支 + 默认分支
 *   GET  /github-desk/commits?owner&repo&branch   -> 最近提交
 *   GET  /github-desk/inspect?dir                 -> 只读项目预检（不访问网络）
 *   GET  /github-desk/market-status?name          -> 只读核对插件市场是否已收录
 *   POST /github-desk/push         body {...}      -> 把本机目录用 Git Data API 提交上去
 *
 * 路由准入：整个 /github-desk 前缀显式声明 auth: 'required'，由 DSH WebServer
 * 在请求进入业务处理器之前验证已登录的 Owner Peer；读接口和写接口都不匿名开放。
 */
import { readFile, writeFile, readdir, stat, rename, unlink, open } from 'node:fs/promises'
import { constants as fsConstants } from 'node:fs'
import { homedir } from 'node:os'
import { join, dirname, sep, resolve, relative, isAbsolute } from 'node:path'
import { request as httpsRequest, Agent as HttpsAgent } from 'node:https'
import { createRequire } from 'node:module'
import { createHash, randomUUID } from 'node:crypto'
import { pathToFileURL } from 'node:url'
import tls from 'node:tls'
import { createSecretStore } from './secret-store.js'

export const name = 'github-desk'
export const inject = ['webServer']
