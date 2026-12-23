import type { SqliteDb } from './db.js'
import { randomUUID } from 'node:crypto'

export function seedContentIfEmpty(db: SqliteDb) {
  const practiceCount = db.prepare('SELECT COUNT(*) AS c FROM practices').get() as {
    c: number
  }
  if (practiceCount.c > 0) return

  const now = '2026-12-10T08:00:00+08:00'
  const insertPractice = db.prepare(`
    INSERT INTO practices (
      id, title, stage_tags, problem, approach, conditions, effect, source_type,
      author_id, author_display, created_at, updated_at, status, reject_reason,
      like_count, comment_count, is_seed
    ) VALUES (
      @id, @title, @stage_tags, @problem, @approach, @conditions, @effect, @source_type,
      @author_id, @author_display, @created_at, @updated_at, @status, NULL,
      @like_count, @comment_count, 1
    )
  `)

  const practices = [
    {
      id: 'prac-open-top',
      title: '开顶法（示例实践）',
      stage_tags: JSON.stringify(['土建', '吊装']),
      problem: '核岛穹顶封顶后大型设备吊装窗口受限（示例描述）。',
      approach: '在穹顶封顶前完成超大件吊装路径规划与开顶施工组织（示例做法）。',
      conditions: '具备超大吊装能力与安全论证；适用于示意堆型工况。',
      effect: '示例效果描述：关键路径窗口更可控（非真实项目成效）。',
      source_type: '内部示例文稿',
      author_id: 'seed',
      author_display: '示例编辑部',
      created_at: now,
      updated_at: now,
      status: 'published',
      like_count: 3,
      comment_count: 1,
    },
    {
      id: 'prac-modular',
      title: '模块化施工（示例实践）',
      stage_tags: JSON.stringify(['安装', '预制']),
      problem: '现场交叉作业密集导致质量与安全管控压力上升（示例）。',
      approach: '厂外预制模块化单元，现场整体吊装就位（示例）。',
      conditions: '预制厂产能与运输通道可用。',
      effect: '示例效果：交叉作业强度下降（示意，非审计结论）。',
      source_type: '内部示例文稿',
      author_id: 'seed',
      author_display: '示例编辑部',
      created_at: now,
      updated_at: now,
      status: 'published',
      like_count: 5,
      comment_count: 0,
    },
    {
      id: 'prac-island',
      title: '造岛机（示例实践）',
      stage_tags: JSON.stringify(['海工', '取排水']),
      problem: '沿海厂址海工节点受窗口期约束（示例）。',
      approach: '专用海工装备与工法组合提升护岸/取排水并行度（示例）。',
      conditions: '海况与环保许可满足。',
      effect: '示例效果：海工节点确定性提升（示意）。',
      source_type: '内部示例文稿',
      author_id: 'seed',
      author_display: '示例编辑部',
      created_at: now,
      updated_at: now,
      status: 'published',
      like_count: 2,
      comment_count: 0,
    },
  ]

  const insertNews = db.prepare(`
    INSERT INTO news (
      id, category, title, summary, source_url, source_label,
      submitter_id, submitter_display, created_at, updated_at, status, reject_reason,
      like_count, comment_count, is_seed
    ) VALUES (
      @id, @category, @title, @summary, @source_url, @source_label,
      @submitter_id, @submitter_display, @created_at, @updated_at, @status, NULL,
      @like_count, @comment_count, 1
    )
  `)

  const news = [
    {
      id: 'news-1',
      category: '工期创优',
      title: '示例：某示意机组冷试节点按计划完成',
      summary: '本条为本地种子示例新闻，不对应任何真实项目或媒体报道。',
      source_url: null,
      source_label: '示例编辑部 · 本地种子',
      submitter_id: 'seed',
      submitter_display: '示例编辑部',
      created_at: '2026-12-12T09:00:00+08:00',
      updated_at: '2026-12-12T09:00:00+08:00',
      status: 'published',
      like_count: 4,
      comment_count: 1,
    },
    {
      id: 'news-2',
      category: '停复工',
      title: '示例：示意海工作业因天气窗口暂停后已复工',
      summary: '示例摘要：描述停复工信息结构，内容纯属演示。',
      source_url: null,
      source_label: '示例编辑部 · 本地种子',
      submitter_id: 'seed',
      submitter_display: '示例编辑部',
      created_at: '2026-12-11T09:00:00+08:00',
      updated_at: '2026-12-11T09:00:00+08:00',
      status: 'published',
      like_count: 1,
      comment_count: 0,
    },
    {
      id: 'news-3',
      category: '里程碑',
      title: '示例：示意项目群完成穹顶吊装演练节点',
      summary: '示例里程碑条目，用于滚动带与热门计数演示。',
      source_url: null,
      source_label: '示例编辑部 · 本地种子',
      submitter_id: 'seed',
      submitter_display: '示例编辑部',
      created_at: '2026-12-09T09:00:00+08:00',
      updated_at: '2026-12-09T09:00:00+08:00',
      status: 'published',
      like_count: 6,
      comment_count: 2,
    },
    {
      id: 'news-4',
      category: '造价创优',
      title: '示例：示意采购批次完成节支复核演练',
      summary: '不代表真实造价结果；仅演示分类与审核流。',
      source_url: null,
      source_label: '示例编辑部 · 本地种子',
      submitter_id: 'seed',
      submitter_display: '示例编辑部',
      created_at: '2026-12-08T09:00:00+08:00',
      updated_at: '2026-12-08T09:00:00+08:00',
      status: 'published',
      like_count: 2,
      comment_count: 0,
    },
  ]

  const tx = db.transaction(() => {
    for (const p of practices) insertPractice.run(p)
    for (const n of news) insertNews.run(n)
    db.prepare(
      `INSERT INTO comments (id, target_type, target_id, body, author_id, author_display, created_at, status, reject_reason)
       VALUES (?, 'practice', 'prac-open-top', '示例评论：结构清晰，便于评审演示。', 'seed', '示例读者', ?, 'published', NULL)`,
    ).run(randomUUID(), now)
    db.prepare(
      `INSERT INTO comments (id, target_type, target_id, body, author_id, author_display, created_at, status, reject_reason)
       VALUES (?, 'news', 'news-1', '示例评论：可用于互动计数演示。', 'seed', '示例读者', ?, 'published', NULL)`,
    ).run(randomUUID(), '2026-12-12T10:00:00+08:00')
    db.prepare(
      `INSERT INTO comments (id, target_type, target_id, body, author_id, author_display, created_at, status, reject_reason)
       VALUES (?, 'news', 'news-3', '示例评论二。', 'seed', '示例读者', ?, 'published', NULL)`,
    ).run(randomUUID(), '2026-12-09T12:00:00+08:00')
    db.prepare(
      `INSERT INTO comments (id, target_type, target_id, body, author_id, author_display, created_at, status, reject_reason)
       VALUES (?, 'news', 'news-3', '示例评论三。', 'seed', '示例读者', ?, 'published', NULL)`,
    ).run(randomUUID(), '2026-12-09T13:00:00+08:00')

    // seed windowed engagements for hot ranking demo
    const eng = db.prepare(
      `INSERT OR IGNORE INTO engagements (id, user_id, target_type, target_id, event_type, created_at, window_key)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
    const day = '2026-12-15'
    const events: Array<[string, string, string, string]> = [
      ['u1', 'practice', 'prac-modular', 'click'],
      ['u2', 'practice', 'prac-modular', 'click'],
      ['u3', 'practice', 'prac-modular', 'like'],
      ['u1', 'news', 'news-3', 'click'],
      ['u2', 'news', 'news-3', 'like'],
      ['u3', 'news', 'news-3', 'comment'],
      ['u4', 'news', 'news-1', 'click'],
      ['u5', 'practice', 'prac-open-top', 'click'],
      ['u6', 'practice', 'prac-open-top', 'like'],
    ]
    for (const [user, type, id, ev] of events) {
      eng.run(randomUUID(), user, type, id, ev, `${day}T12:00:00+08:00`, `${day}:${ev}`)
    }
  })
  tx()
}
