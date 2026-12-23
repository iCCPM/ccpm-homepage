/**
 * 完整链路核验：四态 API、审核驳回重提发布、热门 7/30、退出清敏
 */
import dotenv from 'dotenv'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import * as XLSX from 'xlsx'
import { REACTOR_BENCHMARK_HEADERS } from '../../shared/reactor-benchmark.js'
import { SCHEDULE_BENCHMARK_HEADERS } from '../../shared/schedule-benchmark.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
// 与服务端保持一致：只加载仓库根目录 .env，使 CCPM_OFFICIAL_URL / SQLITE_DRIVER 等与服务端同源
dotenv.config({ path: path.resolve(__dirname, '../../.env') })

const base = process.env.SELFCHECK_BASE || 'http://127.0.0.1:8787'

type Jar = string

async function login(role: string): Promise<Jar> {
  const res = await fetch(`${base}/api/auth/demo-login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ role }),
  })
  const cookies = res.headers.getSetCookie?.() || []
  if (!res.ok) throw new Error(`login ${role} ${res.status}`)
  return cookies.map((c) => c.split(';')[0]).join('; ')
}

async function api(path: string, jar?: Jar, init?: RequestInit) {
  const res = await fetch(`${base}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(jar ? { Cookie: jar } : {}),
      ...(init?.headers || {}),
    },
  })
  const body = await res.json().catch(() => ({}))
  return { status: res.status, body }
}

async function rawFetch(path: string, jar?: Jar, init?: RequestInit) {
  const res = await fetch(`${base}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(jar ? { Cookie: jar } : {}),
      ...(init?.headers || {}),
    },
  })
  const buffer = Buffer.from(await res.arrayBuffer())
  return { status: res.status, headers: res.headers, buffer, text: () => buffer.toString('utf8') }
}

function assert(cond: unknown, msg: string) {
  if (!cond) throw new Error(msg)
}

async function main() {
  const results: Array<{ item: string; status: 'pass' | 'fail'; detail?: string }> = []
  const check = async (item: string, fn: () => Promise<void>) => {
    try {
      await fn()
      results.push({ item, status: 'pass' })
      console.log(`✓ ${item}`)
    } catch (e) {
      results.push({ item, status: 'fail', detail: String(e) })
      console.error(`✗ ${item}:`, e)
    }
  }

  await check('健康检查', async () => {
    const r = await api('/api/health')
    assert(r.status === 200 && r.body.ok, JSON.stringify(r.body))
  })

  await check('四态·未登录 metrics 无待审/造价', async () => {
    const r = await api('/api/catalog/metrics')
    const ids = (r.body.metrics || []).map((m: { id: string }) => m.id)
    assert(!ids.includes('pending_review'), '不应有待审核')
    const cost = await api('/api/catalog/cost-points')
    assert(cost.status === 403, `造价期望403得${cost.status}`)
  })

  await check('首页 metrics 前三项默认取地球 CSV 快照口径', async () => {
    const r = await api('/api/catalog/metrics')
    assert(r.status === 200 && Array.isArray(r.body.metrics), `metrics 接口异常 ${r.status}`)
    type M = {
      id?: string
      value?: number | string
      provenance?: {
        sourceLabel?: string
        updatedAt?: string
        snapshotBatch?: string
        isExample?: boolean
      }
    }
    const map = new Map<string, M>(
      (r.body.metrics as M[]).map((m) => [String(m.id || ''), m]),
    )
    const total = map.get('global_total')
    const operating = map.get('global_operating')
    const construction = map.get('domestic_construction')
    assert(Number(total?.value) === 739, `全球纳入机组应为 CSV 口径 739，得 ${String(total?.value)}`)
    assert(Number(operating?.value) === 415, `在运机组应为 CSV 口径 415，得 ${String(operating?.value)}`)
    assert(
      Number(construction?.value) === 36,
      `国内在建应为 CSV 口径 36，得 ${String(construction?.value)}`,
    )
    assert(
      total?.provenance?.sourceLabel === 'IAEA PRIS 快照' &&
        total?.provenance?.updatedAt === '2026-12-19' &&
        total?.provenance?.isExample === true &&
        String(total?.provenance?.snapshotBatch || '').includes('2026-12-19'),
      `CSV 口径 provenance 应标明 IAEA PRIS 快照/2026-12-19/示例，得 ${JSON.stringify(total?.provenance)}`,
    )
    assert(
      operating?.provenance?.sourceLabel === 'IAEA PRIS 快照' &&
        construction?.provenance?.sourceLabel === 'IAEA PRIS 快照',
      '前三项指标应同源使用 IAEA PRIS 快照 provenance',
    )
  })

  await check('四态·普通用户可投稿点赞评论，无造价', async () => {
    const jar = await login('demo_viewer')
    const me = await api('/api/auth/me', jar)
    assert(me.body.user?.role === 'demo_viewer', 'role')
    assert(me.body.user?.displayName === '示例·普通用户', '普通用户称谓')
    const cost = await api('/api/catalog/cost-points', jar)
    assert(cost.status === 403, '普通用户无造价')
    const submit = await api('/api/content/practices', jar, {
      method: 'POST',
      body: JSON.stringify({
        title: '普通用户投稿',
        kind: 'experience',
        problem: 'p',
        approach: 'a',
        conditions: 'c',
        effect: 'e（示例）',
        sourceType: '自检',
        stageTags: ['安装'],
      }),
    })
    assert(submit.status === 201 && submit.body.status === 'draft', '普通用户可建草稿')
    const like = await api('/api/content/engage', jar, {
      method: 'POST',
      body: JSON.stringify({ targetType: 'practice', targetId: 'prac-open-top', eventType: 'like' }),
    })
    assert(like.status === 200, '普通用户可点赞')
  })

  await check('未登录不可投稿', async () => {
    const submit = await api('/api/content/practices', undefined, {
      method: 'POST',
      body: JSON.stringify({ title: 'x' }),
    })
    assert(submit.status === 401, `期望401得${submit.status}`)
  })

  await check('四态·contributor 可投稿', async () => {
    const jar = await login('demo_contributor')
    const create = await api('/api/content/practices', jar, {
      method: 'POST',
      body: JSON.stringify({
        title: '链路测试实践',
        kind: 'good_practice',
        problem: 'p',
        approach: 'a',
        conditions: 'c',
        effect: 'e（示例）',
        sourceType: '自检',
        stageTags: ['安装'],
      }),
    })
    assert(create.status === 201 && create.body.status === 'draft', '草稿')
    const id = create.body.id as string
    const submit = await api(`/api/content/practice/${id}/transition`, jar, {
      method: 'POST',
      body: JSON.stringify({ action: 'submit' }),
    })
    assert(submit.body.status === 'pending', '待审')
    // 已有 pending 实践时：审核员退回不传 reason 应 400 REASON_REQUIRED
    const reviewer = await login('demo_reviewer')
    const rejectNoReason = await api(`/api/content/practice/${id}/transition`, reviewer, {
      method: 'POST',
      body: JSON.stringify({ action: 'reject' }),
    })
    assert(
      rejectNoReason.status === 400 && rejectNoReason.body?.code === 'REASON_REQUIRED',
      `实践退回不传原因应 400 REASON_REQUIRED，得 ${rejectNoReason.status} ${JSON.stringify(rejectNoReason.body)}`,
    )
    // 公开列表不应出现
    const pub = await api('/api/content/practices')
    assert(
      !(pub.body.items || []).some((x: { id: string }) => x.id === id),
      '待审不得公开',
    )
  })

  let reviewItemId = ''
  await check('审核流·驳回→重提→通过→发布', async () => {
    const contrib = await login('demo_contributor')
    const create = await api('/api/content/news', contrib, {
      method: 'POST',
      body: JSON.stringify({
        category: '里程碑',
        title: '链路测试新闻',
        summary: '示例摘要',
        sourceLabel: '自检',
      }),
    })
    assert(create.status === 201 && create.body.status === 'draft', `创建新闻草稿失败 ${create.status}`)
    const id = create.body.id as string
    reviewItemId = id
    const submit = await api(`/api/content/news/${id}/transition`, contrib, {
      method: 'POST',
      body: JSON.stringify({ action: 'submit' }),
    })
    assert(
      submit.status === 200 && submit.body.status === 'pending',
      `送审失败 ${submit.status} ${JSON.stringify(submit.body)}`,
    )
    const reviewer = await login('demo_reviewer')
    // 退回必须填写原因：不传 reason 应 400 REASON_REQUIRED
    const rejectNoReason = await api(`/api/content/news/${id}/transition`, reviewer, {
      method: 'POST',
      body: JSON.stringify({ action: 'reject' }),
    })
    assert(
      rejectNoReason.status === 400 && rejectNoReason.body?.code === 'REASON_REQUIRED',
      `退回不传原因应 400 REASON_REQUIRED，得 ${rejectNoReason.status} ${JSON.stringify(rejectNoReason.body)}`,
    )
    const reject = await api(`/api/content/news/${id}/transition`, reviewer, {
      method: 'POST',
      body: JSON.stringify({ action: 'reject', reason: '示例退回原因' }),
    })
    assert(
      reject.status === 200 && reject.body.status === 'rejected',
      `退回失败 ${reject.status} ${JSON.stringify(reject.body)}`,
    )
    const revise = await api(`/api/content/news/${id}/transition`, contrib, {
      method: 'POST',
      body: JSON.stringify({ action: 'revise' }),
    })
    assert(revise.body.status === 'draft', '改回草稿')
    await api(`/api/content/news/${id}/transition`, contrib, {
      method: 'POST',
      body: JSON.stringify({ action: 'submit' }),
    })
    await api(`/api/content/news/${id}/transition`, reviewer, {
      method: 'POST',
      body: JSON.stringify({ action: 'approve' }),
    })
    const pub = await api(`/api/content/news/${id}/transition`, reviewer, {
      method: 'POST',
      body: JSON.stringify({ action: 'publish' }),
    })
    assert(pub.body.status === 'published', '发布')
  })

  await check('审核流·经验实践：投稿→退回→重提→通过→发布→公开与热门', async () => {
    const contrib = await login('demo_contributor')
    const suffix = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
    const title = `链路测试经验-${suffix}`
    const problem = `链路测试经验问题-${suffix}`
    const create = await api('/api/content/practices', contrib, {
      method: 'POST',
      body: JSON.stringify({
        title,
        kind: 'experience',
        problem,
        approach: '示例做法：先确认窗口再安排吊装',
        conditions: '仅用于链路自检',
        effect: '示例效果（非真实成效）',
        sourceType: '自检',
        stageTags: ['安装'],
      }),
    })
    assert(
      create.status === 201 && create.body.status === 'draft',
      `创建经验实践草稿失败 ${create.status} ${JSON.stringify(create.body)}`,
    )
    const id = create.body.id as string

    const submit1 = await api(`/api/content/practice/${id}/transition`, contrib, {
      method: 'POST',
      body: JSON.stringify({ action: 'submit' }),
    })
    assert(
      submit1.status === 200 && submit1.body.status === 'pending',
      `经验实践送审失败 ${submit1.status} ${JSON.stringify(submit1.body)}`,
    )

    const reviewer = await login('demo_reviewer')
    const rejectNoReason = await api(`/api/content/practice/${id}/transition`, reviewer, {
      method: 'POST',
      body: JSON.stringify({ action: 'reject' }),
    })
    assert(
      rejectNoReason.status === 400 && rejectNoReason.body?.code === 'REASON_REQUIRED',
      `经验实践退回不传原因应 400 REASON_REQUIRED，得 ${rejectNoReason.status} ${JSON.stringify(rejectNoReason.body)}`,
    )
    const reject = await api(`/api/content/practice/${id}/transition`, reviewer, {
      method: 'POST',
      body: JSON.stringify({ action: 'reject', reason: '示例退回原因：请补充效果口径' }),
    })
    assert(
      reject.status === 200 && reject.body.status === 'rejected',
      `经验实践退回失败 ${reject.status} ${JSON.stringify(reject.body)}`,
    )

    const revise = await api(`/api/content/practice/${id}/transition`, contrib, {
      method: 'POST',
      body: JSON.stringify({ action: 'revise' }),
    })
    assert(
      revise.status === 200 && revise.body.status === 'draft',
      `经验实践改回草稿失败 ${revise.status} ${JSON.stringify(revise.body)}`,
    )

    const submit2 = await api(`/api/content/practice/${id}/transition`, contrib, {
      method: 'POST',
      body: JSON.stringify({ action: 'submit' }),
    })
    assert(
      submit2.status === 200 && submit2.body.status === 'pending',
      `经验实践重提失败 ${submit2.status} ${JSON.stringify(submit2.body)}`,
    )

    const approve = await api(`/api/content/practice/${id}/transition`, reviewer, {
      method: 'POST',
      body: JSON.stringify({ action: 'approve' }),
    })
    assert(
      approve.status === 200 && approve.body.status === 'approved',
      `经验实践通过失败 ${approve.status} ${JSON.stringify(approve.body)}`,
    )

    const publish = await api(`/api/content/practice/${id}/transition`, reviewer, {
      method: 'POST',
      body: JSON.stringify({ action: 'publish' }),
    })
    assert(
      publish.status === 200 && publish.body.status === 'published',
      `经验实践发布失败 ${publish.status} ${JSON.stringify(publish.body)}`,
    )

    const pub = await api('/api/content/practices?kind=experience')
    assert(pub.status === 200 && Array.isArray(pub.body.items), `公开经验列表异常 ${pub.status}`)
    const pubRow = (pub.body.items as Array<{ id: string; kind?: string }>).find(
      (x) => x.id === id,
    )
    assert(pubRow, `发布后公开实践列表应包含 ${id}`)
    assert(pubRow!.kind === 'experience', `公开实践 kind 应为 experience，得 ${String(pubRow!.kind)}`)

    const hot = await api('/api/content/hot?category=experience&windowDays=7')
    assert(hot.status === 200 && Array.isArray(hot.body.items), `热门经验接口异常 ${hot.status}`)
    const hotRow = (hot.body.items as Array<{ id: string; contentType?: string }>).find(
      (x) => x.id === id,
    )
    assert(
      hotRow,
      `hot?category=experience&windowDays=7 应能找到新发布经验实践 ${id}（前 20 条未截断时可见）`,
    )
    assert(
      hotRow!.contentType === 'experience',
      `热门条目 contentType 应为 experience，得 ${String(hotRow!.contentType)}`,
    )
  })

  let commentId = ''
  await check('评论：待审→退回→重提→通过→发布；撤回', async () => {
    const beforeHot = await api('/api/content/hot?category=news&windowDays=7')
    const before = (beforeHot.body.items || []).find(
      (x: { id: string }) => x.id === (reviewItemId || 'news-1'),
    )
    const beforeComments = Number(before?.comments || 0)

    // 评论每日上限启用后，某一示例身份当日额度可能已用尽（例如上限测试），
    // 依次尝试可评论的示例身份，保证重复运行同一库时仍能验证评论流转。
    const commentBody = `链路测试评论-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
    let user = ''
    let eng: Awaited<ReturnType<typeof api>> | null = null
    for (const role of ['demo_viewer', 'demo_contributor', 'demo_cost', 'demo_reviewer']) {
      const jar = await login(role)
      const r = await api('/api/content/engage', jar, {
        method: 'POST',
        body: JSON.stringify({
          targetType: 'news',
          targetId: reviewItemId || 'news-1',
          eventType: 'comment',
          body: commentBody,
        }),
      })
      if (r.status === 429 && r.body?.code === 'COMMENT_LIMIT') continue
      user = jar
      eng = r
      break
    }
    assert(eng, '所有示例身份今日评论额度均已用尽，无法执行评论流测试')
    assert(
      eng!.status === 200 && eng!.body?.ok === true,
      `评论提交应 200 且 ok=true，得 ${eng!.status} ${JSON.stringify(eng!.body)}`,
    )
    const mine = await api('/api/content/mine', user)
    const pending = (mine.body.comments || []).find(
      (c: { body: string; status: string }) => c.body === commentBody && c.status === 'pending',
    )
    assert(pending, '评论进入待审')
    commentId = pending.id

    // 待审评论不应出现在公开评论列表
    const publicPending = await api(
      `/api/content/comments?targetType=news&targetId=${encodeURIComponent(reviewItemId || 'news-1')}`,
    )
    assert(
      publicPending.status === 200 && Array.isArray(publicPending.body.items),
      `公开评论列表异常 ${publicPending.status}`,
    )
    assert(
      !(publicPending.body.items || []).some((c: { id: string }) => c.id === commentId),
      '待审评论不应出现在公开评论列表',
    )

    const hotPending = await api('/api/content/hot?category=news&windowDays=7')
    const pendingRow = (hotPending.body.items || []).find(
      (x: { id: string }) => x.id === (reviewItemId || 'news-1'),
    )
    assert(Number(pendingRow?.comments || 0) === beforeComments, '待审评论不得计入热门')

    const reviewer = await login('demo_reviewer')
    // 退回必须填写原因：不传 reason 应 400 REASON_REQUIRED（此时评论仍为 pending）
    const rejectNoReason = await api(`/api/content/comment/${commentId}/transition`, reviewer, {
      method: 'POST',
      body: JSON.stringify({ action: 'reject' }),
    })
    assert(
      rejectNoReason.status === 400 && rejectNoReason.body?.code === 'REASON_REQUIRED',
      `评论退回不传原因应 400 REASON_REQUIRED，得 ${rejectNoReason.status} ${JSON.stringify(rejectNoReason.body)}`,
    )
    const reject = await api(`/api/content/comment/${commentId}/transition`, reviewer, {
      method: 'POST',
      body: JSON.stringify({ action: 'reject', reason: '评论示例退回' }),
    })
    assert(reject.body.status === 'rejected', '评论退回')
    await api(`/api/content/comment/${commentId}/transition`, user, {
      method: 'POST',
      body: JSON.stringify({ action: 'revise' }),
    })
    await api(`/api/content/comment/${commentId}/transition`, user, {
      method: 'POST',
      body: JSON.stringify({ action: 'submit' }),
    })
    await api(`/api/content/comment/${commentId}/transition`, reviewer, {
      method: 'POST',
      body: JSON.stringify({ action: 'approve' }),
    })
    const pub = await api(`/api/content/comment/${commentId}/transition`, reviewer, {
      method: 'POST',
      body: JSON.stringify({ action: 'publish' }),
    })
    assert(pub.body.status === 'published', '评论发布')

    // 发布后：公开评论列表包含该条且字段为公开投影
    const publicAfter = await api(
      `/api/content/comments?targetType=news&targetId=${encodeURIComponent(reviewItemId || 'news-1')}`,
    )
    assert(
      publicAfter.status === 200 && Array.isArray(publicAfter.body.items),
      `公开评论列表异常 ${publicAfter.status}`,
    )
    const publishedComment = (publicAfter.body.items || []).find(
      (c: { id: string }) => c.id === commentId,
    )
    assert(publishedComment, '发布后的评论应出现在公开评论列表')
    assert(
      publishedComment.body === commentBody &&
        typeof publishedComment.authorDisplay === 'string' &&
        Boolean(publishedComment.createdAt),
      `公开评论字段不完整：${JSON.stringify(publishedComment)}`,
    )

    const hotAfter = await api('/api/content/hot?category=news&windowDays=7')
    const afterRow = (hotAfter.body.items || []).find(
      (x: { id: string }) => x.id === (reviewItemId || 'news-1'),
    )
    assert(Number(afterRow?.comments || 0) === beforeComments + 1, '发布后评论计入热门')

    // 另写一条并撤回（唯一 body，精确匹配，避免误取旧行）
    const withdrawBody = `待撤回评论-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
    const withdrawEngage = await api('/api/content/engage', user, {
      method: 'POST',
      body: JSON.stringify({
        targetType: 'practice',
        targetId: 'prac-modular',
        eventType: 'comment',
        body: withdrawBody,
      }),
    })
    assert(
      withdrawEngage.status === 200 && withdrawEngage.body?.ok === true,
      `待撤回评论提交应 200 且 ok=true，得 ${withdrawEngage.status} ${JSON.stringify(withdrawEngage.body)}`,
    )
    const mine2 = await api('/api/content/mine', user)
    const w = (mine2.body.comments || []).find(
      (c: { body: string; status: string }) => c.body === withdrawBody,
    )
    assert(w, '撤回目标存在（按完整 body 精确匹配）')
    assert(w!.status === 'pending', `撤回目标初始状态应为 pending，得 ${w!.status}`)
    const withdrawn = await api(`/api/content/comment/${w!.id}/transition`, user, {
      method: 'POST',
      body: JSON.stringify({ action: 'withdraw' }),
    })
    assert(
      withdrawn.status === 200 && withdrawn.body.status === 'withdrawn',
      `评论可撤回（期望 200 且 withdrawn，得 ${withdrawn.status} ${JSON.stringify(withdrawn.body)}）`,
    )
    // 已撤回评论不应出现在公开评论列表
    const publicWithdrawn = await api('/api/content/comments?targetType=practice&targetId=prac-modular')
    assert(
      publicWithdrawn.status === 200 && Array.isArray(publicWithdrawn.body.items),
      `公开评论列表异常 ${publicWithdrawn.status}`,
    )
    assert(
      !(publicWithdrawn.body.items || []).some((c: { id: string }) => c.id === w!.id),
      '已撤回评论不应出现在公开评论列表',
    )
  })

  await check('未发布内容不入热门榜', async () => {
    const user = await login('demo_viewer')
    const created = await api('/api/content/news', user, {
      method: 'POST',
      body: JSON.stringify({
        category: '里程碑',
        title: '未发布不得上榜',
        summary: '示例',
        sourceLabel: '自检',
      }),
    })
    await api(`/api/content/news/${created.body.id}/transition`, user, {
      method: 'POST',
      body: JSON.stringify({ action: 'submit' }),
    })
    const hot = await api('/api/content/hot?category=news&windowDays=30')
    assert(
      !(hot.body.items || []).some((x: { id: string }) => x.id === created.body.id),
      '待审新闻不得入榜',
    )
  })

  await check('四态·cost 可读造价；reviewer 不可', async () => {
    const costJar = await login('demo_cost')
    const ok = await api('/api/catalog/cost-points', costJar)
    assert(ok.status === 200 && Array.isArray(ok.body.items), '造价投影')
    assert(ok.body.watermark, '水印')
    const rev = await login('demo_reviewer')
    const no = await api('/api/catalog/cost-points', rev)
    assert(no.status === 403, '审核≠造价')
  })

  await check('退出后造价再请求 403', async () => {
    const jar = await login('demo_cost')
    await api('/api/catalog/cost-points', jar)
    await api('/api/auth/logout', jar, { method: 'POST' })
    const again = await api('/api/catalog/cost-points', jar)
    assert(again.status === 403, '退出后会话失效')
  })

  await check('热门分类固定四项 + 7/30 日窗', async () => {
    const h7 = await api('/api/content/hot?category=all&windowDays=7')
    const h30 = await api('/api/content/hot?category=all&windowDays=30')
    const labels = (h7.body.categories || []).map((c: { label: string }) => c.label)
    assert(
      labels.join(',') === '全部,经验反馈,良好实践,同行新闻',
      labels.join(','),
    )
    assert(h7.body.windowDays === 7 && h30.body.windowDays === 30, '窗口')
    for (const cat of ['experience', 'good_practice', 'news']) {
      const r = await api(`/api/content/hot?category=${cat}&windowDays=7`)
      assert(r.status === 200, cat)
    }
  })

  await check('红榜 FCD 到 COD', async () => {
    const r = await api('/api/catalog/domestic-red')
    assert(r.status === 200 && Array.isArray(r.body.items), 'items')
    assert(String(r.body.nodeRule).includes('FCD') && String(r.body.nodeRule).includes('COD'), '节点')
    assert(
      r.body.items.every((x: { status: string }) => x.status === 'operating'),
      '仅商运',
    )
    const months = r.body.items.map((x: { actualMonths: number }) => x.actualMonths)
    assert(
      months.every((m: number, i: number) => i === 0 || months[i - 1] <= m),
      '从短到长',
    )
    const names = r.body.items.map((x: { name: string }) => x.name).join(',')
    assert(!names.includes('B-2') && !names.includes('C-1') && !names.includes('P-2'), '在建未商运不进红榜')
  })

  await check('发展规划默认年份', async () => {
    const r = await api('/api/catalog/plans')
    assert(r.status === 200, 'plans')
    assert((r.body.years || []).join(',') === '2027,2028,2029,2030,2031', String(r.body.years))
    assert(r.body.defaultWindow === 'bridge10', `defaultWindow=${String(r.body.defaultWindow)}`)
    const defaultYears = (r.body.defaultYears || []) as number[]
    assert(
      defaultYears.join(',') === '2022,2023,2024,2025,2026,2027,2028,2029,2030,2031' &&
        defaultYears.join(',') === (r.body.windows?.bridge10 || []).join(',') &&
        defaultYears[0] === Number(r.body.cutoffYear) - 4 &&
        defaultYears[defaultYears.length - 1] === Number(r.body.cutoffYear) + 5,
      `defaultYears=${defaultYears.join(',')}`,
    )
    assert(
      String(r.body.defaultRule || '').includes('近 5 年 + 未来 5 年') &&
        String(r.body.defaultRule || '').includes('2022–2031'),
      `defaultRule=${String(r.body.defaultRule)}`,
    )
    assert((r.body.groups || []).length === 3, '三组')
  })

  await check('海陆数据本地可访问', async () => {
    // served by vite in dev — check file exists via fs in script context not http
    const fs = await import('node:fs')
    assert(fs.existsSync('public/geo/land-110m.json'), 'land topojson')
    assert(fs.existsSync('public/geo/ATTRIBUTION.txt'), 'attribution')
  })

  await check('关键链入口未配置语义', async () => {
    const b = await api('/api/catalog/bootstrap')
    // 显式设置了 CCPM_SYSTEM_URL（其他地址）时仅要求为 http 地址；否则要求本机联调地址
    const ccpmUrl = String(b.body.ccpm.url || '')
    const localOk = process.env.CCPM_SYSTEM_URL
      ? ccpmUrl.startsWith('http')
      : ccpmUrl.includes('127.0.0.1:8088')
    assert(localOk, `关键链本机联调地址不符：${ccpmUrl}`)
    const officialEnv = (process.env.CCPM_OFFICIAL_URL || '').trim()
    if (officialEnv) {
      assert(b.body.ccpm.officialConfigured === true, '正式地址应已配置')
      assert(b.body.ccpm.officialUrl === officialEnv, '正式地址应与 CCPM_OFFICIAL_URL 一致')
    } else {
      assert(b.body.ccpm.officialConfigured === false, '正式地址未配置')
      assert(String(b.body.ccpm.officialLabel || '').includes('待接入'), '正式地址待接入')
    }
  })

  await check('三权分离·系统管理 demo_admin', async () => {
    const admin = await login('demo_admin')
    const ov = await api('/api/admin/overview', admin)
    assert(ov.status === 200, `overview 期望 200 得 ${ov.status}`)
    const s = ov.body.sections || {}
    assert(
      s.catalog === true &&
        s.grants === true &&
        s.content === false &&
        s.review === false &&
        s.cost === false,
      `sections 不符：${JSON.stringify(s)}`,
    )
    const units = await api('/api/admin/catalog/units', admin)
    assert(units.status === 200, `admin/catalog/units 期望 200 得 ${units.status}`)
    assert(Array.isArray(units.body.published?.items), 'admin/catalog/units 缺 published.items')
    assert(
      units.body.published?.meta && typeof units.body.published.meta === 'object',
      'admin/catalog/units 缺 published.meta',
    )
    const costCat = await api('/api/admin/catalog/cost', admin)
    assert(costCat.status === 403, `系统管理读造价维护期望 403 得 ${costCat.status}`)
    const topics = await api('/api/admin/topics', admin)
    assert(topics.status === 403, `系统管理读专题期望 403 得 ${topics.status}`)
    const grants = await api('/api/admin/cost-grants', admin)
    assert(grants.status === 200, `系统管理读造价授权名单期望 200 得 ${grants.status}`)
    const costPoints = await api('/api/catalog/cost-points', admin)
    assert(costPoints.status === 403, `系统管理默认无造价明细，期望 403 得 ${costPoints.status}`)
    // 系统管理无 content:submit：投稿实践/新闻应 403
    const postPractice = await api('/api/content/practices', admin, {
      method: 'POST',
      body: JSON.stringify({ title: '系统管理不应可投稿' }),
    })
    assert(postPractice.status === 403, `系统管理投稿实践期望 403 得 ${postPractice.status}`)
    const postNews = await api('/api/content/news', admin, {
      method: 'POST',
      body: JSON.stringify({
        category: '里程碑',
        title: '系统管理不应可投稿',
        summary: 'x',
        sourceLabel: 'x',
      }),
    })
    assert(postNews.status === 403, `系统管理投稿新闻期望 403 得 ${postNews.status}`)
    // 目标行为：POST /api/content/engage 需 content:submit，系统管理身份应 403
    const engagePractice = await api('/api/content/engage', admin, {
      method: 'POST',
      body: JSON.stringify({ targetType: 'practice', targetId: 'prac-open-top', eventType: 'like' }),
    })
    assert(
      engagePractice.status === 403,
      `系统管理点赞互动期望 403 得 ${engagePractice.status} ${JSON.stringify(engagePractice.body)}`,
    )
  })

  await check('三权分离·内容审核 demo_reviewer', async () => {
    const reviewer = await login('demo_reviewer')
    const topics = await api('/api/admin/topics', reviewer)
    assert(
      topics.status === 200 && Array.isArray(topics.body.items),
      `审核员读专题期望 200 且 items 数组，得 ${topics.status}`,
    )
    const units = await api('/api/admin/catalog/units', reviewer)
    assert(units.status === 403, `审核员读机组目录期望 403 得 ${units.status}`)
    const cost = await api('/api/catalog/cost-points', reviewer)
    assert(cost.status === 403, `审核员读造价期望 403 得 ${cost.status}`)
  })

  await check('三权分离·造价授权 demo_cost', async () => {
    const costJar = await login('demo_cost')
    const cat = await api('/api/admin/catalog/cost', costJar)
    assert(cat.status === 200, `造价身份读 catalog/cost 期望 200 得 ${cat.status}`)
    assert(Array.isArray(cat.body.published?.items), 'admin/catalog/cost 缺 published.items')
    const topics = await api('/api/admin/topics', costJar)
    assert(topics.status === 403, `造价身份读专题期望 403 得 ${topics.status}`)
    const grants = await api('/api/admin/cost-grants', costJar)
    assert(grants.status === 403, `造价身份读造价授权名单期望 403 得 ${grants.status}`)
  })

  await check('目录批次流·草稿不替换前台→发布生效→批次历史→切回→恢复', async () => {
    const admin = await login('demo_admin')
    let original: Array<Record<string, unknown>> | null = null
    let primaryError: unknown = null
    let targetId = ''
    const ts = Date.now()
    const batchA = `TEST-BATCH-A-${ts}`
    const batchB = `TEST-BATCH-B-${ts}`
    const restoreBatch = `TEST-RESTORE-${ts}`

    const publicState = async () => {
      const r = await api('/api/catalog/global-units')
      assert(r.status === 200 && Array.isArray(r.body.items), '公共全球机组接口异常')
      const row = (r.body.items as Array<Record<string, unknown>>).find(
        (x) => String(x.id) === targetId,
      )
      assert(row, `公共接口缺少机组 ${targetId}`)
      return {
        name: String(row!.name ?? ''),
        batch: r.body.catalog?.batch == null ? null : String(r.body.catalog.batch),
      }
    }

    const topMetrics = async () => {
      const r = await api('/api/catalog/metrics')
      assert(r.status === 200 && Array.isArray(r.body.metrics), `metrics 接口异常 ${r.status}`)
      type M = {
        id?: string
        value?: number | string
        provenance?: {
          sourceLabel?: string
          updatedAt?: string
          snapshotBatch?: string
          isExample?: boolean
        }
      }
      const map = new Map<string, M>(
        (r.body.metrics as M[]).map((m) => [String(m.id || ''), m]),
      )
      const total = map.get('global_total')
      const operating = map.get('global_operating')
      const construction = map.get('domestic_construction')
      assert(total && operating && construction, 'metrics 缺少前三项指标')
      return {
        total: Number(total!.value),
        operating: Number(operating!.value),
        construction: Number(construction!.value),
        prov: total!.provenance || {},
      }
    }

    try {
      const first = await api('/api/admin/catalog/units', admin)
      assert(
        first.status === 200 && Array.isArray(first.body.published?.items),
        `读取已发布 units 失败 ${first.status}`,
      )
      original = JSON.parse(JSON.stringify(first.body.published.items)) as Array<
        Record<string, unknown>
      >
      assert(original.length > 0 && typeof original[0]?.id === 'string', '已发布 units 为空或缺少 id')
      targetId = String(original[0].id)
      const originalName = String(original[0].name ?? '')

      // 保存草稿不传 batch：meta.batch 应含 DRAFT
      const noBatchDraft = await api('/api/admin/catalog/units', admin, {
        method: 'PUT',
        body: JSON.stringify({
          items: original.map((it, i) => (i === 0 ? { ...it, name: `${originalName}-草稿` } : it)),
          dataAsOf: '2026-12-18',
          source: '自检草稿（示例）',
          isExample: true,
        }),
      })
      assert(
        noBatchDraft.status === 200 && noBatchDraft.body.ok && noBatchDraft.body.saved === 'draft',
        `保存草稿失败 ${noBatchDraft.status} ${JSON.stringify(noBatchDraft.body)}`,
      )
      assert(
        String(noBatchDraft.body.meta?.batch || '').includes('DRAFT'),
        `PUT 草稿不传 batch 时 meta.batch 应含 DRAFT，得 ${JSON.stringify(noBatchDraft.body.meta)}`,
      )
      assert((await publicState()).name === originalName, '保存草稿后公共接口不应变化')

      // 草稿 A：名称换成 -测试A，发布
      const itemsA = original.map((it, i) => (i === 0 ? { ...it, name: `${originalName}-测试A` } : it))
      const savedA = await api('/api/admin/catalog/units', admin, {
        method: 'PUT',
        body: JSON.stringify({
          items: itemsA,
          batch: batchA,
          dataAsOf: '2026-12-18',
          source: '自检草稿 A（示例）',
          isExample: true,
        }),
      })
      assert(
        savedA.status === 200 && savedA.body.ok && savedA.body.saved === 'draft',
        `保存草稿 A 失败 ${savedA.status} ${JSON.stringify(savedA.body)}`,
      )
      assert((await publicState()).name === originalName, '保存草稿 A 后公共接口不应变化')

      const pubA = await api('/api/admin/catalog/units/publish', admin, {
        method: 'POST',
        body: JSON.stringify({ note: '自检发布草稿 A' }),
      })
      assert(
        pubA.status === 200 && pubA.body.ok,
        `发布草稿 A 失败 ${pubA.status} ${JSON.stringify(pubA.body)}`,
      )
      const stateA = await publicState()
      assert(stateA.name === `${originalName}-测试A`, `发布 A 后公共接口名称不符：${stateA.name}`)
      assert(stateA.batch === batchA, `发布 A 后 catalog.batch 应为 ${batchA}，得 ${stateA.batch}`)

      // 发布自定义 units 批次后：首页前三项应改用该批次计数与 meta，而不是继续读 CSV 快照
      const domHints = ['东海', '南海', '渤海']
      const expectedOp = original.filter((it) => it.status === 'operating').length
      const expectedCon = original.filter(
        (it) =>
          it.status === 'under_construction' &&
          domHints.some((h) => String(it.country ?? '').includes(h)),
      ).length
      const mAfterA = await topMetrics()
      assert(
        mAfterA.total === original.length && mAfterA.total !== 739,
        `发布 A 后全球纳入机组应取自定义批次 ${original.length}，得 ${mAfterA.total}`,
      )
      assert(
        mAfterA.operating === expectedOp,
        `发布 A 后在运机组应取自定义批次 ${expectedOp}，得 ${mAfterA.operating}`,
      )
      assert(
        mAfterA.construction === expectedCon,
        `发布 A 后国内在建应取自定义批次 ${expectedCon}，得 ${mAfterA.construction}`,
      )
      assert(
        mAfterA.prov.sourceLabel === '自检草稿 A（示例）' &&
          mAfterA.prov.snapshotBatch === batchA,
        `发布 A 后 provenance 应切到自定义批次，得 ${JSON.stringify(mAfterA.prov)}`,
      )

      // 发布后草稿被清除；无草稿时 publish 应 409 NO_DRAFT
      const adminAfterA = await api('/api/admin/catalog/units', admin)
      assert(adminAfterA.status === 200, `读取后台目录失败 ${adminAfterA.status}`)
      assert(
        adminAfterA.body.draft === null,
        `发布后草稿应被清除，得 ${JSON.stringify(adminAfterA.body.draft)}`,
      )
      const noDraft = await api('/api/admin/catalog/units/publish', admin, {
        method: 'POST',
        body: JSON.stringify({ note: '无草稿发布' }),
      })
      assert(
        noDraft.status === 409 && noDraft.body?.code === 'NO_DRAFT',
        `无草稿发布应 409 NO_DRAFT，得 ${noDraft.status} ${JSON.stringify(noDraft.body)}`,
      )

      // 草稿 B：名称换成 -测试B，发布
      const itemsB = original.map((it, i) => (i === 0 ? { ...it, name: `${originalName}-测试B` } : it))
      const savedB = await api('/api/admin/catalog/units', admin, {
        method: 'PUT',
        body: JSON.stringify({
          items: itemsB,
          batch: batchB,
          dataAsOf: '2026-12-18',
          source: '自检草稿 B（示例）',
          isExample: true,
        }),
      })
      assert(
        savedB.status === 200 && savedB.body.ok,
        `保存草稿 B 失败 ${savedB.status} ${JSON.stringify(savedB.body)}`,
      )
      const pubB = await api('/api/admin/catalog/units/publish', admin, {
        method: 'POST',
        body: JSON.stringify({ note: '自检发布草稿 B' }),
      })
      assert(
        pubB.status === 200 && pubB.body.ok,
        `发布草稿 B 失败 ${pubB.status} ${JSON.stringify(pubB.body)}`,
      )
      const stateB = await publicState()
      assert(stateB.name === `${originalName}-测试B`, `发布 B 后公共接口名称不符：${stateB.name}`)
      assert(stateB.batch === batchB, `发布 B 后 catalog.batch 应为 ${batchB}，得 ${stateB.batch}`)

      // 批次历史：找到 A 的 publish 记录 id
      const hist = await api('/api/admin/catalog/units/batches', admin)
      assert(hist.status === 200 && Array.isArray(hist.body.items), `批次历史异常 ${hist.status}`)
      const publishItems = hist.body.items as Array<Record<string, unknown>>
      const recA = publishItems.find((b) => String(b.batch) === batchA && b.action === 'publish')
      assert(recA, `批次历史缺少 ${batchA} 的 publish 记录`)
      assert(!('payload' in recA!), '批次历史列表不应返回 payload')
      const recB = publishItems.find((b) => String(b.batch) === batchB && b.action === 'publish')
      assert(recB, `批次历史缺少 ${batchB} 的 publish 记录`)
      const idA = String(recA!.id)

      // 内容审核无 catalog:manage：切回应 403
      const reviewer = await login('demo_reviewer')
      const forbidden = await api(
        `/api/admin/catalog/units/batches/${encodeURIComponent(idA)}/activate`,
        reviewer,
        { method: 'POST' },
      )
      assert(forbidden.status === 403, `内容审核执行切回应 403，得 ${forbidden.status}`)

      // 未知批次 id 切回：404
      const unknown = await api(
        `/api/admin/catalog/units/batches/${encodeURIComponent(`no-such-batch-${ts}`)}/activate`,
        admin,
        { method: 'POST' },
      )
      assert(unknown.status === 404, `未知批次切回应 404，得 ${unknown.status}`)

      // 先存一个草稿（不发布），再切回 A：切回后草稿应被清除
      const pendingDraft = await api('/api/admin/catalog/units', admin, {
        method: 'PUT',
        body: JSON.stringify({
          items: original.map((it, i) =>
            i === 0 ? { ...it, name: `${originalName}-待删草稿` } : it,
          ),
          batch: `TEST-DRAFT-DISCARD-${ts}`,
          source: '自检待清除草稿（示例）',
          isExample: true,
        }),
      })
      assert(
        pendingDraft.status === 200 && pendingDraft.body.ok,
        `保存待清除草稿失败 ${pendingDraft.status} ${JSON.stringify(pendingDraft.body)}`,
      )

      const activate = await api(
        `/api/admin/catalog/units/batches/${encodeURIComponent(idA)}/activate`,
        admin,
        { method: 'POST' },
      )
      assert(
        activate.status === 200 && activate.body.ok,
        `切回批次 A 失败 ${activate.status} ${JSON.stringify(activate.body)}`,
      )
      const stateActivated = await publicState()
      assert(
        stateActivated.name === `${originalName}-测试A`,
        `切回 A 后公共名称应为 A 版，得 ${stateActivated.name}`,
      )
      assert(
        stateActivated.batch === batchA,
        `切回 A 后 catalog.batch 应为 ${batchA}，得 ${stateActivated.batch}`,
      )
      const mAfterActivate = await topMetrics()
      assert(
        mAfterActivate.total === original.length &&
          mAfterActivate.prov.snapshotBatch === batchA,
        `切回批次 A 后首页指标应跟随 A，得 ${JSON.stringify(mAfterActivate)}`,
      )
      const adminAfterActivate = await api('/api/admin/catalog/units', admin)
      assert(adminAfterActivate.status === 200, `读取后台目录失败 ${adminAfterActivate.status}`)
      assert(
        adminAfterActivate.body.draft === null,
        `切回批次后草稿应被清除，得 ${JSON.stringify(adminAfterActivate.body.draft)}`,
      )

      // 批次历史新增 action='activate' 记录
      const hist2 = await api('/api/admin/catalog/units/batches', admin)
      assert(hist2.status === 200 && Array.isArray(hist2.body.items), `批次历史异常 ${hist2.status}`)
      const activateRec = (hist2.body.items as Array<Record<string, unknown>>).find(
        (b) => b.action === 'activate' && String(b.batch) === batchA,
      )
      assert(activateRec, `批次历史缺少 ${batchA} 的 activate 记录`)
    } catch (e) {
      primaryError = e
    } finally {
      if (original) {
        try {
          // 无论中途是否失败，都把原始 items 存草稿并发布，恢复公共数据
          const restoreDraft = await api('/api/admin/catalog/units', admin, {
            method: 'PUT',
            body: JSON.stringify({
              items: original,
              batch: restoreBatch,
              dataAsOf: '2026-12-18',
              source: '自检恢复（示例）',
              isExample: true,
            }),
          })
          assert(
            restoreDraft.status === 200 && restoreDraft.body.ok,
            `恢复草稿保存失败 ${restoreDraft.status} ${JSON.stringify(restoreDraft.body)}`,
          )
          const restorePub = await api('/api/admin/catalog/units/publish', admin, {
            method: 'POST',
            body: JSON.stringify({ note: '自检恢复原数据' }),
          })
          assert(
            restorePub.status === 200 && restorePub.body.ok,
            `恢复发布失败 ${restorePub.status} ${JSON.stringify(restorePub.body)}`,
          )
          const restored = await publicState()
          assert(
            restored.name === String(original[0]?.name ?? ''),
            `恢复后公共接口应回到原名，得 ${restored.name}`,
          )
          const mRestored = await topMetrics()
          assert(
            mRestored.total === original.length &&
              mRestored.prov.snapshotBatch === restoreBatch,
            `恢复后首页指标应跟随恢复批次 ${restoreBatch}，得 ${JSON.stringify(mRestored)}`,
          )
        } catch (restoreErr) {
          if (!primaryError) primaryError = restoreErr
          else console.error('恢复原数据时异常：', restoreErr)
        }
      }
    }
    if (primaryError) throw primaryError
  })

  await check('目录畸形校验（400 BAD_ITEMS）', async () => {
    const admin = await login('demo_admin')
    const before = await api('/api/catalog/global-units')
    assert(before.status === 200 && Array.isArray(before.body.items), '公共全球机组接口异常')
    const bad = await api('/api/admin/catalog/units', admin, {
      method: 'PUT',
      body: JSON.stringify({ items: [null] }),
    })
    assert(
      bad.status === 400 && bad.body?.code === 'BAD_ITEMS',
      `畸形 items 应 400 BAD_ITEMS，得 ${bad.status} ${JSON.stringify(bad.body)}`,
    )
    const after = await api('/api/catalog/global-units')
    assert(after.status === 200 && Array.isArray(after.body.items), '公共全球机组接口异常')
    assert(
      JSON.stringify(after.body.items) === JSON.stringify(before.body.items),
      '畸形草稿不应影响公共数据',
    )
  })

  await check('专题流·PUT 不改状态→送审→通过→发布→撤回', async () => {
    const reviewer = await login('demo_reviewer')
    const topicId = 'test-topic-flow'
    const adminTopics = async () => {
      const r = await api('/api/admin/topics', reviewer)
      assert(r.status === 200 && Array.isArray(r.body.items), `后台专题列表异常 ${r.status}`)
      return r.body.items as Array<Record<string, unknown>>
    }
    const before = (await adminTopics()).find((t) => String(t.id) === topicId)
    let statusBefore = 'draft'
    if (before) {
      statusBefore = String(before.status)
      // 重复运行时把遗留状态收回到可送审状态（withdraw 允许 pending/draft/approved/published）
      if (!['draft', 'rejected', 'withdrawn'].includes(statusBefore)) {
        const w = await api(`/api/content/topic/${topicId}/transition`, reviewer, {
          method: 'POST',
          body: JSON.stringify({ action: 'withdraw' }),
        })
        assert(
          w.status === 200 && w.body.status === 'withdrawn',
          `遗留专题收回失败 ${w.status} ${JSON.stringify(w.body)}`,
        )
        statusBefore = 'withdrawn'
      }
    }

    const save = await api(`/api/admin/topics/${topicId}`, reviewer, {
      method: 'PUT',
      body: JSON.stringify({
        title: '自检专题（示例）',
        summary: '自检用专题摘要（示例数据，非生产数据）',
        applicability: '仅用于链路自检',
        boundary: '不构成工程结论',
        body: '自检专题正文：只用于验证状态流转，不进入热门。',
        relatedPracticeIds: ['prac-open-top'],
        status: 'published',
      }),
    })
    assert(save.status === 200 && save.body.ok, `保存专题失败 ${save.status} ${JSON.stringify(save.body)}`)
    const after = (await adminTopics()).find((t) => String(t.id) === topicId)
    assert(after, '后台专题列表找不到该专题')
    assert(
      String(after!.status) === statusBefore && after!.status !== 'published',
      `PUT 不应改状态：期望 ${statusBefore} 得 ${after!.status}`,
    )
    if (!before) assert(after!.status === 'draft', `新建专题应为 draft，得 ${after!.status}`)

    // 局部更新：未提供的字段保留原值，不清空
    const partial = await api(`/api/admin/topics/${topicId}`, reviewer, {
      method: 'PUT',
      body: JSON.stringify({ summary: '局部更新摘要（示例数据，非生产数据）' }),
    })
    assert(
      partial.status === 200 && partial.body.ok,
      `局部更新专题失败 ${partial.status} ${JSON.stringify(partial.body)}`,
    )
    const afterPartial = (await adminTopics()).find((t) => String(t.id) === topicId)
    assert(afterPartial, '局部更新后后台专题列表找不到该专题')
    assert(
      afterPartial!.summary === '局部更新摘要（示例数据，非生产数据）',
      `局部更新应更新 summary，得 ${afterPartial!.summary}`,
    )
    assert(
      afterPartial!.title === '自检专题（示例）',
      `局部更新不应清空 title，得 ${afterPartial!.title}`,
    )
    assert(
      afterPartial!.applicability === '仅用于链路自检',
      `局部更新不应清空 applicability，得 ${afterPartial!.applicability}`,
    )
    assert(
      afterPartial!.boundary === '不构成工程结论',
      `局部更新不应清空 boundary，得 ${afterPartial!.boundary}`,
    )
    assert(
      String(afterPartial!.body || '').includes('自检专题正文'),
      `局部更新不应清空 body，得 ${afterPartial!.body}`,
    )
    assert(
      Array.isArray(afterPartial!.relatedPracticeIds) &&
        (afterPartial!.relatedPracticeIds as unknown[]).some((x) => String(x) === 'prac-open-top'),
      `局部更新不应清空 relatedPracticeIds，得 ${JSON.stringify(afterPartial!.relatedPracticeIds)}`,
    )
    assert(String(afterPartial!.status) === statusBefore, '局部更新不应改状态')

    const pubList0 = await api('/api/content/topics')
    assert(pubList0.status === 200 && Array.isArray(pubList0.body.items), '公开专题列表异常')
    assert(
      !(pubList0.body.items || []).some((t: { id: string }) => t.id === topicId),
      '未发布专题不应出现在公开列表',
    )
    const detail0 = await api(`/api/content/topics/${topicId}`)
    assert(detail0.status === 404, `未发布专题详情应 404，得 ${detail0.status}`)

    const submit = await api(`/api/content/topic/${topicId}/transition`, reviewer, {
      method: 'POST',
      body: JSON.stringify({ action: 'submit' }),
    })
    assert(
      submit.status === 200 && submit.body.status === 'pending',
      `送审失败 ${submit.status} ${JSON.stringify(submit.body)}`,
    )
    // 退回必须填写原因：审核员不传 reason 退回应 400 REASON_REQUIRED
    const rejectNoReason = await api(`/api/content/topic/${topicId}/transition`, reviewer, {
      method: 'POST',
      body: JSON.stringify({ action: 'reject' }),
    })
    assert(
      rejectNoReason.status === 400 && rejectNoReason.body?.code === 'REASON_REQUIRED',
      `专题退回不带原因应 400 REASON_REQUIRED，得 ${rejectNoReason.status} ${JSON.stringify(rejectNoReason.body)}`,
    )
    const approve = await api(`/api/content/topic/${topicId}/transition`, reviewer, {
      method: 'POST',
      body: JSON.stringify({ action: 'approve' }),
    })
    assert(
      approve.status === 200 && approve.body.status === 'approved',
      `通过失败 ${approve.status} ${JSON.stringify(approve.body)}`,
    )
    const publish = await api(`/api/content/topic/${topicId}/transition`, reviewer, {
      method: 'POST',
      body: JSON.stringify({ action: 'publish' }),
    })
    assert(
      publish.status === 200 && publish.body.status === 'published',
      `发布失败 ${publish.status} ${JSON.stringify(publish.body)}`,
    )

    const pubList1 = await api('/api/content/topics')
    assert(
      (pubList1.body.items || []).some((t: { id: string }) => t.id === topicId),
      '发布后公开列表应包含该专题',
    )
    const detail1 = await api(`/api/content/topics/${topicId}`)
    assert(detail1.status === 200 && detail1.body.item?.id === topicId, `发布后详情异常 ${detail1.status}`)
    // 口径：专题详情带示例数据标注，relatedPractices 为数组
    const topicBanner = detail1.body.exampleBanner ?? detail1.body.item?.exampleBanner
    assert(
      String(topicBanner || '').includes('示例数据'),
      `专题详情应带示例数据标注，得 ${String(topicBanner)}`,
    )
    const relatedPractices = detail1.body.item?.relatedPractices ?? detail1.body.relatedPractices
    assert(
      Array.isArray(relatedPractices),
      `专题详情 relatedPractices 应为数组，得 ${typeof relatedPractices}`,
    )
    // PUT 时 relatedPracticeIds 含已发布实践 prac-open-top：详情应返回对应条目
    assert(
      (relatedPractices as Array<{ id?: string }>).some(
        (p) => p && String(p.id) === 'prac-open-top',
      ),
      `专题详情 relatedPractices 应包含已发布实践 prac-open-top，得 ${JSON.stringify(relatedPractices)}`,
    )
    // 专题首期不进入热门
    const hotWithTopic = await api('/api/content/hot?category=all&windowDays=30')
    assert(
      hotWithTopic.status === 200 && Array.isArray(hotWithTopic.body.items),
      `热门接口异常 ${hotWithTopic.status}`,
    )
    assert(
      !(hotWithTopic.body.items || []).some(
        (x: { id: string; contentType?: string }) => x.id === topicId || x.contentType === 'topic',
      ),
      '专题首期不应进入热门',
    )

    const withdraw = await api(`/api/content/topic/${topicId}/transition`, reviewer, {
      method: 'POST',
      body: JSON.stringify({ action: 'withdraw' }),
    })
    assert(
      withdraw.status === 200 && withdraw.body.status === 'withdrawn',
      `撤回失败 ${withdraw.status} ${JSON.stringify(withdraw.body)}`,
    )
    const pubList2 = await api('/api/content/topics')
    assert(
      !(pubList2.body.items || []).some((t: { id: string }) => t.id === topicId),
      '撤回后公开列表不应包含该专题',
    )
    const detail2 = await api(`/api/content/topics/${topicId}`)
    assert(detail2.status === 404, `撤回后详情应 404，得 ${detail2.status}`)

    // 普通用户没有 content:review：送审专题应 403
    const viewer = await login('demo_viewer')
    const viewerSubmit = await api(`/api/content/topic/${topicId}/transition`, viewer, {
      method: 'POST',
      body: JSON.stringify({ action: 'submit' }),
    })
    assert(
      viewerSubmit.status === 403,
      `普通用户送审专题应 403，得 ${viewerSubmit.status} ${JSON.stringify(viewerSubmit.body)}`,
    )
  })

  await check('审核队列条目带 type', async () => {
    const reviewer = await login('demo_reviewer')
    const r = await api('/api/content/review-queue', reviewer)
    assert(r.status === 200, `review-queue 期望 200 得 ${r.status}`)
    const groups: Array<[string, string]> = [
      ['practices', 'practice'],
      ['news', 'news'],
      ['comments', 'comment'],
    ]
    let total = 0
    for (const [key, expected] of groups) {
      const arr = r.body[key]
      assert(Array.isArray(arr), `review-queue.${key} 应为数组`)
      total += arr.length
      for (const item of arr as Array<{ id?: string; type?: string }>) {
        assert(item.type === expected, `${key} 条目 ${item.id} type 期望 ${expected} 得 ${item.type}`)
      }
    }
    assert(total > 0, '审核队列为空，无法验证 type 字段')
  })

  await check('后台内容编辑与校验', async () => {
    const reviewer = await login('demo_reviewer')

    // 经验/良好实践编辑：改标题→校验→恢复
    const pGet = await api('/api/admin/practices/prac-modular', reviewer)
    assert(pGet.status === 200 && pGet.body.item, `读取后台实践详情失败 ${pGet.status}`)
    const pOrig = pGet.body.item as Record<string, unknown>
    const pEditBody = (title: string) => ({
      title,
      kind: String(pOrig.kind),
      stageTags: Array.isArray(pOrig.stageTags) ? pOrig.stageTags : [],
      problem: String(pOrig.problem ?? ''),
      approach: String(pOrig.approach ?? ''),
      conditions: String(pOrig.conditions ?? ''),
      effect: String(pOrig.effect ?? ''),
      sourceType: String(pOrig.sourceType ?? ''),
    })
    const editedTitle = `${String(pOrig.title)}（审校）`
    const pPut = await api('/api/admin/practices/prac-modular', reviewer, {
      method: 'PUT',
      body: JSON.stringify(pEditBody(editedTitle)),
    })
    assert(
      pPut.status === 200 && pPut.body.ok,
      `编辑实践失败 ${pPut.status} ${JSON.stringify(pPut.body)}`,
    )
    const pGet2 = await api('/api/admin/practices/prac-modular', reviewer)
    assert(
      pGet2.body.item?.title === editedTitle,
      `实践标题应更新为 ${editedTitle}，得 ${pGet2.body.item?.title}`,
    )
    const pRestore = await api('/api/admin/practices/prac-modular', reviewer, {
      method: 'PUT',
      body: JSON.stringify(pEditBody(String(pOrig.title))),
    })
    assert(
      pRestore.status === 200 && pRestore.body.ok,
      `恢复实践失败 ${pRestore.status} ${JSON.stringify(pRestore.body)}`,
    )
    const pGet3 = await api('/api/admin/practices/prac-modular', reviewer)
    assert(pGet3.body.item?.title === String(pOrig.title), '实践标题应恢复原标题')

    // kind 仅接受 experience / good_practice
    const badKind = await api('/api/admin/practices/prac-modular', reviewer, {
      method: 'PUT',
      body: JSON.stringify({ ...pEditBody(String(pOrig.title)), kind: 'bad' }),
    })
    assert(
      badKind.status === 400 && badKind.body?.code === 'BAD_KIND',
      `非法 kind 应 400 BAD_KIND，得 ${badKind.status} ${JSON.stringify(badKind.body)}`,
    )

    // 不存在的实践 → 404
    const missing = await api(`/api/admin/practices/prac-no-such-${Date.now()}`, reviewer, {
      method: 'PUT',
      body: JSON.stringify({ title: '不存在的实践' }),
    })
    assert(missing.status === 404, `编辑不存在的实践应 404，得 ${missing.status}`)

    // 同行动态编辑：summary 改后恢复；sourceUrl 传空串保存为 null 后恢复
    const nGet = await api('/api/admin/news/news-2', reviewer)
    assert(nGet.status === 200 && nGet.body.item, `读取后台新闻详情失败 ${nGet.status}`)
    const nOrig = nGet.body.item as Record<string, unknown>
    const nEditBody = (summary: string, sourceUrl: unknown) => ({
      category: String(nOrig.category ?? ''),
      title: String(nOrig.title ?? ''),
      summary,
      sourceLabel: String(nOrig.sourceLabel ?? ''),
      sourceUrl,
    })
    const editedSummary = `${String(nOrig.summary)}（审校）`
    const nPut = await api('/api/admin/news/news-2', reviewer, {
      method: 'PUT',
      body: JSON.stringify(nEditBody(editedSummary, '')),
    })
    assert(
      nPut.status === 200 && nPut.body.ok,
      `编辑新闻失败 ${nPut.status} ${JSON.stringify(nPut.body)}`,
    )
    const nGet2 = await api('/api/admin/news/news-2', reviewer)
    assert(
      nGet2.body.item?.summary === editedSummary,
      `新闻 summary 应更新，得 ${nGet2.body.item?.summary}`,
    )
    assert(
      nGet2.body.item?.sourceUrl === null,
      `sourceUrl 传空串应保存为 null，得 ${JSON.stringify(nGet2.body.item?.sourceUrl)}`,
    )
    const nRestore = await api('/api/admin/news/news-2', reviewer, {
      method: 'PUT',
      body: JSON.stringify(nEditBody(String(nOrig.summary), nOrig.sourceUrl ?? '')),
    })
    assert(
      nRestore.status === 200 && nRestore.body.ok,
      `恢复新闻失败 ${nRestore.status} ${JSON.stringify(nRestore.body)}`,
    )
    const nGet3 = await api('/api/admin/news/news-2', reviewer)
    assert(nGet3.body.item?.summary === String(nOrig.summary), '新闻 summary 应恢复')
    assert(
      nGet3.body.item?.sourceUrl === (nOrig.sourceUrl ?? null),
      `新闻 sourceUrl 应恢复为 ${JSON.stringify(nOrig.sourceUrl ?? null)}，得 ${JSON.stringify(nGet3.body.item?.sourceUrl)}`,
    )

    // 关键链介绍：读取含 tabs，原样回写 200
    const ccGet = await api('/api/admin/critical-chain', reviewer)
    assert(
      ccGet.status === 200 && Array.isArray(ccGet.body.tabs),
      `读取关键链介绍失败 ${ccGet.status}`,
    )
    const ccPut = await api('/api/admin/critical-chain', reviewer, {
      method: 'PUT',
      body: JSON.stringify(ccGet.body),
    })
    assert(
      ccPut.status === 200 && ccPut.body.ok,
      `回写关键链介绍失败 ${ccPut.status} ${JSON.stringify(ccPut.body)}`,
    )
    // 回写后读回：tabs 等关键字段应与写入对象一致
    const ccGet2 = await api('/api/admin/critical-chain', reviewer)
    assert(ccGet2.status === 200, `回写后读取关键链介绍失败 ${ccGet2.status}`)
    assert(
      JSON.stringify(ccGet2.body.tabs) === JSON.stringify(ccGet.body.tabs),
      `关键链回写后读回的 tabs 应与写入一致：写入 ${JSON.stringify(ccGet.body.tabs)}，读回 ${JSON.stringify(ccGet2.body.tabs)}`,
    )
    for (const key of ['theory', 'method', 'effect', 'cases', 'exampleBanner']) {
      if (ccGet.body[key] !== undefined) {
        assert(
          JSON.stringify(ccGet2.body[key]) === JSON.stringify(ccGet.body[key]),
          `关键链回写后读回的 ${key} 应与写入一致`,
        )
      }
    }

    // 审计分别确认三类编辑动作都曾出现（不合并为“之一”）
    for (const action of ['practice_edit', 'news_edit', 'critical_chain_update']) {
      const audit = await api('/api/admin/audit?limit=200', reviewer)
      assert(
        audit.status === 200 && Array.isArray(audit.body.items),
        `读取审计（${action}）失败 ${audit.status}`,
      )
      const actions = (audit.body.items as Array<{ action: string }>).map((x) => x.action)
      assert(
        actions.includes(action),
        `最近 200 条审计应包含 ${action}，实际动作：${[...new Set(actions)].join(',')}`,
      )
    }

    // 审核员可读审计；普通用户 403
    const auditReviewer = await api('/api/admin/audit', reviewer)
    assert(auditReviewer.status === 200, `审核员读审计期望 200 得 ${auditReviewer.status}`)
    const viewer = await login('demo_viewer')
    const auditViewer = await api('/api/admin/audit', viewer)
    assert(auditViewer.status === 403, `普通用户读审计期望 403 得 ${auditViewer.status}`)
  })

  await check('审计与授权名单隔离', async () => {
    const admin = await login('demo_admin')

    // 授权名单：boolean active 开启/关闭
    const grantOn = await api('/api/admin/cost-grants/demo:demo_viewer', admin, {
      method: 'PUT',
      body: JSON.stringify({ active: true }),
    })
    assert(
      grantOn.status === 200 && grantOn.body.ok === true,
      `授权开启失败 ${grantOn.status} ${JSON.stringify(grantOn.body)}`,
    )
    assert(grantOn.body.active === true, `授权开启后 active 应为 true，得 ${JSON.stringify(grantOn.body)}`)
    const grantOff = await api('/api/admin/cost-grants/demo:demo_viewer', admin, {
      method: 'PUT',
      body: JSON.stringify({ active: false }),
    })
    assert(
      grantOff.status === 200 && grantOff.body.ok === true,
      `授权关闭失败 ${grantOff.status} ${JSON.stringify(grantOff.body)}`,
    )
    assert(grantOff.body.active === false, `授权关闭后 active 应为 false，得 ${JSON.stringify(grantOff.body)}`)

    // 不允许给自己授权
    const selfGrant = await api('/api/admin/cost-grants/demo:demo_admin', admin, {
      method: 'PUT',
      body: JSON.stringify({ active: true }),
    })
    assert(
      selfGrant.status === 400 && selfGrant.body?.code === 'SELF_GRANT_FORBIDDEN',
      `给自己授权应 400 SELF_GRANT_FORBIDDEN，得 ${selfGrant.status} ${JSON.stringify(selfGrant.body)}`,
    )

    // active 必须是 boolean
    const badActive = await api('/api/admin/cost-grants/demo:demo_viewer', admin, {
      method: 'PUT',
      body: JSON.stringify({ active: 'false' }),
    })
    assert(
      badActive.status === 400,
      `active 非 boolean 应 400，得 ${badActive.status} ${JSON.stringify(badActive.body)}`,
    )

    // 系统管理有 cost:grant：审计中可见 cost_grant，以及此前目录流程的草稿/发布动作
    const adminAudit = await api('/api/admin/audit?limit=200', admin)
    assert(
      adminAudit.status === 200 && Array.isArray(adminAudit.body.items),
      `系统管理读审计失败 ${adminAudit.status}`,
    )
    const adminActions = (adminAudit.body.items as Array<{ action: string }>).map((x) => x.action)
    assert(
      adminActions.includes('cost_grant'),
      `系统管理审计应含 cost_grant，得 ${adminActions.slice(0, 20).join(',')}`,
    )
    assert(
      adminActions.includes('catalog_draft_save') && adminActions.includes('catalog_publish'),
      `系统管理审计应含 catalog_draft_save/catalog_publish，得 ${adminActions.slice(0, 20).join(',')}`,
    )
    assert(
      adminActions.includes('catalog_activate'),
      `系统管理审计应含 catalog_activate（目录批次切回），得 ${adminActions.slice(0, 20).join(',')}`,
    )

    // 无 cost:grant 的内容审核：审计中不返回 cost_grant / cost_read
    const reviewer = await login('demo_reviewer')
    const reviewerAudit = await api('/api/admin/audit?limit=200', reviewer)
    assert(reviewerAudit.status === 200, `审核员读审计期望 200 得 ${reviewerAudit.status}`)
    const reviewActions = (reviewerAudit.body.items as Array<{ action: string }>).map(
      (x) => x.action,
    )
    assert(
      !reviewActions.includes('cost_grant'),
      '无 cost:grant 的身份审计不应返回 cost_grant 条目',
    )
    assert(
      !reviewActions.includes('cost_read'),
      '无 cost:grant/cost:write 的身份审计不应返回 cost_read 条目',
    )
  })

  await check('服务端点击登记与同日去重', async () => {
    const list = await api('/api/content/practices')
    assert(
      list.status === 200 && Array.isArray(list.body.items) && list.body.items.length > 0,
      '没有已发布实践',
    )
    const ids = (list.body.items as Array<{ id: string }>).map((x) => String(x.id))
    const targetId = ids[0]

    const hotItems = async (windowDays: number) => {
      const hot = await api(`/api/content/hot?category=all&windowDays=${windowDays}&sort=clicks`)
      assert(hot.status === 200 && Array.isArray(hot.body.items), `热门接口异常 ${hot.status}`)
      return hot.body.items as Array<{ id: string; clicks: number }>
    }
    const clicksOf = async (windowDays: number) => {
      const row = (await hotItems(windowDays)).find((x) => x.id === targetId)
      assert(
        row,
        `热门列表（category=all&windowDays=${windowDays}&sort=clicks，仅返回前 20 条）找不到实践 ${targetId}；` +
          '请确认该条目未被截断',
      )
      return Number(row!.clicks)
    }

    // hot 只返回前 20 条（items.slice(0,20)）：用 30 日窗口、按点击排序确认能拿到该条目
    const row30 = (await hotItems(30)).find((x) => x.id === targetId)
    assert(
      row30,
      `热门列表（category=all&windowDays=30&sort=clicks，仅返回前 20 条）找不到实践 ${targetId}；` +
        '无法验证点击登记（hot 仅返回前 20 条，目标条目被截断）',
    )

    // 匿名打开已发布详情不应登记点击
    const beforeAnon = await clicksOf(7)
    const anonView = await api(`/api/content/practices/${targetId}`)
    assert(anonView.status === 200, `匿名读取实践详情失败 ${anonView.status}`)
    const afterAnon = await clicksOf(7)
    assert(afterAnon === beforeAnon, `匿名打开不应登记点击：前 ${beforeAnon} 后 ${afterAnon}`)

    // 依次尝试示例身份：首个使 hot clicks +1 的身份即本次登记成功者
    let hitRole = ''
    let hitJar = ''
    for (const role of ['demo_viewer', 'demo_contributor', 'demo_cost', 'demo_reviewer']) {
      const jar = await login(role)
      const before = await clicksOf(7)
      const view = await api(`/api/content/practices/${targetId}`, jar)
      assert(view.status === 200, `${role} 读取实践详情失败 ${view.status}`)
      const after = await clicksOf(7)
      assert(
        after === before || after === before + 1,
        `${role} 首次打开详情点击数变化异常：before=${before} after=${after}`,
      )
      if (after === before + 1) {
        hitRole = role
        hitJar = jar
        break
      }
      // after === before：说明该身份今日已点过，继续尝试下一个身份
    }
    assert(
      hitRole,
      '四个示例身份首次打开已发布详情点击数均未 +1（可能今日均已点击过或服务端未登记点击）',
    )

    // 同一身份同日再打开一次：点击数不变
    const c2 = await clicksOf(7)
    const view2 = await api(`/api/content/practices/${targetId}`, hitJar)
    assert(view2.status === 200, `同一身份第二次读取实践详情失败 ${view2.status}`)
    const c3 = await clicksOf(7)
    assert(c3 === c2, `同一身份同日重复打开不应再计点击（${hitRole}）：c2=${c2} c3=${c3}`)
  })

  await check('互动边界与防刷', async () => {
    const list = await api('/api/content/practices')
    assert(
      list.status === 200 && Array.isArray(list.body.items) && list.body.items.length > 0,
      '没有已发布实践',
    )
    const ids = (list.body.items as Array<{ id: string }>).map((x) => String(x.id))
    const targetId = ids[0]
    const roles = ['demo_viewer', 'demo_contributor', 'demo_cost', 'demo_reviewer']

    // 评论长度/空白校验（放在评论上限测试之前；遇 429 换下一个身份）
    let jar = ''
    let tooLong: Awaited<ReturnType<typeof api>> | null = null
    for (const role of roles) {
      const j = await login(role)
      const r = await api('/api/content/engage', j, {
        method: 'POST',
        body: JSON.stringify({
          targetType: 'practice',
          targetId,
          eventType: 'comment',
          body: '评'.repeat(1001),
        }),
      })
      if (r.status === 429 && r.body?.code === 'COMMENT_LIMIT') continue
      jar = j
      tooLong = r
      break
    }
    assert(tooLong, '所有示例身份今日评论额度均已用尽，无法验证评论边界')
    assert(
      tooLong!.status === 400 && tooLong!.body?.code === 'COMMENT_TOO_LONG',
      `1001 字评论应 400 COMMENT_TOO_LONG，得 ${tooLong!.status} ${JSON.stringify(tooLong!.body)}`,
    )

    const blank = await api('/api/content/engage', jar, {
      method: 'POST',
      body: JSON.stringify({
        targetType: 'practice',
        targetId,
        eventType: 'comment',
        body: '   ',
      }),
    })
    assert(
      blank.status === 400 && blank.body?.code === 'EMPTY_COMMENT',
      `空白评论应 400 EMPTY_COMMENT，得 ${blank.status} ${JSON.stringify(blank.body)}`,
    )

    // 未登录 POST engage → 401
    const anonEngage = await api('/api/content/engage', undefined, {
      method: 'POST',
      body: JSON.stringify({ targetType: 'practice', targetId, eventType: 'like' }),
    })
    assert(anonEngage.status === 401, `未登录互动应 401，得 ${anonEngage.status}`)

    // 点击只由 GET 详情服务端登记：POST engage eventType:'click' → 400 BAD_EVENT
    const clickEngage = await api('/api/content/engage', jar, {
      method: 'POST',
      body: JSON.stringify({ targetType: 'practice', targetId, eventType: 'click' }),
    })
    assert(
      clickEngage.status === 400 && clickEngage.body?.code === 'BAD_EVENT',
      `POST engage click 应 400 BAD_EVENT，得 ${clickEngage.status} ${JSON.stringify(clickEngage.body)}`,
    )

    // 点赞去重：用排序靠后的已发布 id，并轮换身份，找一条今日尚未点赞的组合
    const candidateIds = [...ids].reverse()
    const hotLikes = async (id: string) => {
      for (const windowDays of [30, 7]) {
        const hot = await api(`/api/content/hot?category=all&windowDays=${windowDays}&sort=clicks`)
        assert(hot.status === 200 && Array.isArray(hot.body.items), '热门接口异常')
        const row = (hot.body.items as Array<{ id: string; likes: number }>).find(
          (x) => x.id === id,
        )
        if (row) return Number(row.likes)
      }
      assert(false, `热门列表找不到实践 ${id}`)
      return 0
    }
    let verified = false
    for (const role of roles) {
      const j = await login(role)
      for (const cid of candidateIds) {
        // 首次点赞前后各读一次热门 likes：首次（deduped===false）应 +1
        const likesBeforeFirst = await hotLikes(cid)
        const first = await api('/api/content/engage', j, {
          method: 'POST',
          body: JSON.stringify({ targetType: 'practice', targetId: cid, eventType: 'like' }),
        })
        assert(
          first.status === 200 && first.body?.ok === true,
          `点赞应 200 且 ok=true，得 ${first.status} ${JSON.stringify(first.body)}`,
        )
        if (first.body?.deduped === true) continue // 该身份今日已赞过此内容，换下一个
        assert(
          first.body?.deduped === false,
          `首次点赞 deduped 应为 false，得 ${JSON.stringify(first.body)}`,
        )
        const likesAfterFirst = await hotLikes(cid)
        assert(
          likesAfterFirst === likesBeforeFirst + 1,
          `首次点赞（deduped=false）后热门 likes 应 +1：前 ${likesBeforeFirst} 后 ${likesAfterFirst}`,
        )
        const second = await api('/api/content/engage', j, {
          method: 'POST',
          body: JSON.stringify({ targetType: 'practice', targetId: cid, eventType: 'like' }),
        })
        assert(
          second.status === 200 && second.body?.ok === true,
          `第二次点赞应 200 且 ok=true，得 ${second.status} ${JSON.stringify(second.body)}`,
        )
        assert(
          second.body?.deduped === true,
          `第二次点赞应 deduped=true，得 ${JSON.stringify(second.body)}`,
        )
        const likesAfterSecond = await hotLikes(cid)
        assert(
          likesAfterSecond === likesAfterFirst,
          `第二次点赞（deduped=true）不应再增加热门 likes：前 ${likesAfterFirst} 后 ${likesAfterSecond}`,
        )
        verified = true
        break
      }
      if (verified) break
    }
    assert(verified, '所有身份/内容组合今日均已点赞，无法验证点赞去重')
  })

  await check('评论每日上限（429 COMMENT_LIMIT）', async () => {
    const user = await login('demo_viewer')
    const list = await api('/api/content/practices')
    const items = (list.body.items || []) as Array<{ id: string }>
    assert(items.length > 0, '没有可评论的已发布内容')
    const targetId = items[0].id
    let hit: Awaited<ReturnType<typeof api>> | null = null
    for (let i = 1; i <= 25; i++) {
      const r = await api('/api/content/engage', user, {
        method: 'POST',
        body: JSON.stringify({
          targetType: 'practice',
          targetId,
          eventType: 'comment',
          body: `上限测试评论 ${i}-${Date.now()}`,
        }),
      })
      if (r.status === 429) {
        hit = r
        break
      }
      assert(r.status === 200, `第 ${i} 次评论意外返回 ${r.status} ${JSON.stringify(r.body)}`)
    }
    assert(hit, '25 次内未出现 429（检查 COMMENT_DAILY_LIMIT 是否大于 25）')
    assert(hit!.body?.code === 'COMMENT_LIMIT', `429 code 应为 COMMENT_LIMIT，得 ${JSON.stringify(hit!.body)}`)
  })

  await check('访问统计：埋点入库、角色隔离与实名明细审计', async () => {
    const admin = await login('demo_admin')
    const viewer = await login('demo_viewer')
    const reviewer = await login('demo_reviewer')
    const cost = await login('demo_cost')

    // 未登录与普通用户必须 403
    const anon = await api('/api/admin/analytics')
    assert(anon.status === 403, `未登录 admin/analytics 期望 403 得 ${anon.status}`)
    const viewerRes = await api('/api/admin/analytics?includeDetails=1', viewer)
    assert(
      viewerRes.status === 403,
      `普通用户 admin/analytics 期望 403 得 ${viewerRes.status}`,
    )

    // 系统管理可见聚合（演示档种子已有访问数据）
    const before = await api('/api/admin/analytics?days=1', admin)
    assert(before.status === 200, `系统管理读访问统计期望 200 得 ${before.status}`)
    assert(
      before.body.kpis && typeof before.body.kpis.pv === 'number',
      `访问统计缺 kpis.pv：${JSON.stringify(before.body.kpis)}`,
    )
    assert(
      Array.isArray(before.body.series) &&
        Array.isArray(before.body.pages) &&
        Array.isArray(before.body.departments),
      '访问统计缺 series/pages/departments 数组',
    )
    const beforePv = Number(before.body.kpis.pv)
    const beforePages = before.body.pages as Array<{
      route: string
      pv: number
      avgActiveSeconds: number
    }>
    const topicsPageBefore = beforePages.find((p) => p.route === '/topics')
    const topicsPvBefore = topicsPageBefore ? Number(topicsPageBefore.pv) : 0

    // 匿名埋点：子路由归一化为 /topics，活跃时长 9999 应封顶为 300
    const visitAnon = await api('/api/analytics/visit', undefined, {
      method: 'POST',
      body: JSON.stringify({
        route: `/topics/verify-visit-${Date.now()}?from=chain`,
        activeSeconds: 9999,
      }),
    })
    assert(
      visitAnon.status === 200 && visitAnon.body.ok === true,
      `匿名访问埋点期望 200 ok=true 得 ${visitAnon.status} ${JSON.stringify(visitAnon.body)}`,
    )
    // 登录用户埋点
    const visitViewer = await api('/api/analytics/visit', viewer, {
      method: 'POST',
      body: JSON.stringify({ route: '/units/global', activeSeconds: 36 }),
    })
    assert(
      visitViewer.status === 200 && visitViewer.body.ok === true,
      `登录用户访问埋点期望 200 ok=true 得 ${visitViewer.status} ${JSON.stringify(visitViewer.body)}`,
    )

    const after = await api('/api/admin/analytics?days=1', admin)
    assert(after.status === 200, `再次读访问统计期望 200 得 ${after.status}`)
    assert(
      Number(after.body.kpis.pv) === beforePv + 2,
      `两次埋点后 1 日 PV 应 +2：前 ${beforePv} 后 ${Number(after.body.kpis.pv)}`,
    )
    assert(
      Number(after.body.kpis.uv) >= 1,
      `埋点后 UV 应 >= 1，得 ${JSON.stringify(after.body.kpis.uv)}`,
    )
    const afterPages = after.body.pages as Array<{
      route: string
      pv: number
      avgActiveSeconds: number
    }>
    const topicsPageAfter = afterPages.find((p) => p.route === '/topics')
    assert(
      topicsPageAfter && Number(topicsPageAfter.pv) === topicsPvBefore + 1,
      `/topics 页面 PV 应 +1：前 ${topicsPvBefore} 后 ${JSON.stringify(topicsPageAfter)}`,
    )
    assert(
      Number(topicsPageAfter!.avgActiveSeconds) <= 300,
      `/topics 平均活跃时长应封顶 <=300，得 ${topicsPageAfter!.avgActiveSeconds}`,
    )
    if (topicsPvBefore === 0) {
      assert(
        Number(topicsPageAfter!.avgActiveSeconds) === 300,
        `活跃时长 9999 应封顶为 300 秒，得 ${topicsPageAfter!.avgActiveSeconds}`,
      )
    }
    assert(
      afterPages.some((p) => p.route === '/units/global' && Number(p.pv) >= 1),
      '埋点后页面统计应包含 /units/global',
    )
    const heatmap = after.body.heatmap as unknown
    assert(
      Array.isArray(heatmap) &&
        heatmap.length === 7 &&
        heatmap.every((row) => Array.isArray(row) && row.length === 13),
      `heatmap 应为 7x13 数组，得 ${JSON.stringify(heatmap)?.slice(0, 120)}`,
    )
    assert(
      typeof after.body.exampleBanner === 'string' &&
        after.body.exampleBanner.includes('示例数据'),
      '访问统计应带示例数据标注',
    )

    // 审核员与造价授权：可见聚合，但 canViewDetails=false 且 includeDetails=1 明细为空
    for (const [label, jar] of [
      ['内容审核', reviewer],
      ['造价授权', cost],
    ] as const) {
      const r = await api('/api/admin/analytics?includeDetails=1&days=7', jar)
      assert(r.status === 200, `${label}读访问统计聚合期望 200 得 ${r.status}`)
      assert(
        r.body.canViewDetails === false,
        `${label} canViewDetails 应为 false，得 ${JSON.stringify(r.body.canViewDetails)}`,
      )
      assert(
        Array.isArray(r.body.details) && r.body.details.length === 0,
        `${label} includeDetails=1 明细应为空，得 ${JSON.stringify(r.body.details)?.slice(0, 160)}`,
      )
      assert(
        r.body.kpis && typeof r.body.kpis.pv === 'number' && Array.isArray(r.body.pages),
        `${label} 应可见聚合统计`,
      )
    }

    // 系统管理：includeDetails=1 可见实名明细，并写入 analytics_realname_query 审计
    const adminDetail = await api('/api/admin/analytics?includeDetails=1&days=7', admin)
    assert(adminDetail.status === 200, `系统管理读明细期望 200 得 ${adminDetail.status}`)
    assert(
      adminDetail.body.canViewDetails === true,
      `系统管理 canViewDetails 应为 true，得 ${JSON.stringify(adminDetail.body.canViewDetails)}`,
    )
    const details = adminDetail.body.details as Array<Record<string, unknown>>
    assert(
      Array.isArray(details) && details.length > 0,
      `系统管理 includeDetails=1 应返回实名明细，得 ${JSON.stringify(details)?.slice(0, 160)}`,
    )
    const sample = details[0]
    assert(
      typeof sample.userDisplay === 'string' &&
        typeof sample.dept === 'string' &&
        typeof sample.route === 'string' &&
        typeof sample.enterAt === 'string' &&
        typeof sample.ipMasked === 'string' &&
        typeof sample.activeSeconds === 'number' &&
        typeof sample.isSensitive === 'boolean',
      `实名明细字段不完整：${JSON.stringify(sample)}`,
    )
    const audit = await api('/api/admin/audit?limit=100', admin)
    assert(
      audit.status === 200 && Array.isArray(audit.body.items),
      `系统管理读审计期望 200 得 ${audit.status}`,
    )
    const auditHit = (
      audit.body.items as Array<{ action: string; actorId: string; detail: Record<string, unknown> }>
    ).find((x) => x.action === 'analytics_realname_query')
    assert(auditHit, '系统管理查询实名明细后审计中应出现 analytics_realname_query')
    assert(
      auditHit!.actorId === 'demo:demo_admin',
      `analytics_realname_query 审计 actorId 应为 demo:demo_admin，得 ${auditHit!.actorId}`,
    )
  })

  await check('目录 CSV 导入：三权隔离、仅写草稿不改前台、空 CSV 400', async () => {
    const admin = await login('demo_admin')
    const viewer = await login('demo_viewer')
    const reviewer = await login('demo_reviewer')
    const cost = await login('demo_cost')
    const ts = Date.now()
    const csvUnitId = `csv-verify-${ts}`
    const unitCsv = `id,name,country,status,capacityMw\n${csvUnitId},CSV校验机组（示例）,示例国·东海,under_construction,1210`

    // 未登录 / 无权角色 403
    const anon = await api('/api/admin/catalog/units/import-csv', undefined, {
      method: 'POST',
      body: JSON.stringify({ csvText: unitCsv }),
    })
    assert(anon.status === 403, `未登录导入 units 期望 403 得 ${anon.status}`)
    for (const [label, jar] of [
      ['普通用户', viewer],
      ['内容审核', reviewer],
      ['造价授权', cost],
    ] as const) {
      const r = await api('/api/admin/catalog/units/import-csv', jar, {
        method: 'POST',
        body: JSON.stringify({ csvText: unitCsv }),
      })
      assert(r.status === 403, `${label}导入 units 期望 403 得 ${r.status}`)
    }
    // 系统管理不可导入造价目录（cost 仅 cost:write）
    const adminCost = await api('/api/admin/catalog/cost/import-csv', admin, {
      method: 'POST',
      body: JSON.stringify({
        csvText: 'id,unitName,approvedBudget,investment\ncost-x,示例造价点,1,1',
      }),
    })
    assert(adminCost.status === 403, `系统管理导入 cost 期望 403 得 ${adminCost.status}`)

    // 空 CSV 与仅表头 CSV 应 400 EMPTY_CSV
    const emptyCsv = await api('/api/admin/catalog/units/import-csv', admin, {
      method: 'POST',
      body: JSON.stringify({ csvText: '' }),
    })
    assert(
      emptyCsv.status === 400 && emptyCsv.body?.code === 'EMPTY_CSV',
      `空 CSV 期望 400 EMPTY_CSV 得 ${emptyCsv.status} ${JSON.stringify(emptyCsv.body)}`,
    )
    const headerOnly = await api('/api/admin/catalog/units/import-csv', admin, {
      method: 'POST',
      body: JSON.stringify({ csvText: 'id,name,country,status\n' }),
    })
    assert(
      headerOnly.status === 400 && headerOnly.body?.code === 'EMPTY_CSV',
      `仅表头 CSV 期望 400 EMPTY_CSV 得 ${headerOnly.status} ${JSON.stringify(headerOnly.body)}`,
    )

    // 系统管理导入 units：仅写草稿，不替换前台已发布数据
    const pubBefore = await api('/api/catalog/global-units')
    assert(
      pubBefore.status === 200 && Array.isArray(pubBefore.body.items),
      '公共全球机组接口异常',
    )
    assert(
      !(pubBefore.body.items as Array<{ id?: string }>).some((x) => x.id === csvUnitId),
      '导入前公共接口不应已包含测试机组',
    )
    const batch = `CSV-DRAFT-${ts}`
    const imp = await api('/api/admin/catalog/units/import-csv', admin, {
      method: 'POST',
      body: JSON.stringify({ csvText: unitCsv, batch }),
    })
    assert(
      imp.status === 200 && imp.body.ok === true,
      `导入 units CSV 失败 ${imp.status} ${JSON.stringify(imp.body)}`,
    )
    assert(
      Number(imp.body.addedCount) === 1 && Number(imp.body.totalCount) >= 1,
      `导入统计异常：${JSON.stringify(imp.body)}`,
    )
    assert(
      String(imp.body.meta?.batch || '') === batch,
      `导入应保存为草稿批次 ${batch}，得 ${JSON.stringify(imp.body.meta)}`,
    )
    const draft = await api('/api/admin/catalog/units', admin)
    assert(
      draft.status === 200 &&
        draft.body.draft &&
        Array.isArray(draft.body.draft.items) &&
        Array.isArray(draft.body.published?.items),
      `导入后应存在 units 草稿与已发布数据，得 ${draft.status}`,
    )
    assert(
      (draft.body.draft.items as Array<{ id?: string }>).some((x) => x.id === csvUnitId),
      'units 草稿应包含新导入机组',
    )
    assert(
      !(draft.body.published.items as Array<{ id?: string }>).some((x) => x.id === csvUnitId),
      '导入不应改写已发布 units 数据',
    )
    const pubAfter = await api('/api/catalog/global-units')
    assert(pubAfter.status === 200 && Array.isArray(pubAfter.body.items), '公共全球机组接口异常')
    assert(
      !(pubAfter.body.items as Array<{ id?: string }>).some((x) => x.id === csvUnitId),
      '仅导入草稿不应出现在前台全球机组列表',
    )
    assert(
      String(pubAfter.body.catalog?.batch || '') === String(pubBefore.body.catalog?.batch || ''),
      '导入草稿不应改变前台目录批次',
    )

    // 华龙 CSV 导入：同样仅写草稿，不改前台
    const hlId = `hl-csv-verify-${ts}`
    const hlCsv = `id,group,name,stage,completionPct\n${hlId},hpr10,CSV校验华龙（示例）,安装,66`
    const hlPubBefore = await api('/api/catalog/hualong?group=hpr10')
    assert(
      hlPubBefore.status === 200 && Array.isArray(hlPubBefore.body.items),
      '公共华龙接口异常',
    )
    const hlImp = await api('/api/admin/catalog/hualong/import-csv', admin, {
      method: 'POST',
      body: JSON.stringify({ csvText: hlCsv, batch: `CSV-HL-${ts}` }),
    })
    assert(
      hlImp.status === 200 && hlImp.body.ok === true,
      `导入 hualong CSV 失败 ${hlImp.status} ${JSON.stringify(hlImp.body)}`,
    )
    const hlDraft = await api('/api/admin/catalog/hualong', admin)
    assert(
      hlDraft.status === 200 &&
        hlDraft.body.draft &&
        (hlDraft.body.draft.items as Array<{ id?: string }>).some((x) => x.id === hlId),
      'hualong 草稿应包含新导入项',
    )
    const hlPubAfter = await api('/api/catalog/hualong?group=hpr10')
    assert(
      hlPubAfter.status === 200 &&
        !(hlPubAfter.body.items as Array<{ id?: string }>).some((x) => x.id === hlId),
      '仅导入草稿不应出现在前台华龙列表',
    )
  })

  await check('专题结构化字段（stageId/metrics/steps/heroIcon/attachments）读写与公开读回', async () => {
    const reviewer = await login('demo_reviewer')
    const topicId = 'test-topic-visual-fields'
    const payload = {
      title: '开顶法吊装专题（示例）',
      summary: '结构化字段自检（示例数据，非生产数据）',
      stageId: 'lift',
      heroIcon: 'open-top',
      metrics: [
        {
          label: '工期对比',
          chartType: 'compare',
          beforeValue: 100,
          afterValue: 72,
          unit: '%',
          deltaText: '-28%',
        },
        { label: '一次合格率', chartType: 'arc', value: 98.5, unit: '%', deltaText: '优等达标' },
      ],
      steps: [
        { title: '地面预拼', tag: '准备', detail: '模块预拼装' },
        { title: '垂直吊装', tag: '核心', detail: '3200t 履带吊就位' },
      ],
      attachments: [{ name: '开顶法施工方案（示例）.pdf', ext: 'PDF', sizeText: '1.2 MB' }],
      applicability: '仅用于自检\n不构成工程结论',
      boundary: '示例边界',
      body: '结构化字段读写自检正文',
      relatedPracticeIds: ['prac-open-top'],
    }
    const adminTopics = async () => {
      const r = await api('/api/admin/topics', reviewer)
      assert(r.status === 200 && Array.isArray(r.body.items), `后台专题列表异常 ${r.status}`)
      return r.body.items as Array<Record<string, unknown>>
    }

    const save = await api(`/api/admin/topics/${topicId}`, reviewer, {
      method: 'PUT',
      body: JSON.stringify(payload),
    })
    assert(
      save.status === 200 && save.body.ok,
      `保存专题结构化字段失败 ${save.status} ${JSON.stringify(save.body)}`,
    )
    const adminRow = (await adminTopics()).find((t) => String(t.id) === topicId)
    assert(adminRow, '后台专题列表找不到结构化字段测试专题')
    assert(
      adminRow!.stageId === 'lift',
      `后台 stageId 应读回 lift，得 ${JSON.stringify(adminRow!.stageId)}`,
    )
    assert(
      adminRow!.heroIcon === 'open-top',
      `后台 heroIcon 应读回 open-top，得 ${JSON.stringify(adminRow!.heroIcon)}`,
    )
    assert(
      JSON.stringify(adminRow!.metrics) === JSON.stringify(payload.metrics),
      `metrics 读回不一致：${JSON.stringify(adminRow!.metrics)}`,
    )
    assert(
      JSON.stringify(adminRow!.steps) === JSON.stringify(payload.steps),
      `steps 读回不一致：${JSON.stringify(adminRow!.steps)}`,
    )
    assert(
      JSON.stringify(adminRow!.attachments) === JSON.stringify(payload.attachments),
      `attachments 读回不一致：${JSON.stringify(adminRow!.attachments)}`,
    )

    // 局部更新不应覆盖结构化字段
    const partial = await api(`/api/admin/topics/${topicId}`, reviewer, {
      method: 'PUT',
      body: JSON.stringify({ summary: '局部更新摘要（示例数据，非生产数据）' }),
    })
    assert(partial.status === 200 && partial.body.ok, `局部更新专题失败 ${partial.status}`)
    const afterPartial = (await adminTopics()).find((t) => String(t.id) === topicId)
    assert(afterPartial, '局部更新后后台专题列表找不到该专题')
    assert(
      afterPartial!.stageId === 'lift' && afterPartial!.heroIcon === 'open-top',
      `局部更新不应覆盖 stageId/heroIcon：${JSON.stringify({ stageId: afterPartial!.stageId, heroIcon: afterPartial!.heroIcon })}`,
    )
    assert(
      JSON.stringify(afterPartial!.metrics) === JSON.stringify(payload.metrics) &&
        JSON.stringify(afterPartial!.steps) === JSON.stringify(payload.steps) &&
        JSON.stringify(afterPartial!.attachments) === JSON.stringify(payload.attachments),
      '局部更新不应覆盖 metrics/steps/attachments',
    )

    // 旧专题空 stage_id：后台应读回 ''，局部更新也不得回退改写为 install
    const legacyId = 'test-topic-legacy-stage'
    const legacySave = await api(`/api/admin/topics/${legacyId}`, reviewer, {
      method: 'PUT',
      body: JSON.stringify({
        title: '旧专题空阶段（示例）',
        summary: '兼容空 stage_id（示例数据，非生产数据）',
        stageId: '',
      }),
    })
    assert(
      legacySave.status === 200 && legacySave.body.ok,
      `保存空 stageId 专题失败 ${legacySave.status}`,
    )
    const legacyRow = (await adminTopics()).find((t) => String(t.id) === legacyId)
    assert(
      legacyRow && legacyRow.stageId === '',
      `空 stage_id 后台应读回 ''，得 ${JSON.stringify(legacyRow?.stageId)}`,
    )
    const legacyPartial = await api(`/api/admin/topics/${legacyId}`, reviewer, {
      method: 'PUT',
      body: JSON.stringify({ summary: '局部更新保留空阶段（示例数据）' }),
    })
    assert(
      legacyPartial.status === 200 && legacyPartial.body.ok,
      `空 stageId 专题局部更新失败 ${legacyPartial.status}`,
    )
    const legacyRow2 = (await adminTopics()).find((t) => String(t.id) === legacyId)
    assert(
      legacyRow2 && legacyRow2.stageId === '',
      `局部更新不应把空 stage_id 改写为 install，得 ${JSON.stringify(legacyRow2?.stageId)}`,
    )

    // 发布后公开专题详情读回结构化字段
    const rowNow = (await adminTopics()).find((t) => String(t.id) === topicId)
    let st = String(rowNow?.status ?? 'draft')
    if (st === 'published') {
      const w = await api(`/api/content/topic/${topicId}/transition`, reviewer, {
        method: 'POST',
        body: JSON.stringify({ action: 'withdraw' }),
      })
      assert(w.status === 200, `撤回专题失败 ${w.status} ${JSON.stringify(w.body)}`)
      st = 'withdrawn'
    }
    if (['draft', 'rejected', 'withdrawn'].includes(st)) {
      const s = await api(`/api/content/topic/${topicId}/transition`, reviewer, {
        method: 'POST',
        body: JSON.stringify({ action: 'submit' }),
      })
      assert(
        s.status === 200 && s.body.status === 'pending',
        `专题送审失败 ${s.status} ${JSON.stringify(s.body)}`,
      )
      st = 'pending'
    }
    if (st === 'pending') {
      const a = await api(`/api/content/topic/${topicId}/transition`, reviewer, {
        method: 'POST',
        body: JSON.stringify({ action: 'approve' }),
      })
      assert(
        a.status === 200 && a.body.status === 'approved',
        `专题通过失败 ${a.status} ${JSON.stringify(a.body)}`,
      )
      st = 'approved'
    }
    if (st === 'approved') {
      const p = await api(`/api/content/topic/${topicId}/transition`, reviewer, {
        method: 'POST',
        body: JSON.stringify({ action: 'publish' }),
      })
      assert(
        p.status === 200 && p.body.status === 'published',
        `专题发布失败 ${p.status} ${JSON.stringify(p.body)}`,
      )
    }
    const pub = await api(`/api/content/topics/${topicId}`)
    assert(pub.status === 200 && pub.body.item, `公开专题详情异常 ${pub.status}`)
    const item = pub.body.item as Record<string, unknown>
    assert(
      item.stageId === 'lift' && item.heroIcon === 'open-top',
      `公开接口 stageId/heroIcon 不符：${JSON.stringify({ stageId: item.stageId, heroIcon: item.heroIcon })}`,
    )
    assert(
      JSON.stringify(item.metrics) === JSON.stringify(payload.metrics),
      `公开接口 metrics 不一致：${JSON.stringify(item.metrics)}`,
    )
    assert(
      JSON.stringify(item.steps) === JSON.stringify(payload.steps),
      `公开接口 steps 不一致：${JSON.stringify(item.steps)}`,
    )
    assert(
      JSON.stringify(item.attachments) === JSON.stringify(payload.attachments),
      `公开接口 attachments 不一致：${JSON.stringify(item.attachments)}`,
    )
  })

  await check('重大事件与核安全警示：游客隔离、排序、权限、过期与全关闭', async () => {
    const reviewer = await login('demo_reviewer')
    const viewer = await login('demo_viewer')
    const contributor = await login('demo_contributor')
    const cost = await login('demo_cost')
    const admin = await login('demo_admin')

    // 1) 游客公开接口：零内部泄漏（含原始 JSON 与查看全部）
    const guestRawRes = await fetch(`${base}/api/major-events`)
    const guestRaw = await guestRawRes.text()
    assert(guestRawRes.status === 200, `游客 major-events 应 200，得 ${guestRawRes.status}`)
    assert(!guestRaw.includes('seed-major-warning'), '游客 JSON 不应出现内部条目 ID')
    assert(!guestRaw.includes('集团内部共性焊接质量预警'), '游客 JSON 不应出现内部条目标题')
    const guest = JSON.parse(guestRaw) as {
      items: Array<{ id: string; level: string; visibility: string; href: string }>
      maxActive: number
    }
    assert(Array.isArray(guest.items), '游客 items 应为数组')
    assert(
      guest.items.every((it) => it.visibility !== 'internal' && it.id !== 'seed-major-warning'),
      '游客不应看到 internal 条目',
    )
    assert(guest.items.length <= 5 && guest.maxActive === 5, '首页上限应为 5')
    assert(
      guest.items.some((it) => it.id === 'seed-major-safety'),
      `游客应看到红色公开种子：${JSON.stringify(guest.items.map((x) => x.id))}`,
    )
    assert(
      guest.items.some((it) => it.id === 'seed-major-milestone'),
      `游客应看到蓝色公开种子：${JSON.stringify(guest.items.map((x) => x.id))}`,
    )
    const guestAllRaw = await fetch(`${base}/api/major-events?all=1`).then((r) => r.text())
    assert(
      !guestAllRaw.includes('seed-major-warning') &&
        !guestAllRaw.includes('集团内部共性焊接质量预警'),
      '游客查看全部不应泄漏内部条目',
    )

    // 游客内容接口隔离：列表 / 详情 / 热门 / 评论均无内部条目
    for (const p of [
      '/api/content/news',
      '/api/content/news?category=%E5%81%9C%E5%A4%8D%E5%B7%A5',
      '/api/content/practices',
      '/api/content/hot?category=all&windowDays=30',
    ]) {
      const res = await fetch(`${base}${p}`)
      const raw = await res.text()
      assert(res.status === 200, `${p} 应 200，得 ${res.status}`)
      assert(
        !raw.includes('seed-major-warning') && !raw.includes('集团内部共性焊接质量预警'),
        `${p} 不应泄漏内部重大事件`,
      )
    }
    const guestDetail = await api('/api/content/news/seed-major-warning')
    assert(guestDetail.status === 404, `游客读内部原文应 404，得 ${guestDetail.status}`)
    const guestPracticeDetail = await api('/api/content/practices/seed-major-safety')
    assert(guestPracticeDetail.status === 200, '游客应可读公开红色经验原文')
    const guestComments = await api(
      '/api/content/comments?targetType=news&targetId=seed-major-warning',
    )
    assert(
      guestComments.status === 200 &&
        Array.isArray(guestComments.body.items) &&
        guestComments.body.items.length === 0,
      '游客不应读到内部条目的评论',
    )

    // 2) 登录后包含 internal，排序红 > 黄 > 蓝，跳转链接正确
    const viewerList = await api('/api/major-events', viewer)
    assert(viewerList.status === 200, `登录用户 major-events 应 200，得 ${viewerList.status}`)
    const vItems = viewerList.body.items as Array<{
      id: string
      level: string
      visibility: string
      href: string
    }>
    const warn = vItems.find((it) => it.id === 'seed-major-warning')
    assert(
      warn && warn.visibility === 'internal' && warn.level === 'group_warning',
      `登录用户应看到内部黄色预警，得 ${JSON.stringify(warn)}`,
    )
    const rank: Record<string, number> = { safety: 0, group_warning: 1, milestone: 2 }
    for (let i = 1; i < vItems.length; i++) {
      assert(
        rank[vItems[i - 1].level] <= rank[vItems[i].level],
        `排序应红>黄>蓝：${JSON.stringify(vItems.map((x) => x.level))}`,
      )
    }
    const idxSafety = vItems.findIndex((it) => it.id === 'seed-major-safety')
    const idxWarn = vItems.findIndex((it) => it.id === 'seed-major-warning')
    const idxMilestone = vItems.findIndex((it) => it.id === 'seed-major-milestone')
    assert(
      idxSafety >= 0 && idxWarn > idxSafety && idxMilestone > idxWarn,
      `三条种子应按红→黄→蓝排序：${JSON.stringify(vItems.map((x) => x.id))}`,
    )
    assert(
      vItems.find((it) => it.id === 'seed-major-safety')?.href ===
        '/knowledge/experience/seed-major-safety',
      '红色经验种子应跳转经验详情',
    )
    assert(
      vItems.find((it) => it.id === 'seed-major-warning')?.href ===
        '/knowledge/peers/seed-major-warning',
      '黄色新闻种子应跳转同行详情',
    )
    assert(
      vItems.find((it) => it.id === 'seed-major-milestone')?.href ===
        '/knowledge/peers/seed-major-milestone',
      '蓝色新闻种子应跳转同行详情',
    )
    const viewerDetail = await api('/api/content/news/seed-major-warning', viewer)
    assert(
      viewerDetail.status === 200 && viewerDetail.body.item?.id === 'seed-major-warning',
      '登录用户应可读内部条目原文',
    )

    // 3) 非审核身份（含游客/普通用户/投稿人/造价/后台管理员）维护接口 403
    const forbiddenRoles: Array<[string, string]> = [
      ['游客', ''],
      ['普通用户', viewer],
      ['投稿人', contributor],
      ['造价授权', cost],
      ['后台管理员', admin],
    ]
    for (const [label, jar] of forbiddenRoles) {
      const g = await api('/api/admin/major-events', jar || undefined)
      assert(g.status === 403, `${label} GET /api/admin/major-events 应 403，得 ${g.status}`)
      const p = await api('/api/admin/major-events/news/seed-major-milestone', jar || undefined, {
        method: 'PUT',
        body: JSON.stringify({ preset: 'expired' }),
      })
      assert(p.status === 403, `${label} PUT major-events 应 403，得 ${p.status}`)
    }
    const adminList = await api('/api/admin/major-events', reviewer)
    assert(
      adminList.status === 200 && Array.isArray(adminList.body.items),
      `审核员读取应 200，得 ${adminList.status}`,
    )
    const adminMilestone = adminList.body.items.find(
      (it: { type: string; id: string }) => it.type === 'news' && it.id === 'seed-major-milestone',
    )
    assert(
      adminMilestone?.majorEvent?.preset === '30d' &&
        adminMilestone?.majorEvent?.active === true,
      `后台应回显蓝色种子 30d 且生效：${JSON.stringify(adminMilestone?.majorEvent)}`,
    )
    assert(
      typeof adminList.body.activeCount === 'number' && adminList.body.activeCount >= 3,
      `初始生效数应 >=3，得 ${adminList.body.activeCount}`,
    )

    // 4) 设为已过期：首页与查看全部撤下、原文保留、后台回显 expired、审计留痕
    const expire = await api('/api/admin/major-events/news/seed-major-milestone', reviewer, {
      method: 'PUT',
      body: JSON.stringify({ preset: 'expired' }),
    })
    assert(
      expire.status === 200 && expire.body.ok === true,
      `设为已过期失败 ${expire.status} ${JSON.stringify(expire.body)}`,
    )
    assert(
      expire.body.item?.majorEvent?.preset === 'expired' &&
        expire.body.item?.majorEvent?.expired === true &&
        expire.body.item?.majorEvent?.enabled === true &&
        expire.body.item?.majorEvent?.active === false,
      `过期回显不符：${JSON.stringify(expire.body.item?.majorEvent)}`,
    )
    const publicAfterExpire = await api('/api/major-events')
    assert(
      !publicAfterExpire.body.items.some((it: { id: string }) => it.id === 'seed-major-milestone'),
      '已过期条目不应出现在首页',
    )
    const publicAllAfterExpire = await api('/api/major-events?all=1')
    assert(
      !publicAllAfterExpire.body.items.some(
        (it: { id: string }) => it.id === 'seed-major-milestone',
      ),
      '查看全部也不应出现已过期条目',
    )
    const originalAfterExpire = await api('/api/content/news/seed-major-milestone')
    assert(
      originalAfterExpire.status === 200 &&
        originalAfterExpire.body.item?.id === 'seed-major-milestone',
      '设为过期后原文应保留可读',
    )
    const audit = await api('/api/admin/audit?limit=30', reviewer)
    const auditHit = (audit.body.items || []).find(
      (a: {
        action: string
        actorId: string
        detail: { id?: string; preset?: string; type?: string }
      }) =>
        a.action === 'major_event_update' &&
        a.actorId === 'demo:demo_reviewer' &&
        a.detail.id === 'seed-major-milestone' &&
        a.detail.preset === 'expired',
    )
    assert(
      Boolean(auditHit),
      `审计应记录 major_event_update，得 ${JSON.stringify((audit.body.items || []).slice(0, 5))}`,
    )

    // 恢复为 7d：重新出现在首页且后台档位回显 7d；再恢复 30d 种子形态
    const restore7 = await api('/api/admin/major-events/news/seed-major-milestone', reviewer, {
      method: 'PUT',
      body: JSON.stringify({ preset: '7d' }),
    })
    assert(
      restore7.status === 200 &&
        restore7.body.item?.majorEvent?.preset === '7d' &&
        restore7.body.item?.majorEvent?.active === true,
      `恢复 7d 失败 ${JSON.stringify(restore7.body)}`,
    )
    const publicAfterRestore = await api('/api/major-events')
    assert(
      publicAfterRestore.body.items.some(
        (it: { id: string }) => it.id === 'seed-major-milestone',
      ),
      '恢复有效期后应重新出现在首页',
    )
    const restore30 = await api('/api/admin/major-events/news/seed-major-milestone', reviewer, {
      method: 'PUT',
      body: JSON.stringify({ preset: '30d' }),
    })
    assert(
      restore30.status === 200 && restore30.body.item?.majorEvent?.preset === '30d',
      '恢复 30d 失败',
    )

    // 5) 自定义日期 + 级别/可见范围修改，刷新后回显持久化；非法日期 400
    const customFuture = new Date(Date.now() + 20 * 86400000).toISOString().slice(0, 10)
    const custom = await api('/api/admin/major-events/news/seed-major-milestone', reviewer, {
      method: 'PUT',
      body: JSON.stringify({
        preset: 'custom',
        expiresAt: customFuture,
        level: 'safety',
        visibility: 'internal',
      }),
    })
    assert(
      custom.status === 200 &&
        custom.body.item?.majorEvent?.preset === 'custom' &&
        custom.body.item?.majorEvent?.level === 'safety' &&
        custom.body.item?.majorEvent?.visibility === 'internal',
      `自定义日期/级别/可见范围修改失败 ${custom.status} ${JSON.stringify(custom.body)}`,
    )
    const relist = await api('/api/admin/major-events', reviewer)
    const persisted = relist.body.items.find(
      (it: { type: string; id: string }) => it.type === 'news' && it.id === 'seed-major-milestone',
    )
    assert(
      persisted?.majorEvent?.preset === 'custom' &&
        persisted?.majorEvent?.level === 'safety' &&
        persisted?.majorEvent?.visibility === 'internal',
      `刷新后回显不符：${JSON.stringify(persisted?.majorEvent)}`,
    )
    const guestAfterInternalCustom = await fetch(`${base}/api/major-events`).then((r) => r.text())
    assert(
      !guestAfterInternalCustom.includes('seed-major-milestone') &&
        !guestAfterInternalCustom.includes('穹顶吊装节点'),
      '切换仅内部可见后游客不应再看到该条目',
    )
    const badDate = await api('/api/admin/major-events/news/seed-major-milestone', reviewer, {
      method: 'PUT',
      body: JSON.stringify({ preset: 'custom', expiresAt: '2026-13-45' }),
    })
    assert(badDate.status === 400, `非法日期应 400，得 ${badDate.status}`)
    const restorePublic = await api(
      '/api/admin/major-events/news/seed-major-milestone',
      reviewer,
      {
        method: 'PUT',
        body: JSON.stringify({
          preset: '30d',
          level: 'milestone',
          visibility: 'public',
        }),
      },
    )
    assert(
      restorePublic.status === 200 &&
        restorePublic.body.item?.majorEvent?.preset === '30d' &&
        restorePublic.body.item?.majorEvent?.level === 'milestone' &&
        restorePublic.body.item?.majorEvent?.visibility === 'public',
      '恢复公开蓝色种子失败',
    )

    // 6) 切换仅内部可见：游客首页/详情立即不可见，登录仍可见；再恢复公开
    const toInternal = await api('/api/admin/major-events/news/seed-major-milestone', reviewer, {
      method: 'PUT',
      body: JSON.stringify({ visibility: 'internal' }),
    })
    assert(
      toInternal.status === 200 && toInternal.body.item?.majorEvent?.visibility === 'internal',
      '切换 internal 失败',
    )
    const guestAfterInternal = await fetch(`${base}/api/major-events`).then((r) => r.text())
    assert(
      !guestAfterInternal.includes('seed-major-milestone') &&
        !guestAfterInternal.includes('穹顶吊装节点'),
      'internal 后游客首页/全部不应出现',
    )
    const guestDetailInternal = await api('/api/content/news/seed-major-milestone')
    assert(
      guestDetailInternal.status === 404,
      `internal 后游客原文应 404，得 ${guestDetailInternal.status}`,
    )
    const viewerAfterInternal = await api('/api/major-events', viewer)
    assert(
      viewerAfterInternal.body.items.some(
        (it: { id: string }) => it.id === 'seed-major-milestone',
      ),
      'internal 后登录用户仍应看到',
    )
    const backPublic = await api('/api/admin/major-events/news/seed-major-milestone', reviewer, {
      method: 'PUT',
      body: JSON.stringify({ visibility: 'public' }),
    })
    assert(
      backPublic.status === 200 && backPublic.body.item?.majorEvent?.visibility === 'public',
      '恢复公开失败',
    )

    // 7) 取消置顶不删原文；置顶但到期缺失/已过期时自动按 7d 补齐
    const unpin = await api('/api/admin/major-events/news/seed-major-milestone', reviewer, {
      method: 'PUT',
      body: JSON.stringify({ enabled: false }),
    })
    assert(
      unpin.status === 200 &&
        unpin.body.item?.majorEvent?.enabled === false &&
        unpin.body.item?.majorEvent?.active === false,
      '取消置顶失败',
    )
    const publicAfterUnpin = await api('/api/major-events')
    assert(
      !publicAfterUnpin.body.items.some((it: { id: string }) => it.id === 'seed-major-milestone'),
      '取消置顶后首页不应展示',
    )
    const originalAfterUnpin = await api('/api/content/news/seed-major-milestone')
    assert(originalAfterUnpin.status === 200, '取消置顶不删除原文')
    const expireUnpinned = await api('/api/admin/major-events/news/seed-major-milestone', reviewer, {
      method: 'PUT',
      body: JSON.stringify({ preset: 'expired' }),
    })
    assert(
      expireUnpinned.status === 200 && expireUnpinned.body.item?.majorEvent?.expired === true,
      '未置顶条目设为过期失败',
    )
    const repin = await api('/api/admin/major-events/news/seed-major-milestone', reviewer, {
      method: 'PUT',
      body: JSON.stringify({ enabled: true }),
    })
    assert(
      repin.status === 200 &&
        repin.body.item?.majorEvent?.enabled === true &&
        repin.body.item?.majorEvent?.preset === '7d' &&
        repin.body.item?.majorEvent?.active === true,
      `置顶缺有效期应自动补 7d：${JSON.stringify(repin.body.item?.majorEvent)}`,
    )
    const restoreSeed = await api('/api/admin/major-events/news/seed-major-milestone', reviewer, {
      method: 'PUT',
      body: JSON.stringify({ preset: '30d' }),
    })
    assert(restoreSeed.status === 200, '恢复种子 30d 失败')

    // 8) 生效上限 5 条：补足至 5 条后第 6 条应 409 MAJOR_EVENT_LIMIT
    const listForCap = await api('/api/admin/major-events', reviewer)
    type CapItem = {
      type: 'news' | 'practice'
      id: string
      majorEvent: { active: boolean; enabled: boolean }
    }
    const capItems = listForCap.body.items as CapItem[]
    const activeSet = new Set(
      capItems
        .filter((it) => it.majorEvent.active)
        .map((it) => `${it.type}:${it.id}`),
    )
    const picked: Array<{ type: 'news' | 'practice'; id: string }> = []
    for (const it of capItems) {
      if (activeSet.size + picked.length >= 5) break
      if (!it.majorEvent.active && !it.majorEvent.enabled) {
        picked.push({ type: it.type, id: it.id })
      }
    }
    assert(
      activeSet.size + picked.length === 5,
      `可置顶条目不足：当前生效 ${activeSet.size}，候选 ${picked.length}`,
    )
    for (const p of picked) {
      const r = await api(`/api/admin/major-events/${p.type}/${p.id}`, reviewer, {
        method: 'PUT',
        body: JSON.stringify({ enabled: true, preset: '7d' }),
      })
      assert(
        r.status === 200 && r.body.item?.majorEvent?.active === true,
        `补充置顶失败 ${p.type}/${p.id}: ${r.status} ${JSON.stringify(r.body)}`,
      )
    }
    const listAtCap = await api('/api/admin/major-events', reviewer)
    assert(
      listAtCap.body.activeCount === 5,
      `生效数应为 5，得 ${listAtCap.body.activeCount}`,
    )
    const sixth = (listAtCap.body.items as CapItem[]).find(
      (it) => !it.majorEvent.active && !it.majorEvent.enabled,
    )
    assert(sixth, '应存在第 6 条候选')
    const overflow = await api(
      `/api/admin/major-events/${sixth!.type}/${sixth!.id}`,
      reviewer,
      {
        method: 'PUT',
        body: JSON.stringify({ enabled: true, preset: '7d' }),
      },
    )
    assert(
      overflow.status === 409 &&
        overflow.body?.code === 'MAJOR_EVENT_LIMIT' &&
        overflow.body?.activeCount === 5 &&
        overflow.body?.maxActive === 5,
      `超过上限应 409 MAJOR_EVENT_LIMIT，得 ${overflow.status} ${JSON.stringify(overflow.body)}`,
    )
    for (const p of picked) {
      const r = await api(`/api/admin/major-events/${p.type}/${p.id}`, reviewer, {
        method: 'PUT',
        body: JSON.stringify({ enabled: false, expiresAt: null }),
      })
      assert(r.status === 200, `清理临时置顶失败 ${p.type}/${p.id}: ${r.status}`)
    }

    // 9) 全部关闭：游客与登录用户公开列表均为空，原文仍可读；随后恢复三条示例种子
    const listBeforeDisable = await api('/api/admin/major-events', reviewer)
    for (const it of listBeforeDisable.body.items as CapItem[]) {
      if (!it.majorEvent.enabled) continue
      const r = await api(`/api/admin/major-events/${it.type}/${it.id}`, reviewer, {
        method: 'PUT',
        body: JSON.stringify({ enabled: false }),
      })
      assert(r.status === 200, `关闭 ${it.type}/${it.id} 失败 ${r.status}`)
    }
    const guestEmptyRes = await fetch(`${base}/api/major-events`)
    const guestEmpty = (await guestEmptyRes.json()) as { items?: unknown[] }
    assert(
      guestEmptyRes.status === 200 &&
        Array.isArray(guestEmpty.items) &&
        guestEmpty.items.length === 0,
      `全部关闭后游客列表应为 []，得 ${JSON.stringify(guestEmpty.items)}`,
    )
    const guestAllEmpty = await api('/api/major-events?all=1')
    assert(
      Array.isArray(guestAllEmpty.body.items) && guestAllEmpty.body.items.length === 0,
      '全部关闭后查看全部应为 []',
    )
    const viewerEmpty = await api('/api/major-events', viewer)
    assert(
      Array.isArray(viewerEmpty.body.items) && viewerEmpty.body.items.length === 0,
      '全部关闭后登录用户列表也应为 []',
    )
    const originalKept = await api('/api/content/news/seed-major-milestone')
    assert(
      originalKept.status === 200 && originalKept.body.item?.id === 'seed-major-milestone',
      '全部关闭后原文应仍保留',
    )

    const restores: Array<{
      type: 'news' | 'practice'
      id: string
      body: Record<string, unknown>
    }> = [
      {
        type: 'practice',
        id: 'seed-major-safety',
        body: { enabled: true, level: 'safety', visibility: 'public', preset: '30d' },
      },
      {
        type: 'news',
        id: 'seed-major-warning',
        body: { enabled: true, level: 'group_warning', visibility: 'internal', preset: '15d' },
      },
      {
        type: 'news',
        id: 'seed-major-milestone',
        body: { enabled: true, level: 'milestone', visibility: 'public', preset: '30d' },
      },
    ]
    for (const r of restores) {
      const res = await api(`/api/admin/major-events/${r.type}/${r.id}`, reviewer, {
        method: 'PUT',
        body: JSON.stringify(r.body),
      })
      assert(
        res.status === 200 && res.body.item?.majorEvent?.active === true,
        `恢复种子 ${r.id} 失败 ${res.status} ${JSON.stringify(res.body)}`,
      )
    }
    const guestFinal = await api('/api/major-events')
    const finalIds = (guestFinal.body.items || []).map((it: { id: string }) => it.id)
    assert(
      finalIds.includes('seed-major-safety') &&
        finalIds.includes('seed-major-milestone') &&
        !finalIds.includes('seed-major-warning'),
      `恢复后游客列表应含红/蓝且不含黄：${JSON.stringify(finalIds)}`,
    )
  })

  await check('规划升级·模板/校验/草稿/发布/实绩覆盖与权限', async () => {
    const admin = await login('demo_admin')
    const reviewer = await login('demo_reviewer')
    const cost = await login('demo_cost')
    const ts = Date.now()
    const baseBatch = `PLANS-BASE-${ts}`
    const importBatch = `PLANS-IMPORT-${ts}`

    type PlanRowRec = Record<string, unknown> & { year: number; kind: string }
    type PlanGroupRec = Record<string, unknown> & {
      id: string
      label?: string
      years: PlanRowRec[]
      approvalHistory?: unknown[]
    }
    type PlansBodyRec = {
      cutoffYear?: number
      actualCutoffYear?: number
      actualAsOf?: string
      snapshotBatch?: string
      groups?: PlanGroupRec[]
      years?: number[]
    }
    const groupOf = (body: PlansBodyRec, id: string) =>
      (body.groups || []).find((g) => g.id === id)
    const rowOf = (body: PlansBodyRec, id: string, year: number) =>
      (groupOf(body, id)?.years || []).find((r) => Number(r.year) === year)

    // 1) 三权隔离：审核/造价角色对模板、导入、保存、发布均 403
    for (const [label, jar] of [
      ['内容审核', reviewer],
      ['造价授权', cost],
    ] as const) {
      const tpl = await api('/api/admin/catalog/plans/template?scope=global', jar)
      assert(tpl.status === 403, `${label}下载规划模板期望 403 得 ${tpl.status}`)
      const imp = await api('/api/admin/catalog/plans/import-csv', jar, {
        method: 'POST',
        body: JSON.stringify({ scope: 'global', csvText: 'x' }),
      })
      assert(imp.status === 403, `${label}导入规划 CSV 期望 403 得 ${imp.status}`)
      const put = await api('/api/admin/catalog/plans', jar, {
        method: 'PUT',
        body: JSON.stringify({ items: [] }),
      })
      assert(put.status === 403, `${label}保存规划草稿期望 403 得 ${put.status}`)
      const pub = await api('/api/admin/catalog/plans/publish', jar, {
        method: 'POST',
        body: JSON.stringify({ note: 'x' }),
      })
      assert(pub.status === 403, `${label}发布规划期望 403 得 ${pub.status}`)
    }
    const badScopeTpl = await api('/api/admin/catalog/plans/template?scope=bad', admin)
    assert(
      badScopeTpl.status === 400 && badScopeTpl.body?.code === 'BAD_SCOPE',
      `非法 scope 模板期望 400 BAD_SCOPE，得 ${badScopeTpl.status} ${JSON.stringify(badScopeTpl.body)}`,
    )

    // 2) 模板下载：默认 .xlsx（双 Sheet：数据 + 列名说明），保留 ?format=csv；三组独立表头；global 绝不含核准/储备列
    const rawTpl = async (scope: string, query = '') => {
      const res = await fetch(`${base}/api/admin/catalog/plans/template?scope=${scope}${query}`, {
        headers: { Cookie: admin },
      })
      const buf = Buffer.from(await res.arrayBuffer())
      return { res, buf }
    }
    const readWb = (buf: Buffer) => XLSX.read(buf, { type: 'buffer' })
    const sheetRows = (wb: XLSX.WorkBook, name: string) =>
      XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[name], { header: 1, raw: true, defval: '' })

    const gTplRaw = await rawTpl('global')
    assert(gTplRaw.res.status === 200, `global 模板期望 200 得 ${gTplRaw.res.status}`)
    assert(
      String(gTplRaw.res.headers.get('content-type') || '').includes(
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      ),
      `global 模板 Content-Type 应为 xlsx，得 ${gTplRaw.res.headers.get('content-type')}`,
    )
    assert(
      String(gTplRaw.res.headers.get('content-disposition') || '').includes('plans-global-2026.xlsx'),
      `global 模板附件名异常：${gTplRaw.res.headers.get('content-disposition')}`,
    )
    assert(
      String(gTplRaw.res.headers.get('x-plans-scope') || '') === 'global' &&
        String(gTplRaw.res.headers.get('x-plans-cutoff-year') || '') === '2026',
      'global 模板响应头 X-Plans-* 异常',
    )
    assert(
      gTplRaw.buf.length > 4 && gTplRaw.buf[0] === 0x50 && gTplRaw.buf[1] === 0x4b,
      'global xlsx 模板魔数应为 ZIP/PK',
    )
    const gWb = readWb(gTplRaw.buf)
    assert(
      gWb.SheetNames.join(',') === '数据,列名说明',
      `global xlsx 应含双 Sheet「数据」「列名说明」，得 ${gWb.SheetNames.join(',')}`,
    )
    const gDataRows = sheetRows(gWb, '数据')
    const gHeader = (gDataRows[0] || []).map((x) => String(x))
    assert(
      gHeader.join(',') === 'kind,year,startCount,startGw,commissionCount,commissionGw,missingReason',
      `global xlsx 数据表头不符：${gHeader.join(',')}`,
    )
    assert(
      gDataRows.length === 6 &&
        String(gDataRows[1]?.[0]) === 'forecast' &&
        Number(gDataRows[1]?.[1]) === 2027,
      `global xlsx 应含 2027-2031 五年预测行，得 ${gDataRows.length - 1} 行`,
    )
    const gGuideRows = sheetRows(gWb, '列名说明')
    assert(
      (gGuideRows[0] || []).map((x) => String(x)).join(',') ===
        '列名,中文含义,适用范围,必填 / 选填,单位,填写说明' && gGuideRows.length === 9,
      `global xlsx 列名说明 Sheet 异常：${JSON.stringify(gGuideRows.slice(0, 2))}`,
    )
    const gWbAllText = `${JSON.stringify(gDataRows)} ${JSON.stringify(gGuideRows)}`
    assert(
      !/approval|reserve|核准/i.test(gWbAllText),
      `global xlsx 模板（含列名说明）不应出现核准/储备字样：${gWbAllText.slice(0, 220)}`,
    )

    const gCsvRaw = await rawTpl('global', '&format=csv')
    const globalTpl = gCsvRaw.buf.toString('utf8')
    assert(
      gCsvRaw.res.status === 200 &&
        String(gCsvRaw.res.headers.get('content-type') || '').includes('text/csv') &&
        String(gCsvRaw.res.headers.get('content-disposition') || '').includes('plans-global-2026.csv'),
      `global ?format=csv 兼容异常：${gCsvRaw.res.status} ${gCsvRaw.res.headers.get('content-type')}`,
    )
    const globalLines = globalTpl.split('\n')
    assert(
      globalLines[0] === 'kind,year,startCount,startGw,commissionCount,commissionGw,missingReason',
      `global CSV 模板表头不符：${globalLines[0]}`,
    )
    assert(
      !/approval|reserve|核准/i.test(globalTpl),
      `global CSV 模板不应出现核准/储备字样：${globalTpl.slice(0, 200)}`,
    )
    assert(
      globalLines.length === 6 && globalLines[1].startsWith('forecast,2027,'),
      `global CSV 模板应含 2027-2031 五年预测行，得 ${globalLines.length - 1} 行`,
    )

    const badFmt = await api('/api/admin/catalog/plans/template?scope=global&format=pdf', admin)
    assert(
      badFmt.status === 400 && badFmt.body?.code === 'BAD_FORMAT',
      `非法 format 期望 400 BAD_FORMAT，得 ${badFmt.status} ${JSON.stringify(badFmt.body)}`,
    )

    const chinaTplRaw = await rawTpl('china')
    const chinaWb = readWb(chinaTplRaw.buf)
    const chinaDataRows = sheetRows(chinaWb, '数据')
    assert(
      chinaTplRaw.res.status === 200 &&
        chinaWb.SheetNames.join(',') === '数据,列名说明' &&
        (chinaDataRows[0] || []).map(String).join(',') ===
          'kind,year,approvedCount,approvedGw,startCount,startGw,commissionCount,commissionGw,missingReason',
      `china xlsx 模板异常：${JSON.stringify(chinaDataRows[0])}`,
    )
    const chinaDataText = chinaDataRows.map((r) => (r as unknown[]).map(String).join(',')).join('\n')
    assert(
      chinaDataText.includes('forecast,2027,') &&
        chinaDataText.includes('approval,2022,') &&
        chinaDataText.includes('approval,2026,'),
      `china xlsx 应含未来预测与 2022-2026 历史核准行：${chinaDataText.slice(0, 260)}`,
    )
    const chinaGuideRows = sheetRows(chinaWb, '列名说明')
    assert(
      chinaGuideRows.length === 11,
      `china xlsx 列名说明应含 9 列说明 + 表头 + 说明行，得 ${chinaGuideRows.length}`,
    )
    const chinaCsvRaw = await rawTpl('china', '&format=csv')
    const chinaCsvTpl = chinaCsvRaw.buf.toString('utf8')
    assert(
      chinaCsvRaw.res.status === 200 &&
        chinaCsvTpl.split('\n')[0] ===
          'kind,year,approvedCount,approvedGw,startCount,startGw,commissionCount,commissionGw,missingReason',
      `china CSV 模板表头不符：${chinaCsvTpl.split('\n')[0]}`,
    )
    assert(
      chinaCsvTpl.includes('forecast,2027,') &&
        chinaCsvTpl.includes('\napproval,2022,') &&
        chinaCsvTpl.includes('\napproval,2026,'),
      `china CSV 模板应含未来预测与 2022-2026 历史核准行：${chinaCsvTpl.slice(0, 260)}`,
    )

    const cgnTplRaw = await rawTpl('cgn')
    const cgnWb = readWb(cgnTplRaw.buf)
    const cgnDataRows = sheetRows(cgnWb, '数据')
    const cgnDataText = cgnDataRows.map((r) => (r as unknown[]).map(String).join(',')).join('\n')
    assert(
      cgnTplRaw.res.status === 200 &&
        cgnWb.SheetNames.join(',') === '数据,列名说明' &&
        cgnDataText.includes('approval,2026,') &&
        cgnDataText.includes('forecast,2027,'),
      `cgn xlsx 模板内容异常：${cgnDataText.slice(0, 200)}`,
    )

    const tplJson = await api('/api/admin/catalog/plans/template?scope=china&format=json', admin)
    const tplJsonXlsx = Buffer.from(String(tplJson.body.xlsxBase64 || ''), 'base64')
    const tplJsonWb = tplJsonXlsx.length ? readWb(tplJsonXlsx) : null
    assert(
      tplJson.status === 200 &&
        tplJson.body.ok === true &&
        tplJson.body.scope === 'china' &&
        tplJson.body.format === 'xlsx' &&
        tplJson.body.cutoffYear === 2026 &&
        tplJson.body.actualAsOf === '2026-12-19' &&
        tplJson.body.filename === 'plans-china-2026.xlsx' &&
        tplJson.body.csvFilename === 'plans-china-2026.csv' &&
        tplJson.body.csvText === chinaCsvTpl &&
        Array.isArray(tplJson.body.headers) &&
        tplJson.body.headers.length === 9 &&
        Array.isArray(tplJson.body.columns) &&
        tplJson.body.columns.length === 9 &&
        tplJsonWb &&
        tplJsonWb.SheetNames.join(',') === '数据,列名说明' &&
        String(tplJson.body.exampleBanner || '').includes('示例数据'),
      `模板 JSON 格式响应异常：${JSON.stringify({ ...tplJson.body, xlsxBase64: undefined, csvText: undefined })?.slice(0, 260)}`,
    )

    // 3) CSV 严格校验错误码
    const gHead =
      'kind,year,startCount,startGw,commissionCount,commissionGw,missingReason'
    const cHead =
      'kind,year,approvedCount,approvedGw,startCount,startGw,commissionCount,commissionGw,missingReason'
    const gRow = (y: string, sc = '1', sg = '1', cc = '1', cg = '1', reason = '') =>
      `forecast,${y},${sc},${sg},${cc},${cg},${reason}`
    const expectImportError = async (
      label: string,
      body: Record<string, unknown>,
      code: string,
    ) => {
      const r = await api('/api/admin/catalog/plans/import-csv', admin, {
        method: 'POST',
        body: JSON.stringify(body),
      })
      assert(
        r.status === 400 && r.body?.code === code,
        `${label}：期望 400 ${code}，得 ${r.status} ${JSON.stringify(r.body)}`,
      )
    }
    await expectImportError('空 CSV', { scope: 'global', csvText: '' }, 'EMPTY_CSV')
    await expectImportError(
      '仅表头 CSV',
      { scope: 'global', csvText: `${gHead}\n` },
      'EMPTY_CSV',
    )
    await expectImportError(
      '缺列',
      {
        scope: 'global',
        csvText:
          'kind,year,startCount,startGw,commissionCount,commissionGw\nforecast,2027,1,1,1,1',
      },
      'BAD_CSV_HEADER',
    )
    await expectImportError(
      'global 含核准列',
      {
        scope: 'global',
        csvText: `${cHead}\nforecast,2027,1,1,1,1,1,1,`,
      },
      'GLOBAL_APPROVAL_FORBIDDEN',
    )
    await expectImportError(
      'global kind=approval',
      {
        scope: 'global',
        csvText: `${gHead}\napproval,2026,1,1,1,1,`,
      },
      'GLOBAL_APPROVAL_FORBIDDEN',
    )
    await expectImportError(
      '非法 kind',
      { scope: 'global', csvText: `${gHead}\ndraft,2027,1,1,1,1,` },
      'BAD_KIND',
    )
    await expectImportError(
      '非法年份',
      { scope: 'global', csvText: `${gHead}\n${gRow('27')}` },
      'BAD_YEAR',
    )
    await expectImportError(
      '负数值',
      { scope: 'global', csvText: `${gHead}\n${gRow('2027', '-1')}` },
      'NEGATIVE_VALUE',
    )
    await expectImportError(
      '台数小数',
      { scope: 'global', csvText: `${gHead}\n${gRow('2027', '1.5')}` },
      'BAD_NUMBER',
    )
    await expectImportError(
      '非数字',
      { scope: 'global', csvText: `${gHead}\n${gRow('2027', 'abc')}` },
      'BAD_NUMBER',
    )
    await expectImportError(
      '缺失必填值',
      { scope: 'global', csvText: `${gHead}\n${gRow('2027', '')}` },
      'MISSING_VALUE',
    )
    await expectImportError(
      'missingReason 超长',
      { scope: 'global', csvText: `${gHead}\n${gRow('2027', '1', '1', '1', '1', 'x'.repeat(201))}` },
      'TOO_LONG',
    )
    await expectImportError(
      '重复年度行',
      { scope: 'global', csvText: `${gHead}\n${gRow('2027')}\n${gRow('2027')}` },
      'DUPLICATE_ROW',
    )
    await expectImportError(
      '字段数不符',
      { scope: 'global', csvText: `${gHead}\nforecast,2027,1,1,1` },
      'BAD_ROW_FIELDS',
    )
    await expectImportError(
      'china 未来年份核准',
      { scope: 'china', csvText: `${cHead}\napproval,2027,1,1,,,,,示例` },
      'BAD_YEAR',
    )
    await expectImportError(
      '核准行填写施工列',
      { scope: 'china', csvText: `${cHead}\napproval,2026,1,1,1,1,1,1,示例` },
      'BAD_ROW_FIELDS',
    )
    await expectImportError(
      '非法 scope',
      { scope: 'bogus', csvText: `${gHead}\n${gRow('2027')}` },
      'BAD_SCOPE',
    )

    // 3b) Excel 上传（.xlsx / .xls）严格校验与损坏文件 400
    const makeXlsxBuf = (
      rows: unknown[][],
      bookType: 'xlsx' | 'biff8' = 'xlsx',
      extraSheets?: Array<[string, unknown[][]]>,
    ) => {
      const wb = XLSX.utils.book_new()
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), '数据')
      for (const [name, aoa] of extraSheets || []) {
        XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), name)
      }
      const out = XLSX.write(wb, { type: 'buffer', bookType }) as Buffer
      return Buffer.isBuffer(out) ? out : Buffer.from(out as ArrayBuffer)
    }
    const importPlansFile = (
      scope: string,
      fileName: string,
      buf: Buffer,
      fileType = '',
      extra: Record<string, unknown> = {},
    ) =>
      api('/api/admin/catalog/plans/import-csv', admin, {
        method: 'POST',
        body: JSON.stringify({
          scope,
          fileName,
          fileBase64: buf.toString('base64'),
          fileType,
          ...extra,
        }),
      })
    const expectFileError = async (
      label: string,
      body: Record<string, unknown>,
      code: string,
    ) => {
      const r = await api('/api/admin/catalog/plans/import-csv', admin, {
        method: 'POST',
        body: JSON.stringify(body),
      })
      assert(
        r.status === 400 && r.body?.code === code,
        `${label}：期望 400 ${code}，得 ${r.status} ${JSON.stringify(r.body)}`,
      )
    }
    const cHeader =
      'kind,year,approvedCount,approvedGw,startCount,startGw,commissionCount,commissionGw,missingReason'
    const brokenBase64 = Buffer.from('this is definitely not an excel workbook').toString('base64')
    await expectFileError(
      '损坏 .xlsx 文件',
      { scope: 'global', fileName: 'broken.xlsx', fileBase64: brokenBase64 },
      'BAD_FILE_FORMAT',
    )
    await expectFileError(
      '损坏 .xls 文件',
      { scope: 'global', fileName: 'broken.xls', fileBase64: brokenBase64 },
      'BAD_FILE_FORMAT',
    )
    await expectFileError(
      '不支持的扩展名 .pdf',
      {
        scope: 'global',
        fileName: 'plans.pdf',
        fileBase64: makeXlsxBuf([gHead.split(','), ['forecast', 2027, 1, 1, 1, 1, '']]).toString(
          'base64',
        ),
      },
      'BAD_FILE_FORMAT',
    )
    await expectFileError(
      '非法 base64',
      { scope: 'global', fileName: 'bad.xlsx', fileBase64: '@@@not-base64@@@' },
      'BAD_BASE64',
    )
    await expectFileError(
      '文件超过 1MB 上限',
      {
        scope: 'global',
        fileName: 'too-big.xlsx',
        fileBase64: Buffer.alloc(1_000_001, 0x41).toString('base64'),
      },
      'FILE_TOO_LARGE',
    )
    await expectFileError(
      'Excel 只有表头',
      {
        scope: 'global',
        fileName: 'header-only.xlsx',
        fileBase64: makeXlsxBuf([gHead.split(',')]).toString('base64'),
      },
      'EMPTY_CSV',
    )
    await expectFileError(
      'Excel 超过 500 行',
      {
        scope: 'global',
        fileName: 'too-many-rows.xlsx',
        fileBase64: makeXlsxBuf([
          gHead.split(','),
          ...Array.from({ length: 501 }, () => ['forecast', 2027, 1, 1, 1, 1, '']),
        ]).toString('base64'),
      },
      'TOO_MANY_ROWS',
    )
    await expectFileError(
      'global Excel 含核准列',
      {
        scope: 'global',
        fileName: 'global-approval-cols.xlsx',
        fileBase64: makeXlsxBuf([
          cHeader.split(','),
          ['forecast', 2027, 1, 1, 1, 1, 1, 1, ''],
        ]).toString('base64'),
      },
      'GLOBAL_APPROVAL_FORBIDDEN',
    )
    await expectFileError(
      'global Excel kind=approval',
      {
        scope: 'global',
        fileName: 'global-approval-row.xlsx',
        fileBase64: makeXlsxBuf([
          gHead.split(','),
          ['approval', 2026, 1, 1, 1, 1, ''],
        ]).toString('base64'),
      },
      'GLOBAL_APPROVAL_FORBIDDEN',
    )
    await expectFileError(
      'Excel 负数',
      {
        scope: 'global',
        fileName: 'negative.xlsx',
        fileBase64: makeXlsxBuf([
          gHead.split(','),
          ['forecast', 2027, -1, 1, 1, 1, ''],
        ]).toString('base64'),
      },
      'NEGATIVE_VALUE',
    )
    await expectFileError(
      'Excel 非法年份',
      {
        scope: 'global',
        fileName: 'bad-year.xlsx',
        fileBase64: makeXlsxBuf([
          gHead.split(','),
          ['forecast', 27, 1, 1, 1, 1, ''],
        ]).toString('base64'),
      },
      'BAD_YEAR',
    )

    const noDraftAfterBad = await api('/api/admin/catalog/plans', admin)
    assert(
      noDraftAfterBad.status === 200 && noDraftAfterBad.body.draft === null,
      '非法 CSV/Excel 导入后不应产生 plans 草稿',
    )

    // 3c) 有效 .xlsx 回传导入（只读第一个数据 Sheet）、.xls 兼容、中文表头别名
    const gTplAoa = gDataRows.map((r) => (r as unknown[]).slice())
    gTplAoa[1] = ['forecast', 2027, 43, 9.9, 3, 3.2, 'Excel 回传测试']
    gTplAoa[3] = ['forecast', 2029, 4, 4.4, 2, 2.2, 'Excel 2029 行']
    const roundtripBuf = makeXlsxBuf(gTplAoa, 'xlsx', [
      ['忽略说明', [['列名', '年份'], ['approval', 2026], ['startCount', 999]]],
    ])
    const impXlsx = await importPlansFile(
      'global',
      'plans-global-2026.xlsx',
      roundtripBuf,
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      { batch: `PLANS-XLSX-${ts}`, source: 'Excel 回传（示例）', isExample: true },
    )
    assert(
      impXlsx.status === 200 &&
        impXlsx.body.ok === true &&
        impXlsx.body.scope === 'global' &&
        impXlsx.body.format === 'xlsx' &&
        impXlsx.body.fileName === 'plans-global-2026.xlsx' &&
        impXlsx.body.forecastCount === 5 &&
        impXlsx.body.approvalCount === 0 &&
        impXlsx.body.importedRows === 5 &&
        impXlsx.body.totalCount === 3,
      `xlsx 回传导入失败 ${impXlsx.status} ${JSON.stringify(impXlsx.body)}`,
    )
    const draftAfterXlsx = await api('/api/admin/catalog/plans', admin)
    const draftXlsxGlobal = (draftAfterXlsx.body?.draft?.items as PlanGroupRec[] | undefined)
      ?.find((g) => g.id === 'global')
      ?.years
    const dx27 = draftXlsxGlobal?.find((r) => Number(r.year) === 2027)
    const dx29 = draftXlsxGlobal?.find((r) => Number(r.year) === 2029)
    assert(
      draftXlsxGlobal?.length === 5 &&
        Number(dx27?.startCount) === 43 &&
        dx27?.missingReason === 'Excel 回传测试' &&
        Number(dx29?.startCount) === 4 &&
        dx29?.missingReason === 'Excel 2029 行',
      `xlsx 导入草稿内容异常：${JSON.stringify({ dx27, dx29 })}`,
    )
    assert(
      Number(rowOf((await api('/api/catalog/plans')).body as PlansBodyRec, 'global', 2027)?.startCount) === 7,
      'xlsx 导入草稿不应替换前台规划数据',
    )

    const xlsAoa = gDataRows.map((r) => (r as unknown[]).slice())
    xlsAoa[2] = ['forecast', 2028, 8, 8.8, 4, 4.4, 'XLS 兼容测试']
    const xlsBuf = makeXlsxBuf(xlsAoa, 'biff8')
    const impXls = await importPlansFile(
      'global',
      'plans-global-2026.xls',
      xlsBuf,
      'application/vnd.ms-excel',
      { batch: `PLANS-XLS-${ts}` },
    )
    assert(
      impXls.status === 200 &&
        impXls.body.ok === true &&
        impXls.body.format === 'xls' &&
        impXls.body.fileName === 'plans-global-2026.xls' &&
        impXls.body.forecastCount === 5 &&
        impXls.body.approvalCount === 0,
      `.xls 导入失败 ${impXls.status} ${JSON.stringify(impXls.body)}`,
    )
    const draftAfterXls = await api('/api/admin/catalog/plans', admin)
    const draftXlsGlobal = (draftAfterXls.body?.draft?.items as PlanGroupRec[] | undefined)
      ?.find((g) => g.id === 'global')
      ?.years
    const dx28 = draftXlsGlobal?.find((r) => Number(r.year) === 2028)
    assert(
      Number(dx28?.startCount) === 8 && dx28?.missingReason === 'XLS 兼容测试',
      `.xls 导入草稿内容异常：${JSON.stringify(dx28)}`,
    )

    const cnHeaderAoa = [
      ['数据类型', '年份', '新开工台数', '新开工装机容量', '商运投产台数', '商运投产装机容量', '备注 / 缺失说明'],
      ['forecast', 2030, 6, 6.6, 3, 3.3, '中文表头测试'],
    ]
    const impCnHeader = await importPlansFile(
      'global',
      'plans-global-cn.xlsx',
      makeXlsxBuf(cnHeaderAoa),
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      { batch: `PLANS-CNHEAD-${ts}` },
    )
    assert(
      impCnHeader.status === 200 &&
        impCnHeader.body.ok === true &&
        impCnHeader.body.forecastCount === 1 &&
        impCnHeader.body.approvalCount === 0 &&
        impCnHeader.body.importedRows === 1,
      `中文表头 xlsx 导入失败 ${impCnHeader.status} ${JSON.stringify(impCnHeader.body)}`,
    )
    const draftAfterCnHeader = await api('/api/admin/catalog/plans', admin)
    const draftCnGlobal = (draftAfterCnHeader.body?.draft?.items as PlanGroupRec[] | undefined)?.find(
      (g) => g.id === 'global',
    )
    const dcn30 = draftCnGlobal?.years.find((r) => Number(r.year) === 2030)
    assert(
      draftCnGlobal?.years.length === 1 &&
        Number(dcn30?.startCount) === 6 &&
        dcn30?.missingReason === '中文表头测试',
      `中文表头 xlsx 导入草稿异常：${JSON.stringify(dcn30)}`,
    )

    // 4) 有效 global CSV：只写草稿，不改前台
    const before = await api('/api/catalog/plans')
    assert(before.status === 200, `公共规划接口异常 ${before.status}`)
    const beforeBody = before.body as PlansBodyRec
    const beforeChina27 = rowOf(beforeBody, 'china', 2027)
    const beforeGlobal27 = rowOf(beforeBody, 'global', 2027)
    const beforeCgn27 = rowOf(beforeBody, 'cgn', 2027)
    assert(
      beforeChina27?.kind === 'forecast' && Number(beforeChina27.startCount) === 5,
      `基线中国 2027 预测异常：${JSON.stringify(beforeChina27)}`,
    )
    assert(
      beforeGlobal27?.kind === 'forecast' && Number(beforeGlobal27.startCount) === 7,
      `基线全球 2027 预测异常：${JSON.stringify(beforeGlobal27)}`,
    )
    assert(
      beforeCgn27?.kind === 'forecast' && Number(beforeCgn27.startCount) === 2,
      `基线中广核 2027 预测异常：${JSON.stringify(beforeCgn27)}`,
    )
    const globalImpCsv = globalTpl
      .split('\n')
      .map((line, i) => (i === 1 ? 'forecast,2027,42,9.9,3,3.2,' : line))
      .join('\n')
    const impGlobal = await api('/api/admin/catalog/plans/import-csv', admin, {
      method: 'POST',
      body: JSON.stringify({
        scope: 'global',
        csvText: globalImpCsv,
        batch: `PLANS-G-${ts}`,
      }),
    })
    assert(
      impGlobal.status === 200 &&
        impGlobal.body.ok === true &&
        impGlobal.body.scope === 'global' &&
        impGlobal.body.forecastCount === 5 &&
        impGlobal.body.approvalCount === 0 &&
        impGlobal.body.importedRows === 5 &&
        impGlobal.body.totalCount === 3,
      `有效 global CSV 导入失败 ${impGlobal.status} ${JSON.stringify(impGlobal.body)}`,
    )
    const draftAfterGlobal = await api('/api/admin/catalog/plans', admin)
    const draftGlobalItems = draftAfterGlobal.body?.draft?.items as PlanGroupRec[] | undefined
    const draftGlobal27 = draftGlobalItems
      ?.find((g) => g.id === 'global')
      ?.years.find((r) => Number(r.year) === 2027)
    assert(
      draftAfterGlobal.status === 200 &&
        Array.isArray(draftGlobalItems) &&
        Number(draftGlobal27?.startCount) === 42,
      `global 导入应写入草稿（2027 startCount 42），得 ${JSON.stringify(draftGlobal27)}`,
    )
    const pubAfterGlobal = await api('/api/catalog/plans')
    assert(
      Number(rowOf(pubAfterGlobal.body as PlansBodyRec, 'global', 2027)?.startCount) === 7,
      '导入 global 草稿不应替换前台规划数据',
    )

    // 5) PUT 原始已发布内容（故意向 global 注入核准字段与 approvalHistory）→ 清洗 → 发布基线批次
    const adminPlans = await api('/api/admin/catalog/plans', admin)
    assert(
      adminPlans.status === 200 && Array.isArray(adminPlans.body.published?.items),
      `读取后台规划失败 ${adminPlans.status}`,
    )
    const schemaRec = adminPlans.body.plansSchema as
      | {
          columns?: Array<{ name: string }>
          byScope?: Record<string, Array<Record<string, unknown>>>
          headers?: Record<string, string[]>
        }
      | undefined
    assert(
      schemaRec &&
        schemaRec.columns?.length === 9 &&
        schemaRec.byScope?.global?.length === 7 &&
        schemaRec.byScope?.china?.length === 9 &&
        schemaRec.byScope?.cgn?.length === 9 &&
        schemaRec.headers?.global?.join(',') === gHead &&
        schemaRec.headers?.china?.join(',') === cHead &&
        schemaRec.byScope.global.every((c) => c.scopeLabel === '全球') &&
        !/approval|reserve|核准|储备/i.test(JSON.stringify(schemaRec.byScope.global)),
      `plansSchema 列名说明应按口径同源（全球 7 列无核准/储备、中国与中广核 9 列）：${JSON.stringify(schemaRec)?.slice(0, 260)}`,
    )
    const publishedItems = JSON.parse(
      JSON.stringify(adminPlans.body.published.items),
    ) as PlanGroupRec[]
    const injected = JSON.parse(JSON.stringify(publishedItems)) as PlanGroupRec[]
    const gGlobalInjected = injected.find((g) => g.id === 'global')
    assert(gGlobalInjected, '已发布 plans 缺少 global 分组')
    gGlobalInjected!.approvalHistory = [
      { year: 2026, approvedCount: 3, approvedGw: 3.3, note: '清洗测试（示例）' },
    ]
    for (const y of gGlobalInjected!.years) {
      if (Number(y.year) === 2027) {
        y.approvedCount = 5
        y.approvedGw = 5.5
      }
    }
    const putBase = await api('/api/admin/catalog/plans', admin, {
      method: 'PUT',
      body: JSON.stringify({
        items: injected,
        batch: baseBatch,
        dataAsOf: '2026-12-19',
        source: '规划 E2E 基线（示例）',
        isExample: true,
      }),
    })
    assert(
      putBase.status === 200 && putBase.body.ok === true && putBase.body.saved === 'draft',
      `保存规划基线草稿失败 ${putBase.status} ${JSON.stringify(putBase.body)}`,
    )
    const draftAfterPut = await api('/api/admin/catalog/plans', admin)
    const putDraftGlobal = (draftAfterPut.body?.draft?.items as PlanGroupRec[] | undefined)?.find(
      (g) => g.id === 'global',
    )
    assert(
      putDraftGlobal &&
        !('approvalHistory' in putDraftGlobal) &&
        putDraftGlobal.years.every(
          (y) => y.approvedCount === null && y.approvedGw === null,
        ),
      `PUT 后草稿 global 应清洗掉核准字段与 approvalHistory：${JSON.stringify(putDraftGlobal)?.slice(0, 220)}`,
    )
    const pubBase = await api('/api/admin/catalog/plans/publish', admin, {
      method: 'POST',
      body: JSON.stringify({ note: '规划 E2E 基线与清洗' }),
    })
    assert(
      pubBase.status === 200 && pubBase.body.ok === true && pubBase.body.meta?.batch === baseBatch,
      `发布规划基线失败 ${pubBase.status} ${JSON.stringify(pubBase.body)}`,
    )
    const afterBase = await api('/api/catalog/plans')
    const afterBaseBody = afterBase.body as PlansBodyRec
    const afterBaseGlobal = groupOf(afterBaseBody, 'global')
    assert(
      afterBase.status === 200 &&
        afterBaseBody.snapshotBatch === baseBatch &&
        Number(rowOf(afterBaseBody, 'global', 2027)?.startCount) === 7 &&
        Number(rowOf(afterBaseBody, 'china', 2027)?.startCount) === 5 &&
        Number(rowOf(afterBaseBody, 'cgn', 2027)?.startCount) === 2,
      `发布基线后前台预测应与基线一致，得 ${JSON.stringify({
        batch: afterBaseBody.snapshotBatch,
        g: rowOf(afterBaseBody, 'global', 2027)?.startCount,
        c: rowOf(afterBaseBody, 'china', 2027)?.startCount,
      })}`,
    )
    assert(
      afterBaseGlobal &&
        !('approvalHistory' in afterBaseGlobal) &&
        !/核准|待开工储备/.test(JSON.stringify(afterBaseGlobal)) &&
        afterBaseGlobal.years.every(
          (y) =>
            y.approvedCount === null &&
            y.approvedGw === null &&
            y.approvalReserveCount === null &&
            y.approvalReserveGw === null,
        ),
      `发布基线后 global 仍应洁净无核准字段：${JSON.stringify(afterBaseGlobal)?.slice(0, 220)}`,
    )

    // 6) 导入 china CSV：含重叠早年预测（应被 CSV 实绩覆盖）+ 未来预测 + 历史核准
    const chinaCsv = [
      cHead,
      'forecast,2026,9,10.5,99,88.5,77,70.25,重叠早年测试（应被实绩覆盖）',
      'forecast,2027,7,8.1,6,6.5,7,7.5,',
      'forecast,2028,6,7,5,5.5,5,5,',
      'forecast,2029,6,7,5,5.5,5,5,',
      'forecast,2030,5,6,4,4.5,4,4,',
      'forecast,2031,5,6,4,4.5,4,4,',
      'approval,2022,3,3.4,,,,,示例占位，非真实历史核准',
      'approval,2023,4,4.6,,,,,示例占位，非真实历史核准',
      'approval,2024,4,4.8,,,,,示例占位，非真实历史核准',
      'approval,2025,3,3.5,,,,,示例占位，非真实历史核准',
      'approval,2026,6,7,,,,,示例占位，非真实历史核准',
    ].join('\n')
    const impChina = await api('/api/admin/catalog/plans/import-csv', admin, {
      method: 'POST',
      body: JSON.stringify({ scope: 'china', csvText: chinaCsv, batch: importBatch }),
    })
    assert(
      impChina.status === 200 &&
        impChina.body.ok === true &&
        impChina.body.scope === 'china' &&
        impChina.body.forecastCount === 6 &&
        impChina.body.approvalCount === 5 &&
        impChina.body.importedRows === 11 &&
        impChina.body.updatedCount === 11 &&
        impChina.body.meta?.batch === importBatch,
      `china CSV 导入失败 ${impChina.status} ${JSON.stringify(impChina.body)}`,
    )
    const draftAfterChina = await api('/api/admin/catalog/plans', admin)
    assert(
      draftAfterChina.status === 200 && draftAfterChina.body.draft !== null,
      '导入 china CSV 后应存在 plans 草稿',
    )
    const pubAfterChinaDraft = await api('/api/catalog/plans')
    assert(
      Number(rowOf(pubAfterChinaDraft.body as PlansBodyRec, 'china', 2027)?.startCount) === 5 &&
        Number(rowOf(pubAfterChinaDraft.body as PlansBodyRec, 'china', 2026)?.startCount) === 3,
      '导入 china 草稿不应影响前台（2027 仍 5、2026 实绩仍 3）',
    )

    // 7) 行内直接编辑草稿（不重导）：改 2027 值+备注、新增 2032 预测、删除 2031 预测、新增 2021 历史核准 → PUT → 发布
    const chinaDraftItems = JSON.parse(
      JSON.stringify(draftAfterChina.body.draft.items),
    ) as PlanGroupRec[]
    const chinaDraftGroup = chinaDraftItems.find((g) => g.id === 'china')
    const chinaDraft27 = chinaDraftGroup?.years.find((r) => Number(r.year) === 2027)
    assert(
      chinaDraftGroup && chinaDraft27 && Number(chinaDraft27.startCount) === 6,
      `草稿 china 2027 startCount 应为 6，得 ${JSON.stringify(chinaDraft27)}`,
    )
    chinaDraft27!.startCount = 10
    chinaDraft27!.missingReason = '行内编辑备注（草稿）'
    chinaDraftGroup!.years = chinaDraftGroup!.years.filter((r) => Number(r.year) !== 2031)
    chinaDraftGroup!.years.push({
      year: 2032,
      kind: 'forecast',
      approvedCount: 1,
      approvedGw: 1.1,
      startCount: 3,
      startGw: 3.3,
      commissionCount: 2,
      commissionGw: 2.2,
      missingReason: '行内新增预测行',
    })
    const draftHistoryBefore = Array.isArray(chinaDraftGroup!.approvalHistory)
      ? (chinaDraftGroup!.approvalHistory as Array<Record<string, unknown>>)
      : []
    assert(
      draftHistoryBefore.length === 5,
      `草稿 china 历史核准应已有 5 条，得 ${draftHistoryBefore.length}`,
    )
    draftHistoryBefore.push({
      year: 2021,
      approvedCount: 1,
      approvedGw: 1.2,
      note: '行内新增核准测试',
    })
    chinaDraftGroup!.approvalHistory = draftHistoryBefore

    // 7b) PUT 非法值/结构校验：负数、台数小数、年份越界、重复年份、核准年份晚于截止年、超上限 → 400 BAD_ITEMS 且不改草稿
    const putInvalid = async (label: string, mutate: (items: PlanGroupRec[]) => void) => {
      const badItems = JSON.parse(JSON.stringify(chinaDraftItems)) as PlanGroupRec[]
      mutate(badItems)
      const r = await api('/api/admin/catalog/plans', admin, {
        method: 'PUT',
        body: JSON.stringify({
          items: badItems,
          batch: importBatch,
          dataAsOf: '2026-12-19',
          source: '规划 E2E 非法值测试（示例）',
          isExample: true,
        }),
      })
      assert(
        r.status === 400 && r.body?.code === 'BAD_ITEMS',
        `${label}：期望 400 BAD_ITEMS，得 ${r.status} ${JSON.stringify(r.body)}`,
      )
    }
    const chinaOf = (items: PlanGroupRec[]) => items.find((g) => g.id === 'china')!
    const rowOfGroup = (g: PlanGroupRec, year: number) =>
      g.years.find((r) => Number(r.year) === year)!
    await putInvalid('PUT 负数', (items) => {
      rowOfGroup(chinaOf(items), 2027).startCount = -1
    })
    await putInvalid('PUT 台数小数', (items) => {
      rowOfGroup(chinaOf(items), 2027).startCount = 1.5
    })
    await putInvalid('PUT 年份越界', (items) => {
      rowOfGroup(chinaOf(items), 2027).year = 1800
    })
    await putInvalid('PUT 重复年份', (items) => {
      const g = chinaOf(items)
      g.years.push({ ...rowOfGroup(g, 2027) })
    })
    await putInvalid('PUT 核准年份晚于实绩截止年', (items) => {
      const g = chinaOf(items)
      ;(g.approvalHistory as Array<Record<string, unknown>>).push({
        year: 2027,
        approvedCount: 1,
        approvedGw: 1.2,
      })
    })
    await putInvalid('PUT 数值超上限', (items) => {
      rowOfGroup(chinaOf(items), 2027).commissionGw = 1_000_001
    })
    const draftAfterBadPut = await api('/api/admin/catalog/plans', admin)
    const badPutChina = (draftAfterBadPut.body?.draft?.items as PlanGroupRec[] | undefined)?.find(
      (g) => g.id === 'china',
    )
    assert(
      draftAfterBadPut.status === 200 &&
        Number(badPutChina?.years.find((r) => Number(r.year) === 2027)?.startCount) === 6 &&
        !badPutChina?.years.some((r) => Number(r.year) === 2032) &&
        badPutChina?.years.some((r) => Number(r.year) === 2031) &&
        (badPutChina?.approvalHistory as Array<{ year: number }> | undefined)?.length === 5,
      `非法 PUT 不应改动现有草稿：${JSON.stringify(badPutChina)?.slice(0, 220)}`,
    )

    const putTweak = await api('/api/admin/catalog/plans', admin, {
      method: 'PUT',
      body: JSON.stringify({
        items: chinaDraftItems,
        batch: importBatch,
        dataAsOf: '2026-12-19',
        source: '规划 E2E 联调（示例）',
        isExample: true,
      }),
    })
    assert(
      putTweak.status === 200 && putTweak.body.ok === true,
      `微调草稿失败 ${putTweak.status} ${JSON.stringify(putTweak.body)}`,
    )
    assert(
      Number(rowOf((await api('/api/catalog/plans')).body as PlansBodyRec, 'china', 2027)?.startCount) === 5,
      '微调草稿发布前前台不应变化',
    )
    const pubChina = await api('/api/admin/catalog/plans/publish', admin, {
      method: 'POST',
      body: JSON.stringify({ note: '规划 E2E 发布测试' }),
    })
    assert(
      pubChina.status === 200 &&
        pubChina.body.ok === true &&
        pubChina.body.meta?.batch === importBatch,
      `发布 china 规划失败 ${pubChina.status} ${JSON.stringify(pubChina.body)}`,
    )
    const afterChina = await api('/api/catalog/plans')
    const afterChinaBody = afterChina.body as PlansBodyRec
    const c27 = rowOf(afterChinaBody, 'china', 2027)
    const c26 = rowOf(afterChinaBody, 'china', 2026)
    const c31 = rowOf(afterChinaBody, 'china', 2031)
    const c32 = rowOf(afterChinaBody, 'china', 2032)
    const c21 = rowOf(afterChinaBody, 'china', 2021)
    assert(
      afterChina.status === 200 &&
        afterChinaBody.cutoffYear === 2026 &&
        afterChinaBody.actualCutoffYear === 2026 &&
        afterChinaBody.actualAsOf === '2026-12-19' &&
        afterChinaBody.snapshotBatch === importBatch &&
        (afterChinaBody.years || []).join(',') === '2027,2028,2029,2030,2031',
      `发布后截止年/批次异常：${JSON.stringify({
        cutoffYear: afterChinaBody.cutoffYear,
        actualCutoffYear: afterChinaBody.actualCutoffYear,
        actualAsOf: afterChinaBody.actualAsOf,
        batch: afterChinaBody.snapshotBatch,
        years: afterChinaBody.years,
      })}`,
    )
    assert(
      c27 &&
        c27.kind === 'forecast' &&
        c27.startCount === 10 &&
        c27.startGw === 6.5 &&
        c27.commissionCount === 7 &&
        c27.commissionGw === 7.5 &&
        c27.approvedCount === 7 &&
        c27.approvedGw === 8.1 &&
        c27.missingReason === '行内编辑备注（草稿）',
      `china 2027 发布后行内编辑值/备注不符：${JSON.stringify(c27)}`,
    )
    assert(
      c32 &&
        c32.kind === 'forecast' &&
        c32.startCount === 3 &&
        c32.startGw === 3.3 &&
        c32.commissionCount === 2 &&
        c32.commissionGw === 2.2 &&
        c32.approvedCount === 1 &&
        c32.approvedGw === 1.1 &&
        c32.missingReason === '行内新增预测行',
      `china 2032 行内新增预测行发布后不符：${JSON.stringify(c32)}`,
    )
    assert(
      c31 &&
        c31.kind === 'forecast' &&
        c31.startCount === null &&
        c31.startGw === null &&
        c31.commissionCount === null &&
        c31.commissionGw === null &&
        c31.missingReason === '后台尚未维护该年预测',
      `china 2031 删除预测行后前台应补空行并注明未维护：${JSON.stringify(c31)}`,
    )
    assert(
      c26 &&
        c26.kind === 'partial_actual' &&
        c26.actualAsOf === '2026-12-19' &&
        c26.startCount === 3 &&
        c26.commissionCount === 2 &&
        c26.approvedCount === 6 &&
        c26.approvedGw === 7 &&
        c26.underConstructionCount === 38 &&
        c26.operatingCount === 59,
      `重叠早年 2026 应被 CSV 实绩覆盖（忽略预测 99/77/9）：${JSON.stringify(c26)}`,
    )
    assert(
      c21 &&
        c21.kind === 'actual' &&
        c21.approvedCount === 1 &&
        c21.approvedGw === 1.2,
      `china 2021 行内新增历史核准发布后不符：${JSON.stringify(c21)}`,
    )
    const chinaHistory = groupOf(afterChinaBody, 'china')?.approvalHistory as
      | Array<{ year: number; approvedCount: number; note?: string }>
      | undefined
    assert(
      Array.isArray(chinaHistory) &&
        chinaHistory.length === 6 &&
        chinaHistory.map((r) => r.year).join(',') === '2021,2022,2023,2024,2025,2026' &&
        chinaHistory[0].note === '行内新增核准测试' &&
        chinaHistory.slice(1).every((r) => r.note === '示例占位，非真实历史核准'),
      `china 历史核准应含行内新增 2021 共 6 条记录：${JSON.stringify(chinaHistory)}`,
    )
    const adminAfterChinaPub = await api('/api/admin/catalog/plans', admin)
    const publishedChina = (adminAfterChinaPub.body?.published?.items as PlanGroupRec[] | undefined)
      ?.find((g) => g.id === 'china')
    const publishedChinaYears = (publishedChina?.years || [])
      .map((r) => Number(r.year))
      .sort((a, b) => a - b)
    assert(
      adminAfterChinaPub.status === 200 &&
        publishedChina &&
        !publishedChinaYears.includes(2031) &&
        publishedChinaYears.includes(2032) &&
        Number(rowOfGroup(publishedChina, 2027).startCount) === 10 &&
        rowOfGroup(publishedChina, 2027).missingReason === '行内编辑备注（草稿）' &&
        (publishedChina.approvalHistory as Array<{ year: number }> | undefined)?.some(
          (r) => r.year === 2021,
        ),
      `发布后后台存储态 china 应删除 2031、新增 2032 与 2021：${JSON.stringify(publishedChinaYears)}`,
    )
    const afterChinaCgn27 = rowOf(afterChinaBody, 'cgn', 2027)
    const afterChinaGlobal27 = rowOf(afterChinaBody, 'global', 2027)
    assert(
      afterChinaCgn27?.kind === 'forecast' && Number(afterChinaCgn27.startCount) === 2,
      `仅导入 china 不应改动 cgn 2027（应仍为 2）：${JSON.stringify(afterChinaCgn27)}`,
    )
    assert(
      afterChinaGlobal27 &&
        Number(afterChinaGlobal27.startCount) === 7 &&
        afterChinaGlobal27.approvedCount === null &&
        afterChinaGlobal27.approvedGw === null &&
        afterChinaGlobal27.approvalReserveCount === null,
      `仅导入 china 不应改动 global 或引入核准字段：${JSON.stringify(afterChinaGlobal27)}`,
    )
    assert(
      !/核准|待开工储备/.test(JSON.stringify(groupOf(afterChinaBody, 'global'))),
      'china 发布后 global 分组不应出现核准/待开工储备字样',
    )

    // 8) 批次历史切回基线批次：恢复 china 2027 startCount 5
    const hist = await api('/api/admin/catalog/plans/batches', admin)
    assert(
      hist.status === 200 && Array.isArray(hist.body.items),
      `规划批次历史异常 ${hist.status}`,
    )
    const histItems = hist.body.items as Array<Record<string, unknown>>
    const baseRec = histItems.find(
      (b) => String(b.batch) === baseBatch && b.action === 'publish',
    )
    assert(baseRec && typeof baseRec.id === 'string', `批次历史缺少基线批次 ${baseBatch}`)
    assert(
      !('payload' in baseRec!),
      '规划批次历史列表不应返回 payload',
    )
    const activate = await api(
      `/api/admin/catalog/plans/batches/${encodeURIComponent(String(baseRec!.id))}/activate`,
      admin,
      { method: 'POST' },
    )
    assert(
      activate.status === 200 &&
        activate.body.ok === true &&
        activate.body.meta?.batch === baseBatch,
      `切回基线批次失败 ${activate.status} ${JSON.stringify(activate.body)}`,
    )
    const afterActivate = await api('/api/catalog/plans')
    const afterActivateBody = afterActivate.body as PlansBodyRec
    const c27Back = rowOf(afterActivateBody, 'china', 2027)
    assert(
      afterActivate.status === 200 &&
        afterActivateBody.snapshotBatch === baseBatch &&
        c27Back?.kind === 'forecast' &&
        c27Back.startCount === 5 &&
        c27Back.commissionCount === 4 &&
        c27Back.approvedCount === 5 &&
        Number(rowOf(afterActivateBody, 'global', 2027)?.startCount) === 7,
      `切回基线批次后 china 2027 应恢复基线值：${JSON.stringify(c27Back)}`,
    )
    const adminAfterActivate = await api('/api/admin/catalog/plans', admin)
    assert(
      adminAfterActivate.status === 200 && adminAfterActivate.body.draft === null,
      '切回批次后草稿应被清除',
    )

    // 9) 审计：模板/导入/草稿/发布/切回均留痕
    const auditRes = await api('/api/admin/audit?limit=100', admin)
    assert(
      auditRes.status === 200 && Array.isArray(auditRes.body.items),
      `审计接口异常 ${auditRes.status}`,
    )
    type AuditItemRec = { action?: string; detail?: Record<string, unknown> }
    const audits = auditRes.body.items as AuditItemRec[]
    const hasAudit = (action: string, pred: (d: Record<string, unknown>) => boolean) =>
      audits.some((a) => a.action === action && pred(a.detail || {}))
    assert(
      hasAudit('catalog_draft_save', (d) => d.key === 'plans'),
      '审计缺少 plans 草稿保存（catalog_draft_save）',
    )
    assert(
      hasAudit(
        'catalog_csv_import',
        (d) =>
          d.key === 'plans' &&
          d.scope === 'global' &&
          d.format === 'xlsx' &&
          d.fileName === 'plans-global-2026.xlsx' &&
          d.importedRows === 5 &&
          d.forecastCount === 5 &&
          d.approvalCount === 0,
      ),
      '审计缺少 plans global Excel(.xlsx) 回传导入记录',
    )
    assert(
      hasAudit(
        'catalog_csv_import',
        (d) =>
          d.key === 'plans' &&
          d.scope === 'global' &&
          d.format === 'xls' &&
          d.fileName === 'plans-global-2026.xls' &&
          d.importedRows === 5 &&
          d.forecastCount === 5 &&
          d.approvalCount === 0,
      ),
      '审计缺少 plans global Excel(.xls) 导入记录',
    )
    assert(
      hasAudit(
        'catalog_csv_import',
        (d) =>
          d.key === 'plans' &&
          d.scope === 'global' &&
          d.format === 'xlsx' &&
          d.fileName === 'plans-global-cn.xlsx' &&
          d.importedRows === 1 &&
          d.forecastCount === 1,
      ),
      '审计缺少 plans global 中文表头 Excel 导入记录',
    )
    assert(
      hasAudit(
        'catalog_csv_import',
        (d) =>
          d.key === 'plans' &&
          d.scope === 'global' &&
          d.format === 'csv' &&
          !('fileName' in d) &&
          d.forecastCount === 5 &&
          d.approvalCount === 0,
      ),
      '审计缺少 plans global CSV 导入记录',
    )
    assert(
      hasAudit(
        'catalog_csv_import',
        (d) =>
          d.key === 'plans' &&
          d.scope === 'china' &&
          d.format === 'csv' &&
          !('fileName' in d) &&
          d.forecastCount === 6 &&
          d.approvalCount === 5 &&
          d.importedRows === 11,
      ),
      '审计缺少 plans china CSV 导入记录（6 预测 + 5 核准）',
    )
    assert(
      hasAudit('catalog_publish', (d) => d.key === 'plans' && d.batch === baseBatch),
      '审计缺少 plans 基线批次发布记录',
    )
    assert(
      hasAudit('catalog_publish', (d) => d.key === 'plans' && d.batch === importBatch),
      '审计缺少 plans 导入批次发布记录',
    )
    assert(
      hasAudit('catalog_activate', (d) => d.key === 'plans' && d.batch === baseBatch),
      '审计缺少 plans 批次切回记录',
    )
  })

  await check('行业报告：种子、筛选、三级权限、防泄密与审计', async () => {
    const restrictedId = 'report-hualong-cn-benchmark-example'
    const internalId = 'report-domestic-gen3-example'
    const publicId = 'report-global-trend-example'
    const sensitive = [
      '以脱敏示例视角梳理',
      '批量化建设阶段',
      '受限示例报告',
      '穹顶吊装相对工期指数',
      '示例路径 A（中核·示例）',
      '本报告为受限行业报告的脱敏演示文稿',
    ]
    type CardRec = {
      id: string
      visibility: string
      locked: boolean
      lockReason: string | null
      summary: string
      highlights: unknown[]
      benchmarkItems: unknown[]
      attachment: unknown
    }

    // 游客列表：4 条种子，3 条锁定且清敏，raw 无敏感文本
    const guestListRes = await rawFetch('/api/reports')
    const guestListText = guestListRes.text()
    assert(guestListRes.status === 200, `游客列表应 200，得 ${guestListRes.status}`)
    const guestList = JSON.parse(guestListText || '{}') as { items?: CardRec[]; exampleBanner?: string }
    const guestItems = guestList.items || []
    assert(guestItems.length === 4, `游客列表应有 4 条种子，得 ${guestItems.length}`)
    assert(
      guestItems[0]?.id === publicId,
      `列表首条应为最新公开示例报告 ${publicId}，得 ${guestItems[0]?.id}`,
    )
    assert(
      [publicId, internalId, 'report-hualong-intl-benchmark-example', restrictedId].every((id) =>
        guestItems.some((it) => it.id === id),
      ),
      `游客列表缺少种子报告：${JSON.stringify(guestItems.map((it) => it.id))}`,
    )
    const lockedCards = guestItems.filter((it) => it.locked)
    assert(
      lockedCards.length === 3 &&
        lockedCards.every(
          (it) =>
            typeof it.lockReason === 'string' &&
            it.lockReason.length > 0 &&
            it.summary === '' &&
            Array.isArray(it.highlights) &&
            it.highlights.length === 0 &&
            Array.isArray(it.benchmarkItems) &&
            it.benchmarkItems.length === 0 &&
            it.attachment === null,
        ),
      `游客锁定卡片应清空敏感字段：${JSON.stringify(lockedCards).slice(0, 300)}`,
    )
    assert(
      sensitive.every((s) => !guestListText.includes(s)),
      '游客列表不应泄露内部/受限报告摘要、结论、对标或正文',
    )
    assert(
      String(guestList.exampleBanner || '').includes('示例数据，非生产数据'),
      `列表应带示例数据标识，得 ${JSON.stringify(guestList.exampleBanner)}`,
    )

    // featured / 分类 / 年份+机构 / 关键词
    const featured = await api('/api/reports?featured=1')
    assert(
      featured.status === 200 &&
        Array.isArray(featured.body.items) &&
        featured.body.items.length === 3 &&
        featured.body.items[0]?.id === publicId,
      `featured=1 应返回 3 条且首条 ${publicId}，得 ${JSON.stringify(featured.body.items?.map((it: { id: string }) => it.id))}`,
    )
    const byCategory = await api('/api/reports?category=reactor_benchmark')
    assert(
      byCategory.status === 200 &&
        Array.isArray(byCategory.body.items) &&
        byCategory.body.items.length === 2 &&
        byCategory.body.items.every((it: { category?: string }) => it.category === 'reactor_benchmark'),
      `分类 reactor_benchmark 应返回 2 条，得 ${byCategory.body.items?.length}`,
    )
    const byYearOrg = await api(
      `/api/reports?year=2026&org=${encodeURIComponent('集团内部研究团队（示例）')}`,
    )
    assert(
      byYearOrg.status === 200 &&
        Array.isArray(byYearOrg.body.items) &&
        byYearOrg.body.items.length === 2 &&
        byYearOrg.body.items.every(
          (it: { org?: string; publishYear?: number }) =>
            it.org === '集团内部研究团队（示例）' && it.publishYear === 2026,
        ),
      `年份+机构筛选应返回 2 条，得 ${byYearOrg.body.items?.length}`,
    )
    const byKeyword = await api(`/api/reports?q=${encodeURIComponent('三代')}`)
    assert(
      byKeyword.status === 200 &&
        Array.isArray(byKeyword.body.items) &&
        byKeyword.body.items.length === 3 &&
        byKeyword.body.items.some((it: { id: string }) => it.id === publicId) &&
        byKeyword.body.items.some((it: { id: string }) => it.id === internalId) &&
        !byKeyword.body.items.some((it: { id: string }) => it.id === restrictedId),
      `游客关键词「三代」应命中公开+2 条内部基础元信息且不含受限报告，得 ${JSON.stringify(byKeyword.body.items?.map((it: { id: string }) => it.id))}`,
    )
    const guestProbe = await api(`/api/reports?q=${encodeURIComponent('受限示例报告')}`)
    assert(
      guestProbe.status === 200 &&
        Array.isArray(guestProbe.body.items) &&
        guestProbe.body.items.length === 0,
      `游客不应通过关键词探测锁定报告摘要，得 ${JSON.stringify(guestProbe.body.items?.map((it: { id: string }) => it.id))}`,
    )
    const reviewerJar = await login('demo_reviewer')
    const reviewerProbe = await api(
      `/api/reports?q=${encodeURIComponent('受限示例报告')}`,
      reviewerJar,
    )
    assert(
      reviewerProbe.status === 200 &&
        Array.isArray(reviewerProbe.body.items) &&
        reviewerProbe.body.items.some((it: { id: string }) => it.id === restrictedId),
      '具备受限权限的身份应可通过摘要关键词检索到受限报告',
    )

    // 游客访问受限/内部详情、预览、下载：403 且零敏感泄露、零字节
    const guestRestrictedDetail = await rawFetch(`/api/reports/${restrictedId}`)
    const grText = guestRestrictedDetail.text()
    const grBody = JSON.parse(grText || '{}') as Record<string, unknown>
    const grReport = (grBody.report || {}) as Record<string, unknown>
    assert(
      guestRestrictedDetail.status === 403 &&
        grBody.code === 'REPORT_LOCKED' &&
        grBody.locked === true &&
        grBody.visibility === 'restricted' &&
        typeof grBody.title === 'string' &&
        typeof grBody.lockReason === 'string' &&
        typeof grBody.visibilityLabel === 'string' &&
        Object.keys(grReport).length > 0 &&
        !('summary' in grBody) &&
        !('body' in grBody) &&
        !('highlights' in grBody) &&
        !('benchmarkItems' in grBody) &&
        !('attachment' in grBody) &&
        !('summary' in grReport) &&
        !('body' in grReport),
      `游客受限详情应 403 REPORT_LOCKED 且仅返回基础元信息，得 ${guestRestrictedDetail.status} ${grText.slice(0, 200)}`,
    )
    assert(
      sensitive.every((s) => !grText.includes(s)),
      '游客受限详情 403 响应不应泄露摘要/结论/对标/正文',
    )
    const guestInternalDetail = await rawFetch(`/api/reports/${internalId}`)
    const giText = guestInternalDetail.text()
    assert(
      guestInternalDetail.status === 403 &&
        giText.includes('REPORT_LOCKED') &&
        !giText.includes('以脱敏示例视角梳理') &&
        !giText.includes('批量化建设阶段'),
      `游客内部详情应 403 且无泄露，得 ${guestInternalDetail.status}`,
    )
    for (const id of [restrictedId, internalId]) {
      for (const suffix of ['/preview', '/download']) {
        const r = await rawFetch(`/api/reports/${id}${suffix}`)
        const t = r.text()
        assert(
          r.status === 403 &&
            !t.startsWith('%PDF') &&
            t.includes('REPORT_LOCKED') &&
            sensitive.every((s) => !t.includes(s)),
          `游客 ${id}${suffix} 应 403 且不输出任何字节，得 ${r.status}`,
        )
      }
    }

    // 游客公开报告：详情 200、预览/下载 200 且为 PDF
    const pubDetail = await api(`/api/reports/${publicId}`)
    assert(
      pubDetail.status === 200 &&
        pubDetail.body.item?.locked === false &&
        String(pubDetail.body.item?.body || '').includes('示例数据，非生产数据') &&
        Array.isArray(pubDetail.body.item?.highlights) &&
        pubDetail.body.item.highlights.length >= 2,
      `游客公开详情应 200 且含正文/结论，得 ${pubDetail.status}`,
    )
    const pubPreview = await rawFetch(`/api/reports/${publicId}/preview`)
    const pubPreviewText = pubPreview.text()
    assert(
      pubPreview.status === 200 &&
        pubPreviewText.startsWith('%PDF-') &&
        String(pubPreview.headers.get('content-type') || '').includes('application/pdf'),
      `游客公开预览应 200 PDF，得 ${pubPreview.status}`,
    )
    const pubDownload = await rawFetch(`/api/reports/${publicId}/download`)
    const pubDownloadText = pubDownload.text()
    assert(
      pubDownload.status === 200 &&
        pubDownloadText.startsWith('%PDF-') &&
        String(pubDownload.headers.get('content-disposition') || '').includes('attachment') &&
        !pubDownload.headers.get('x-report-watermark'),
      `游客公开下载应 200 attachment PDF 且无实名水印，得 ${pubDownload.status}`,
    )

    // 普通登录用户：内部可读可下载（带水印），受限 403
    const viewerJar = await login('demo_viewer')
    const viewerInternal = await rawFetch(`/api/reports/${internalId}`, viewerJar)
    const viewerInternalJson = JSON.parse(viewerInternal.text() || '{}') as {
      item?: { body?: string; watermark?: string }
    }
    assert(
      viewerInternal.status === 200 &&
        String(viewerInternalJson.item?.body || '').includes('示例数据，非生产数据') &&
        viewerInternalJson.item?.watermark === '示例身份·普通用户',
      `普通用户内部详情应 200，得 ${viewerInternal.status}`,
    )
    const viewerInternalPreview = await rawFetch(`/api/reports/${internalId}/preview`, viewerJar)
    assert(
      viewerInternalPreview.status === 200 &&
        viewerInternalPreview.text().startsWith('%PDF-') &&
        viewerInternalPreview.headers.get('x-report-watermark-encoding') === 'uri' &&
        decodeURIComponent(viewerInternalPreview.headers.get('x-report-watermark') || '') ===
          '示例身份·普通用户',
      `普通用户内部预览应 200 且带实名水印头，得 ${viewerInternalPreview.status}`,
    )
    const viewerInternalDownload = await rawFetch(`/api/reports/${internalId}/download`, viewerJar)
    assert(
      viewerInternalDownload.status === 200 &&
        viewerInternalDownload.text().startsWith('%PDF-') &&
        viewerInternalDownload.headers.get('x-report-watermark-encoding') === 'uri' &&
        decodeURIComponent(viewerInternalDownload.headers.get('x-report-watermark') || '') ===
          '示例身份·普通用户',
      `普通用户内部下载应 200 且带实名水印头，得 ${viewerInternalDownload.status}`,
    )
    const viewerRestricted = await rawFetch(`/api/reports/${restrictedId}`, viewerJar)
    const vrText = viewerRestricted.text()
    assert(
      viewerRestricted.status === 403 &&
        vrText.includes('REPORT_LOCKED') &&
        sensitive.every((s) => !vrText.includes(s)),
      `普通用户受限详情应 403 且无泄露，得 ${viewerRestricted.status}`,
    )
    for (const suffix of ['/preview', '/download']) {
      const r = await rawFetch(`/api/reports/${restrictedId}${suffix}`, viewerJar)
      assert(
        r.status === 403 && !r.text().startsWith('%PDF'),
        `普通用户受限 ${suffix} 应 403 且无字节，得 ${r.status}`,
      )
    }

    // 受限授权身份（reviewer / cost）：受限详情/预览/下载 200 且带实名水印
    for (const [role, expectedWm] of [
      ['demo_reviewer', '示例身份·审核员·非造价授权'],
      ['demo_cost', '示例身份·造价授权·禁止外传'],
    ] as const) {
      const jar = await login(role)
      const detail = await api(`/api/reports/${restrictedId}`, jar)
      assert(
        detail.status === 200 &&
          detail.body.item?.locked === false &&
          detail.body.item?.visibility === 'restricted' &&
          String(detail.body.item?.body || '').includes('受限示例报告') &&
          Array.isArray(detail.body.item?.highlights) &&
          detail.body.item.highlights.length >= 2 &&
          Array.isArray(detail.body.item?.benchmarkItems) &&
          detail.body.item.benchmarkItems.length >= 1 &&
          detail.body.watermark === expectedWm,
        `${role} 受限详情应 200 且含正文/结论/对标/水印，得 ${detail.status}`,
      )
      const preview = await rawFetch(`/api/reports/${restrictedId}/preview`, jar)
      assert(
        preview.status === 200 &&
          preview.text().startsWith('%PDF-') &&
          preview.headers.get('x-report-watermark-encoding') === 'uri' &&
          decodeURIComponent(preview.headers.get('x-report-watermark') || '') === expectedWm,
        `${role} 受限预览应 200 PDF 且带实名水印，得 ${preview.status}`,
      )
      const download = await rawFetch(`/api/reports/${restrictedId}/download`, jar)
      assert(
        download.status === 200 &&
          download.text().startsWith('%PDF-') &&
          download.headers.get('x-report-watermark-encoding') === 'uri' &&
          decodeURIComponent(download.headers.get('x-report-watermark') || '') === expectedWm,
        `${role} 受限下载应 200 PDF 且带实名水印，得 ${download.status}`,
      )
    }

    // 系统管理身份无受限报告权限
    const adminJar = await login('demo_admin')
    const adminRestricted = await rawFetch(`/api/reports/${restrictedId}`, adminJar)
    const arText = adminRestricted.text()
    assert(
      adminRestricted.status === 403 &&
        arText.includes('REPORT_LOCKED') &&
        sensitive.every((s) => !arText.includes(s)),
      `系统管理身份访问受限报告应 403，得 ${adminRestricted.status}`,
    )

    // 后台报告接口：仅内容审核/管理身份可用
    const nonReview: Array<[string, string]> = [
      ['demo_viewer', viewerJar],
      ['demo_contributor', await login('demo_contributor')],
      ['demo_cost', await login('demo_cost')],
      ['demo_admin', adminJar],
    ]
    for (const [role, jar] of nonReview) {
      const g = await api('/api/admin/reports', jar)
      const p = await api('/api/admin/reports', jar, {
        method: 'POST',
        body: JSON.stringify({ title: 'x' }),
      })
      const g1 = await api(`/api/admin/reports/${publicId}`, jar)
      assert(
        g.status === 403 && p.status === 403 && g1.status === 403,
        `非审核角色 ${role} 访问后台报告应 403，得 GET ${g.status} POST ${p.status} 详情 ${g1.status}`,
      )
    }
    const revList = await api('/api/admin/reports', reviewerJar)
    assert(
      revList.status === 200 &&
        Array.isArray(revList.body.items) &&
        revList.body.items.length >= 4 &&
        revList.body.items.some((it: { id?: string }) => it.id === restrictedId),
      `审核员后台列表应 200 且含 4 条种子，得 ${revList.status}`,
    )
    const revDetail = await api(`/api/admin/reports/${restrictedId}`, reviewerJar)
    assert(
      revDetail.status === 200 &&
        revDetail.body.item?.status === 'published' &&
        Array.isArray(revDetail.body.item?.highlights) &&
        revDetail.body.item.highlights.length >= 2 &&
        Array.isArray(revDetail.body.item?.benchmarkItems) &&
        revDetail.body.item.benchmarkItems.length >= 1 &&
        revDetail.body.item?.attachment?.fileName,
      `审核员后台详情应含完整内容与附件信息，得 ${revDetail.status} ${JSON.stringify(revDetail.body.item)?.slice(0, 200)}`,
    )

    // 审计：受限阅读/预览/下载、普通用户内部下载、游客公开预览均留痕
    const auditRes = await api('/api/admin/audit?limit=200', reviewerJar)
    assert(
      auditRes.status === 200 && Array.isArray(auditRes.body.items),
      `审计接口异常 ${auditRes.status}`,
    )
    type AuditRec = { action?: string; actorId?: string | null; detail?: Record<string, unknown> }
    const audits = auditRes.body.items as AuditRec[]
    const hasAudit = (action: string, pred: (d: Record<string, unknown>, a: AuditRec) => boolean) =>
      audits.some((a) => a.action === action && pred(a.detail || {}, a))
    for (const actor of ['demo:demo_reviewer', 'demo:demo_cost']) {
      assert(
        hasAudit(
          'report_read_restricted',
          (d, a) => a.actorId === actor && d.reportId === restrictedId,
        ),
        `审计缺少 ${actor} 受限阅读记录`,
      )
      assert(
        hasAudit(
          'report_preview',
          (d, a) =>
            a.actorId === actor && d.reportId === restrictedId && d.visibility === 'restricted',
        ),
        `审计缺少 ${actor} 受限预览记录`,
      )
      assert(
        hasAudit(
          'report_download',
          (d, a) =>
            a.actorId === actor && d.reportId === restrictedId && d.visibility === 'restricted',
        ),
        `审计缺少 ${actor} 受限下载记录`,
      )
    }
    assert(
      hasAudit(
        'report_download',
        (d, a) => a.actorId === 'demo:demo_viewer' && d.reportId === internalId,
      ),
      '审计缺少普通用户内部报告下载记录',
    )
    assert(
      hasAudit(
        'report_preview',
        (d, a) => a.actorId === null && d.reportId === publicId && d.previewMode === 'pdf',
      ),
      '审计缺少游客公开报告预览记录',
    )
  })

  await check('行业报告：后台新建、上传校验、审核发布全流程', async () => {
    const reviewer = await login('demo_reviewer')
    const viewer = await login('demo_viewer')
    const baseReport = {
      title: '自检行业报告（示例）',
      category: 'domestic_gen3',
      org: '自检机构（示例）',
      publishYear: 2026,
      pageCount: 12,
      visibility: 'internal',
      summary: '自检用行业报告摘要（示例数据，非生产数据）',
      highlights: ['自检结论一（示例）', '自检结论二（示例）', '自检结论三（示例）'],
      body: '自检用行业报告正文（示例数据，非生产数据）',
      benchmarkItems: [
        {
          label: '示例指标（自检）',
          unit: '示例指数',
          seriesA: { name: '示例 A', value: 100 },
          seriesB: { name: '示例 B', value: 102 },
        },
      ],
    }
    const pdfBuf = Buffer.from('%PDF-1.4\n% selfcheck sample\n%%EOF\n', 'utf8')
    const pdfBase64 = pdfBuf.toString('base64')
    const docxBuf = Buffer.concat([
      Buffer.from([0x50, 0x4b, 0x03, 0x04]),
      Buffer.from(' selfcheck docx placeholder', 'utf8'),
    ])

    // 字段校验
    const noTitle = await api('/api/admin/reports', reviewer, {
      method: 'POST',
      body: JSON.stringify({ ...baseReport, title: '' }),
    })
    assert(
      noTitle.status === 400 && noTitle.body.code === 'BAD_TITLE',
      `缺标题应 400 BAD_TITLE，得 ${noTitle.status} ${JSON.stringify(noTitle.body)}`,
    )
    const oneHighlight = await api('/api/admin/reports', reviewer, {
      method: 'POST',
      body: JSON.stringify({ ...baseReport, highlights: ['仅一条'] }),
    })
    assert(
      oneHighlight.status === 400 && oneHighlight.body.code === 'BAD_HIGHLIGHTS',
      `1 条结论应 400 BAD_HIGHLIGHTS，得 ${oneHighlight.status}`,
    )
    const fiveHighlights = await api('/api/admin/reports', reviewer, {
      method: 'POST',
      body: JSON.stringify({
        ...baseReport,
        highlights: ['一', '二', '三', '四', '五'],
      }),
    })
    assert(
      fiveHighlights.status === 400 && fiveHighlights.body.code === 'BAD_HIGHLIGHTS',
      `5 条结论应 400 BAD_HIGHLIGHTS，得 ${fiveHighlights.status}`,
    )

    // 上传校验：路径穿越、扩展名、Base64、20MB 上限
    for (const badName of ['../evil.pdf', '..\\evil.pdf']) {
      const r = await api('/api/admin/reports', reviewer, {
        method: 'POST',
        body: JSON.stringify({ ...baseReport, fileName: badName, fileBase64: pdfBase64 }),
      })
      assert(
        r.status === 400 && r.body.code === 'BAD_FILE_NAME',
        `文件名 ${badName} 应 400 BAD_FILE_NAME，得 ${r.status} ${JSON.stringify(r.body)}`,
      )
    }
    const badType = await api('/api/admin/reports', reviewer, {
      method: 'POST',
      body: JSON.stringify({ ...baseReport, fileName: 'evil.exe', fileBase64: pdfBase64 }),
    })
    assert(
      badType.status === 400 && badType.body.code === 'BAD_FILE_TYPE',
      `.exe 应 400 BAD_FILE_TYPE，得 ${badType.status}`,
    )
    const badBase64 = await api('/api/admin/reports', reviewer, {
      method: 'POST',
      body: JSON.stringify({ ...baseReport, fileName: 'ok.pdf', fileBase64: '!!!notbase64' }),
    })
    assert(
      badBase64.status === 400 && badBase64.body.code === 'BAD_FILE_BASE64',
      `非法 Base64 应 400 BAD_FILE_BASE64，得 ${badBase64.status}`,
    )
    const tooLargeBase64 = Buffer.alloc(20 * 1024 * 1024 + 1, 0x41).toString('base64')
    const tooLarge = await api('/api/admin/reports', reviewer, {
      method: 'POST',
      body: JSON.stringify({ ...baseReport, fileName: 'big.pdf', fileBase64: tooLargeBase64 }),
    })
    assert(
      tooLarge.status === 413 && tooLarge.body.code === 'FILE_TOO_LARGE',
      `超过 20MB 应 413 FILE_TOO_LARGE，得 ${tooLarge.status} ${JSON.stringify(tooLarge.body)}`,
    )

    // 新建（3 条结论 + 内联最小 PDF）
    const created = await api('/api/admin/reports', reviewer, {
      method: 'POST',
      body: JSON.stringify({
        ...baseReport,
        fileName: '自检报告（示例）.pdf',
        fileBase64: pdfBase64,
        fileType: 'application/pdf',
      }),
    })
    assert(
      created.status === 201 && created.body.ok === true && typeof created.body.id === 'string',
      `新建报告应 201，得 ${created.status} ${JSON.stringify(created.body)?.slice(0, 200)}`,
    )
    const rid = created.body.id as string
    const createdItem = created.body.item as {
      status?: string
      isExample?: boolean
      fileFormat?: string
      summary?: string
      highlights?: unknown[]
      benchmarkItems?: unknown[]
      attachment?: { fileName?: string } | null
    }
    assert(
      createdItem.status === 'draft' &&
        createdItem.isExample === false &&
        createdItem.fileFormat === 'PDF' &&
        createdItem.summary === baseReport.summary &&
        Array.isArray(createdItem.highlights) &&
        createdItem.highlights.length === 3 &&
        Array.isArray(createdItem.benchmarkItems) &&
        createdItem.benchmarkItems.length === 1 &&
        createdItem.attachment?.fileName === '自检报告（示例）.pdf',
      `新建报告字段应完整，得 ${JSON.stringify(createdItem).slice(0, 300)}`,
    )
    const draftPublic = await api(`/api/reports/${rid}`)
    assert(draftPublic.status === 404, `草稿不应在前台可见，得 ${draftPublic.status}`)

    // 编辑标题/可见范围
    const editedTitle = '自检行业报告已编辑标题（示例）'
    const put = await api(`/api/admin/reports/${rid}`, reviewer, {
      method: 'PUT',
      body: JSON.stringify({ title: editedTitle, visibility: 'internal' }),
    })
    assert(
      put.status === 200 &&
        put.body.item?.title === editedTitle &&
        put.body.item?.visibility === 'internal' &&
        Array.isArray(put.body.item?.highlights) &&
        put.body.item.highlights.length === 3,
      `编辑报告应 200 且保留结论，得 ${put.status} ${JSON.stringify(put.body)?.slice(0, 200)}`,
    )

    // 替换上传 .docx
    const up = await api(`/api/admin/reports/${rid}/file`, reviewer, {
      method: 'POST',
      body: JSON.stringify({
        fileName: '自检报告附件（示例）.docx',
        fileBase64: docxBuf.toString('base64'),
      }),
    })
    assert(
      up.status === 200 &&
        up.body.item?.fileFormat === 'DOCX' &&
        up.body.item?.attachment?.fileName === '自检报告附件（示例）.docx' &&
        up.body.item?.attachment?.size === docxBuf.length,
      `替换上传 .docx 应 200，得 ${up.status} ${JSON.stringify(up.body)?.slice(0, 200)}`,
    )
    const badUp = await api(`/api/admin/reports/${rid}/file`, reviewer, {
      method: 'POST',
      body: JSON.stringify({ fileName: '../evil.pdf', fileBase64: pdfBase64 }),
    })
    assert(
      badUp.status === 400 && badUp.body.code === 'BAD_FILE_NAME',
      `替换上传路径穿越应 400，得 ${badUp.status}`,
    )
    const afterBadUp = await api(`/api/admin/reports/${rid}`, reviewer)
    assert(
      afterBadUp.body.item?.attachment?.fileName === '自检报告附件（示例）.docx',
      '非法上传不应替换旧附件',
    )

    // 状态流转：非法操作、退回必填原因、完整闭环
    const badPublish = await api(`/api/admin/reports/${rid}/transition`, reviewer, {
      method: 'POST',
      body: JSON.stringify({ action: 'publish' }),
    })
    assert(
      badPublish.status === 409 && badPublish.body.code === 'BAD_STATE',
      `草稿直接发布应 409 BAD_STATE，得 ${badPublish.status}`,
    )
    const badApprove = await api(`/api/admin/reports/${rid}/transition`, reviewer, {
      method: 'POST',
      body: JSON.stringify({ action: 'approve' }),
    })
    assert(
      badApprove.status === 409 && badApprove.body.code === 'BAD_STATE',
      `草稿直接通过应 409 BAD_STATE，得 ${badApprove.status}`,
    )
    const transition = async (
      action: string,
      expectStatus: number,
      expectState: string,
      extra: Record<string, unknown> = {},
    ) => {
      const r = await api(`/api/admin/reports/${rid}/transition`, reviewer, {
        method: 'POST',
        body: JSON.stringify({ action, ...extra }),
      })
      assert(
        r.status === expectStatus && r.body.status === expectState,
        `流转 ${action} 应 ${expectStatus} ${expectState}，得 ${r.status} ${JSON.stringify(r.body)?.slice(0, 200)}`,
      )
      return r
    }
    await transition('submit', 200, 'pending')
    const rejectNoReason = await api(`/api/admin/reports/${rid}/transition`, reviewer, {
      method: 'POST',
      body: JSON.stringify({ action: 'reject' }),
    })
    assert(
      rejectNoReason.status === 400 && rejectNoReason.body.code === 'REASON_REQUIRED',
      `退回无原因应 400 REASON_REQUIRED，得 ${rejectNoReason.status}`,
    )
    await transition('reject', 200, 'rejected', { reason: '请补充对标说明（示例）' })
    await transition('revise', 200, 'draft')
    await transition('submit', 200, 'pending')
    await transition('approve', 200, 'approved')
    const published = await transition('publish', 200, 'published')
    assert(
      typeof published.body.item?.publishedAt === 'string' &&
        published.body.item.publishedAt.length > 0,
      '发布后 publishedAt 应非空',
    )
    await transition('withdraw', 200, 'withdrawn')
    await transition('submit', 200, 'pending')
    await transition('approve', 200, 'approved')
    await transition('publish', 200, 'published')

    // 发布后前台：游客列表锁定且清敏、raw 无泄露、详情 403
    const guestListRes = await rawFetch('/api/reports')
    const guestListText = guestListRes.text()
    const guestList = JSON.parse(guestListText || '{}') as {
      items?: Array<{
        id: string
        locked: boolean
        lockReason: string | null
        summary: string
        highlights: unknown[]
        benchmarkItems: unknown[]
        attachment: unknown
      }>
    }
    const guestCard = (guestList.items || []).find((it) => it.id === rid)
    assert(
      guestCard &&
        guestCard.locked === true &&
        Boolean(guestCard.lockReason) &&
        guestCard.summary === '' &&
        guestCard.highlights.length === 0 &&
        guestCard.benchmarkItems.length === 0 &&
        guestCard.attachment === null,
      `发布后游客列表卡片应锁定且清敏，得 ${JSON.stringify(guestCard)}`,
    )
    assert(
      !guestListText.includes('自检用行业报告摘要') &&
        !guestListText.includes('自检用行业报告正文') &&
        !guestListText.includes('自检结论一'),
      '发布后游客列表不应泄露内部报告摘要/结论/正文',
    )
    const guestDetail = await rawFetch(`/api/reports/${rid}`)
    const guestDetailText = guestDetail.text()
    assert(
      guestDetail.status === 403 &&
        guestDetailText.includes('REPORT_LOCKED') &&
        !guestDetailText.includes('自检用行业报告正文') &&
        !guestDetailText.includes('自检结论一'),
      `发布后游客访问内部报告详情应 403 且无泄露，得 ${guestDetail.status}`,
    )
    assert(
      guestCard !== undefined &&
        (guestCard as { title?: string }).title === editedTitle,
      '游客列表应显示基础元信息标题',
    )

    // 普通登录用户：详情 200、结构化预览 JSON、下载字节一致且带水印、关键词可检索
    const viewerDetail = await rawFetch(`/api/reports/${rid}`, viewer)
    const viewerDetailJson = JSON.parse(viewerDetail.text() || '{}') as {
      item?: {
        title?: string
        highlights?: string[]
        body?: string
        watermark?: string
        previewMode?: string
      }
    }
    assert(
      viewerDetail.status === 200 &&
        viewerDetailJson.item?.title === editedTitle &&
        (viewerDetailJson.item?.highlights || []).length === 3 &&
        String(viewerDetailJson.item?.body || '').includes('自检用行业报告正文') &&
        viewerDetailJson.item?.previewMode === 'structured' &&
        viewerDetailJson.item?.watermark === '示例身份·普通用户',
      `普通用户应可读已发布内部报告，得 ${viewerDetail.status}`,
    )
    const viewerPreview = await rawFetch(`/api/reports/${rid}/preview`, viewer)
    const previewText = viewerPreview.text()
    const previewJson = JSON.parse(previewText || '{}') as {
      previewMode?: string
      report?: { title?: string; highlights?: string[]; benchmarkItems?: unknown[] }
      watermark?: string
      notice?: string
      exampleBanner?: string
    }
    assert(
      viewerPreview.status === 200 &&
        previewJson.previewMode === 'structured' &&
        previewJson.report?.title === editedTitle &&
        (previewJson.report?.highlights || []).length === 3 &&
        (previewJson.report?.benchmarkItems || []).length === 1 &&
        typeof previewJson.notice === 'string' &&
        previewJson.notice.includes('内网离线') &&
        previewJson.watermark === '示例身份·普通用户' &&
        String(previewJson.exampleBanner || '').includes('示例数据，非生产数据') &&
        !previewText.startsWith('PK') &&
        !previewText.startsWith('%PDF'),
      `Office 预览应返回内网离线结构化 JSON，得 ${viewerPreview.status} ${previewText.slice(0, 200)}`,
    )
    const viewerDownload = await rawFetch(`/api/reports/${rid}/download`, viewer)
    assert(
      viewerDownload.status === 200 &&
        viewerDownload.buffer.equals(docxBuf) &&
        String(viewerDownload.headers.get('content-disposition') || '').includes('attachment') &&
        viewerDownload.headers.get('x-report-watermark-encoding') === 'uri' &&
        decodeURIComponent(viewerDownload.headers.get('x-report-watermark') || '') ===
          '示例身份·普通用户',
      `下载应返回上传的 .docx 原始字节且带水印头，得 ${viewerDownload.status} size=${viewerDownload.buffer.length}`,
    )
    const searchRes = await api(`/api/reports?q=${encodeURIComponent('已编辑标题')}`, viewer)
    assert(
      searchRes.status === 200 &&
        Array.isArray(searchRes.body.items) &&
        searchRes.body.items.some((it: { id: string }) => it.id === rid),
      '发布后应可通过已编辑标题关键词检索到报告',
    )

    // 审计与流转留痕
    const auditRes = await api('/api/admin/audit?limit=200', reviewer)
    assert(
      auditRes.status === 200 && Array.isArray(auditRes.body.items),
      `审计接口异常 ${auditRes.status}`,
    )
    type AuditRec = { action?: string; actorId?: string | null; detail?: Record<string, unknown> }
    const audits = auditRes.body.items as AuditRec[]
    const hasAudit = (action: string, pred: (d: Record<string, unknown>, a: AuditRec) => boolean) =>
      audits.some((a) => a.action === action && pred(a.detail || {}, a))
    assert(
      hasAudit(
        'report_create',
        (d, a) => a.actorId === 'demo:demo_reviewer' && d.reportId === rid && d.hasFile === true,
      ),
      '审计缺少 report_create（含 hasFile）',
    )
    assert(
      hasAudit(
        'report_update',
        (d, a) => a.actorId === 'demo:demo_reviewer' && d.reportId === rid && d.title === editedTitle,
      ),
      '审计缺少 report_update',
    )
    assert(
      hasAudit(
        'report_upload',
        (d, a) =>
          a.actorId === 'demo:demo_reviewer' &&
          d.reportId === rid &&
          d.format === 'DOCX' &&
          d.fileName === '自检报告附件（示例）.docx',
      ),
      '审计缺少 report_upload',
    )
    const expectedTransitions: Array<[string, string, string]> = [
      ['submit', 'draft', 'pending'],
      ['reject', 'pending', 'rejected'],
      ['revise', 'rejected', 'draft'],
      ['approve', 'pending', 'approved'],
      ['publish', 'approved', 'published'],
      ['withdraw', 'published', 'withdrawn'],
    ]
    for (const [action, from, to] of expectedTransitions) {
      assert(
        hasAudit(
          'report_transition',
          (d, a) =>
            a.actorId === 'demo:demo_reviewer' &&
            d.reportId === rid &&
            d.action === action &&
            d.from === from &&
            d.to === to,
        ),
        `审计缺少 report_transition ${action}（${from}→${to}）`,
      )
    }
    assert(
      hasAudit(
        'report_preview',
        (d, a) =>
          a.actorId === 'demo:demo_viewer' &&
          d.reportId === rid &&
          d.previewMode === 'structured',
      ),
      '审计缺少普通用户结构化预览记录',
    )
    assert(
      hasAudit(
        'report_download',
        (d, a) => a.actorId === 'demo:demo_viewer' && d.reportId === rid && d.format === 'DOCX',
      ),
      '审计缺少普通用户下载记录',
    )
  })

  // ---- 堆型工程量对标：接口权限、schema、分级可见、草稿发布批次、模板导出、导入校验 ----
  type RbItem = {
    id: string
    name: string
    visibility: 'public' | 'internal'
    moduleVisibility: {
      basic?: boolean
      civil?: boolean
      install?: boolean
      commission?: boolean
    }
    ratedPowerMw: number | null
    containmentType: string
    containmentDiameterM: number | null
    containmentHeightM: number | null
    nuclearIslandConcreteM3: number | null
    nuclearIslandRebarT: number | null
    nuclearIslandRooms: number | null
    mainPumpCount: number | null
    nuclearIslandInstallPoints: number | null
    nuclearIslandWeldJoints: number | null
    hydroTestCount: number | null
    commissionTestCount: number | null
    remark: string
    basisNote: string
    restrictedGroups?: string[]
  }
  type RbFront = {
    items?: RbItem[]
    viewer?: { loggedIn?: boolean; role?: string | null }
    hiddenInternalCount?: number
    defaults?: { baselineId?: string; selectedIds?: string[] }
    exampleBanner?: string
    visibilityNotice?: string
    catalog?: { key?: string; batch?: string | null; isExample?: boolean }
  }
  const rbOriginal: RbItem[] = []
  const rbHeaders = REACTOR_BENCHMARK_HEADERS
  const parseFirstSheet = (buf: Buffer) => {
    const wb = XLSX.read(buf, { type: 'buffer' })
    const name = wb.SheetNames[0]
    const aoa = XLSX.utils.sheet_to_json(wb.Sheets[name], {
      header: 1,
      raw: true,
      defval: '',
      blankrows: false,
    }) as Array<Array<string | number>>
    return { sheetNames: wb.SheetNames, aoa }
  }
  const makeXlsx = (
    rows: Array<Array<string | number | null>>,
    sheetName = '堆型工程量对标',
  ) => {
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), sheetName)
    return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer
  }

  await check('堆型对标：权限、schema、初始分级可见、模板与导出', async () => {
    const admin = await login('demo_admin')
    const denied: Array<[string, string | null]> = [
      ['未登录', null],
      ['demo_viewer', await login('demo_viewer')],
      ['demo_contributor', await login('demo_contributor')],
      ['demo_reviewer', await login('demo_reviewer')],
      ['demo_cost', await login('demo_cost')],
    ]
    for (const [role, jar] of denied) {
      const probe = await Promise.all([
        api('/api/admin/catalog/reactor-benchmark', jar || undefined),
        api('/api/admin/catalog/reactor-benchmark/template', jar || undefined),
        api('/api/admin/catalog/reactor-benchmark/export', jar || undefined),
        api('/api/admin/catalog/reactor-benchmark/import', jar || undefined, {
          method: 'POST',
          body: JSON.stringify({ csvText: '堆型编号' }),
        }),
        api('/api/admin/catalog/reactor-benchmark', jar || undefined, {
          method: 'PUT',
          body: JSON.stringify({ items: [] }),
        }),
        api('/api/admin/catalog/reactor-benchmark/publish', jar || undefined, {
          method: 'POST',
          body: JSON.stringify({}),
        }),
        api('/api/admin/catalog/reactor-benchmark/batches', jar || undefined),
        api('/api/admin/catalog/reactor-benchmark/batches/none/activate', jar || undefined, {
          method: 'POST',
          body: JSON.stringify({}),
        }),
      ])
      assert(
        probe.every((r) => r.status === 403),
        `非目录管理角色 ${role} 访问堆型对标后台应全部 403，得 ${probe.map((r) => r.status).join('/')}`,
      )
    }

    const adminCatalog = await api('/api/admin/catalog/reactor-benchmark', admin)
    const schema = adminCatalog.body.reactorBenchmarkSchema as
      | {
          headers?: string[]
          columns?: Array<{ key?: string; csvHeader?: string }>
          numericKeys?: string[]
          maxRows?: number
          maxFileBytes?: number
          visibilityOptions?: Array<{ id?: string; label?: string }>
        }
      | undefined
    assert(
      adminCatalog.status === 200 &&
        adminCatalog.body.key === 'reactor-benchmark' &&
        adminCatalog.body.draft === null &&
        adminCatalog.body.published?.items?.length === 8 &&
        Array.isArray(schema?.headers) &&
        schema!.headers!.length === 18 &&
        schema!.headers!.join('\u0001') === rbHeaders.join('\u0001') &&
        schema!.columns?.length === 18 &&
        schema!.columns.map((c) => c.csvHeader).join('\u0001') === rbHeaders.join('\u0001') &&
        schema!.numericKeys?.length === 11 &&
        schema!.maxRows === 500 &&
        schema!.maxFileBytes === 1_000_000 &&
        schema!.visibilityOptions?.map((o) => o.id).join(',') === 'public,internal',
      `后台堆型对标目录/schema 异常：${adminCatalog.status} ${JSON.stringify(adminCatalog.body).slice(0, 320)}`,
    )
    const badKey = await api('/api/admin/catalog/not-a-catalog/batches', admin)
    assert(
      badKey.status === 400 && badKey.body.code === 'BAD_KEY',
      `未知目录批次应 400 BAD_KEY，得 ${badKey.status} ${JSON.stringify(badKey.body)}`,
    )

    // 游客视角：8 种公开种子，内部/受限模块由后端过滤
    const guestRes = await rawFetch('/api/catalog/reactor-benchmark')
    const guestText = guestRes.text()
    const guest = JSON.parse(guestText || '{}') as RbFront
    const guestItems = guest.items || []
    const g15 = guestItems.find((it) => it.id === 'cn-hpr15')
    const g20 = guestItems.find((it) => it.id === 'cgn-hpr20')
    assert(
      guestRes.status === 200 &&
        guestItems.length === 8 &&
        [
          'epr',
          'cap1400',
          'ap1000',
          'cn-hpr10',
          'cgn-hpr10',
          'cn-hpr15',
          'cn-hpr20',
          'cgn-hpr20',
        ].every((id) => guestItems.some((it) => it.id === id)) &&
        guest.viewer?.loggedIn === false &&
        guest.viewer?.role === null &&
        guest.hiddenInternalCount === 0 &&
        guest.defaults?.baselineId === 'cgn-hpr10' &&
        JSON.stringify(guest.defaults?.selectedIds) ===
          JSON.stringify(['epr', 'cap1400', 'ap1000', 'cgn-hpr10', 'cn-hpr20']) &&
        String(guest.exampleBanner || '').includes('示例数据，非生产数据') &&
        String(guest.visibilityNotice || '').includes('未登录') &&
        guestItems.every((it) => it.visibility === 'public') &&
        g15?.restrictedGroups?.includes('install') === true &&
        g15.mainPumpCount === null &&
        g15.nuclearIslandInstallPoints === null &&
        g15.nuclearIslandWeldJoints === null &&
        g15.ratedPowerMw === 1250 &&
        g20?.restrictedGroups?.includes('commission') === true &&
        g20.hydroTestCount === null &&
        g20.commissionTestCount === null &&
        g20.ratedPowerMw === 1350 &&
        guestItems.find((it) => it.id === 'cap1400')?.nuclearIslandRooms === null &&
        guestItems.find((it) => it.id === 'cn-hpr20')?.commissionTestCount === null &&
        !/"commissionTestCount"\s*:\s*390/.test(guestText) &&
        !/"nuclearIslandInstallPoints"\s*:\s*108000/.test(guestText),
      `游客堆型对标初始数据/分级过滤异常：${guestRes.status} ${guestText.slice(0, 280)}`,
    )
    const viewer = await login('demo_viewer')
    const viewerFront = await api('/api/catalog/reactor-benchmark', viewer)
    const viewerItems = (viewerFront.body.items || []) as RbItem[]
    const v15 = viewerItems.find((it) => it.id === 'cn-hpr15')
    const v20 = viewerItems.find((it) => it.id === 'cgn-hpr20')
    assert(
      viewerFront.status === 200 &&
        viewerFront.body.viewer?.loggedIn === true &&
        viewerFront.body.viewer?.role === 'demo_viewer' &&
        String(viewerFront.body.visibilityNotice || '').includes('已登录') &&
        viewerItems.length === 8 &&
        v15?.restrictedGroups === undefined &&
        v15.nuclearIslandInstallPoints === 108000 &&
        v15.mainPumpCount === 3 &&
        v15.nuclearIslandWeldJoints === 42000 &&
        v20?.restrictedGroups === undefined &&
        v20.commissionTestCount === 390 &&
        v20.hydroTestCount === 9,
      `登录用户应恢复受限模块字段：${viewerFront.status} ${JSON.stringify(viewerItems.find((it) => it.id === 'cn-hpr15'))?.slice(0, 220)}`,
    )

    // 模板 xlsx：两 Sheet、18 列中文表头带单位、无数据行
    const tplXlsx = await rawFetch('/api/admin/catalog/reactor-benchmark/template', admin)
    assert(
      tplXlsx.status === 200 &&
        String(tplXlsx.headers.get('content-type') || '').includes('spreadsheetml') &&
        String(tplXlsx.headers.get('content-disposition') || '').includes(
          'reactor-benchmark-template.xlsx',
        ) &&
        tplXlsx.buffer[0] === 0x50 &&
        tplXlsx.buffer[1] === 0x4b,
      `模板 xlsx 应 200 附件且为真实 xlsx，得 ${tplXlsx.status}`,
    )
    const tplParsed = parseFirstSheet(tplXlsx.buffer)
    assert(
      tplParsed.sheetNames.join(',') === '堆型工程量对标,填写说明' &&
        tplParsed.aoa.length === 1 &&
        (tplParsed.aoa[0] || []).join('\u0001') === rbHeaders.join('\u0001'),
      `模板 xlsx 表头/Sheet 不符：${JSON.stringify(tplParsed.sheetNames)} rows=${tplParsed.aoa.length} header=${JSON.stringify(tplParsed.aoa[0])?.slice(0, 180)}`,
    )
    const tplJson = await api('/api/admin/catalog/reactor-benchmark/template?format=json', admin)
    const tplJsonSheet = parseFirstSheet(
      Buffer.from(String(tplJson.body.xlsxBase64 || ''), 'base64'),
    )
    assert(
      tplJson.status === 200 &&
        tplJson.body.kind === 'template' &&
        tplJson.body.rowCount === 0 &&
        (tplJson.body.headers || []).join('\u0001') === rbHeaders.join('\u0001') &&
        String(tplJson.body.csvText || '').startsWith('\uFEFF') &&
        String(tplJson.body.csvText || '').includes(rbHeaders.join(',')) &&
        tplJsonSheet.aoa[0].join('\u0001') === rbHeaders.join('\u0001'),
      `模板 json 异常：${tplJson.status} ${JSON.stringify(tplJson.body).slice(0, 220)}`,
    )
    const tplCsv = await rawFetch('/api/admin/catalog/reactor-benchmark/template?format=csv', admin)
    const tplCsvText = tplCsv.text()
    assert(
      tplCsv.status === 200 &&
        String(tplCsv.headers.get('content-type') || '').includes('text/csv') &&
        tplCsvText.includes(rbHeaders.join(',')),
      `模板 csv 异常：${tplCsv.status}`,
    )
    for (const kind of ['template', 'export']) {
      const badFmt = await api(`/api/admin/catalog/reactor-benchmark/${kind}?format=pdf`, admin)
      assert(
        badFmt.status === 400 && badFmt.body.code === 'BAD_FORMAT',
        `${kind} 非法 format 应 400 BAD_FORMAT，得 ${badFmt.status} ${JSON.stringify(badFmt.body)}`,
      )
    }

    // 导出当前已发布内容：xlsx / csv / json
    const expXlsx = await rawFetch('/api/admin/catalog/reactor-benchmark/export', admin)
    const expParsed = parseFirstSheet(expXlsx.buffer)
    assert(
      expXlsx.status === 200 &&
        String(expXlsx.headers.get('content-disposition') || '').includes(
          'reactor-benchmark-export-',
        ) &&
        expXlsx.buffer[0] === 0x50 &&
        expParsed.aoa.length === 9 &&
        expParsed.aoa[0].join('\u0001') === rbHeaders.join('\u0001'),
      `导出 xlsx 应含表头+8 行，得 ${expXlsx.status} rows=${expParsed.aoa.length}`,
    )
    const expCsv = await rawFetch('/api/admin/catalog/reactor-benchmark/export?format=csv', admin)
    const expCsvText = expCsv.text()
    assert(
      expCsv.status === 200 &&
        String(expCsv.headers.get('content-type') || '').includes('text/csv') &&
        expCsvText.includes(rbHeaders.join(',')) &&
        expCsvText.includes('中广核华龙一号 1.0'),
      `导出 csv 异常：${expCsv.status}`,
    )
    const expJson = await api('/api/admin/catalog/reactor-benchmark/export?format=json', admin)
    assert(
      expJson.status === 200 &&
        expJson.body.rowCount === 8 &&
        (expJson.body.headers || []).join('\u0001') === rbHeaders.join('\u0001') &&
        expJson.body.columns?.length === 18 &&
        typeof expJson.body.xlsxBase64 === 'string' &&
        parseFirstSheet(Buffer.from(expJson.body.xlsxBase64, 'base64')).aoa.length === 9,
      `导出 json 异常：${expJson.status} ${JSON.stringify(expJson.body).slice(0, 220)}`,
    )
  })

  await check('堆型对标：草稿 CRUD、分级可见、发布生效与批次切回', async () => {
    const admin = await login('demo_admin')
    const published = await api('/api/admin/catalog/reactor-benchmark', admin)
    assert(
      published.status === 200 && published.body.published?.items?.length === 8,
      `读取堆型对标已发布数据失败 ${published.status}`,
    )
    const baseItems = JSON.parse(JSON.stringify(published.body.published.items)) as RbItem[]
    if (rbOriginal.length === 0) {
      rbOriginal.push(...JSON.parse(JSON.stringify(baseItems)))
    }
    const adminItem = (overrides: Partial<RbItem>): RbItem => ({
      ...baseItems[0],
      visibility: 'public',
      moduleVisibility: {},
      ...overrides,
    })
    const internalItem = adminItem({
      id: 'test-internal-hpr',
      name: '自检内部堆型（示例）',
      visibility: 'internal',
      moduleVisibility: {},
      ratedPowerMw: 1600,
      containmentType: '双层安全壳',
      containmentDiameterM: 47,
      containmentHeightM: 64,
      nuclearIslandConcreteM3: 270000,
      nuclearIslandRebarT: 43000,
      nuclearIslandRooms: 880,
      mainPumpCount: 4,
      nuclearIslandInstallPoints: 135000,
      nuclearIslandWeldJoints: 53000,
      hydroTestCount: 10,
      commissionTestCount: 430,
      remark: '仅登录内部可见堆型（E2E 自检）',
      basisNote: '示例口径：仅登录内部可见测试数据',
    })
    const publicItem = adminItem({
      id: 'test-public-hpr',
      name: '自检公开堆型（示例）',
      visibility: 'public',
      moduleVisibility: { commission: true },
      ratedPowerMw: 1400,
      containmentType: '双层安全壳',
      containmentDiameterM: 44,
      containmentHeightM: 60,
      nuclearIslandConcreteM3: 0,
      nuclearIslandRebarT: 33000,
      nuclearIslandRooms: 700,
      mainPumpCount: 4,
      nuclearIslandInstallPoints: 100000,
      nuclearIslandWeldJoints: 36000,
      hydroTestCount: 0,
      commissionTestCount: 390,
      remark: '显式 0 与非负整数校验示例',
      basisNote: '示例口径：调试模块仅登录内部可见',
    })

    // PUT 非法值：逐项 400 BAD_ITEMS 且不写草稿
    const putWith = (items: unknown, extra: Record<string, unknown> = {}) =>
      api('/api/admin/catalog/reactor-benchmark', admin, {
        method: 'PUT',
        body: JSON.stringify({
          items,
          batch: 'RB-E2E-BASE',
          dataAsOf: '2026-12-20',
          source: '堆型对标 E2E 草稿（示例）',
          isExample: true,
          ...extra,
        }),
      })
    const invalidCases: Array<[string, () => unknown]> = [
      ['缺少编号', () => [{ ...publicItem, id: '' }]],
      ['负值', () => [{ ...publicItem, nuclearIslandConcreteM3: -1 }]],
      ['非整数', () => [{ ...publicItem, mainPumpCount: 2.5 }]],
      ['正数项为 0', () => [{ ...publicItem, ratedPowerMw: 0 }]],
      ['重复编号', () => [publicItem, { ...publicItem, name: '重复编号副本' }]],
      ['非法可见级别', () => [{ ...publicItem, visibility: '保密' }]],
      ['未知受限模块', () => [{ ...publicItem, moduleVisibility: { unknown: true } }]],
      [
        '条目超上限',
        () => Array.from({ length: 501 }, (_, i) => ({ id: `over-${i}`, name: 'x' })),
      ],
    ]
    for (const [label, build] of invalidCases) {
      const r = await putWith(build())
      assert(
        r.status === 400 && r.body.code === 'BAD_ITEMS',
        `PUT 非法（${label}）应 400 BAD_ITEMS，得 ${r.status} ${JSON.stringify(r.body)}`,
      )
    }
    const badMetaPut = await putWith(baseItems, { batch: 'x'.repeat(121) })
    assert(
      badMetaPut.status === 400 && badMetaPut.body.code === 'BAD_META',
      `PUT 超长 meta 应 400 BAD_META，得 ${badMetaPut.status} ${JSON.stringify(badMetaPut.body)}`,
    )
    const draftAfterBad = await api('/api/admin/catalog/reactor-benchmark', admin)
    assert(
      draftAfterBad.status === 200 && draftAfterBad.body.draft === null,
      '非法 PUT 不应写入草稿',
    )

    // 正常保存草稿：修改 ap1000 + 新增内部堆型 + 新增公开受限模块堆型
    const firstDraft = baseItems.map((it) =>
      it.id === 'ap1000'
        ? { ...it, nuclearIslandConcreteM3: 160000, remark: '草稿修改未发布（E2E）' }
        : it,
    )
    firstDraft.push(internalItem, publicItem)
    const putOk = await putWith(firstDraft)
    assert(
      putOk.status === 200 &&
        putOk.body.ok === true &&
        putOk.body.saved === 'draft' &&
        putOk.body.meta?.batch === 'RB-E2E-BASE',
      `保存堆型对标草稿失败 ${putOk.status} ${JSON.stringify(putOk.body)}`,
    )
    const adminDraft = await api('/api/admin/catalog/reactor-benchmark', admin)
    assert(
      adminDraft.status === 200 &&
        adminDraft.body.draft?.items?.length === 10 &&
        adminDraft.body.draft?.meta?.batch === 'RB-E2E-BASE' &&
        adminDraft.body.draft?.meta?.source === '堆型对标 E2E 草稿（示例）',
      `草稿应含 10 条（8 种子+内部+公开）及 meta：${adminDraft.body.draft?.items?.length}`,
    )
    const frontBeforePub = await api('/api/catalog/reactor-benchmark')
    const apBefore = ((frontBeforePub.body.items || []) as RbItem[]).find(
      (it) => it.id === 'ap1000',
    )
    assert(
      frontBeforePub.status === 200 &&
        frontBeforePub.body.items?.length === 8 &&
        apBefore?.nuclearIslandConcreteM3 === 152000 &&
        !(frontBeforePub.body.items || []).some((it: RbItem) => it.id === 'test-public-hpr'),
      '保存草稿后发布前前台不应变化',
    )

    const pubBase = await api('/api/admin/catalog/reactor-benchmark/publish', admin, {
      method: 'POST',
      body: JSON.stringify({ note: '堆型对标 E2E 基线发布' }),
    })
    assert(
      pubBase.status === 200 &&
        pubBase.body.ok === true &&
        pubBase.body.meta?.batch === 'RB-E2E-BASE' &&
        pubBase.body.meta?.source === '堆型对标 E2E 草稿（示例）',
      `发布堆型对标基线失败 ${pubBase.status} ${JSON.stringify(pubBase.body)}`,
    )
    const guestAfterPub = await api('/api/catalog/reactor-benchmark')
    const guestAfterText = JSON.stringify(guestAfterPub.body)
    const guestAfterItems = (guestAfterPub.body.items || []) as RbItem[]
    const afterAp = guestAfterItems.find((it) => it.id === 'ap1000')
    const afterPublic = guestAfterItems.find((it) => it.id === 'test-public-hpr')
    assert(
      guestAfterPub.status === 200 &&
        guestAfterItems.length === 9 &&
        guestAfterPub.body.hiddenInternalCount === 1 &&
        !guestAfterItems.some((it) => it.id === 'test-internal-hpr') &&
        !guestAfterText.includes('test-internal-hpr') &&
        !guestAfterText.includes('仅登录内部可见堆型（E2E 自检）') &&
        afterAp?.nuclearIslandConcreteM3 === 160000 &&
        afterAp.remark === '草稿修改未发布（E2E）' &&
        afterPublic?.restrictedGroups?.includes('commission') === true &&
        afterPublic.hydroTestCount === null &&
        afterPublic.commissionTestCount === null &&
        afterPublic.nuclearIslandConcreteM3 === 0 &&
        guestAfterPub.body.catalog?.batch === 'RB-E2E-BASE',
      `发布后游客应只见 9 条（隐藏 1 条内部）且受限模块置空、显式 0 保留：${guestAfterPub.status} count=${guestAfterItems.length} hidden=${String(guestAfterPub.body.hiddenInternalCount)} pub=${JSON.stringify(afterPublic)?.slice(0, 220)}`,
    )
    const viewerAfterPub = await api('/api/catalog/reactor-benchmark', await login('demo_viewer'))
    const viewerAfterItems = (viewerAfterPub.body.items || []) as RbItem[]
    const viewerInternal = viewerAfterItems.find((it) => it.id === 'test-internal-hpr')
    const viewerPublic = viewerAfterItems.find((it) => it.id === 'test-public-hpr')
    assert(
      viewerAfterPub.status === 200 &&
        viewerAfterPub.body.viewer?.loggedIn === true &&
        viewerAfterPub.body.hiddenInternalCount === 0 &&
        viewerAfterItems.length === 10 &&
        viewerInternal?.visibility === 'internal' &&
        viewerInternal.ratedPowerMw === 1600 &&
        viewerInternal.nuclearIslandInstallPoints === 135000 &&
        viewerInternal.restrictedGroups === undefined &&
        viewerPublic?.restrictedGroups === undefined &&
        viewerPublic.hydroTestCount === 0 &&
        viewerPublic.commissionTestCount === 390,
      `登录用户应见全部 10 条且内部堆型/受限模块完整：${viewerAfterPub.status} count=${viewerAfterItems.length}`,
    )

    // 第二批草稿 → 发布 → 批次切回基线
    const secondItems = JSON.parse(JSON.stringify(adminDraft.body.draft.items)) as RbItem[]
    secondItems.push(
      adminItem({
        id: 'test-second-hpr',
        name: '第二批新增堆型（示例）',
        visibility: 'public',
        moduleVisibility: {},
        ratedPowerMw: 1150,
        containmentType: '双层安全壳',
        containmentDiameterM: 40,
        containmentHeightM: 56,
        nuclearIslandConcreteM3: 205000,
        nuclearIslandRebarT: 31000,
        nuclearIslandRooms: 690,
        mainPumpCount: 3,
        nuclearIslandInstallPoints: 98000,
        nuclearIslandWeldJoints: 38000,
        hydroTestCount: 8,
        commissionTestCount: 330,
        remark: '第二批发布测试',
        basisNote: '示例口径：第二批发布测试',
      }),
    )
    const putSecond = await putWith(secondItems, { batch: 'RB-E2E-SECOND' })
    assert(
      putSecond.status === 200 && putSecond.body.meta?.batch === 'RB-E2E-SECOND',
      `保存第二批草稿失败 ${putSecond.status} ${JSON.stringify(putSecond.body)}`,
    )
    const pubSecond = await api('/api/admin/catalog/reactor-benchmark/publish', admin, {
      method: 'POST',
      body: JSON.stringify({ note: '堆型对标 E2E 第二批发布' }),
    })
    assert(
      pubSecond.status === 200 && pubSecond.body.meta?.batch === 'RB-E2E-SECOND',
      `发布第二批失败 ${pubSecond.status} ${JSON.stringify(pubSecond.body)}`,
    )
    const frontSecond = await api('/api/catalog/reactor-benchmark')
    assert(
      frontSecond.status === 200 &&
        frontSecond.body.items?.length === 10 &&
        (frontSecond.body.items || []).some((it: RbItem) => it.id === 'test-second-hpr') &&
        frontSecond.body.catalog?.batch === 'RB-E2E-SECOND',
      `第二批发布后游客应见 10 条且含 test-second-hpr：${JSON.stringify((frontSecond.body.items || []).map((it: RbItem) => it.id))}`,
    )

    const batchesRes = await api('/api/admin/catalog/reactor-benchmark/batches', admin)
    const batches = (batchesRes.body.items || []) as Array<{
      id: string
      batch: string
      action: string
      note?: string | null
      by?: string | null
    }>
    const baseBatch = batches.find((b) => b.batch === 'RB-E2E-BASE' && b.action === 'publish')
    const secondBatch = batches.find((b) => b.batch === 'RB-E2E-SECOND' && b.action === 'publish')
    assert(
      batchesRes.status === 200 &&
        Boolean(baseBatch) &&
        Boolean(secondBatch) &&
        baseBatch?.by === 'demo:demo_admin' &&
        baseBatch?.note === '堆型对标 E2E 基线发布',
      `批次历史应含基线与第二批发布：${JSON.stringify(batches)?.slice(0, 280)}`,
    )
    const activate = await api(
      `/api/admin/catalog/reactor-benchmark/batches/${baseBatch!.id}/activate`,
      admin,
      { method: 'POST', body: JSON.stringify({}) },
    )
    assert(
      activate.status === 200 &&
        activate.body.ok === true &&
        activate.body.meta?.batch === 'RB-E2E-BASE',
      `切回基线批次失败 ${activate.status} ${JSON.stringify(activate.body)}`,
    )
    const frontBaseAgain = await api('/api/catalog/reactor-benchmark')
    assert(
      frontBaseAgain.status === 200 &&
        frontBaseAgain.body.items?.length === 9 &&
        !(frontBaseAgain.body.items || []).some((it: RbItem) => it.id === 'test-second-hpr') &&
        (frontBaseAgain.body.items || []).some((it: RbItem) => it.id === 'test-public-hpr') &&
        frontBaseAgain.body.hiddenInternalCount === 1 &&
        frontBaseAgain.body.catalog?.batch === 'RB-E2E-BASE',
      `批次切回后前台应恢复基线（9 条可见、隐藏 1 条内部、无第二批）：${frontBaseAgain.body.items?.length}`,
    )
    const adminAfterActivate = await api('/api/admin/catalog/reactor-benchmark', admin)
    assert(
      adminAfterActivate.status === 200 && adminAfterActivate.body.draft === null,
      '切回批次后应清除草稿',
    )
    const batchesAfter = await api('/api/admin/catalog/reactor-benchmark/batches', admin)
    const activatedRec = (batchesAfter.body.items || []).find(
      (b: { batch?: string; action?: string }) =>
        b.batch === 'RB-E2E-BASE' && b.action === 'activate',
    )
    assert(
      batchesAfter.status === 200 && Boolean(activatedRec),
      '批次历史应记录 activate 切回条目',
    )
    const activateMissing = await api(
      '/api/admin/catalog/reactor-benchmark/batches/not-exist-id/activate',
      admin,
      { method: 'POST', body: JSON.stringify({}) },
    )
    assert(
      activateMissing.status === 404 && activateMissing.body.code === 'NOT_FOUND',
      `切回不存在批次应 404 NOT_FOUND，得 ${activateMissing.status} ${JSON.stringify(activateMissing.body)}`,
    )

    const auditRes = await api('/api/admin/audit?limit=200', admin)
    assert(auditRes.status === 200 && Array.isArray(auditRes.body.items), '审计接口异常')
    type RbAudit = { action?: string; actorId?: string | null; detail?: Record<string, unknown> }
    const audits = auditRes.body.items as RbAudit[]
    const hasAudit = (action: string, pred: (d: Record<string, unknown>, a: RbAudit) => boolean) =>
      audits.some((a) => a.action === action && pred(a.detail || {}, a))
    assert(
      hasAudit(
        'catalog_draft_save',
        (d, a) =>
          a.actorId === 'demo:demo_admin' &&
          d.key === 'reactor-benchmark' &&
          d.count === 10 &&
          d.batch === 'RB-E2E-BASE',
      ) &&
        hasAudit(
          'catalog_publish',
          (d, a) =>
            a.actorId === 'demo:demo_admin' &&
            d.key === 'reactor-benchmark' &&
            d.batch === 'RB-E2E-BASE' &&
            d.note === '堆型对标 E2E 基线发布',
        ) &&
        hasAudit(
          'catalog_publish',
          (d, _a) => d.key === 'reactor-benchmark' && d.batch === 'RB-E2E-SECOND',
        ) &&
        hasAudit(
          'catalog_activate',
          (d, a) =>
            a.actorId === 'demo:demo_admin' &&
            d.key === 'reactor-benchmark' &&
            d.batch === 'RB-E2E-BASE' &&
            d.batchId === baseBatch!.id,
        ),
      '审计缺少堆型对标草稿保存/发布/批次切回记录',
    )
  })

  await check('堆型对标：xlsx/csv 导入预览确认、导出回导、非法校验与审计', async () => {
    const admin = await login('demo_admin')
    const exportJsonRes = await api('/api/admin/catalog/reactor-benchmark/export?format=json', admin)
    assert(
      exportJsonRes.status === 200 &&
        exportJsonRes.body.rowCount === 10 &&
        (exportJsonRes.body.headers || []).join('\u0001') === rbHeaders.join('\u0001'),
      `导出当前已发布数据异常：${exportJsonRes.status} rowCount=${String(exportJsonRes.body.rowCount)}`,
    )
    const exportedXlsx = Buffer.from(String(exportJsonRes.body.xlsxBase64 || ''), 'base64')
    const exportedParsed = parseFirstSheet(exportedXlsx)
    assert(
      exportedParsed.aoa.length === 11 &&
        exportedParsed.aoa[0].join('\u0001') === rbHeaders.join('\u0001'),
      `导出 xlsx 应含表头+10 行，得 ${exportedParsed.aoa.length}`,
    )
    const rowById = new Map<string, Array<string | number>>()
    for (let i = 1; i < exportedParsed.aoa.length; i++) {
      const row = exportedParsed.aoa[i]
      rowById.set(String(row[0]), [...row])
    }
    assert(
      rowById.has('epr') && rowById.has('test-public-hpr'),
      `导出数据缺少 epr/test-public-hpr：${JSON.stringify([...rowById.keys()])}`,
    )
    const eprRow = [...(rowById.get('epr') as Array<string | number>)]
    const updateRow = [...(rowById.get('test-public-hpr') as Array<string | number>)]
    updateRow[1] = '自检公开堆型（导入更新）'
    updateRow[16] = '导入更新备注（示例）'
    const newRow: Array<string | number> = [
      'test-import-new',
      '导入新增堆型（示例）',
      '公开',
      '安装',
      1400,
      '双层安全壳',
      44,
      60,
      220000,
      33000,
      710,
      4,
      100000,
      36000,
      7,
      320,
      '导入新增备注（示例）',
      '导入新增口径说明（示例）',
    ]
    const importXlsx = makeXlsx([rbHeaders, eprRow, updateRow, newRow])
    const importBody = (commit: boolean, extra: Record<string, unknown> = {}) => ({
      fileName: 'reactor-import.xlsx',
      fileBase64: importXlsx.toString('base64'),
      commit,
      batch: 'RB-IMPORT',
      dataAsOf: '2026-12-20',
      source: '堆型对标 E2E 导入（示例）',
      isExample: true,
      ...extra,
    })
    const preview = await api('/api/admin/catalog/reactor-benchmark/import', admin, {
      method: 'POST',
      body: JSON.stringify(importBody(false)),
    })
    assert(
      preview.status === 200 &&
        preview.body.ok === true &&
        preview.body.committed === false &&
        preview.body.saved === 'none' &&
        preview.body.preview?.format === 'xlsx' &&
        preview.body.preview?.fileName === 'reactor-import.xlsx' &&
        preview.body.preview?.importedRows === 3 &&
        preview.body.preview?.addedCount === 1 &&
        preview.body.preview?.updatedCount === 1 &&
        preview.body.preview?.unchangedCount === 1 &&
        preview.body.preview?.totalCount === 11 &&
        Array.isArray(preview.body.preview?.errors) &&
        preview.body.preview.errors.length === 0 &&
        String(preview.body.exampleBanner || '').includes('示例数据，非生产数据'),
      `导入预览统计不符：${preview.status} ${JSON.stringify(preview.body).slice(0, 380)}`,
    )
    const adminBeforeCommit = await api('/api/admin/catalog/reactor-benchmark', admin)
    const frontBeforeCommit = await api('/api/catalog/reactor-benchmark')
    assert(
      adminBeforeCommit.body.draft === null &&
        frontBeforeCommit.body.items?.length === 9 &&
        !(frontBeforeCommit.body.items || []).some((it: RbItem) => it.id === 'test-import-new') &&
        (frontBeforeCommit.body.items || []).find((it: RbItem) => it.id === 'test-public-hpr')
          ?.name === '自检公开堆型（示例）',
      '导入预览不应写入草稿或影响前台',
    )

    const commit = await api('/api/admin/catalog/reactor-benchmark/import', admin, {
      method: 'POST',
      body: JSON.stringify(importBody(true)),
    })
    assert(
      commit.status === 200 &&
        commit.body.ok === true &&
        commit.body.committed === true &&
        commit.body.saved === 'draft' &&
        commit.body.meta?.batch === 'RB-IMPORT' &&
        commit.body.importedRows === 3 &&
        commit.body.addedCount === 1 &&
        commit.body.updatedCount === 1 &&
        commit.body.totalCount === 11 &&
        commit.body.preview?.unchangedCount === 1,
      `确认导入写草稿失败：${commit.status} ${JSON.stringify(commit.body).slice(0, 380)}`,
    )
    const adminAfterCommit = await api('/api/admin/catalog/reactor-benchmark', admin)
    const draftItems = (adminAfterCommit.body.draft?.items || []) as RbItem[]
    const importedNew = draftItems.find((it) => it.id === 'test-import-new')
    const importedUpdate = draftItems.find((it) => it.id === 'test-public-hpr')
    const importedEpr = draftItems.find((it) => it.id === 'epr')
    assert(
      adminAfterCommit.status === 200 &&
        draftItems.length === 11 &&
        importedNew?.name === '导入新增堆型（示例）' &&
        importedNew.visibility === 'public' &&
        importedNew.moduleVisibility.install === true &&
        importedNew.ratedPowerMw === 1400 &&
        importedNew.commissionTestCount === 320 &&
        importedUpdate?.name === '自检公开堆型（导入更新）' &&
        importedUpdate.remark === '导入更新备注（示例）' &&
        importedUpdate.moduleVisibility.commission === true &&
        importedUpdate.nuclearIslandConcreteM3 === 0 &&
        importedEpr?.name === 'EPR' &&
        importedEpr.nuclearIslandConcreteM3 === 265000,
      `导入写入草稿后的条目不符：${JSON.stringify(draftItems.map((it) => it.id))}`,
    )
    const frontAfterCommit = await api('/api/catalog/reactor-benchmark')
    assert(
      frontAfterCommit.body.items?.length === 9 &&
        !(frontAfterCommit.body.items || []).some((it: RbItem) => it.id === 'test-import-new') &&
        (frontAfterCommit.body.items || []).find((it: RbItem) => it.id === 'test-public-hpr')
          ?.name === '自检公开堆型（示例）',
      '导入写草稿后前台未发布不应变化',
    )

    // 导出当前编辑态草稿（11 条）并可原样回导（全部未变化）
    const draftExport = await api('/api/admin/catalog/reactor-benchmark/export?format=json', admin)
    const draftExportBuffer = Buffer.from(String(draftExport.body.xlsxBase64 || ''), 'base64')
    const draftExportParsed = parseFirstSheet(draftExportBuffer)
    assert(
      draftExport.status === 200 &&
        draftExport.body.rowCount === 11 &&
        draftExportParsed.aoa.length === 12 &&
        draftExportParsed.aoa.some((row) => String(row[0]) === 'test-import-new'),
      `导出当前编辑态草稿应含 11 行（含 test-import-new）：${draftExport.status} ${draftExportParsed.aoa.length}`,
    )
    const roundtrip = await api('/api/admin/catalog/reactor-benchmark/import', admin, {
      method: 'POST',
      body: JSON.stringify({
        fileName: 'reactor-export-roundtrip.xlsx',
        fileBase64: draftExportBuffer.toString('base64'),
        commit: false,
      }),
    })
    assert(
      roundtrip.status === 200 &&
        roundtrip.body.committed === false &&
        roundtrip.body.preview?.format === 'xlsx' &&
        roundtrip.body.preview?.importedRows === 11 &&
        roundtrip.body.preview?.addedCount === 0 &&
        roundtrip.body.preview?.updatedCount === 0 &&
        roundtrip.body.preview?.unchangedCount === 11 &&
        roundtrip.body.preview?.totalCount === 11,
      `导出 xlsx 修改后可回导且全部未变化：${roundtrip.status} ${JSON.stringify(roundtrip.body.preview)}`,
    )

    // CSV 导入：legacy /import-csv 路径预览 → 确认写草稿
    const csvBase = String(draftExport.body.csvText || '')
    const csvNewLine =
      'test-csv-new,导入CSV新增堆型（示例）,公开,土建,1300,双层安全壳,42,58,210000,32000,700,3,99000,38000,8,310,CSV新增备注,CSV新增口径说明'
    const csvWithNew = `${csvBase.trimEnd()}\r\n${csvNewLine}\r\n`
    const csvMeta = {
      batch: 'RB-CSV-IMPORT',
      dataAsOf: '2026-12-20',
      source: '堆型对标 E2E CSV 导入（示例）',
      isExample: true,
    }
    const csvPreview = await api('/api/admin/catalog/reactor-benchmark/import-csv', admin, {
      method: 'POST',
      body: JSON.stringify({ csvText: csvWithNew, commit: false, ...csvMeta }),
    })
    assert(
      csvPreview.status === 200 &&
        csvPreview.body.committed === false &&
        csvPreview.body.preview?.format === 'csv' &&
        csvPreview.body.preview?.importedRows === 12 &&
        csvPreview.body.preview?.addedCount === 1 &&
        csvPreview.body.preview?.updatedCount === 0 &&
        csvPreview.body.preview?.unchangedCount === 11 &&
        csvPreview.body.preview?.totalCount === 12,
      `CSV 导入预览不符：${csvPreview.status} ${JSON.stringify(csvPreview.body).slice(0, 320)}`,
    )
    const csvCommit = await api('/api/admin/catalog/reactor-benchmark/import-csv', admin, {
      method: 'POST',
      body: JSON.stringify({ csvText: csvWithNew, commit: true, ...csvMeta }),
    })
    assert(
      csvCommit.status === 200 &&
        csvCommit.body.committed === true &&
        csvCommit.body.saved === 'draft' &&
        csvCommit.body.meta?.batch === 'RB-CSV-IMPORT' &&
        csvCommit.body.importedRows === 12 &&
        csvCommit.body.addedCount === 1 &&
        csvCommit.body.updatedCount === 0 &&
        csvCommit.body.totalCount === 12,
      `CSV 导入确认写草稿失败：${csvCommit.status} ${JSON.stringify(csvCommit.body).slice(0, 320)}`,
    )
    const adminAfterCsv = await api('/api/admin/catalog/reactor-benchmark', admin)
    assert(
      adminAfterCsv.body.draft?.items?.length === 12 &&
        (adminAfterCsv.body.draft.items as RbItem[]).some(
          (it) =>
            it.id === 'test-csv-new' &&
            it.moduleVisibility.civil === true &&
            it.ratedPowerMw === 1300,
        ),
      `CSV 导入后草稿应为 12 条且含 test-csv-new：${adminAfterCsv.body.draft?.items?.length}`,
    )
    const csvFilePreview = await api('/api/admin/catalog/reactor-benchmark/import', admin, {
      method: 'POST',
      body: JSON.stringify({
        fileName: 'reactor-current.csv',
        fileBase64: Buffer.from(csvWithNew, 'utf8').toString('base64'),
        commit: false,
      }),
    })
    assert(
      csvFilePreview.status === 200 &&
        csvFilePreview.body.preview?.format === 'csv' &&
        csvFilePreview.body.preview?.importedRows === 12 &&
        csvFilePreview.body.preview?.addedCount === 0 &&
        csvFilePreview.body.preview?.updatedCount === 0 &&
        csvFilePreview.body.preview?.unchangedCount === 12 &&
        csvFilePreview.body.preview?.totalCount === 12,
      `CSV 文件上传预览应 12 行全部未变化：${csvFilePreview.status} ${JSON.stringify(csvFilePreview.body.preview)}`,
    )

    // 非法格式/表头/逐行数值拦截
    const upload = (fileName: string, buffer: Buffer, extra: Record<string, unknown> = {}) =>
      api('/api/admin/catalog/reactor-benchmark/import', admin, {
        method: 'POST',
        body: JSON.stringify({ fileName, fileBase64: buffer.toString('base64'), ...extra }),
      })
    const xlsMagic = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0, 0, 0])
    const badUploads: Array<{
      label: string
      fileName: string
      buffer?: Buffer
      fileBase64?: string
      code: string
    }> = [
      {
        label: '旧版 xls 二进制',
        fileName: 'legacy.xls',
        buffer: xlsMagic,
        code: 'BAD_FORMAT',
      },
      {
        label: 'ZIP 伪装 csv',
        fileName: 'fake.csv',
        buffer: Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.from('not-real')]),
        code: 'BAD_FORMAT',
      },
      {
        label: '非法扩展名',
        fileName: 'notes.txt',
        buffer: Buffer.from('堆型编号'),
        code: 'BAD_FORMAT',
      },
      {
        label: '非法 Base64',
        fileName: 'bad.xlsx',
        fileBase64: '!!!not-base64!!!',
        code: 'BAD_FILE',
      },
      {
        label: '空内容 csv',
        fileName: 'empty.csv',
        buffer: Buffer.from('\uFEFF   ', 'utf8'),
        code: 'EMPTY_FILE',
      },
    ]
    for (const c of badUploads) {
      const r = await upload(
        c.fileName,
        c.buffer ?? Buffer.alloc(0),
        c.fileBase64 !== undefined ? { fileBase64: c.fileBase64 } : {},
      )
      assert(
        r.status === 400 && r.body.code === c.code,
        `${c.label} 应 400 ${c.code}，得 ${r.status} ${JSON.stringify(r.body).slice(0, 220)}`,
      )
    }
    const emptyBody = await api('/api/admin/catalog/reactor-benchmark/import', admin, {
      method: 'POST',
      body: JSON.stringify({}),
    })
    assert(
      emptyBody.status === 400 && emptyBody.body.code === 'BAD_BODY',
      `空请求体应 400 BAD_BODY，得 ${emptyBody.status} ${JSON.stringify(emptyBody.body)}`,
    )

    const hdrMinusOne = rbHeaders.slice(0, -1)
    const hdrExtra = [...rbHeaders, '多余列']
    const hdrSwapped = [...rbHeaders]
    ;[hdrSwapped[0], hdrSwapped[1]] = [hdrSwapped[1], hdrSwapped[0]]
    const badHeaderCases: Array<{ label: string; header: string[]; mentions: string }> = [
      { label: '缺少列', header: hdrMinusOne, mentions: '缺少列' },
      { label: '多余列', header: hdrExtra, mentions: '多余' },
      { label: '列顺序错误', header: hdrSwapped, mentions: '列顺序' },
    ]
    for (const c of badHeaderCases) {
      const csv = XLSX.utils.sheet_to_csv(
        XLSX.utils.aoa_to_sheet([c.header, ['x', 'x']]),
      )
      const r = await api('/api/admin/catalog/reactor-benchmark/import', admin, {
        method: 'POST',
        body: JSON.stringify({ csvText: csv, commit: false }),
      })
      assert(
        r.status === 400 &&
          r.body.code === 'BAD_HEADER' &&
          String(r.body.error || '').includes(c.mentions),
        `${c.label}应 400 BAD_HEADER，得 ${r.status} ${JSON.stringify(r.body).slice(0, 220)}`,
      )
    }
    const badOrderXlsx = await upload('bad-order.xlsx', makeXlsx([hdrSwapped, ['x', 'x']]))
    assert(
      badOrderXlsx.status === 400 &&
        badOrderXlsx.body.code === 'BAD_HEADER' &&
        String(badOrderXlsx.body.error || '').includes('列顺序'),
      `xlsx 错序表头应 400 BAD_HEADER，得 ${badOrderXlsx.status} ${JSON.stringify(badOrderXlsx.body).slice(0, 220)}`,
    )
    const headerOnlyCsv = XLSX.utils.sheet_to_csv(XLSX.utils.aoa_to_sheet([rbHeaders]))
    const headerOnly = await api('/api/admin/catalog/reactor-benchmark/import', admin, {
      method: 'POST',
      body: JSON.stringify({ csvText: headerOnlyCsv, commit: false }),
    })
    assert(
      headerOnly.status === 400 &&
        headerOnly.body.code === 'EMPTY_DATA' &&
        String(headerOnly.body.error || '').includes('缺少数据行'),
      `仅表头应 400 EMPTY_DATA，得 ${headerOnly.status} ${JSON.stringify(headerOnly.body).slice(0, 220)}`,
    )

    const goodRow = (id: string, name: string, overrides: Record<number, string | number> = {}) => {
      const row: Array<string | number> = [
        id,
        name,
        '公开',
        '',
        1200,
        '双层安全壳',
        40,
        50,
        215000,
        33000,
        700,
        3,
        100000,
        39000,
        8,
        340,
        '',
        '',
      ]
      for (const [idx, val] of Object.entries(overrides)) row[Number(idx)] = val
      return row
    }
    const rowBadMetrics = goodRow('bad-metrics', '坏数值堆型', {
      4: 0,
      8: -5,
      10: 1.5,
    })
    const rowDup1 = goodRow('dup-id', '重复堆型一')
    const rowDup2 = goodRow('dup-id', '重复堆型二')
    const rowBadMeta = goodRow('bad-meta', '坏元数据堆型', {
      2: '保密',
      3: '安装/未知模块',
    })
    const rowNoName = goodRow('bad-noname', '')
    const badRowsCsv = XLSX.utils.sheet_to_csv(
      XLSX.utils.aoa_to_sheet([
        rbHeaders,
        rowBadMetrics,
        rowDup1,
        rowDup2,
        rowBadMeta,
        rowNoName,
      ]),
    )
    const badRows = await api('/api/admin/catalog/reactor-benchmark/import', admin, {
      method: 'POST',
      body: JSON.stringify({ csvText: badRowsCsv, commit: false }),
    })
    const rowErrors = (badRows.body.errors || []) as Array<{
      row: number
      column: string
      message: string
    }>
    const hasRowError = (row: number, column: string, mention: string) =>
      rowErrors.some(
        (e) => e.row === row && e.column.includes(column) && e.message.includes(mention),
      )
    assert(
      badRows.status === 400 &&
        badRows.body.code === 'IMPORT_VALIDATION_FAILED' &&
        rowErrors.length === 7 &&
        String(badRows.body.error || '').includes('共 7 项错误') &&
        hasRowError(2, '额定电功率（MW）', '大于 0') &&
        hasRowError(2, '核岛结构混凝土量（m³）', '非负') &&
        hasRowError(2, '核岛房间数（间）', '非负整数') &&
        hasRowError(4, '堆型编号', '重复') &&
        hasRowError(4, '堆型编号', '第 3 行') &&
        hasRowError(5, '可见级别（公开/内部）', '不合法') &&
        hasRowError(5, '仅登录内部可见模块（基本/土建/安装/调试）', '无法识别') &&
        hasRowError(6, '堆型名称', '必填'),
      `逐行导入校验错误不符（共 ${rowErrors.length} 项）：${JSON.stringify(rowErrors).slice(0, 650)}`,
    )
    const overflowRow = [...goodRow('overflow-id', '多余列堆型'), 'ext']
    const overflow = await upload('overflow.xlsx', makeXlsx([rbHeaders, overflowRow]))
    const overflowErrors = (overflow.body.errors || []) as Array<{
      row: number
      column: string
      message: string
    }>
    assert(
      overflow.status === 400 &&
        overflow.body.code === 'IMPORT_VALIDATION_FAILED' &&
        overflowErrors.some(
          (e) => e.row === 2 && e.column === '整行' && e.message.includes('多于表头列数'),
        ),
      `xlsx 多余列应逐行拦截：${overflow.status} ${JSON.stringify(overflow.body).slice(0, 260)}`,
    )

    const oneValidCsv = XLSX.utils.sheet_to_csv(
      XLSX.utils.aoa_to_sheet([rbHeaders, goodRow('meta-check-id', '元数据超长测试')]),
    )
    const badMetaImport = await api('/api/admin/catalog/reactor-benchmark/import', admin, {
      method: 'POST',
      body: JSON.stringify({
        csvText: oneValidCsv,
        commit: true,
        batch: 'y'.repeat(121),
      }),
    })
    assert(
      badMetaImport.status === 400 && badMetaImport.body.code === 'BAD_META',
      `导入超长 meta 应 400 BAD_META，得 ${badMetaImport.status} ${JSON.stringify(badMetaImport.body)}`,
    )
    const adminAfterBadImports = await api('/api/admin/catalog/reactor-benchmark', admin)
    const finalDraftItems = (adminAfterBadImports.body.draft?.items || []) as RbItem[]
    assert(
      adminAfterBadImports.status === 200 &&
        finalDraftItems.length === 12 &&
        !finalDraftItems.some((it) => it.id === 'meta-check-id') &&
        finalDraftItems.some((it) => it.id === 'test-csv-new'),
      `所有非法导入/超长 meta 均不应改动草稿（应仍 12 条）：${finalDraftItems.length}`,
    )

    const auditRes = await api('/api/admin/audit?limit=200', admin)
    assert(auditRes.status === 200 && Array.isArray(auditRes.body.items), '审计接口异常')
    type RbAudit = { action?: string; actorId?: string | null; detail?: Record<string, unknown> }
    const audits = auditRes.body.items as RbAudit[]
    const hasAudit = (action: string, pred: (d: Record<string, unknown>, a: RbAudit) => boolean) =>
      audits.some((a) => a.action === action && pred(a.detail || {}, a))
    assert(
      hasAudit(
        'catalog_csv_import',
        (d, a) =>
          a.actorId === 'demo:demo_admin' &&
          d.key === 'reactor-benchmark' &&
          d.format === 'xlsx' &&
          d.fileName === 'reactor-import.xlsx' &&
          d.importedRows === 3 &&
          d.updatedCount === 1 &&
          d.addedCount === 1 &&
          d.unchangedCount === 1 &&
          d.totalCount === 11 &&
          d.batch === 'RB-IMPORT',
      ) &&
        hasAudit(
          'catalog_csv_import',
          (d, a) =>
            a.actorId === 'demo:demo_admin' &&
            d.key === 'reactor-benchmark' &&
            d.format === 'csv' &&
            !('fileName' in d) &&
            d.importedRows === 12 &&
            d.addedCount === 1 &&
            d.unchangedCount === 11 &&
            d.totalCount === 12 &&
            d.batch === 'RB-CSV-IMPORT',
        ),
      '审计缺少堆型对标 xlsx/csv 导入记录',
    )

    // 还原为 8 种示例种子，避免影响后续运行时检查或复用临时库
    const restorePut = await api('/api/admin/catalog/reactor-benchmark', admin, {
      method: 'PUT',
      body: JSON.stringify({
        items: rbOriginal,
        batch: 'RB-E2E-RESTORE',
        dataAsOf: '2026-12-20',
        source: '堆型对标 E2E 还原示例种子',
        isExample: true,
      }),
    })
    assert(
      restorePut.status === 200 && restorePut.body.ok === true,
      `还原示例种子草稿失败 ${restorePut.status} ${JSON.stringify(restorePut.body)}`,
    )
    const restorePublish = await api('/api/admin/catalog/reactor-benchmark/publish', admin, {
      method: 'POST',
      body: JSON.stringify({ note: '堆型对标 E2E 还原示例种子' }),
    })
    assert(
      restorePublish.status === 200 && restorePublish.body.meta?.batch === 'RB-E2E-RESTORE',
      `还原示例种子发布失败 ${restorePublish.status} ${JSON.stringify(restorePublish.body)}`,
    )
    const guestRestored = await api('/api/catalog/reactor-benchmark')
    const restoredItems = (guestRestored.body.items || []) as RbItem[]
    assert(
      guestRestored.status === 200 &&
        restoredItems.length === 8 &&
        restoredItems.find((it) => it.id === 'ap1000')?.nuclearIslandConcreteM3 === 152000 &&
        restoredItems.find((it) => it.id === 'cn-hpr15')?.restrictedGroups?.includes('install') ===
          true &&
        !restoredItems.some((it) => it.id === 'test-public-hpr' || it.id === 'test-import-new'),
      `恢复示例种子后前台应回到 8 种初始状态：${restoredItems.length}`,
    )
  })

  await check('三平三高三优：权限、示例种子与受控文件访问', async () => {
    const reviewer = await login('demo_reviewer')
    const admin = await login('demo_admin')
    const viewer = await login('demo_viewer')

    // 非内容审核/管理角色全部 403（未登录 / viewer / contributor / cost / admin）
    const deniedRoles: Array<[string, string | null]> = [
      ['未登录', null],
      ['demo_viewer', viewer],
      ['demo_contributor', await login('demo_contributor')],
      ['demo_cost', await login('demo_cost')],
      ['demo_admin', admin],
    ]
    for (const [role, jar] of deniedRoles) {
      const probe = await Promise.all([
        api('/api/admin/methodology', jar || undefined),
        api('/api/admin/methodology', jar || undefined, {
          method: 'PUT',
          body: JSON.stringify({ dimensions: [], achievements: [], cases: [] }),
        }),
        api('/api/admin/methodology/publish', jar || undefined, {
          method: 'POST',
          body: JSON.stringify({}),
        }),
        api('/api/admin/methodology/batches', jar || undefined),
        api('/api/admin/methodology/upload', jar || undefined, {
          method: 'POST',
          body: JSON.stringify({ kind: 'policy', fileName: 'x.pdf', fileBase64: 'JVBERi0=' }),
        }),
      ])
      assert(
        probe.every((r) => r.status === 403),
        `非内容审核角色 ${role} 访问三平三高三优后台应全部 403，得 ${probe.map((r) => r.status).join('/')}`,
      )
    }

    type MethAch = {
      id?: string
      title?: string
      gate?: string
      dimensionIds?: string[]
      fileIds?: string[]
      visibility?: string
      files?: Array<{ id?: string; kind?: string; format?: string; previewMode?: string; restricted?: boolean }>
    }
    type MethCase = { id?: string; type?: string; visibility?: string }
    type MethAdmin = {
      ok?: boolean
      key?: string
      published?: { dimensions?: Array<{ id?: string; name?: string }>; achievements?: MethAch[]; cases?: MethCase[]; meta?: { batch?: string | null } } | null
      draft?: unknown
      files?: Array<{ id?: string; kind?: string; format?: string }>
      batches?: Array<{ id?: string; batch?: string; action?: string; note?: string; by?: string }>
      gates?: Array<{ id?: string; chain?: boolean }>
    }
    const adminRes = await api('/api/admin/methodology', reviewer)
    const adminBody = adminRes.body as MethAdmin
    assert(
      adminRes.status === 200 &&
        adminBody.ok === true &&
        adminBody.key === 'three-principles' &&
        adminBody.draft === null &&
        adminBody.published?.dimensions?.length === 9 &&
        adminBody.published?.achievements?.length === 5 &&
        adminBody.published?.cases?.length === 7 &&
        (adminBody.files || []).length >= 10 &&
        (adminBody.files || []).filter((f) => f.kind === 'policy' && f.format === 'PDF').length >= 5 &&
        (adminBody.files || []).filter((f) => f.kind === 'calc' && f.format === 'XLSX').length >= 5 &&
        (adminBody.gates || []).length === 6 &&
        (adminBody.batches || []).some((b) => b.batch === 'METH-SEED-01' && b.action === 'publish'),
      `reviewer 读取三平三高三优后台异常：${adminRes.status} ${JSON.stringify(adminBody).slice(0, 300)}`,
    )
    assert(
      adminBody.published?.achievements?.every((a) => a.visibility === 'public') &&
        adminBody.published?.achievements?.every((a) => (a.fileIds || []).length === 2) &&
        adminBody.published?.cases?.filter((c) => c.type === 'positive').length === 3 &&
        adminBody.published?.cases?.filter((c) => c.type === 'negative').length === 4,
      '种子应含 5 项公开成果（每项 1 制度文档 + 1 计算表）与 7 条案例（正 3 反 4）',
    )

    // 游客视图：5 成果 / 10 文件 / 正 3 反 3，内部案例被服务端剥离
    const guestRaw = await rawFetch('/api/methodology/three-principles')
    const guestText = guestRaw.text()
    const guest = JSON.parse(guestText || '{}') as {
      dimensions?: unknown[]
      achievements?: MethAch[]
      cases?: MethCase[]
      hiddenInternalCount?: number
      viewer?: { loggedIn?: boolean }
      loginHint?: string | null
      exampleBanner?: string
    }
    const guestFiles = (guest.achievements || []).flatMap((a) => a.files || [])
    assert(
      guestRaw.status === 200 &&
        (guestRaw.headers.get('cache-control') || '').includes('no-store') &&
        guest.dimensions?.length === 9 &&
        guest.achievements?.length === 5 &&
        guestFiles.length === 10 &&
        guestFiles.filter((f) => f.format === 'PDF' && f.previewMode === 'pdf').length === 5 &&
        guestFiles.filter((f) => f.format === 'XLSX' && f.previewMode === 'xlsx').length === 5 &&
        guest.cases?.length === 6 &&
        guest.cases.filter((c) => c.type === 'positive').length === 3 &&
        guest.cases.filter((c) => c.type === 'negative').length === 3 &&
        guest.hiddenInternalCount === 1 &&
        guest.viewer?.loggedIn === false &&
        typeof guest.loginHint === 'string' &&
        guest.exampleBanner === '示例数据，非生产数据' &&
        !guestText.includes('case-neg-internal-commercial') &&
        !guestText.includes('尾项拖期侵蚀商运窗口'),
      `游客视图异常：status=${guestRaw.status} ach=${guest.achievements?.length} files=${guestFiles.length} cases=${guest.cases?.length} hidden=${guest.hiddenInternalCount}`,
    )

    // 游客直链内部案例 / 未知案例 / 未知文件
    const internalCaseGuest = await api(
      '/api/methodology/three-principles/cases/case-neg-internal-commercial',
    )
    assert(
      internalCaseGuest.status === 403 && internalCaseGuest.body.code === 'INTERNAL_ONLY',
      `游客直链内部案例应 403 INTERNAL_ONLY，得 ${internalCaseGuest.status} ${JSON.stringify(internalCaseGuest.body)}`,
    )
    const missingCaseGuest = await api('/api/methodology/three-principles/cases/case-not-exist')
    assert(
      missingCaseGuest.status === 404 && missingCaseGuest.body.code === 'NOT_FOUND',
      `未知案例应 404 NOT_FOUND，得 ${missingCaseGuest.status}`,
    )
    for (const mode of ['preview', 'download'] as const) {
      const missingFile = await api(
        `/api/methodology/three-principles/file/mfile-not-exist/${mode}`,
      )
      assert(
        missingFile.status === 404 && missingFile.body.code === 'NOT_FOUND',
        `未知文件 ${mode} 应 404 NOT_FOUND，得 ${missingFile.status}`,
      )
    }

    // 游客公开文件：PDF 在线预览（inline %PDF-）、下载（attachment）、XLSX 本地解析预览
    const pdfPreview = await rawFetch(
      '/api/methodology/three-principles/file/mfile-fcd-policy/preview',
    )
    assert(
      pdfPreview.status === 200 &&
        (pdfPreview.headers.get('content-type') || '').startsWith('application/pdf') &&
        (pdfPreview.headers.get('content-disposition') || '').startsWith('inline') &&
        pdfPreview.buffer.subarray(0, 5).toString('latin1') === '%PDF-',
      `PDF 预览异常：${pdfPreview.status} ${pdfPreview.headers.get('content-type')} ${pdfPreview.headers.get('content-disposition')}`,
    )
    const pdfDownload = await rawFetch(
      '/api/methodology/three-principles/file/mfile-fcd-policy/download',
    )
    assert(
      pdfDownload.status === 200 &&
        (pdfDownload.headers.get('content-disposition') || '').startsWith('attachment') &&
        pdfDownload.buffer.subarray(0, 5).toString('latin1') === '%PDF-',
      `PDF 下载异常：${pdfDownload.status} ${pdfDownload.headers.get('content-disposition')}`,
    )
    const xlsxPreview = await api(
      '/api/methodology/three-principles/file/mfile-fcd-calc/preview',
    )
    assert(
      xlsxPreview.status === 200 &&
        xlsxPreview.body.previewMode === 'xlsx' &&
        xlsxPreview.body.file?.format === 'XLSX' &&
        xlsxPreview.body.file?.previewMode === 'xlsx' &&
        JSON.stringify(xlsxPreview.body.sheetNames) === JSON.stringify(['评估说明', '成熟度计算表']) &&
        xlsxPreview.body.sheets?.length === 2 &&
        xlsxPreview.body.sheets[1]?.rows?.[0]?.includes('评估维度') &&
        xlsxPreview.body.sheets[1]?.rows?.some((r: unknown[]) => r.includes('合计')),
      `XLSX 计算表预览异常：${xlsxPreview.status} ${JSON.stringify(xlsxPreview.body).slice(0, 220)}`,
    )
    const xlsxDownload = await rawFetch(
      '/api/methodology/three-principles/file/mfile-fcd-calc/download',
    )
    assert(
      xlsxDownload.status === 200 &&
        (xlsxDownload.headers.get('content-disposition') || '').startsWith('attachment') &&
        xlsxDownload.buffer[0] === 0x50 &&
        xlsxDownload.buffer[1] === 0x4b,
      `XLSX 下载异常：${xlsxDownload.status} ${xlsxDownload.headers.get('content-disposition')}`,
    )

    // 登录视图：正 3 反 4（含 1 条内部案例），hiddenInternalCount=0
    const loggedRes = await api('/api/methodology/three-principles', viewer)
    const loggedCases = (loggedRes.body.cases || []) as MethCase[]
    assert(
      loggedRes.status === 200 &&
        loggedRes.body.viewer?.loggedIn === true &&
        loggedRes.body.loginHint === null &&
        loggedRes.body.achievements?.length === 5 &&
        loggedCases.length === 7 &&
        loggedCases.filter((c) => c.type === 'positive').length === 3 &&
        loggedCases.filter((c) => c.type === 'negative').length === 4 &&
        loggedRes.body.hiddenInternalCount === 0 &&
        loggedCases.some((c) => c.id === 'case-neg-internal-commercial' && c.visibility === 'internal'),
      `登录视图异常：${loggedRes.status} cases=${loggedCases.length} hidden=${loggedRes.body.hiddenInternalCount}`,
    )
    const publicCaseLogged = await api(
      '/api/methodology/three-principles/cases/case-pos-fcd-readiness',
      viewer,
    )
    assert(
      publicCaseLogged.status === 200 &&
        publicCaseLogged.body.item?.id === 'case-pos-fcd-readiness' &&
        typeof publicCaseLogged.body.watermark === 'string',
      `登录读取公开案例异常：${publicCaseLogged.status}`,
    )

    // 内部案例详情带水印，并写入 methodology_case_view 审计
    const internalCaseLogged = await api(
      '/api/methodology/three-principles/cases/case-neg-internal-commercial',
      viewer,
    )
    assert(
      internalCaseLogged.status === 200 &&
        internalCaseLogged.body.item?.id === 'case-neg-internal-commercial' &&
        internalCaseLogged.body.item?.visibility === 'internal' &&
        typeof internalCaseLogged.body.watermark === 'string' &&
        internalCaseLogged.body.watermark.length > 0,
      `登录读取内部案例异常：${internalCaseLogged.status} ${JSON.stringify(internalCaseLogged.body).slice(0, 160)}`,
    )
    const auditRes = await api('/api/admin/audit?limit=200', reviewer)
    assert(auditRes.status === 200 && Array.isArray(auditRes.body.items), '审计接口异常')
    const audits = auditRes.body.items as Array<{
      action?: string
      actorId?: string | null
      detail?: Record<string, unknown>
    }>
    assert(
      audits.some(
        (a) =>
          a.action === 'methodology_case_view' &&
          a.actorId === 'demo:demo_viewer' &&
          a.detail?.caseId === 'case-neg-internal-commercial' &&
          a.detail?.visibility === 'internal',
      ),
      '缺少内部案例访问审计 methodology_case_view（demo_viewer）',
    )
  })

  await check('三平三高三优：上传校验、草稿隔离→发布生效、编辑删除、内部访问审计与批次切回', async () => {
    type MethMetric = { label: string; value: string; unit?: string }
    type MethDim = {
      id: string
      groupId?: string
      name: string
      subtitle: string
      summary: string
      points: string[]
      linkLabel: string
      linkHref: string
    }
    type MethAchFull = {
      id: string
      title: string
      gate: string
      dimensionIds: string[]
      versionLabel: string
      publishYear: number
      summary: string
      points: string[]
      metrics: MethMetric[]
      fileIds: string[]
      visibility: string
    }
    type MethCaseFull = {
      id: string
      type: string
      title: string
      dimensionIds: string[]
      visibility: string
      projectLabel: string
      summary: string
      approach: string
      outcomes: MethMetric[]
      metrics: MethMetric[]
      linkLabel: string
      linkHref: string
      violatedRule: string
      consequenceChain: string[]
      consequence: string
      prevention: string[]
    }
    type MethPayload = { dimensions: MethDim[]; achievements: MethAchFull[]; cases: MethCaseFull[] }

    const reviewer = await login('demo_reviewer')
    const viewer = await login('demo_viewer')
    const admin = await login('demo_admin')

    const adminGet = await api('/api/admin/methodology', reviewer)
    assert(
      adminGet.status === 200 &&
        adminGet.body.published?.achievements?.length === 5 &&
        adminGet.body.published?.cases?.length === 7 &&
        adminGet.body.draft === null,
      `读取三平三高三优后台基线失败 ${adminGet.status}`,
    )
    const seedBatchId = (adminGet.body.batches as Array<{ id?: string; batch?: string }>).find(
      (b) => b.batch === 'METH-SEED-01',
    )?.id
    assert(typeof seedBatchId === 'string' && seedBatchId, '缺少 METH-SEED-01 种子批次')
    const seedPayload = JSON.parse(
      JSON.stringify({
        dimensions: adminGet.body.published.dimensions,
        achievements: adminGet.body.published.achievements,
        cases: adminGet.body.published.cases,
      }),
    ) as MethPayload
    assert(
      seedPayload.dimensions.length === 9 &&
        seedPayload.achievements.length === 5 &&
        seedPayload.cases.length === 7,
      '后台已发布基线应为 9 维 / 5 成果 / 7 案例',
    )

    const upload = (body: Record<string, unknown>) =>
      api('/api/admin/methodology/upload', reviewer, {
        method: 'POST',
        body: JSON.stringify(body),
      })

    // 上传校验：类型、文件名、Base64、扩展名、魔数、大小上限
    const tinyPdf = Buffer.from(
      '%PDF-1.4\n% E2E methodology sample\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n',
      'latin1',
    )
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.aoa_to_sheet([
        ['指标', '数值'],
        ['加权成熟度', 4.2],
        ['门禁', '综合'],
      ]),
      'E2E计算',
    )
    const tinyXlsx = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer
    const uploadCases: Array<[string, Record<string, unknown>, number, string]> = [
      ['非法归类', { kind: 'other', fileName: 'a.pdf', fileBase64: tinyPdf.toString('base64') }, 400, 'BAD_KIND'],
      ['路径穿越文件名', { kind: 'policy', fileName: '../evil.pdf', fileBase64: tinyPdf.toString('base64') }, 400, 'BAD_FILE_NAME'],
      ['空内容', { kind: 'policy', fileName: 'empty.pdf', fileBase64: '' }, 400, 'FILE_REQUIRED'],
      ['非法 Base64', { kind: 'policy', fileName: 'bad.pdf', fileBase64: '!!!not-base64' }, 400, 'BAD_FILE_BASE64'],
      ['制度文档传 xlsx', { kind: 'policy', fileName: 'calc.xlsx', fileBase64: tinyXlsx.toString('base64') }, 400, 'BAD_FILE_TYPE'],
      ['计算表传 pdf', { kind: 'calc', fileName: 'doc.pdf', fileBase64: tinyPdf.toString('base64') }, 400, 'BAD_FILE_TYPE'],
      ['PDF 魔数错误', { kind: 'policy', fileName: 'fake.pdf', fileBase64: Buffer.from('not a pdf').toString('base64') }, 400, 'BAD_FILE_MAGIC'],
      ['XLSX 魔数错误', { kind: 'calc', fileName: 'fake.xlsx', fileBase64: tinyPdf.toString('base64') }, 400, 'BAD_FILE_MAGIC'],
    ]
    for (const [label, body, status, code] of uploadCases) {
      const r = await upload(body)
      assert(
        r.status === status && r.body.code === code,
        `上传校验（${label}）应 ${status} ${code}，得 ${r.status} ${JSON.stringify(r.body)}`,
      )
    }
    const hugeBase64 = Buffer.alloc(20 * 1024 * 1024 + 1, 0x41).toString('base64')
    const hugeRes = await upload({ kind: 'policy', fileName: 'huge.pdf', fileBase64: hugeBase64 })
    assert(
      hugeRes.status === 413 && hugeRes.body.code === 'FILE_TOO_LARGE',
      `超过 20MB 上传应 413 FILE_TOO_LARGE，得 ${hugeRes.status} ${JSON.stringify(hugeRes.body)}`,
    )

    // 合法上传：1 份 PDF 制度文档 + 1 份真实 .xlsx 计算表
    const pdfUp = await upload({
      kind: 'policy',
      fileName: 'E2E 受控制度（示例）.pdf',
      fileBase64: tinyPdf.toString('base64'),
    })
    assert(
      pdfUp.status === 200 &&
        pdfUp.body.ok === true &&
        /^mfile-/.test(String(pdfUp.body.file?.id || '')) &&
        pdfUp.body.file?.format === 'PDF' &&
        pdfUp.body.file?.kind === 'policy' &&
        pdfUp.body.file?.previewMode === 'pdf' &&
        pdfUp.body.file?.fileName === 'E2E 受控制度（示例）.pdf' &&
        pdfUp.body.storageDir === 'methodology-files',
      `上传合法 PDF 失败：${pdfUp.status} ${JSON.stringify(pdfUp.body).slice(0, 200)}`,
    )
    const xlsxUp = await upload({
      kind: 'calc',
      fileName: 'E2E 受控计算表（示例）.xlsx',
      fileBase64: tinyXlsx.toString('base64'),
    })
    assert(
      xlsxUp.status === 200 &&
        xlsxUp.body.ok === true &&
        /^mfile-/.test(String(xlsxUp.body.file?.id || '')) &&
        xlsxUp.body.file?.format === 'XLSX' &&
        xlsxUp.body.file?.kind === 'calc' &&
        xlsxUp.body.file?.previewMode === 'xlsx' &&
        xlsxUp.body.file?.fileName === 'E2E 受控计算表（示例）.xlsx',
      `上传合法 XLSX 失败：${xlsxUp.status} ${JSON.stringify(xlsxUp.body).slice(0, 200)}`,
    )
    const pdfFileId = String(pdfUp.body.file.id)
    const xlsxFileId = String(xlsxUp.body.file.id)

    // 组装修改后的整份内容：修改维度与成果、新增内部成果与公开正面案例
    const modified = JSON.parse(JSON.stringify(seedPayload)) as MethPayload
    modified.dimensions[0].name = '高质量开工（E2E 修改）'
    modified.dimensions[0].subtitle = 'E2E 修订副标题'
    modified.dimensions[0].linkHref = '/topics'
    modified.dimensions[0].linkLabel = '查看专题'
    modified.achievements[0].title = `${modified.achievements[0].title}（E2E 修订）`
    modified.achievements[0].summary = `${modified.achievements[0].summary}（E2E 修订）`
    modified.achievements[0].points = [...modified.achievements[0].points, 'E2E 新增要点']
    modified.achievements[0].metrics = [...modified.achievements[0].metrics, { label: 'E2E 指标', value: '1', unit: '项' }]
    const internalAch: MethAchFull = {
      id: 'meth-e2e-internal',
      title: 'E2E 内部受控成果（示例）',
      gate: 'comprehensive',
      dimensionIds: ['comprehensive_excellence', 'overall_excellence', 'high_quality_operate'],
      versionLabel: 'V9.9',
      publishYear: 2026,
      summary: '仅登录内部人员可见的受控成果（E2E 自检，示例数据，非生产数据）。',
      points: ['内部要点一：受控访问', '内部要点二：审计留痕'],
      metrics: [{ label: '受控指标', value: '100', unit: '%' }],
      fileIds: [pdfFileId, xlsxFileId],
      visibility: 'internal',
    }
    modified.achievements.push(internalAch)
    const newCase: MethCaseFull = {
      id: 'case-pos-e2e',
      type: 'positive',
      title: 'E2E 新增正面标杆（示例）',
      dimensionIds: ['high_quality_start', 'balance'],
      visibility: 'public',
      projectLabel: 'E2E 示例项目（脱敏）',
      summary: 'E2E 保存草稿后发布生效的正面案例。',
      approach: '通过清单化销项与周例会复核实现高质量开工。',
      outcomes: [{ label: '闭环率', value: '100', unit: '%' }],
      metrics: [],
      linkLabel: '查看门禁成果',
      linkHref: '/methodology/three-principles#sec-gates',
      violatedRule: '',
      consequenceChain: [],
      consequence: '',
      prevention: [],
    }
    modified.cases.push(newCase)
    modified.cases[0].summary = `${modified.cases[0].summary}（E2E 修订）`

    const putPayload = (payload: MethPayload) =>
      api('/api/admin/methodology', reviewer, {
        method: 'PUT',
        body: JSON.stringify(payload),
      })
    const cloneAnd = (fn: (p: MethPayload) => void): MethPayload => {
      const p = JSON.parse(JSON.stringify(modified)) as MethPayload
      fn(p)
      return p
    }
    const invalidPayloads: Array<[string, MethPayload, string]> = [
      ['缺少维度', cloneAnd((p) => { p.dimensions = p.dimensions.slice(0, 8) }), 'BAD_DIMENSIONS'],
      ['维度抓手外链', cloneAnd((p) => { p.dimensions[0].linkHref = 'https://evil.example/x' }), 'BAD_LINK'],
      ['成果引用不存在文件', cloneAnd((p) => { p.achievements[0].fileIds = ['mfile-not-exist'] }), 'BAD_FILE_REF'],
      ['成果关联两份制度文档', cloneAnd((p) => { p.achievements[0].fileIds = ['mfile-fcd-policy', pdfFileId] }), 'BAD_FILE_REF'],
      ['成果编号重复', cloneAnd((p) => { p.achievements.push({ ...p.achievements[0], fileIds: [] }) }), 'BAD_ACHIEVEMENTS'],
      ['成果可见级别非法', cloneAnd((p) => { (p.achievements[0] as unknown as Record<string, unknown>).visibility = 'secret' }), 'BAD_ACHIEVEMENTS'],
      ['正面案例缺少核心做法', cloneAnd((p) => { p.cases[0].approach = '' }), 'BAD_CASES'],
      ['反面案例缺少连锁后果', cloneAnd((p) => { const c = p.cases.find((x) => x.type === 'negative')!; c.consequenceChain = [] }), 'BAD_CASES'],
      ['案例站内链接非法', cloneAnd((p) => { p.cases[0].linkHref = '//evil.example/x' }), 'BAD_LINK'],
    ]
    for (const [label, payload, code] of invalidPayloads) {
      const r = await putPayload(payload)
      assert(
        r.status === 400 && r.body.code === code,
        `PUT 非法（${label}）应 400 ${code}，得 ${r.status} ${JSON.stringify(r.body)}`,
      )
    }
    const draftAfterBad = await api('/api/admin/methodology', reviewer)
    assert(draftAfterBad.status === 200 && draftAfterBad.body.draft === null, '非法 PUT 不应写入草稿')

    // 保存草稿：草稿保存到数据库但不影响任何前台（游客与登录视图均不泄露）
    const saveRes = await putPayload(modified)
    assert(
      saveRes.status === 200 &&
        saveRes.body.ok === true &&
        saveRes.body.saved === 'draft' &&
        String(saveRes.body.meta?.batch || '').endsWith('-METH-DRAFT') &&
        saveRes.body.meta?.updatedBy === 'demo:demo_reviewer',
      `保存三平三高三优草稿失败 ${saveRes.status} ${JSON.stringify(saveRes.body)}`,
    )
    const draftBatch = String(saveRes.body.meta.batch)
    const afterSaveAdmin = await api('/api/admin/methodology', reviewer)
    assert(
      afterSaveAdmin.body.draft?.meta?.batch === draftBatch &&
        afterSaveAdmin.body.draft?.dimensions?.[0]?.name === '高质量开工（E2E 修改）' &&
        afterSaveAdmin.body.draft?.achievements?.length === 6 &&
        afterSaveAdmin.body.draft?.cases?.length === 8 &&
        afterSaveAdmin.body.published?.dimensions?.[0]?.name === seedPayload.dimensions[0].name &&
        afterSaveAdmin.body.published?.achievements?.length === 5,
      `草稿应含 6 成果/8 案例且不覆盖已发布版本：${JSON.stringify({
        draftAch: afterSaveAdmin.body.draft?.achievements?.length,
        draftCases: afterSaveAdmin.body.draft?.cases?.length,
        pubAch: afterSaveAdmin.body.published?.achievements?.length,
      })}`,
    )

    const guestBeforeRaw = await rawFetch('/api/methodology/three-principles')
    const guestBeforeText = guestBeforeRaw.text()
    const guestBefore = JSON.parse(guestBeforeText || '{}') as {
      dimensions?: Array<{ name?: string }>
      achievements?: unknown[]
      cases?: unknown[]
      hiddenInternalCount?: number
    }
    assert(
      guestBeforeRaw.status === 200 &&
        guestBefore.dimensions?.[0]?.name === seedPayload.dimensions[0].name &&
        guestBefore.achievements?.length === 5 &&
        guestBefore.cases?.length === 6 &&
        guestBefore.hiddenInternalCount === 1 &&
        !guestBeforeText.includes('E2E') &&
        !guestBeforeText.includes('meth-e2e-internal') &&
        !guestBeforeText.includes(pdfFileId),
      `保存草稿后发布前游客前台不应变化：${guestBeforeRaw.status} ach=${guestBefore.achievements?.length} cases=${guestBefore.cases?.length}`,
    )
    const viewerBefore = await api('/api/methodology/three-principles', viewer)
    assert(
      viewerBefore.status === 200 &&
        viewerBefore.body.achievements?.length === 5 &&
        viewerBefore.body.cases?.length === 7 &&
        !JSON.stringify(viewerBefore.body).includes('meth-e2e-internal'),
      '保存草稿后发布前登录视图不应变化',
    )
    for (const mode of ['preview', 'download'] as const) {
      const r = await api(`/api/methodology/three-principles/file/${pdfFileId}/${mode}`, viewer)
      assert(
        r.status === 404 && r.body.code === 'NOT_FOUND',
        `草稿阶段未发布文件 ${mode} 应 404 NOT_FOUND，得 ${r.status} ${JSON.stringify(r.body)}`,
      )
    }

    // 发布生效（无草稿重复发布 409）
    const pubRes = await api('/api/admin/methodology/publish', reviewer, {
      method: 'POST',
      body: JSON.stringify({ note: '三平三高三优 E2E 基线发布' }),
    })
    assert(
      pubRes.status === 200 &&
        pubRes.body.ok === true &&
        pubRes.body.meta?.batch === draftBatch &&
        pubRes.body.meta?.updatedBy === 'demo:demo_reviewer',
      `发布三平三高三优草稿失败 ${pubRes.status} ${JSON.stringify(pubRes.body)}`,
    )
    const pubAgain = await api('/api/admin/methodology/publish', reviewer, {
      method: 'POST',
      body: JSON.stringify({ note: '重复发布应 409' }),
    })
    assert(
      pubAgain.status === 409 && pubAgain.body.code === 'NO_DRAFT',
      `无草稿再次发布应 409 NO_DRAFT，得 ${pubAgain.status} ${JSON.stringify(pubAgain.body)}`,
    )

    // 发布后游客视图：内部成果与内部案例均被剥离，hiddenInternalCount=2；公开新增案例可见
    const guestAfterRaw = await rawFetch('/api/methodology/three-principles')
    const guestAfterText = guestAfterRaw.text()
    const guestAfter = JSON.parse(guestAfterText || '{}') as {
      dimensions?: Array<{ name?: string }>
      achievements?: Array<{ title?: string; files?: Array<{ id?: string }> }>
      cases?: Array<{ id?: string; type?: string }>
      hiddenInternalCount?: number
    }
    const guestAfterFiles = (guestAfter.achievements || []).flatMap((a) => a.files || [])
    assert(
      guestAfterRaw.status === 200 &&
        guestAfter.dimensions?.[0]?.name === '高质量开工（E2E 修改）' &&
        guestAfter.achievements?.length === 5 &&
        guestAfter.achievements?.[0]?.title === `${seedPayload.achievements[0].title}（E2E 修订）` &&
        guestAfterFiles.length === 10 &&
        guestAfter.hiddenInternalCount === 2 &&
        guestAfter.cases?.length === 7 &&
        guestAfter.cases.filter((c) => c.type === 'positive').length === 4 &&
        guestAfter.cases.filter((c) => c.type === 'negative').length === 3 &&
        guestAfter.cases.some((c) => c.id === 'case-pos-e2e') &&
        !guestAfterText.includes('meth-e2e-internal') &&
        !guestAfterText.includes('E2E 内部受控成果') &&
        !guestAfterText.includes('内部要点一') &&
        !guestAfterText.includes(pdfFileId) &&
        !guestAfterText.includes(xlsxFileId),
      `发布后游客视图异常：${guestAfterRaw.status} ach=${guestAfter.achievements?.length} files=${guestAfterFiles.length} cases=${guestAfter.cases?.length} hidden=${guestAfter.hiddenInternalCount}`,
    )

    // 游客直链内部成果文件（预览/下载）与内部案例：一律 403 INTERNAL_ONLY
    for (const mode of ['preview', 'download'] as const) {
      for (const fid of [pdfFileId, xlsxFileId]) {
        const r = await api(`/api/methodology/three-principles/file/${fid}/${mode}`)
        assert(
          r.status === 403 && r.body.code === 'INTERNAL_ONLY',
          `游客访问内部成果文件 ${fid}/${mode} 应 403 INTERNAL_ONLY，得 ${r.status} ${JSON.stringify(r.body)}`,
        )
      }
    }
    const guestInternalCase = await api(
      '/api/methodology/three-principles/cases/case-neg-internal-commercial',
    )
    assert(
      guestInternalCase.status === 403 && guestInternalCase.body.code === 'INTERNAL_ONLY',
      `游客直链内部案例应 403 INTERNAL_ONLY，得 ${guestInternalCase.status}`,
    )
    const guestNewCase = await api('/api/methodology/three-principles/cases/case-pos-e2e')
    assert(
      guestNewCase.status === 200 &&
        guestNewCase.body.item?.id === 'case-pos-e2e' &&
        guestNewCase.body.watermark === null,
      `游客读取新增公开案例失败：${guestNewCase.status}`,
    )

    // 登录视图：6 成果（含内部成果，文件标 restricted）+ 8 案例
    const viewerAfterRes = await api('/api/methodology/three-principles', viewer)
    const viewerAfter = viewerAfterRes.body as {
      achievements?: Array<{
        id?: string
        visibility?: string
        title?: string
        files?: Array<{ id?: string; restricted?: boolean; previewMode?: string }>
      }>
      cases?: unknown[]
      hiddenInternalCount?: number
    }
    const internalAchView = (viewerAfter.achievements || []).find((a) => a.id === 'meth-e2e-internal')
    assert(
      viewerAfterRes.status === 200 &&
        viewerAfter.achievements?.length === 6 &&
        viewerAfter.cases?.length === 8 &&
        viewerAfter.hiddenInternalCount === 0 &&
        internalAchView?.visibility === 'internal' &&
        internalAchView.files?.length === 2 &&
        internalAchView.files.every((f) => f.restricted === true) &&
        internalAchView.files.some((f) => f.id === pdfFileId && f.previewMode === 'pdf') &&
        internalAchView.files.some((f) => f.id === xlsxFileId && f.previewMode === 'xlsx'),
      `发布后登录视图异常：${viewerAfterRes.status} ach=${viewerAfter.achievements?.length} cases=${viewerAfter.cases?.length}`,
    )

    // 登录内部人员访问内部成果文件：PDF 预览/下载 + XLSX 预览均成功，且写入审计
    const vPdfPreview = await rawFetch(
      `/api/methodology/three-principles/file/${pdfFileId}/preview`,
      viewer,
    )
    assert(
      vPdfPreview.status === 200 &&
        (vPdfPreview.headers.get('content-type') || '').startsWith('application/pdf') &&
        (vPdfPreview.headers.get('content-disposition') || '').startsWith('inline') &&
        vPdfPreview.buffer.subarray(0, 5).toString('latin1') === '%PDF-',
      `登录预览内部 PDF 失败：${vPdfPreview.status} ${vPdfPreview.headers.get('content-disposition')}`,
    )
    const vPdfDownload = await rawFetch(
      `/api/methodology/three-principles/file/${pdfFileId}/download`,
      viewer,
    )
    assert(
      vPdfDownload.status === 200 &&
        (vPdfDownload.headers.get('content-disposition') || '').startsWith('attachment') &&
        vPdfDownload.buffer.subarray(0, 5).toString('latin1') === '%PDF-',
      `登录下载内部 PDF 失败：${vPdfDownload.status} ${vPdfDownload.headers.get('content-disposition')}`,
    )
    const vXlsxPreview = await api(
      `/api/methodology/three-principles/file/${xlsxFileId}/preview`,
      viewer,
    )
    assert(
      vXlsxPreview.status === 200 &&
        vXlsxPreview.body.previewMode === 'xlsx' &&
        vXlsxPreview.body.file?.format === 'XLSX' &&
        JSON.stringify(vXlsxPreview.body.sheetNames) === JSON.stringify(['E2E计算']) &&
        vXlsxPreview.body.sheets?.[0]?.rows?.some((r: unknown[]) => r.includes('加权成熟度')) &&
        typeof vXlsxPreview.body.watermark === 'string' &&
        vXlsxPreview.body.watermark.length > 0 &&
        vXlsxPreview.body.file?.restricted === true,
      `登录预览内部 XLSX 失败：${vXlsxPreview.status} ${JSON.stringify(vXlsxPreview.body).slice(0, 220)}`,
    )

    // 审计：草稿保存 / 发布 / 上传 / 内部预览下载；公开文件访问不写内部审计
    const auditRes = await api('/api/admin/audit?limit=200', admin)
    assert(auditRes.status === 200 && Array.isArray(auditRes.body.items), '审计接口异常')
    const audits = auditRes.body.items as Array<{
      action?: string
      actorId?: string | null
      detail?: Record<string, unknown>
    }>
    const hasAudit = (
      action: string,
      pred: (d: Record<string, unknown>, a: (typeof audits)[number]) => boolean,
    ) => audits.some((a) => a.action === action && pred(a.detail || {}, a))
    assert(
      hasAudit(
        'methodology_draft_save',
        (d, a) =>
          a.actorId === 'demo:demo_reviewer' &&
          d.batch === draftBatch &&
          d.dimensions === 9 &&
          d.achievements === 6 &&
          d.cases === 8 &&
          Array.isArray(d.fileIds) &&
          (d.fileIds as string[]).includes(pdfFileId) &&
          (d.fileIds as string[]).includes(xlsxFileId),
      ) &&
        hasAudit(
          'methodology_publish',
          (d, a) =>
            a.actorId === 'demo:demo_reviewer' &&
            d.batch === draftBatch &&
            d.note === '三平三高三优 E2E 基线发布',
        ) &&
        hasAudit(
          'methodology_file_upload',
          (d, a) =>
            a.actorId === 'demo:demo_reviewer' &&
            d.fileId === pdfFileId &&
            d.format === 'PDF' &&
            d.kind === 'policy' &&
            d.fileName === 'E2E 受控制度（示例）.pdf',
        ) &&
        hasAudit(
          'methodology_file_upload',
          (d, a) =>
            a.actorId === 'demo:demo_reviewer' &&
            d.fileId === xlsxFileId &&
            d.format === 'XLSX' &&
            d.kind === 'calc',
        ) &&
        hasAudit(
          'methodology_file_preview',
          (d, a) =>
            a.actorId === 'demo:demo_viewer' &&
            d.fileId === pdfFileId &&
            d.achievementId === 'meth-e2e-internal' &&
            d.previewMode === 'pdf' &&
            d.visibility === 'internal' &&
            typeof d.watermark === 'string' &&
            d.watermark.length > 0,
        ) &&
        hasAudit(
          'methodology_file_download',
          (d, a) =>
            a.actorId === 'demo:demo_viewer' &&
            d.fileId === pdfFileId &&
            d.achievementId === 'meth-e2e-internal' &&
            d.visibility === 'internal' &&
            d.format === 'PDF' &&
            typeof d.watermark === 'string' &&
            d.watermark.length > 0,
        ) &&
        hasAudit(
          'methodology_file_preview',
          (d, a) =>
            a.actorId === 'demo:demo_viewer' &&
            d.fileId === xlsxFileId &&
            d.previewMode === 'xlsx' &&
            d.visibility === 'internal',
        ),
      '审计缺少三平三高三优草稿/发布/上传/内部文件预览下载记录',
    )
    assert(
      !audits.some(
        (a) => a.action === 'methodology_file_preview' && a.detail?.fileId === 'mfile-fcd-policy',
      ) &&
        !audits.some(
          (a) => a.action === 'methodology_file_download' && a.detail?.fileId === 'mfile-fcd-calc',
        ),
      '公开文件访问不应写入内部文件审计记录',
    )

    // 二次编辑删除：删除内部成果与新增案例，再次保存草稿（发布前前台不变）后发布生效
    const modified2 = JSON.parse(JSON.stringify(modified)) as MethPayload
    modified2.dimensions[0].name = '高质量开工（E2E 二次修改）'
    modified2.achievements = modified2.achievements.filter((a) => a.id !== 'meth-e2e-internal')
    modified2.achievements[0].title = '二次修订成果名称'
    modified2.cases = modified2.cases.filter((c) => c.id !== 'case-pos-e2e')
    modified2.cases[0].title = '二次修订案例标题'
    const save2 = await putPayload(modified2)
    assert(
      save2.status === 200 && save2.body.saved === 'draft' && save2.body.meta?.batch === draftBatch,
      `二次保存草稿失败 ${save2.status} ${JSON.stringify(save2.body)}`,
    )
    const guestBetween = await api('/api/methodology/three-principles')
    assert(
      guestBetween.body.dimensions?.[0]?.name === '高质量开工（E2E 修改）' &&
        guestBetween.body.cases?.some((c: { id?: string }) => c.id === 'case-pos-e2e') &&
        guestBetween.body.hiddenInternalCount === 2,
      '二次保存草稿后发布前前台不应变化',
    )
    const pub2 = await api('/api/admin/methodology/publish', reviewer, {
      method: 'POST',
      body: JSON.stringify({ note: '三平三高三优 E2E 二次发布' }),
    })
    assert(
      pub2.status === 200 && pub2.body.ok === true && pub2.body.meta?.batch === draftBatch,
      `二次发布失败 ${pub2.status} ${JSON.stringify(pub2.body)}`,
    )
    const guestAfter2Raw = await rawFetch('/api/methodology/three-principles')
    const guestAfter2Text = guestAfter2Raw.text()
    const guestAfter2 = JSON.parse(guestAfter2Text || '{}') as {
      dimensions?: Array<{ name?: string }>
      achievements?: Array<{ title?: string }>
      cases?: Array<{ id?: string; title?: string; type?: string }>
      hiddenInternalCount?: number
    }
    assert(
      guestAfter2Raw.status === 200 &&
        guestAfter2.dimensions?.[0]?.name === '高质量开工（E2E 二次修改）' &&
        guestAfter2.achievements?.length === 5 &&
        guestAfter2.achievements?.[0]?.title === '二次修订成果名称' &&
        guestAfter2.hiddenInternalCount === 1 &&
        guestAfter2.cases?.length === 6 &&
        guestAfter2.cases.filter((c) => c.type === 'positive').length === 3 &&
        guestAfter2.cases.filter((c) => c.type === 'negative').length === 3 &&
        guestAfter2.cases?.[0]?.title === '二次修订案例标题' &&
        !guestAfter2Text.includes('case-pos-e2e') &&
        !guestAfter2Text.includes('meth-e2e-internal'),
      `二次发布后游客视图异常：${guestAfter2Raw.status} ach=${guestAfter2.achievements?.length} cases=${guestAfter2.cases?.length} hidden=${guestAfter2.hiddenInternalCount}`,
    )
    const viewerAfter2 = await api('/api/methodology/three-principles', viewer)
    assert(
      viewerAfter2.body.achievements?.length === 5 &&
        viewerAfter2.body.cases?.length === 7 &&
        !JSON.stringify(viewerAfter2.body).includes('meth-e2e-internal'),
      '删除内部成果并发布后登录视图应移除该成果',
    )
    for (const mode of ['preview', 'download'] as const) {
      const r = await api(`/api/methodology/three-principles/file/${pdfFileId}/${mode}`, viewer)
      assert(
        r.status === 404 && r.body.code === 'NOT_FOUND',
        `删除内部成果并发布后文件 ${mode} 应 404 NOT_FOUND，得 ${r.status}`,
      )
    }

    // 批次切回：先切回基线发布批次（恢复内部成果），再切回种子批次（恢复演示种子）
    const batchesRes = await api('/api/admin/methodology/batches', reviewer)
    const batches = (batchesRes.body.items || []) as Array<{
      id?: string
      batch?: string
      action?: string
      note?: string
    }>
    const baseBatch = batches.find(
      (b) => b.action === 'publish' && b.note === '三平三高三优 E2E 基线发布',
    )
    assert(typeof baseBatch?.id === 'string', '批次历史缺少 E2E 基线发布批次')
    const activateBase = await api(
      `/api/admin/methodology/batches/${baseBatch!.id}/activate`,
      reviewer,
      { method: 'POST', body: JSON.stringify({}) },
    )
    assert(
      activateBase.status === 200 && activateBase.body.meta?.batch === draftBatch,
      `切回 E2E 基线批次失败 ${activateBase.status} ${JSON.stringify(activateBase.body)}`,
    )
    const guestBase = await api('/api/methodology/three-principles')
    assert(
      guestBase.body.dimensions?.[0]?.name === '高质量开工（E2E 修改）' &&
        guestBase.body.cases?.length === 7 &&
        guestBase.body.hiddenInternalCount === 2 &&
        guestBase.body.achievements?.length === 5,
      '切回 E2E 基线批次后前台应恢复基线内容',
    )
    const vPdfAgain = await rawFetch(
      `/api/methodology/three-principles/file/${pdfFileId}/preview`,
      viewer,
    )
    assert(
      vPdfAgain.status === 200 && vPdfAgain.buffer.subarray(0, 5).toString('latin1') === '%PDF-',
      `切回基线批次后内部成果文件应可再次受控访问，得 ${vPdfAgain.status}`,
    )

    const activateByAdmin = await api(
      `/api/admin/methodology/batches/${baseBatch!.id}/activate`,
      admin,
      { method: 'POST', body: JSON.stringify({}) },
    )
    assert(
      activateByAdmin.status === 403,
      `非审核角色（demo_admin）切回批次应 403，得 ${activateByAdmin.status}`,
    )
    const activateMissingReviewer = await api(
      '/api/admin/methodology/batches/not-exist-batch/activate',
      reviewer,
      { method: 'POST', body: JSON.stringify({}) },
    )
    assert(
      activateMissingReviewer.status === 404 && activateMissingReviewer.body.code === 'NOT_FOUND',
      `切回不存在批次应 404 NOT_FOUND，得 ${activateMissingReviewer.status}`,
    )

    const activateSeed = await api(
      `/api/admin/methodology/batches/${seedBatchId}/activate`,
      reviewer,
      { method: 'POST', body: JSON.stringify({}) },
    )
    assert(
      activateSeed.status === 200 &&
        activateSeed.body.ok === true &&
        activateSeed.body.meta?.batch === 'METH-SEED-01',
      `切回种子批次失败 ${activateSeed.status} ${JSON.stringify(activateSeed.body)}`,
    )
    const restoredRaw = await rawFetch('/api/methodology/three-principles')
    const restoredText = restoredRaw.text()
    const restored = JSON.parse(restoredText || '{}') as {
      dimensions?: Array<{ name?: string }>
      achievements?: Array<{ title?: string; files?: unknown[] }>
      cases?: Array<{ id?: string; type?: string }>
      hiddenInternalCount?: number
    }
    const restoredFiles = (restored.achievements || []).flatMap((a) => a.files || [])
    assert(
      restoredRaw.status === 200 &&
        JSON.stringify(restored.dimensions?.map((d) => d.name)) ===
          JSON.stringify(seedPayload.dimensions.map((d) => d.name)) &&
        JSON.stringify(restored.achievements?.map((a) => a.title)) ===
          JSON.stringify(seedPayload.achievements.map((a) => a.title)) &&
        restoredFiles.length === 10 &&
        restored.hiddenInternalCount === 1 &&
        JSON.stringify(restored.cases?.map((c) => c.id)) ===
          JSON.stringify(seedPayload.cases.filter((c) => c.visibility === 'public').map((c) => c.id)) &&
        restored.cases?.filter((c) => c.type === 'positive').length === 3 &&
        restored.cases?.filter((c) => c.type === 'negative').length === 3 &&
        !restoredText.includes('E2E') &&
        !restoredText.includes('二次修订'),
      `切回种子批次后前台应还原初始示例种子：${JSON.stringify({
        dims: restored.dimensions?.[0]?.name,
        ach: restored.achievements?.length,
        cases: restored.cases?.length,
        hidden: restored.hiddenInternalCount,
      })}`,
    )
    const finalAdmin = await api('/api/admin/methodology', reviewer)
    assert(
      finalAdmin.body.draft === null &&
        finalAdmin.body.published?.meta?.batch === 'METH-SEED-01' &&
        finalAdmin.body.published?.dimensions?.[0]?.name === seedPayload.dimensions[0].name &&
        finalAdmin.body.published?.achievements?.length === 5 &&
        finalAdmin.body.published?.cases?.length === 7,
      '切回种子批次后应清除草稿且后台已发布回到种子',
    )
    const auditRes2 = await api('/api/admin/audit?limit=200', admin)
    const audits2 = (auditRes2.body.items || []) as Array<{
      action?: string
      actorId?: string | null
      detail?: Record<string, unknown>
    }>
    assert(
      audits2.some(
        (a) =>
          a.action === 'methodology_activate' &&
          a.actorId === 'demo:demo_reviewer' &&
          a.detail?.batchId === baseBatch!.id &&
          a.detail?.batch === draftBatch,
      ) &&
        audits2.some(
          (a) =>
            a.action === 'methodology_activate' &&
            a.actorId === 'demo:demo_reviewer' &&
            a.detail?.batchId === seedBatchId &&
            a.detail?.batch === 'METH-SEED-01',
        ),
      '审计缺少三平三高三优批次切回记录',
    )
  })

  // ---- 进度计划对标：接口权限、schema、分级可见、草稿发布批次、模板导出、导入校验 ----
  type SbWork = {
    id: string
    name: string
    stage: 'civil' | 'install' | 'commission'
    durationMonths: number
  }
  type SbItem = {
    id: string
    name: string
    groupIds: string[]
    version: string
    updatedAt: string
    totalMonths: number
    stages: { civil: number; install: number; commission: number }
    milestones: { dome: number; coldTest: number; hotTest: number; fuelLoad: number; cod: number }
    criticalWorks: SbWork[]
    visibility: 'public' | 'internal'
    note: string
  }
  type SbFront = {
    items?: SbItem[]
    viewer?: { loggedIn?: boolean; role?: string | null }
    hiddenInternalCount?: number
    defaults?: {
      baselineId?: string
      selectedIds?: string[]
      minSelected?: number
      maxSelected?: number
    }
    visibilityNotice?: string
    ccpm?: {
      connected?: boolean
      targetUrl?: string
      configuredOfficial?: boolean
      configuredSystem?: boolean
      readonly?: boolean
      message?: string
      checkedAt?: string
    }
    catalog?: { key?: string; batch?: string | null; isExample?: boolean }
    exampleBanner?: string
  }
  const sbHeaders = SCHEDULE_BENCHMARK_HEADERS
  const sbOriginal: SbItem[] = []
  const sbSeedIds = ['hpr10-58', 'hpr10-60', 'hpr20-master', 'ap1000-ref', 'reactor-special']

  await check('进度计划对标：权限、schema、初始分级可见、模板与导出', async () => {
    const admin = await login('demo_admin')
    const denied: Array<[string, string | null]> = [
      ['未登录', null],
      ['demo_viewer', await login('demo_viewer')],
      ['demo_contributor', await login('demo_contributor')],
      ['demo_reviewer', await login('demo_reviewer')],
      ['demo_cost', await login('demo_cost')],
    ]
    for (const [role, jar] of denied) {
      const probe = await Promise.all([
        api('/api/admin/catalog/schedule-benchmark', jar || undefined),
        api('/api/admin/catalog/schedule-benchmark/template', jar || undefined),
        api('/api/admin/catalog/schedule-benchmark/export', jar || undefined),
        api('/api/admin/catalog/schedule-benchmark/import', jar || undefined, {
          method: 'POST',
          body: JSON.stringify({ csvText: '计划编号' }),
        }),
        api('/api/admin/catalog/schedule-benchmark/import-csv', jar || undefined, {
          method: 'POST',
          body: JSON.stringify({ csvText: '计划编号' }),
        }),
        api('/api/admin/catalog/schedule-benchmark', jar || undefined, {
          method: 'PUT',
          body: JSON.stringify({ items: [] }),
        }),
        api('/api/admin/catalog/schedule-benchmark/publish', jar || undefined, {
          method: 'POST',
          body: JSON.stringify({}),
        }),
        api('/api/admin/catalog/schedule-benchmark/batches', jar || undefined),
        api('/api/admin/catalog/schedule-benchmark/batches/none/activate', jar || undefined, {
          method: 'POST',
          body: JSON.stringify({}),
        }),
      ])
      assert(
        probe.every((r) => r.status === 403),
        `非目录管理角色 ${role} 访问进度计划对标后台应全部 403，得 ${probe.map((r) => r.status).join('/')}`,
      )
    }

    const adminCatalog = await api('/api/admin/catalog/schedule-benchmark', admin)
    const schema = adminCatalog.body.scheduleBenchmarkSchema as
      | {
          headers?: string[]
          columns?: Array<{ key?: string; csvHeader?: string }>
          maxRows?: number
          maxFileBytes?: number
          visibilityOptions?: Array<{ id?: string; label?: string }>
          groups?: unknown[]
          stages?: unknown[]
          milestones?: unknown[]
        }
      | undefined
    assert(
      adminCatalog.status === 200 &&
        adminCatalog.body.key === 'schedule-benchmark' &&
        adminCatalog.body.draft === null &&
        adminCatalog.body.published?.items?.length === 5 &&
        Array.isArray(schema?.headers) &&
        schema!.headers!.length === 17 &&
        schema!.headers!.join('\u0001') === sbHeaders.join('\u0001') &&
        schema!.headers![0] === '计划编号' &&
        schema!.headers![16] === '备注' &&
        schema!.columns?.length === 17 &&
        schema!.columns.map((c) => c.csvHeader).join('\u0001') === sbHeaders.join('\u0001') &&
        schema!.maxRows === 200 &&
        schema!.maxFileBytes === 1_000_000 &&
        schema!.visibilityOptions?.map((o) => o.id).join(',') === 'public,internal' &&
        schema!.groups?.length === 5 &&
        schema!.stages?.length === 3 &&
        schema!.milestones?.length === 5,
      `后台进度计划对标目录/schema 异常：${adminCatalog.status} ${JSON.stringify(adminCatalog.body).slice(0, 360)}`,
    )

    // 游客视角：5 份公开示例种子（完整数值链），默认基准/勾选，CCPM360 只读探测语义
    const guestRes = await rawFetch('/api/catalog/schedule-benchmark')
    const guestText = guestRes.text()
    const guest = JSON.parse(guestText || '{}') as SbFront
    const guestItems = guest.items || []
    const seedsValid = guestItems.every((it) => {
      const stageSum = it.stages.civil + it.stages.install + it.stages.commission
      const ms = [
        it.milestones.dome,
        it.milestones.coldTest,
        it.milestones.hotTest,
        it.milestones.fuelLoad,
        it.milestones.cod,
      ]
      const sums: Record<string, number> = { civil: 0, install: 0, commission: 0 }
      for (const w of it.criticalWorks) sums[w.stage] += w.durationMonths
      return (
        Math.abs(stageSum - it.totalMonths) < 0.001 &&
        ms.every((v, i) => v > 0 && (i === 0 || v > ms[i - 1])) &&
        Math.abs(ms[4] - it.totalMonths) < 0.001 &&
        Math.abs(sums.civil - it.stages.civil) < 0.001 &&
        Math.abs(sums.install - it.stages.install) < 0.001 &&
        Math.abs(sums.commission - it.stages.commission) < 0.001 &&
        it.criticalWorks.some((w) => w.stage === 'civil') &&
        it.criticalWorks.some((w) => w.stage === 'install') &&
        it.criticalWorks.some((w) => w.stage === 'commission')
      )
    })
    const ccpm = guest.ccpm || {}
    const ccpmMsgOk =
      ccpm.connected === true
        ? ccpm.message === '已连接 CCPM360'
        : Boolean(ccpm.connected === false && String(ccpm.message || '').includes('未检测到 CCPM360'))
    assert(
      guestRes.status === 200 &&
        (guestRes.headers.get('cache-control') || '').includes('no-store') &&
        guestItems.length === 5 &&
        sbSeedIds.every((id) => guestItems.some((it) => it.id === id)) &&
        seedsValid &&
        guestItems.every((it) => it.visibility === 'public') &&
        guest.hiddenInternalCount === 0 &&
        guest.viewer?.loggedIn === false &&
        guest.viewer?.role === null &&
        String(guest.visibilityNotice || '').includes('未登录') &&
        guest.defaults?.baselineId === 'hpr10-60' &&
        JSON.stringify(guest.defaults?.selectedIds) ===
          JSON.stringify(['hpr10-60', 'hpr10-58', 'hpr20-master']) &&
        guest.defaults?.minSelected === 2 &&
        guest.defaults?.maxSelected === 4 &&
        String(guest.exampleBanner || '').includes('示例数据，非生产数据') &&
        ccpm.readonly === true &&
        String(ccpm.targetUrl || '').startsWith('http') &&
        typeof ccpm.connected === 'boolean' &&
        ccpmMsgOk &&
        typeof ccpm.checkedAt === 'string' &&
        !Number.isNaN(Date.parse(String(ccpm.checkedAt))) &&
        guest.catalog?.key === 'schedule-benchmark',
      `游客进度计划对标初始数据/CCPM 探测异常：${guestRes.status} items=${guestItems.length} hidden=${String(guest.hiddenInternalCount)} ccpm=${JSON.stringify(ccpm)} defaults=${JSON.stringify(guest.defaults)}`,
    )

    const viewer = await login('demo_viewer')
    const viewerFront = await api('/api/catalog/schedule-benchmark', viewer)
    assert(
      viewerFront.status === 200 &&
        viewerFront.body.viewer?.loggedIn === true &&
        viewerFront.body.viewer?.role === 'demo_viewer' &&
        String(viewerFront.body.visibilityNotice || '').includes('已登录') &&
        viewerFront.body.items?.length === 5 &&
        viewerFront.body.hiddenInternalCount === 0 &&
        viewerFront.body.ccpm?.readonly === true,
      `登录用户进度计划对标视图异常：${viewerFront.status} ${JSON.stringify(viewerFront.body.viewer)}`,
    )

    // 模板 xlsx：两 Sheet（进度计划对标/填写说明）、17 列中文表头带单位、无数据行
    const tplXlsx = await rawFetch('/api/admin/catalog/schedule-benchmark/template', admin)
    assert(
      tplXlsx.status === 200 &&
        String(tplXlsx.headers.get('content-type') || '').includes('spreadsheetml') &&
        String(tplXlsx.headers.get('content-disposition') || '').includes(
          'schedule-benchmark-template.xlsx',
        ) &&
        tplXlsx.buffer[0] === 0x50 &&
        tplXlsx.buffer[1] === 0x4b,
      `进度计划对标模板 xlsx 应 200 附件且为真实 xlsx，得 ${tplXlsx.status}`,
    )
    const tplParsed = parseFirstSheet(tplXlsx.buffer)
    assert(
      tplParsed.sheetNames.join(',') === '进度计划对标,填写说明' &&
        tplParsed.aoa.length === 1 &&
        (tplParsed.aoa[0] || []).join('\u0001') === sbHeaders.join('\u0001'),
      `模板 xlsx 表头/Sheet 不符：${JSON.stringify(tplParsed.sheetNames)} rows=${tplParsed.aoa.length}`,
    )
    const tplJson = await api('/api/admin/catalog/schedule-benchmark/template?format=json', admin)
    const tplJsonSheet = parseFirstSheet(
      Buffer.from(String(tplJson.body.xlsxBase64 || ''), 'base64'),
    )
    assert(
      tplJson.status === 200 &&
        tplJson.body.kind === 'template' &&
        tplJson.body.rowCount === 0 &&
        (tplJson.body.headers || []).join('\u0001') === sbHeaders.join('\u0001') &&
        String(tplJson.body.csvText || '').startsWith('\uFEFF') &&
        String(tplJson.body.csvText || '').includes(sbHeaders.join(',')) &&
        tplJsonSheet.aoa[0].join('\u0001') === sbHeaders.join('\u0001'),
      `模板 json 异常：${tplJson.status} ${JSON.stringify(tplJson.body).slice(0, 220)}`,
    )
    const tplCsv = await rawFetch('/api/admin/catalog/schedule-benchmark/template?format=csv', admin)
    const tplCsvText = tplCsv.text()
    assert(
      tplCsv.status === 200 &&
        String(tplCsv.headers.get('content-type') || '').includes('text/csv') &&
        tplCsvText.includes(sbHeaders.join(',')),
      `模板 csv 异常：${tplCsv.status}`,
    )
    for (const kind of ['template', 'export']) {
      const badFmt = await api(`/api/admin/catalog/schedule-benchmark/${kind}?format=pdf`, admin)
      assert(
        badFmt.status === 400 && badFmt.body.code === 'BAD_FORMAT',
        `${kind} 非法 format 应 400 BAD_FORMAT，得 ${badFmt.status} ${JSON.stringify(badFmt.body)}`,
      )
    }

    // 导出当前已发布内容：xlsx / csv / json
    const expXlsx = await rawFetch('/api/admin/catalog/schedule-benchmark/export', admin)
    const expParsed = parseFirstSheet(expXlsx.buffer)
    assert(
      expXlsx.status === 200 &&
        String(expXlsx.headers.get('content-disposition') || '').includes(
          'schedule-benchmark-export-',
        ) &&
        expXlsx.buffer[0] === 0x50 &&
        expParsed.aoa.length === 6 &&
        expParsed.aoa[0].join('\u0001') === sbHeaders.join('\u0001'),
      `导出 xlsx 应含表头+5 行，得 ${expXlsx.status} rows=${expParsed.aoa.length}`,
    )
    const expCsv = await rawFetch('/api/admin/catalog/schedule-benchmark/export?format=csv', admin)
    const expCsvText = expCsv.text()
    assert(
      expCsv.status === 200 &&
        String(expCsv.headers.get('content-type') || '').includes('text/csv') &&
        expCsvText.includes(sbHeaders.join(',')) &&
        expCsvText.includes('华龙一号 1.0 · 60 个月基准方案'),
      `导出 csv 异常：${expCsv.status}`,
    )
    const expJson = await api('/api/admin/catalog/schedule-benchmark/export?format=json', admin)
    assert(
      expJson.status === 200 &&
        expJson.body.rowCount === 5 &&
        (expJson.body.headers || []).join('\u0001') === sbHeaders.join('\u0001') &&
        expJson.body.columns?.length === 17 &&
        typeof expJson.body.xlsxBase64 === 'string' &&
        parseFirstSheet(Buffer.from(expJson.body.xlsxBase64, 'base64')).aoa.length === 6,
      `导出 json 异常：${expJson.status} ${JSON.stringify(expJson.body).slice(0, 220)}`,
    )
    const emptyImport = await api('/api/admin/catalog/schedule-benchmark/import', admin, {
      method: 'POST',
      body: JSON.stringify({}),
    })
    assert(
      emptyImport.status === 400 && emptyImport.body.code === 'BAD_BODY',
      `空导入请求应 400 BAD_BODY，得 ${emptyImport.status} ${JSON.stringify(emptyImport.body)}`,
    )
  })

  await check('进度计划对标：草稿校验/CRUD、分级可见、发布生效与批次切回', async () => {
    const admin = await login('demo_admin')
    const published = await api('/api/admin/catalog/schedule-benchmark', admin)
    assert(
      published.status === 200 &&
        published.body.published?.items?.length === 5 &&
        published.body.draft === null,
      `读取进度计划对标已发布数据失败 ${published.status}`,
    )
    const baseItems = JSON.parse(JSON.stringify(published.body.published.items)) as SbItem[]
    if (sbOriginal.length === 0) {
      sbOriginal.push(...JSON.parse(JSON.stringify(baseItems)))
    }
    const putWith = (items: unknown, extra: Record<string, unknown> = {}) =>
      api('/api/admin/catalog/schedule-benchmark', admin, {
        method: 'PUT',
        body: JSON.stringify({
          items,
          batch: 'SB-E2E-BASE',
          dataAsOf: '2026-12-20',
          source: '进度计划对标 E2E 草稿（示例）',
          isExample: true,
          ...extra,
        }),
      })

    const firstSeed = baseItems[0]
    const cloneSeed = (overrides: Partial<SbItem>): SbItem => ({
      ...JSON.parse(JSON.stringify(firstSeed)),
      ...overrides,
    })
    const internalItem: SbItem = {
      id: 'internal-sched',
      name: '内部专项计划（E2E 示例）',
      groupIds: ['special'],
      version: 'v0.1',
      updatedAt: '2026-12-01',
      totalMonths: 50,
      stages: { civil: 20, install: 20, commission: 10 },
      milestones: { dome: 15, coldTest: 30, hotTest: 36, fuelLoad: 42, cod: 50 },
      criticalWorks: [
        { id: 'w1', name: '筏基与主体土建', stage: 'civil', durationMonths: 11 },
        { id: 'w2', name: '穹顶吊装与内穹顶施工', stage: 'civil', durationMonths: 9 },
        { id: 'w3', name: '主设备安装与就位', stage: 'install', durationMonths: 11 },
        { id: 'w4', name: '主管道焊接与核岛管道安装', stage: 'install', durationMonths: 9 },
        { id: 'w5', name: '冷态功能试验', stage: 'commission', durationMonths: 4 },
        { id: 'w6', name: '热态功能试验与装料并网', stage: 'commission', durationMonths: 6 },
      ],
      visibility: 'internal',
      note: '仅登录内部可见的进度计划（E2E 自检）',
    }

    const invalidCases: Array<[string, () => unknown]> = [
      [
        '阶段之和不等于总工期',
        () => [cloneSeed({ totalMonths: firstSeed.totalMonths + 1 })],
      ],
      [
        '里程碑不严格递增',
        () =>
          [
            cloneSeed({
              milestones: {
                ...firstSeed.milestones,
                hotTest: firstSeed.milestones.coldTest,
              },
            }),
          ],
      ],
      [
        'COD 不等于总工期',
        () =>
          [
            cloneSeed({
              milestones: { ...firstSeed.milestones, cod: firstSeed.totalMonths - 1 },
            }),
          ],
      ],
      [
        '关键工作阶段之和不等于阶段时长',
        () =>
          [
            cloneSeed({
              criticalWorks: firstSeed.criticalWorks.map((w, i) =>
                i === 0 ? { ...w, durationMonths: w.durationMonths + 1 } : w,
              ),
            }),
          ],
      ],
      ['非法可见级别', () => [{ ...internalItem, visibility: '保密' }]],
      ['重复计划编号', () => [internalItem, { ...internalItem, name: '重复编号副本' }]],
    ]
    for (const [label, build] of invalidCases) {
      const r = await putWith(build())
      assert(
        r.status === 400 && r.body.code === 'BAD_ITEMS',
        `PUT 非法（${label}）应 400 BAD_ITEMS，得 ${r.status} ${JSON.stringify(r.body)}`,
      )
    }
    const badMetaPut = await putWith(baseItems, { batch: 'x'.repeat(121) })
    assert(
      badMetaPut.status === 400 && badMetaPut.body.code === 'BAD_META',
      `PUT 超长 meta 应 400 BAD_META，得 ${badMetaPut.status} ${JSON.stringify(badMetaPut.body)}`,
    )
    const draftAfterBad = await api('/api/admin/catalog/schedule-benchmark', admin)
    assert(
      draftAfterBad.status === 200 && draftAfterBad.body.draft === null,
      '非法 PUT 不应写入草稿',
    )

    // 正常保存草稿：改名 60 月基准 + 新增内部计划
    const firstDraft = baseItems.map((it) =>
      it.id === 'hpr10-60' ? { ...it, name: `${it.name}（E2E 修订）` } : it,
    )
    firstDraft.push(internalItem)
    const putOk = await putWith(firstDraft)
    assert(
      putOk.status === 200 &&
        putOk.body.ok === true &&
        putOk.body.saved === 'draft' &&
        putOk.body.meta?.batch === 'SB-E2E-BASE',
      `保存进度计划对标草稿失败 ${putOk.status} ${JSON.stringify(putOk.body)}`,
    )
    const adminDraft = await api('/api/admin/catalog/schedule-benchmark', admin)
    assert(
      adminDraft.status === 200 &&
        adminDraft.body.draft?.items?.length === 6 &&
        adminDraft.body.draft?.meta?.batch === 'SB-E2E-BASE' &&
        adminDraft.body.draft?.meta?.source === '进度计划对标 E2E 草稿（示例）',
      `草稿应含 6 条（5 种子+内部）及 meta：${adminDraft.body.draft?.items?.length}`,
    )
    const frontBeforePub = await api('/api/catalog/schedule-benchmark')
    const base60Before = ((frontBeforePub.body.items || []) as SbItem[]).find(
      (it) => it.id === 'hpr10-60',
    )
    assert(
      frontBeforePub.status === 200 &&
        frontBeforePub.body.items?.length === 5 &&
        base60Before?.name === '华龙一号 1.0 · 60 个月基准方案' &&
        frontBeforePub.body.hiddenInternalCount === 0,
      '保存草稿后发布前前台不应变化',
    )

    const pubBase = await api('/api/admin/catalog/schedule-benchmark/publish', admin, {
      method: 'POST',
      body: JSON.stringify({ note: '进度计划对标 E2E 基线发布' }),
    })
    assert(
      pubBase.status === 200 &&
        pubBase.body.ok === true &&
        pubBase.body.meta?.batch === 'SB-E2E-BASE' &&
        pubBase.body.meta?.source === '进度计划对标 E2E 草稿（示例）',
      `发布进度计划对标基线失败 ${pubBase.status} ${JSON.stringify(pubBase.body)}`,
    )
    const guestAfterPub = await rawFetch('/api/catalog/schedule-benchmark')
    const guestAfterText = guestAfterPub.text()
    const guestAfter = JSON.parse(guestAfterText || '{}') as SbFront
    assert(
      guestAfterPub.status === 200 &&
        guestAfter.items?.length === 5 &&
        guestAfter.hiddenInternalCount === 1 &&
        !(guestAfter.items || []).some((it) => it.id === 'internal-sched') &&
        !guestAfterText.includes('internal-sched') &&
        !guestAfterText.includes('内部专项计划（E2E 示例）') &&
        guestAfter.items?.find((it) => it.id === 'hpr10-60')?.name ===
          '华龙一号 1.0 · 60 个月基准方案（E2E 修订）' &&
        guestAfter.catalog?.batch === 'SB-E2E-BASE',
      `发布后游客应只见 5 条公开计划（隐藏 1 条内部）且内部零泄漏：${guestAfterPub.status} count=${guestAfter.items?.length} hidden=${String(guestAfter.hiddenInternalCount)}`,
    )
    const viewerAfterPub = await api('/api/catalog/schedule-benchmark', await login('demo_viewer'))
    const viewerItems = (viewerAfterPub.body.items || []) as SbItem[]
    const viewerInternal = viewerItems.find((it) => it.id === 'internal-sched')
    assert(
      viewerAfterPub.status === 200 &&
        viewerAfterPub.body.viewer?.loggedIn === true &&
        viewerAfterPub.body.hiddenInternalCount === 0 &&
        viewerItems.length === 6 &&
        viewerInternal?.visibility === 'internal' &&
        viewerInternal.totalMonths === 50 &&
        viewerInternal.groupIds.join(',') === 'special' &&
        viewerInternal.criticalWorks.length === 6,
      `登录用户应见全部 6 条且含内部计划：${viewerAfterPub.status} count=${viewerItems.length}`,
    )

    // 第二批草稿 → 发布 → 批次切回基线
    const secondDraft = JSON.parse(
      JSON.stringify(adminDraft.body.draft.items),
    ) as SbItem[]
    secondDraft.push(
      cloneSeed({
        id: 'sb-second-public',
        name: '第二批新增公开计划（示例）',
        groupIds: ['hpr10', 'master'],
        version: 'v0.5',
        updatedAt: '2026-12-19',
        visibility: 'public',
        note: '第二批发布测试（E2E）',
      }),
    )
    const putSecond = await putWith(secondDraft, { batch: 'SB-E2E-SECOND' })
    assert(
      putSecond.status === 200 && putSecond.body.meta?.batch === 'SB-E2E-SECOND',
      `保存第二批草稿失败 ${putSecond.status} ${JSON.stringify(putSecond.body)}`,
    )
    const pubSecond = await api('/api/admin/catalog/schedule-benchmark/publish', admin, {
      method: 'POST',
      body: JSON.stringify({ note: '进度计划对标 E2E 第二批发布' }),
    })
    assert(
      pubSecond.status === 200 && pubSecond.body.meta?.batch === 'SB-E2E-SECOND',
      `发布第二批失败 ${pubSecond.status} ${JSON.stringify(pubSecond.body)}`,
    )
    const frontSecond = await api('/api/catalog/schedule-benchmark')
    assert(
      frontSecond.status === 200 &&
        frontSecond.body.items?.length === 6 &&
        (frontSecond.body.items || []).some((it: SbItem) => it.id === 'sb-second-public') &&
        frontSecond.body.hiddenInternalCount === 1 &&
        frontSecond.body.catalog?.batch === 'SB-E2E-SECOND',
      `第二批发布后游客应见 6 条公开且含 sb-second-public：${JSON.stringify((frontSecond.body.items || []).map((it: SbItem) => it.id))}`,
    )

    const batchesRes = await api('/api/admin/catalog/schedule-benchmark/batches', admin)
    const batches = (batchesRes.body.items || []) as Array<{
      id: string
      batch: string
      action: string
      note?: string | null
      by?: string | null
    }>
    const baseBatch = batches.find((b) => b.batch === 'SB-E2E-BASE' && b.action === 'publish')
    const secondBatch = batches.find((b) => b.batch === 'SB-E2E-SECOND' && b.action === 'publish')
    assert(
      batchesRes.status === 200 &&
        Boolean(baseBatch) &&
        Boolean(secondBatch) &&
        baseBatch?.by === 'demo:demo_admin' &&
        baseBatch?.note === '进度计划对标 E2E 基线发布',
      `批次历史应含基线与第二批发布：${JSON.stringify(batches)?.slice(0, 280)}`,
    )
    const activate = await api(
      `/api/admin/catalog/schedule-benchmark/batches/${baseBatch!.id}/activate`,
      admin,
      { method: 'POST', body: JSON.stringify({}) },
    )
    assert(
      activate.status === 200 &&
        activate.body.ok === true &&
        activate.body.meta?.batch === 'SB-E2E-BASE',
      `切回基线批次失败 ${activate.status} ${JSON.stringify(activate.body)}`,
    )
    const frontBaseAgain = await api('/api/catalog/schedule-benchmark')
    assert(
      frontBaseAgain.status === 200 &&
        frontBaseAgain.body.items?.length === 5 &&
        !(frontBaseAgain.body.items || []).some((it: SbItem) => it.id === 'sb-second-public') &&
        frontBaseAgain.body.hiddenInternalCount === 1 &&
        frontBaseAgain.body.catalog?.batch === 'SB-E2E-BASE',
      `批次切回后前台应恢复基线（5 条公开可见、隐藏 1 条内部、无第二批）：${frontBaseAgain.body.items?.length}`,
    )
    const adminAfterActivate = await api('/api/admin/catalog/schedule-benchmark', admin)
    assert(
      adminAfterActivate.status === 200 &&
        adminAfterActivate.body.draft === null &&
        adminAfterActivate.body.published?.items?.length === 6,
      '切回批次后应清除草稿且已发布恢复 6 条（含 1 条内部）',
    )
    const batchesAfter = await api('/api/admin/catalog/schedule-benchmark/batches', admin)
    const activatedRec = (batchesAfter.body.items || []).find(
      (b: { batch?: string; action?: string }) =>
        b.batch === 'SB-E2E-BASE' && b.action === 'activate',
    )
    assert(
      batchesAfter.status === 200 && Boolean(activatedRec),
      '批次历史应记录 activate 切回条目',
    )
    const activateMissing = await api(
      '/api/admin/catalog/schedule-benchmark/batches/not-exist-id/activate',
      admin,
      { method: 'POST', body: JSON.stringify({}) },
    )
    assert(
      activateMissing.status === 404 && activateMissing.body.code === 'NOT_FOUND',
      `切回不存在批次应 404 NOT_FOUND，得 ${activateMissing.status} ${JSON.stringify(activateMissing.body)}`,
    )

    const auditRes = await api('/api/admin/audit?limit=200', admin)
    assert(auditRes.status === 200 && Array.isArray(auditRes.body.items), '审计接口异常')
    type SbAudit = { action?: string; actorId?: string | null; detail?: Record<string, unknown> }
    const audits = auditRes.body.items as SbAudit[]
    const hasAudit = (action: string, pred: (d: Record<string, unknown>, a: SbAudit) => boolean) =>
      audits.some((a) => a.action === action && pred(a.detail || {}, a))
    assert(
      hasAudit(
        'catalog_draft_save',
        (d, a) =>
          a.actorId === 'demo:demo_admin' &&
          d.key === 'schedule-benchmark' &&
          d.count === 6 &&
          d.batch === 'SB-E2E-BASE',
      ) &&
        hasAudit(
          'catalog_publish',
          (d, a) =>
            a.actorId === 'demo:demo_admin' &&
            d.key === 'schedule-benchmark' &&
            d.batch === 'SB-E2E-BASE' &&
            d.note === '进度计划对标 E2E 基线发布',
        ) &&
        hasAudit(
          'catalog_publish',
          (d, _a) => d.key === 'schedule-benchmark' && d.batch === 'SB-E2E-SECOND',
        ) &&
        hasAudit(
          'catalog_activate',
          (d, a) =>
            a.actorId === 'demo:demo_admin' &&
            d.key === 'schedule-benchmark' &&
            d.batch === 'SB-E2E-BASE' &&
            d.batchId === baseBatch!.id,
        ),
      '审计缺少进度计划对标草稿保存/发布/批次切回记录',
    )
  })

  await check('进度计划对标：xlsx/csv 导入预览确认、导出回导、非法校验与审计', async () => {
    const admin = await login('demo_admin')
    const exportJsonRes = await api('/api/admin/catalog/schedule-benchmark/export?format=json', admin)
    assert(
      exportJsonRes.status === 200 &&
        exportJsonRes.body.rowCount === 6 &&
        (exportJsonRes.body.headers || []).join('\u0001') === sbHeaders.join('\u0001'),
      `导出当前已发布数据异常：${exportJsonRes.status} rowCount=${String(exportJsonRes.body.rowCount)}`,
    )
    const exportedXlsx = Buffer.from(String(exportJsonRes.body.xlsxBase64 || ''), 'base64')
    const exportedParsed = parseFirstSheet(exportedXlsx)
    assert(
      exportedParsed.sheetNames.join(',') === '进度计划对标,填写说明' &&
        exportedParsed.aoa.length === 7 &&
        exportedParsed.aoa[0].join('\u0001') === sbHeaders.join('\u0001'),
      `导出 xlsx 应含表头+6 行，得 ${exportedParsed.aoa.length}`,
    )
    const rows = exportedParsed.aoa.slice(1).map((row) => [...row])
    const hpr58Row = rows.find((row) => String(row[0]) === 'hpr10-58')
    assert(Boolean(hpr58Row), '导出 xlsx 缺少 hpr10-58 行')
    hpr58Row![1] = '华龙一号 1.0 · 58 个月优化方案（E2E 导入修订）'
    const importPublicRow: Array<string | number> = [
      'sb-import-new',
      '导入新增公开计划（示例）',
      '公开',
      '华龙一号 2.0|母本计划',
      'v0.9',
      '2026-12-18',
      54,
      21,
      23,
      10,
      16,
      35,
      42,
      48,
      54,
      '筏基与主体土建@土建@12;穹顶吊装与内穹顶施工@土建@9;主设备安装与就位@安装@13;主管道焊接与核岛管道安装@安装@10;冷态功能试验@调试@4;热态功能试验与装料并网@调试@6',
      'E2E 导入新增（示例）',
    ]
    const importInternalRow: Array<string | number> = [
      'sb-import-internal',
      '导入新增内部计划（示例）',
      '内部',
      '专项方案',
      'v0.1',
      '2026-12-18',
      46,
      20,
      18,
      8,
      15,
      30,
      36,
      41,
      46,
      '筏基与主体土建@土建@11;穹顶吊装与内穹顶施工@土建@9;主设备安装与就位@安装@10;主管道焊接与核岛管道安装@安装@8;冷态功能试验@调试@3;热态功能试验与装料并网@调试@5',
      'E2E 导入内部（示例）',
    ]
    rows.push(importPublicRow, importInternalRow)
    const importXlsx = makeXlsx([sbHeaders, ...rows], '进度计划对标')
    assert(
      importXlsx[0] === 0x50 && importXlsx[1] === 0x4b,
      '生成导入 xlsx 失败',
    )

    // 预览不写草稿、不改前台
    const preview = await api('/api/admin/catalog/schedule-benchmark/import', admin, {
      method: 'POST',
      body: JSON.stringify({
        fileName: 'schedule-import.xlsx',
        fileBase64: importXlsx.toString('base64'),
        commit: false,
      }),
    })
    assert(
      preview.status === 200 &&
        preview.body.committed === false &&
        preview.body.saved === 'none' &&
        preview.body.preview?.format === 'xlsx' &&
        preview.body.preview?.importedRows === 8 &&
        preview.body.preview?.updatedCount === 1 &&
        preview.body.preview?.addedCount === 2 &&
        preview.body.preview?.unchangedCount === 5 &&
        preview.body.preview?.totalCount === 8,
      `xlsx 导入预览不符：${preview.status} ${JSON.stringify(preview.body).slice(0, 320)}`,
    )
    const afterPreview = await api('/api/admin/catalog/schedule-benchmark', admin)
    assert(
      afterPreview.body.draft === null && afterPreview.body.published?.items?.length === 6,
      '导入预览不应写入草稿或改动已发布数据',
    )
    const guestAfterPreview = await api('/api/catalog/schedule-benchmark')
    assert(
      guestAfterPreview.status === 200 &&
        guestAfterPreview.body.items?.length === 5 &&
        guestAfterPreview.body.hiddenInternalCount === 1,
      '导入预览不应改动前台数据',
    )

    // 确认写入草稿（xlsx，含内部计划）
    const commitImport = await api('/api/admin/catalog/schedule-benchmark/import', admin, {
      method: 'POST',
      body: JSON.stringify({
        fileName: 'schedule-import.xlsx',
        fileBase64: importXlsx.toString('base64'),
        commit: true,
        batch: 'SB-IMPORT',
        dataAsOf: '2026-12-20',
        source: '进度计划对标 E2E 导入（示例）',
        isExample: true,
      }),
    })
    assert(
      commitImport.status === 200 &&
        commitImport.body.committed === true &&
        commitImport.body.saved === 'draft' &&
        commitImport.body.meta?.batch === 'SB-IMPORT' &&
        commitImport.body.importedRows === 8 &&
        commitImport.body.updatedCount === 1 &&
        commitImport.body.addedCount === 2 &&
        commitImport.body.totalCount === 8,
      `xlsx 导入确认写草稿失败：${commitImport.status} ${JSON.stringify(commitImport.body).slice(0, 320)}`,
    )
    const adminAfterImport = await api('/api/admin/catalog/schedule-benchmark', admin)
    const draftItems = (adminAfterImport.body.draft?.items || []) as SbItem[]
    const importedInternal = draftItems.find((it) => it.id === 'sb-import-internal')
    assert(
      adminAfterImport.body.draft?.items?.length === 8 &&
        adminAfterImport.body.draft?.meta?.batch === 'SB-IMPORT' &&
        draftItems.find((it) => it.id === 'hpr10-58')?.name ===
          '华龙一号 1.0 · 58 个月优化方案（E2E 导入修订）' &&
        draftItems.find((it) => it.id === 'sb-import-new')?.groupIds.join(',') === 'hpr20,master' &&
        importedInternal?.visibility === 'internal' &&
        importedInternal?.totalMonths === 46,
      `xlsx 导入后草稿应为 8 条且含新增公开/内部计划：${draftItems.length}`,
    )

    // 导出草稿（8 条含内部）→ xlsx 回导全部未变化
    const draftExport = await api('/api/admin/catalog/schedule-benchmark/export?format=json', admin)
    assert(
      draftExport.status === 200 && draftExport.body.rowCount === 8,
      `导出草稿应 8 条，得 ${String(draftExport.body.rowCount)}`,
    )
    const draftXlsx = Buffer.from(String(draftExport.body.xlsxBase64 || ''), 'base64')
    const roundtrip = await api('/api/admin/catalog/schedule-benchmark/import', admin, {
      method: 'POST',
      body: JSON.stringify({
        fileName: 'schedule-export.xlsx',
        fileBase64: draftXlsx.toString('base64'),
        commit: false,
      }),
    })
    assert(
      roundtrip.status === 200 &&
        roundtrip.body.committed === false &&
        roundtrip.body.preview?.format === 'xlsx' &&
        roundtrip.body.preview?.importedRows === 8 &&
        roundtrip.body.preview?.addedCount === 0 &&
        roundtrip.body.preview?.updatedCount === 0 &&
        roundtrip.body.preview?.unchangedCount === 8 &&
        roundtrip.body.preview?.totalCount === 8,
      `导出 xlsx 回导应 8 行全部未变化：${roundtrip.status} ${JSON.stringify(roundtrip.body.preview)}`,
    )

    // /import 上传 CSV 文件：同样 8 行未变化
    const draftCsvBase = String(draftExport.body.csvText || '')
    const csvFilePreview = await api('/api/admin/catalog/schedule-benchmark/import', admin, {
      method: 'POST',
      body: JSON.stringify({
        fileName: 'schedule-current.csv',
        fileBase64: Buffer.from(draftCsvBase, 'utf8').toString('base64'),
        commit: false,
      }),
    })
    assert(
      csvFilePreview.status === 200 &&
        csvFilePreview.body.preview?.format === 'csv' &&
        csvFilePreview.body.preview?.importedRows === 8 &&
        csvFilePreview.body.preview?.addedCount === 0 &&
        csvFilePreview.body.preview?.updatedCount === 0 &&
        csvFilePreview.body.preview?.unchangedCount === 8 &&
        csvFilePreview.body.preview?.totalCount === 8,
      `CSV 文件上传预览应 8 行全部未变化：${csvFilePreview.status} ${JSON.stringify(csvFilePreview.body.preview)}`,
    )

    // CSV 导入：legacy /import-csv 路径预览 → 确认写草稿
    const csvNewRow: Array<string | number> = [
      'sb-csv-new',
      '导入CSV新增计划（示例）',
      '公开',
      '华龙一号 1.0',
      'v1.0',
      '2026-12-18',
      52,
      20,
      23,
      9,
      16,
      34,
      41,
      47,
      52,
      '筏基与主体土建@土建@11;穹顶吊装与内穹顶施工@土建@9;主设备安装与就位@安装@12;主管道焊接与核岛管道安装@安装@11;冷态功能试验@调试@4;热态功能试验与装料并网@调试@5',
      'CSV导入新增（示例）',
    ]
    const csvWithNew = XLSX.utils.sheet_to_csv(
      XLSX.utils.aoa_to_sheet([sbHeaders, ...rows, csvNewRow]),
    )
    const csvMeta = {
      batch: 'SB-CSV-IMPORT',
      dataAsOf: '2026-12-20',
      source: '进度计划对标 E2E CSV 导入（示例）',
      isExample: true,
    }
    const csvPreview = await api('/api/admin/catalog/schedule-benchmark/import-csv', admin, {
      method: 'POST',
      body: JSON.stringify({ csvText: csvWithNew, commit: false, ...csvMeta }),
    })
    assert(
      csvPreview.status === 200 &&
        csvPreview.body.committed === false &&
        csvPreview.body.preview?.format === 'csv' &&
        csvPreview.body.preview?.importedRows === 9 &&
        csvPreview.body.preview?.addedCount === 1 &&
        csvPreview.body.preview?.updatedCount === 0 &&
        csvPreview.body.preview?.unchangedCount === 8 &&
        csvPreview.body.preview?.totalCount === 9,
      `CSV 导入预览不符：${csvPreview.status} ${JSON.stringify(csvPreview.body).slice(0, 320)}`,
    )
    const csvCommit = await api('/api/admin/catalog/schedule-benchmark/import-csv', admin, {
      method: 'POST',
      body: JSON.stringify({ csvText: csvWithNew, commit: true, ...csvMeta }),
    })
    assert(
      csvCommit.status === 200 &&
        csvCommit.body.committed === true &&
        csvCommit.body.saved === 'draft' &&
        csvCommit.body.meta?.batch === 'SB-CSV-IMPORT' &&
        csvCommit.body.importedRows === 9 &&
        csvCommit.body.addedCount === 1 &&
        csvCommit.body.updatedCount === 0 &&
        csvCommit.body.totalCount === 9,
      `CSV 导入确认写草稿失败：${csvCommit.status} ${JSON.stringify(csvCommit.body).slice(0, 320)}`,
    )
    const adminAfterCsv = await api('/api/admin/catalog/schedule-benchmark', admin)
    assert(
      adminAfterCsv.body.draft?.items?.length === 9 &&
        (adminAfterCsv.body.draft.items as SbItem[]).some(
          (it) => it.id === 'sb-csv-new' && it.visibility === 'public' && it.totalMonths === 52,
        ),
      `CSV 导入后草稿应为 9 条且含 sb-csv-new：${adminAfterCsv.body.draft?.items?.length}`,
    )

    // 非法格式/表头/逐行数值拦截
    const upload = (fileName: string, buffer: Buffer, extra: Record<string, unknown> = {}) =>
      api('/api/admin/catalog/schedule-benchmark/import', admin, {
        method: 'POST',
        body: JSON.stringify({ fileName, fileBase64: buffer.toString('base64'), ...extra }),
      })
    const xlsMagic = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0, 0, 0])
    const badUploads: Array<{
      label: string
      fileName: string
      buffer?: Buffer
      fileBase64?: string
      code: string
    }> = [
      {
        label: '旧版 xls 二进制',
        fileName: 'legacy.xls',
        buffer: xlsMagic,
        code: 'BAD_FORMAT',
      },
      {
        label: 'ZIP 伪装 csv',
        fileName: 'fake.csv',
        buffer: Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.from('not-real')]),
        code: 'BAD_FORMAT',
      },
      {
        label: '非法扩展名',
        fileName: 'notes.txt',
        buffer: Buffer.from('计划编号'),
        code: 'BAD_FORMAT',
      },
      {
        label: '非法 Base64',
        fileName: 'bad.xlsx',
        fileBase64: '!!!not-base64!!!',
        code: 'BAD_FILE',
      },
      {
        label: '空内容 csv',
        fileName: 'empty.csv',
        buffer: Buffer.from('\uFEFF   ', 'utf8'),
        code: 'EMPTY_FILE',
      },
    ]
    for (const c of badUploads) {
      const r = await upload(
        c.fileName,
        c.buffer ?? Buffer.alloc(0),
        c.fileBase64 !== undefined ? { fileBase64: c.fileBase64 } : {},
      )
      assert(
        r.status === 400 && r.body.code === c.code,
        `${c.label} 应 400 ${c.code}，得 ${r.status} ${JSON.stringify(r.body).slice(0, 220)}`,
      )
    }

    const hdrMinusOne = sbHeaders.slice(0, -1)
    const hdrExtra = [...sbHeaders, '多余列']
    const hdrSwapped = [...sbHeaders]
    ;[hdrSwapped[0], hdrSwapped[1]] = [hdrSwapped[1], hdrSwapped[0]]
    const badHeaderCases: Array<{ label: string; header: string[]; mentions: string }> = [
      { label: '缺少列', header: hdrMinusOne, mentions: '缺少列' },
      { label: '多余列', header: hdrExtra, mentions: '多余' },
      { label: '列顺序错误', header: hdrSwapped, mentions: '列顺序' },
    ]
    for (const c of badHeaderCases) {
      const csv = XLSX.utils.sheet_to_csv(XLSX.utils.aoa_to_sheet([c.header, ['x', 'x']]))
      const r = await api('/api/admin/catalog/schedule-benchmark/import', admin, {
        method: 'POST',
        body: JSON.stringify({ csvText: csv, commit: false }),
      })
      assert(
        r.status === 400 &&
          r.body.code === 'BAD_HEADER' &&
          String(r.body.error || '').includes(c.mentions),
        `${c.label}应 400 BAD_HEADER，得 ${r.status} ${JSON.stringify(r.body).slice(0, 220)}`,
      )
    }
    const badOrderXlsx = await upload(
      'bad-order.xlsx',
      makeXlsx([hdrSwapped, ['x', 'x']], '进度计划对标'),
    )
    assert(
      badOrderXlsx.status === 400 &&
        badOrderXlsx.body.code === 'BAD_HEADER' &&
        String(badOrderXlsx.body.error || '').includes('列顺序'),
      `xlsx 错序表头应 400 BAD_HEADER，得 ${badOrderXlsx.status} ${JSON.stringify(badOrderXlsx.body).slice(0, 220)}`,
    )
    const headerOnlyCsv = XLSX.utils.sheet_to_csv(XLSX.utils.aoa_to_sheet([sbHeaders]))
    const headerOnly = await api('/api/admin/catalog/schedule-benchmark/import', admin, {
      method: 'POST',
      body: JSON.stringify({ csvText: headerOnlyCsv, commit: false }),
    })
    assert(
      headerOnly.status === 400 &&
        headerOnly.body.code === 'EMPTY_DATA' &&
        String(headerOnly.body.error || '').includes('缺少数据行'),
      `仅表头应 400 EMPTY_DATA，得 ${headerOnly.status} ${JSON.stringify(headerOnly.body).slice(0, 220)}`,
    )

    const goodWorkText =
      '筏基与主体土建@土建@11;穹顶吊装与内穹顶施工@土建@9;主设备安装与就位@安装@12;主管道焊接与核岛管道安装@安装@11;冷态功能试验@调试@4;热态功能试验与装料并网@调试@5'
    const goodRow = (id: string, name: string, overrides: Record<number, string | number> = {}) => {
      const row: Array<string | number> = [
        id,
        name,
        '公开',
        '华龙一号 1.0',
        'v1.0',
        '2026-12-18',
        52,
        20,
        23,
        9,
        16,
        34,
        41,
        47,
        52,
        goodWorkText,
        '示例备注',
      ]
      for (const [idx, val] of Object.entries(overrides)) row[Number(idx)] = val
      return row
    }
    const rowBadTotals = goodRow('bad-row-totals', '总工期与COD不一致计划', { 6: 53 })
    const rowBadMilestones = goodRow('bad-row-milestones', '里程碑不递增计划', { 12: 34 })
    const rowBadWorks = goodRow('bad-row-works', '关键工作阶段不符计划', { 15: goodWorkText.replace('@11', '@12') })
    const rowBadVisibility = goodRow('bad-row-vis', '非法可见级别计划', { 2: '保密' })
    const rowNoName = goodRow('bad-row-noname', '', {})
    const rowDup1 = goodRow('dup-row-id', '重复编号计划一')
    const rowDup2 = goodRow('dup-row-id', '重复编号计划二')
    const badRowsCsv = XLSX.utils.sheet_to_csv(
      XLSX.utils.aoa_to_sheet([
        sbHeaders,
        rowBadTotals,
        rowBadMilestones,
        rowBadWorks,
        rowBadVisibility,
        rowNoName,
        rowDup1,
        rowDup2,
      ]),
    )
    const badRows = await api('/api/admin/catalog/schedule-benchmark/import', admin, {
      method: 'POST',
      body: JSON.stringify({ csvText: badRowsCsv, commit: false }),
    })
    const rowErrors = (badRows.body.errors || []) as Array<{
      row: number
      column: string
      message: string
    }>
    const hasRowError = (row: number, column: string, mention: string) =>
      rowErrors.some(
        (e) => e.row === row && e.column.includes(column) && e.message.includes(mention),
      )
    assert(
      badRows.status === 400 &&
        badRows.body.code === 'IMPORT_VALIDATION_FAILED' &&
        rowErrors.length === 7 &&
        String(badRows.body.error || '').includes('共 7 项错误') &&
        hasRowError(2, '总工期（月）', '需等于土建 + 安装 + 调试之和') &&
        hasRowError(2, 'COD（FCD+月）', '需等于总工期') &&
        hasRowError(3, '热试（FCD+月）', '冷试') &&
        hasRowError(4, '土建阶段（月）', '关键路径工作耗时之和') &&
        hasRowError(5, '可见级别（公开/内部）', '不合法') &&
        hasRowError(6, '计划名称', '必填') &&
        hasRowError(8, '计划编号', '重复') &&
        hasRowError(8, '计划编号', '第 7 行'),
      `逐行导入校验错误不符（共 ${rowErrors.length} 项）：${JSON.stringify(rowErrors).slice(0, 700)}`,
    )
    const overflowRow = [...goodRow('overflow-id', '多余列计划'), 'ext']
    const overflow = await upload(
      'overflow.xlsx',
      makeXlsx([sbHeaders, overflowRow], '进度计划对标'),
    )
    const overflowErrors = (overflow.body.errors || []) as Array<{
      row: number
      column: string
      message: string
    }>
    assert(
      overflow.status === 400 &&
        overflow.body.code === 'IMPORT_VALIDATION_FAILED' &&
        overflowErrors.some(
          (e) => e.row === 2 && e.column === '整行' && e.message.includes('多于表头列数'),
        ),
      `xlsx 多余列应逐行拦截：${overflow.status} ${JSON.stringify(overflow.body).slice(0, 260)}`,
    )

    const oneValidCsv = XLSX.utils.sheet_to_csv(
      XLSX.utils.aoa_to_sheet([sbHeaders, goodRow('meta-check-id', '元数据超长测试计划')]),
    )
    const badMetaImport = await api('/api/admin/catalog/schedule-benchmark/import', admin, {
      method: 'POST',
      body: JSON.stringify({
        csvText: oneValidCsv,
        commit: true,
        batch: 'y'.repeat(121),
      }),
    })
    assert(
      badMetaImport.status === 400 && badMetaImport.body.code === 'BAD_META',
      `导入超长 meta 应 400 BAD_META，得 ${badMetaImport.status} ${JSON.stringify(badMetaImport.body)}`,
    )
    const adminAfterBadImports = await api('/api/admin/catalog/schedule-benchmark', admin)
    const finalDraftItems = (adminAfterBadImports.body.draft?.items || []) as SbItem[]
    assert(
      adminAfterBadImports.status === 200 &&
        finalDraftItems.length === 9 &&
        !finalDraftItems.some((it) => it.id === 'meta-check-id' || it.id === 'bad-row-totals') &&
        finalDraftItems.some((it) => it.id === 'sb-csv-new') &&
        finalDraftItems.some((it) => it.id === 'sb-import-new'),
      `所有非法导入/超长 meta 均不应改动草稿（应仍 9 条）：${finalDraftItems.length}`,
    )

    const auditRes = await api('/api/admin/audit?limit=200', admin)
    assert(auditRes.status === 200 && Array.isArray(auditRes.body.items), '审计接口异常')
    type SbAudit = { action?: string; actorId?: string | null; detail?: Record<string, unknown> }
    const audits = auditRes.body.items as SbAudit[]
    const hasAudit = (action: string, pred: (d: Record<string, unknown>, a: SbAudit) => boolean) =>
      audits.some((a) => a.action === action && pred(a.detail || {}, a))
    assert(
      hasAudit(
        'catalog_csv_import',
        (d, a) =>
          a.actorId === 'demo:demo_admin' &&
          d.key === 'schedule-benchmark' &&
          d.format === 'xlsx' &&
          d.fileName === 'schedule-import.xlsx' &&
          d.importedRows === 8 &&
          d.updatedCount === 1 &&
          d.addedCount === 2 &&
          d.unchangedCount === 5 &&
          d.totalCount === 8 &&
          d.batch === 'SB-IMPORT',
      ) &&
        hasAudit(
          'catalog_csv_import',
          (d, a) =>
            a.actorId === 'demo:demo_admin' &&
            d.key === 'schedule-benchmark' &&
            d.format === 'csv' &&
            !('fileName' in d) &&
            d.importedRows === 9 &&
            d.addedCount === 1 &&
            d.unchangedCount === 8 &&
            d.totalCount === 9 &&
            d.batch === 'SB-CSV-IMPORT',
        ),
      '审计缺少进度计划对标 xlsx/csv 导入记录',
    )

    // 还原为 5 份示例种子，避免影响后续运行时检查或复用临时库
    const restorePut = await api('/api/admin/catalog/schedule-benchmark', admin, {
      method: 'PUT',
      body: JSON.stringify({
        items: sbOriginal,
        batch: 'SB-E2E-RESTORE',
        dataAsOf: '2026-12-20',
        source: '进度计划对标 E2E 还原示例种子',
        isExample: true,
      }),
    })
    assert(
      restorePut.status === 200 &&
        restorePut.body.ok === true &&
        restorePut.body.meta?.batch === 'SB-E2E-RESTORE',
      `还原示例种子草稿失败 ${restorePut.status} ${JSON.stringify(restorePut.body)}`,
    )
    const restorePublish = await api('/api/admin/catalog/schedule-benchmark/publish', admin, {
      method: 'POST',
      body: JSON.stringify({ note: '进度计划对标 E2E 还原示例种子' }),
    })
    assert(
      restorePublish.status === 200 && restorePublish.body.meta?.batch === 'SB-E2E-RESTORE',
      `还原示例种子发布失败 ${restorePublish.status} ${JSON.stringify(restorePublish.body)}`,
    )
    const guestRestored = await api('/api/catalog/schedule-benchmark')
    const restoredItems = (guestRestored.body.items || []) as SbItem[]
    assert(
      guestRestored.status === 200 &&
        restoredItems.length === 5 &&
        restoredItems.find((it) => it.id === 'hpr10-60')?.name ===
          '华龙一号 1.0 · 60 个月基准方案' &&
        restoredItems.find((it) => it.id === 'hpr10-58')?.name ===
          '华龙一号 1.0 · 58 个月优化方案' &&
        guestRestored.body.hiddenInternalCount === 0 &&
        !restoredItems.some(
          (it) =>
            it.id === 'internal-sched' || it.id === 'sb-import-new' || it.id === 'sb-csv-new',
        ),
      `恢复示例种子后前台应回到 5 份初始公开示例：${restoredItems.length} hidden=${String(guestRestored.body.hiddenInternalCount)}`,
    )
  })

  const failed = results.filter((r) => r.status === 'fail')
  console.log('\n==== 分项汇总 ====')
  for (const r of results) console.log(`${r.status.toUpperCase()}  ${r.item}`)
  if (failed.length) {
    console.error(`失败 ${failed.length} 项`)
    process.exit(1)
  }
  console.log(`全部通过 ${results.length} 项`)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
