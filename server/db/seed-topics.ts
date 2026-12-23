import type { SqliteDb } from './db.js'
import { config } from '../lib/config.js'

const TOPICS = [
  {
    id: 'topic-open-top',
    title: '开顶法（示例专题）',
    summary: '说明开顶法这项建造技术是什么、适用于什么吊装窗口，以及它的适用边界。',
    applicability: '适用于穹顶封闭前需要完成超大件吊装的示意工况。',
    boundary: '不替代具体项目的吊装方案、安全论证或现场指挥安排。',
    body: '开顶法是在核岛穹顶封闭前，预留或组织大型设备进入路径的建造技术说明。本专题只讲技术本身、适用条件和边界，不复述某一条现场经验的全文。',
    related: ['prac-open-top'],
  },
  {
    id: 'topic-modular',
    title: '模块化施工（示例专题）',
    summary: '说明模块化施工如何把部分作业前移到预制场地，以及它对运输和接口的要求。',
    applicability: '适用于具备预制产能、运输通道和接口条件的示意工况。',
    boundary: '不把某一现场的交叉作业问题写成专题正文。',
    body: '模块化施工是将结构或设备单元在厂外预制、再运抵现场就位的建造技术。本专题说明技术构成、适用工况和边界。现场问题与做法放在经验反馈，不在这里重复。',
    related: ['prac-modular'],
  },
  {
    id: 'topic-heavy-lift',
    title: '大件吊装组织（示例专题）',
    summary: '说明大件吊装组织要事先明确的路径、窗口和协同条件。',
    applicability: '适用于多专业共用吊装窗口的示意工况。',
    boundary: '不写成某一项目的吊装指挥记录。',
    body: '大件吊装组织是围绕超大件路径、窗口和专业协同展开的建造技术说明。本专题讲组织条件和边界。具体某次窗口冲突及处理结果属于经验反馈。',
    related: ['exp-feedback-1'],
  },
]

export function seedTopicsIfEmpty(db: SqliteDb) {
  if (config.dataProfile !== 'demo') return
  const count = (db.prepare(`SELECT COUNT(*) AS c FROM topics`).get() as { c: number }).c
  if (count === 0) {
    const now = '2026-12-18T08:00:00+08:00'
    const insert = db.prepare(
      `INSERT INTO topics (
        id, title, summary, applicability, boundary, body, related_practice_ids,
        status, is_seed, is_example, updated_at, updated_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 'published', 1, 1, ?, 'seed')`,
    )
    for (const t of TOPICS) {
      insert.run(t.id, t.title, t.summary, t.applicability, t.boundary, t.body, JSON.stringify(t.related), now)
    }
    // 以下示例关联仅在首次插入专题时补一次，避免每次启动覆盖后台已编辑的内容
    db.prepare(
      `UPDATE practices SET
        title = '现场反馈：示意开顶吊装窗口协调（示例）',
        problem = '某次示意吊装中，穹顶封闭节点与大件就位窗口冲突，现场等待时间拉长（示例问题）。',
        approach = '把当次窗口改成联合日计划，并提前核对开顶路径是否仍可用（示例做法）。',
        conditions = '仅描述该次现场协调条件，不代替开顶法技术说明。',
        effect = '示例效果：当次等待缩短（非真实成效）。',
        related_topic_id = 'topic-open-top'
       WHERE id = 'prac-open-top' AND is_seed = 1`,
    ).run()
    db.prepare(
      `UPDATE practices SET
        title = '现场反馈：示意模块就位交叉作业（示例）',
        problem = '某次示意模块运抵后，现场交叉作业导致就位等待（示例问题）。',
        approach = '按当次接口清单错开作业面，并复核运输通道（示例做法）。',
        related_topic_id = 'topic-modular'
       WHERE id = 'prac-modular' AND is_seed = 1`,
    ).run()
    db.prepare(
      `UPDATE practices SET related_topic_id = 'topic-heavy-lift' WHERE id = 'exp-feedback-1' AND is_seed = 1`,
    ).run()
  }
}
