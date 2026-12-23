import type { SqliteDb } from './db.js'
import { config } from '../lib/config.js'

const SEED_MARKER_KEY = 'major_event_seed_v1'
const DAY_MS = 86400000

/**
 * 首页重大事件示例种子（仅 demo 档，一次性幂等初始化）：
 * - 红：核安全警示（全站公开）
 * - 黄：集团共性预警（仅内部登录可见）
 * - 蓝：重大里程碑（全站公开）
 * 全部为脱敏示例文本，不对应任何真实机组、项目或通报。
 * 通过 app_meta 标记保证已初始化过的库再次启动时不覆盖后台人工修改。
 */
export function seedMajorEventsIfNeeded(db: SqliteDb) {
  if (config.dataProfile !== 'demo') return
  const already = db.prepare('SELECT value FROM app_meta WHERE key = ?').get(SEED_MARKER_KEY) as
    | { value?: string }
    | undefined
  if (already) return

  const nowMs = Date.now()
  const now = new Date(nowMs).toISOString()
  const expiresAt = (days: number) => new Date(nowMs + days * DAY_MS).toISOString()

  const tx = db.transaction(() => {
    const again = db.prepare('SELECT value FROM app_meta WHERE key = ?').get(SEED_MARKER_KEY)
    if (again) return

    // 红色：核安全警示，经验反馈，全站公开
    db.prepare(
      `INSERT OR IGNORE INTO practices (
        id, title, stage_tags, problem, approach, conditions, effect, source_type,
        author_id, author_display, created_at, updated_at, status, reject_reason,
        like_count, comment_count, is_seed, kind, related_topic_id,
        major_event_enabled, major_event_level, major_event_visibility, major_event_expires_at, major_event_preset
      ) VALUES (
        'seed-major-safety', ?, ?, ?, ?, ?, ?, '内部示例文稿（脱敏）',
        'seed', '示例编辑部', ?, ?, 'published', NULL,
        0, 0, 1, 'experience', NULL,
        1, 'safety', 'public', ?, '30d'
      )`,
    ).run(
      '示例：某示意机组因混凝土质量隐患被要求停工整改（示例·脱敏）',
      JSON.stringify(['土建']),
      '示例摘要：质量安全监督检查发现示意性混凝土施工偏差，已要求相关工序停工整改并复核（纯属演示，不对应任何真实机组或通报）。',
      '示例整改做法：全面复核配合比与养护记录，完成第三方检测后按程序申请复工（示例）。',
      '仅用于演示核安全警示的置顶、排序与过期撤下流程。',
      '示例效果：整改闭环后复核合格（非真实结论）。',
      now,
      now,
      expiresAt(30),
    )

    // 黄色：集团共性预警，仅内部登录可见，同行动态
    db.prepare(
      `INSERT OR IGNORE INTO news (
        id, category, title, summary, source_url, source_label,
        submitter_id, submitter_display, created_at, updated_at, status, reject_reason,
        like_count, comment_count, is_seed,
        major_event_enabled, major_event_level, major_event_visibility, major_event_expires_at, major_event_preset
      ) VALUES (
        'seed-major-warning', '停复工', ?, ?, NULL, '示例编辑部 · 脱敏示例',
        'seed', '示例编辑部', ?, ?, 'published', NULL,
        0, 0, 1,
        1, 'group_warning', 'internal', ?, '15d'
      )`,
    ).run(
      '示例：集团内部共性焊接质量预警（示例·脱敏·仅内部登录可见）',
      '示例摘要：集团内部质量检查发现示意性焊接工艺共性问题，提示各在建项目开展自查（脱敏演示，仅登录后可见，不对应任何真实项目）。',
      now,
      now,
      expiresAt(15),
    )

    // 蓝色：重大里程碑，全站公开，同行动态
    db.prepare(
      `INSERT OR IGNORE INTO news (
        id, category, title, summary, source_url, source_label,
        submitter_id, submitter_display, created_at, updated_at, status, reject_reason,
        like_count, comment_count, is_seed,
        major_event_enabled, major_event_level, major_event_visibility, major_event_expires_at, major_event_preset
      ) VALUES (
        'seed-major-milestone', '里程碑', ?, ?, NULL, '示例编辑部 · 脱敏示例',
        'seed', '示例编辑部', ?, ?, 'published', NULL,
        0, 0, 1,
        1, 'milestone', 'public', ?, '30d'
      )`,
    ).run(
      '示例：某示意项目群完成穹顶吊装节点（示例·脱敏）',
      '示例摘要：示意项目完成穹顶吊装里程碑节点，仅用于演示蓝色重大里程碑通告（不对应任何真实项目）。',
      now,
      now,
      expiresAt(30),
    )

    db.prepare('INSERT OR REPLACE INTO app_meta (key, value) VALUES (?, ?)').run(
      SEED_MARKER_KEY,
      now,
    )
  })
  tx()
}
