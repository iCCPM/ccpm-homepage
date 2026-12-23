/**
 * 智库数据备份脚本：先备份数据，再更新程序。
 * 用法：npm run backup            （默认写到 server/data/backups/<profile>-<时间戳>/）
 *       npm run backup -- D:\somewhere\backup-dir
 * 内容：SQLite 在线一致性快照（VACUUM INTO）+ 球体 data.csv（若本机存在）+ manifest.json（当前发布批次说明）
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { config } from '../lib/config.js'
import { openDb } from '../db/schema.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(__dirname, '../..')

function stamp() {
  const d = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`
}

async function main() {
  // 库文件不存在时直接退出，避免 openDb 建出一个空库再“备份”
  if (!fs.existsSync(config.dbPath)) {
    console.error(`[backup] 数据库文件不存在：${config.dbPath}`)
    process.exit(1)
  }

  const outRoot = process.argv[2] ? path.resolve(process.argv[2]) : path.resolve(path.dirname(config.dbPath), 'backups')
  const outDir = path.join(outRoot, `${config.dataProfile}-${stamp()}`)
  fs.mkdirSync(outDir, { recursive: true })

  const db = await openDb()
  let catalogManifest: Array<Record<string, unknown>> = []
  try {
    // SQLite 在线一致性快照：不受并发写入和 WAL 文件影响
    const snapshotPath = path.join(outDir, path.basename(config.dbPath))
    if (fs.existsSync(snapshotPath)) {
      throw new Error(`备份目标文件已存在：${snapshotPath}`)
    }
    const escapedSnapshot = snapshotPath.replace(/'/g, "''")
    db.exec(`VACUUM INTO '${escapedSnapshot}'`)

    try {
      const rows = db
        .prepare(`SELECT key, batch, data_as_of, source, is_example, updated_at, updated_by FROM catalog_docs ORDER BY key`)
        .all() as Array<Record<string, unknown>>
      catalogManifest = rows.map((row) => ({
        key: row.key,
        batch: row.batch,
        dataAsOf: row.data_as_of,
        source: row.source,
        isExample: Boolean(row.is_example),
        updatedAt: row.updated_at,
        updatedBy: row.updated_by,
      }))
    } catch {
      catalogManifest = []
    }
  } finally {
    db.close()
  }

  // 球体机组表作为数据文件一并备份（不改写球体程序）
  const globeCsv = path.join(repoRoot, 'global-nuclear-globe', 'data.csv')
  if (fs.existsSync(globeCsv)) {
    fs.copyFileSync(globeCsv, path.join(outDir, 'global-nuclear-globe-data.csv'))
  }

  const manifest = {
    backedUpAt: new Date().toISOString(),
    dataProfile: config.dataProfile,
    dbFile: path.basename(config.dbPath),
    dataAsOf: config.dataAsOf,
    snapshotBatch: config.snapshotBatch,
    catalogPublished: catalogManifest,
    note:
      '恢复前先停服务；把同名库文件拷回 server/data/ 即可。代码回退与数据回退需分别决定。示例库(demo.sqlite)与正式库(prod.sqlite)分开备份。',
  }
  fs.writeFileSync(path.join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf-8')

  console.log(`[backup] 已备份到 ${outDir}`)
  console.log(`[backup] 包含：${fs.readdirSync(outDir).join(', ')}`)
}

main().catch((err) => {
  console.error('[backup] 失败：', err)
  process.exit(1)
})
