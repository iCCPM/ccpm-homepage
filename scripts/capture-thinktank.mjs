import { chromium } from 'playwright'
import fs from 'node:fs'
import path from 'node:path'

const MEDIA = '/cursor/stores/bc-37990d5f-2ff4-4c78-bfcb-903b0e26f0d2/media'
const BASE = process.env.CAPTURE_BASE || 'http://127.0.0.1:5174'
fs.mkdirSync(MEDIA, { recursive: true })

const findings = []
function note(ok, msg) {
  findings.push(`${ok ? 'PASS' : 'FAIL'}  ${msg}`)
  console.log(`${ok ? '✓' : '✗'} ${msg}`)
}

async function login(page, label) {
  await page.getByRole('button', { name: '登录 / 切换身份' }).click()
  await page.getByRole('button', { name: new RegExp(label) }).click()
  await page.waitForTimeout(400)
}

async function shot(page, name) {
  const file = path.join(MEDIA, name)
  await page.screenshot({ path: file, fullPage: false })
  return file
}

const browser = await chromium.launch({ headless: true })

async function open(width, height = 900) {
  const page = await browser.newPage({ viewport: { width, height } })
  page.setDefaultTimeout(15000)
  return page
}

try {
  const page = await open(1440, 960)
  await page.goto(BASE + '/', { waitUntil: 'networkidle' })
  await page.waitForSelector('.hero-metric')
  await page.waitForTimeout(1200)
  const title = await page.title()
  note(title.includes('核电建设管理智库'), `浏览器标题 ${title}`)
  const h1 = await page.locator('.brand h1').innerText()
  note(h1 === '核电建设管理智库', `页头站名 ${h1}`)
  const body = await page.locator('body').innerText()
  note(body.includes('示例数据，非生产数据'), '首页有示例数据标注')
  note(!body.includes('项目进度与造价管理'), '首页不再使用旧站名')
  note(body.includes('核电发展规划'), '首页有核电发展规划')
  note(body.includes('HPR1000') && body.includes('VVER-1200'), '首页图例含具体型号')
  note(!body.includes('压水堆') && !body.includes('堆型 A'), '首页主分类不是堆型大类')
  note(body.includes('FCD') && body.includes('COD'), '红榜写明 FCD 到 COD')
  const entries = [
    '查看建设指标说明',
    '查看全部全球机组',
    '查看核电发展规划',
    '查看全部国内工期与红榜',
    '查看全部华龙项目群',
    '查看完整造价分析',
    '查看全部经验反馈',
    '查看全部同行动态',
    '查看全部热门内容',
    '查看关键链方法全文',
    '查看提交与审核说明',
  ]
  for (const label of entries) {
    note((await page.getByRole('link', { name: label }).count()) > 0, `入口 ${label}`)
  }
  note(!/(^|\n)更多(\n|$)/.test(body) && !body.includes('more'), '没有单独的更多入口')
  note((await page.locator('#domestic table').count()) === 0, '首页国内模块没有完整表')
  note((await page.locator('#global table').count()) === 0, '首页全球模块没有完整表')
  const pending = await page.locator('.metric-card').allInnerTexts()
  note(!pending.join('').includes('待审核'), '游客不见待审数量')
  note(body.includes('造价数据已锁定'), '游客首页造价锁定')
  await shot(page, 'thinktank-home-1440-guest.png')
  await page.locator('#plans').scrollIntoViewIfNeeded()
  await page.waitForTimeout(300)
  await shot(page, 'thinktank-home-1440-plans.png')
  await page.locator('#domestic').scrollIntoViewIfNeeded()
  await page.waitForTimeout(300)
  const homeDomestic = await page.locator('#domestic').innerText()
  note(homeDomestic.includes('示例站 L-3') && !homeDomestic.includes('红榜全表'), '首页红榜只留摘要')
  await shot(page, 'thinktank-home-1440-domestic.png')

  await page.getByRole('link', { name: '查看核电发展规划' }).click()
  await page.waitForURL('**/plans')
  await page.waitForSelector('text=口径与来源')
  const plansText = await page.locator('body').innerText()
  note(page.url().includes('/plans'), '规划入口打开 /plans')
  note(plansText.includes('核电建设管理智库') && plansText.includes('返回首页'), '规划页页头站名与返回')
  note(plansText.includes('2027') && plansText.includes('2031'), '规划页默认年份')
  note(plansText.includes('示例数据，非生产数据'), '规划页示例标注')
  note(plansText.includes('新核准') && plansText.includes('GW'), '规划页台数与 GW')
  await shot(page, 'thinktank-plans-1440.png')

  await page.goto(BASE + '/units/domestic', { waitUntil: 'networkidle' })
  await page.waitForSelector('text=完整对照表')
  const domestic = await page.locator('body').innerText()
  note(domestic.includes('开工至首次并网'), '国内子页另列开工至首次并网')
  note(domestic.includes('示例站 U-1') && domestic.includes('缺少 FCD'), '缺 FCD 机组留空并标明原因')
  note(!domestic.includes('示例站 B-2') || domestic.includes('在建'), '国内完整表可列出在建但不进红榜说明')
  const redNames = await page.locator('#domestic .red-bar-meta strong').allInnerTexts()
  note(redNames.every((n) => !n.includes('B-2') && !n.includes('M-1') && !n.includes('P-2')), '红榜不含在建或未商运')
  await shot(page, 'thinktank-domestic-1440.png')

  await page.goto(BASE + '/units/global', { waitUntil: 'networkidle' })
  await page.getByRole('tab', { name: '对照表' }).click()
  await page.waitForSelector('table.data')
  const globalText = await page.locator('body').innerText()
  note(globalText.includes('开工至首次并网'), '全球子页写明开工至首次并网')
  note(globalText.includes('HPR1000'), '全球子页型号')
  await shot(page, 'thinktank-global-1440.png')

  await page.goto(BASE + '/cost', { waitUntil: 'networkidle' })
  const costGuest = await page.locator('body').innerText()
  note(costGuest.includes('造价数据已锁定') || costGuest.includes('锁定'), '游客造价子页锁定')
  const costApi = await page.evaluate(async () => {
    const r = await fetch('/api/catalog/cost-points', { credentials: 'include' })
    const t = await r.text()
    return { status: r.status, hasPoints: t.includes('overrunPct') || t.includes('approvedBudget') }
  })
  note(costApi.status === 403 && !costApi.hasPoints, `游客造价接口 ${costApi.status}`)
  await shot(page, 'thinktank-cost-1440-guest.png')

  await page.goto(BASE + '/', { waitUntil: 'networkidle' })
  await login(page, '示例·普通用户')
  note((await page.locator('body').innerText()).includes('示例·普通用户'), '普通用户已登录')
  const ordinaryCost = await page.evaluate(async () => (await fetch('/api/catalog/cost-points', { credentials: 'include' })).status)
  note(ordinaryCost === 403, '普通用户造价接口 403')
  await page.goto(BASE + '/contribute', { waitUntil: 'networkidle' })
  const contrib = await page.locator('body').innerText()
  note(contrib.includes('投稿经验反馈') && contrib.includes('我的提交'), '普通用户可见投稿与我的提交')
  note(!contrib.includes('审核清单'), '普通用户不见审核清单')
  await shot(page, 'thinktank-contribute-1440-user.png')

  await page.goto(BASE + '/', { waitUntil: 'networkidle' })
  await page.getByRole('button', { name: '退出登录' }).click()
  await page.waitForTimeout(300)
  await login(page, '示例·造价授权')
  await page.goto(BASE + '/cost', { waitUntil: 'networkidle' })
  await page.waitForSelector('[data-testid="cost-watermark"]')
  const costAuth = await page.locator('body').innerText()
  note(costAuth.includes('HPR1000') || costAuth.includes('型号'), '造价授权页显示型号')
  note((await page.locator('.scatter-svg circle').count()) > 0, '造价授权页有散点')
  await shot(page, 'thinktank-cost-1440-auth.png')

  await page.goto(BASE + '/', { waitUntil: 'networkidle' })
  await page.getByRole('button', { name: '退出登录' }).click()
  await login(page, '示例·内容审核')
  const reviewerMetrics = await page.locator('.metric-card').allInnerTexts()
  note(reviewerMetrics.join('').includes('待审核'), '审核身份可见待审数量')
  await page.goto(BASE + '/cost', { waitUntil: 'networkidle' })
  const reviewerCost = await page.evaluate(async () => {
    const r = await fetch('/api/catalog/cost-points', { credentials: 'include' })
    return { status: r.status, text: await r.text() }
  })
  note(reviewerCost.status === 403 && !reviewerCost.text.includes('approvedBudget'), '审核身份造价接口无明细')
  await page.goto(BASE + '/contribute', { waitUntil: 'networkidle' })
  note((await page.locator('body').innerText()).includes('审核清单'), '审核身份可见审核清单')
  await shot(page, 'thinktank-contribute-1440-reviewer.png')

  const tablet = await open(768, 1024)
  await tablet.goto(BASE + '/', { waitUntil: 'networkidle' })
  await tablet.waitForSelector('.hero-metric')
  await tablet.waitForTimeout(800)
  const overflow = await tablet.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 2)
  note(!overflow, '平板首页页面本身不横向溢出')
  const tabletText = await tablet.locator('body').innerText()
  note(tabletText.includes('核电建设管理智库') && tabletText.includes('查看核电发展规划'), '平板首页站名与规划入口')
  await shot(tablet, 'thinktank-home-768-guest.png')
  await tablet.goto(BASE + '/plans', { waitUntil: 'networkidle' })
  await tablet.waitForSelector('text=核电发展规划')
  await shot(tablet, 'thinktank-plans-768.png')
  await tablet.close()

  await page.goto(BASE + '/', { waitUntil: 'networkidle' })
  await page.evaluate(() => window.scrollTo(0, 900))
  await page.waitForTimeout(300)
  const navPos = await page.locator('.site-header').evaluate((el) => getComputedStyle(el).position)
  note(navPos === 'sticky', `导航定位 ${navPos}`)
  await page.close()
} catch (err) {
  note(false, String(err))
} finally {
  await browser.close()
}

const failed = findings.filter((x) => x.startsWith('FAIL'))
fs.writeFileSync(path.join(MEDIA, 'thinktank-accept.txt'), findings.join('\n') + '\n')
if (failed.length) {
  console.error(`失败 ${failed.length} 项`)
  process.exit(1)
}
console.log('验收脚本通过')
