/**
 * v3 截图与演示：先自检对比度/导航/地球，再写入指定产物。
 */
import { chromium } from 'playwright'
import path from 'node:path'
import fs from 'node:fs'
import { spawnSync } from 'node:child_process'

const MEDIA = '/cursor/stores/bc-37990d5f-2ff4-4c78-bfcb-903b0e26f0d2/media'
const ART = '/opt/cursor/artifacts'
const BASE = process.env.CAPTURE_BASE || 'http://127.0.0.1:5174'
const CHECK_ONLY = process.env.CAPTURE_CHECK_ONLY === '1'

fs.mkdirSync(MEDIA, { recursive: true })
fs.mkdirSync(ART, { recursive: true })

function lum(rgb) {
  const f = (c) => {
    const s = c / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * f(rgb[0]) + 0.7152 * f(rgb[1]) + 0.0722 * f(rgb[2])
}
function parseRgb(s) {
  const m = String(s).match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/)
  if (!m) return [0, 0, 0]
  return [Number(m[1]), Number(m[2]), Number(m[3])]
}
function contrast(a, b) {
  const L1 = lum(a)
  const L2 = lum(b)
  const hi = Math.max(L1, L2)
  const lo = Math.min(L1, L2)
  return (hi + 0.05) / (lo + 0.05)
}

async function inspect(page, label) {
  const metrics = await page.$$eval('.metric-card.hero-metric', (cards) =>
    cards.map((card) => {
      const value = card.querySelector('.metric-value')
      const prov = card.querySelector('.metric-prov')
      const cs = getComputedStyle(card)
      const vs = value ? getComputedStyle(value) : null
      const ps = prov ? getComputedStyle(prov) : null
      return {
        label: card.querySelector('h3')?.textContent || '',
        text: value?.textContent || '',
        bg: cs.backgroundColor,
        valueColor: vs?.color || '',
        provColor: ps?.color || '',
        provText: prov?.textContent || '',
      }
    }),
  )
  const header = await page.evaluate(() => {
    const top = document.querySelector('.header-top')
    const nav = document.querySelector('.nav-anchors')
    const topBox = top?.getBoundingClientRect()
    const navBox = nav?.getBoundingClientRect()
    const navLinks = [...(nav?.querySelectorAll('a') || [])]
    const rows = new Set(navLinks.map((a) => Math.round(a.getBoundingClientRect().top)))
    return {
      topHeight: topBox?.height || 0,
      navHeight: navBox?.height || 0,
      navCount: navLinks.length,
      navRows: rows.size,
      navOverflow: nav ? nav.scrollWidth > nav.clientWidth + 2 : false,
      headerHeight: document.querySelector('.site-header')?.getBoundingClientRect().height || 0,
    }
  })
  const globe = await page.evaluate(() => {
    const canvas = document.querySelector('.globe-canvas canvas')
    const wrap = document.querySelector('.globe-canvas')
    if (!canvas || !wrap) return null
    const w = canvas.width
    const h = canvas.height
    const off = document.createElement('canvas')
    off.width = w
    off.height = h
    const ctx = off.getContext('2d')
    ctx.drawImage(canvas, 0, 0)
    const img = ctx.getImageData(0, 0, w, h).data
    let n = 0
    let r = 0
    let g = 0
    let b = 0
    let dark = 0
    let blue = 0
    let land = 0
    const cx = w / 2
    const cy = h / 2
    const rad = Math.min(w, h) * 0.28
    for (let y = 0; y < h; y += 3) {
      for (let x = 0; x < w; x += 3) {
        const dx = x - cx
        const dy = y - cy
        if (dx * dx + dy * dy > rad * rad) continue
        const i = (y * w + x) * 4
        const R = img[i]
        const G = img[i + 1]
        const B = img[i + 2]
        const A = img[i + 3]
        if (A < 20) continue
        n++
        r += R
        g += G
        b += B
        if (R + G + B < 90) dark++
        if (B > R + 15 && B > 80) blue++
        if (G > R && G > B - 10 && G > 90) land++
      }
    }
    // 球体边界：找非透明像素的外接框
    let minX = w
    let minY = h
    let maxX = 0
    let maxY = 0
    for (let y = 0; y < h; y += 2) {
      for (let x = 0; x < w; x += 2) {
        const i = (y * w + x) * 4
        if (img[i + 3] < 30) continue
        if (img[i] + img[i + 1] + img[i + 2] < 40) continue
        if (x < minX) minX = x
        if (y < minY) minY = y
        if (x > maxX) maxX = x
        if (y > maxY) maxY = y
      }
    }
    return {
      textureReady: wrap.dataset.textureReady === '1',
      faceLon: wrap.dataset.faceLon,
      avg: n ? [Math.round(r / n), Math.round(g / n), Math.round(b / n)] : [0, 0, 0],
      darkRatio: n ? dark / n : 1,
      blueRatio: n ? blue / n : 0,
      landRatio: n ? land / n : 0,
      bounds: { minX, minY, maxX, maxY, w, h },
      margin: {
        left: minX,
        top: minY,
        right: w - maxX,
        bottom: h - maxY,
      },
    }
  })

  const metricContrast = metrics.map((m) => ({
    ...m,
    valueContrast: contrast(parseRgb(m.valueColor), parseRgb(m.bg)),
    provContrast: contrast(parseRgb(m.provColor), parseRgb(m.bg)),
  }))

  return { label, metrics: metricContrast, header, globe }
}

async function prepareGlobe(page) {
  await page.waitForSelector('.hero-zone', { timeout: 30000 })
  await page.waitForSelector('.globe-canvas[data-texture-ready="1"]', { timeout: 20000 })
  const pause = page.getByRole('button', { name: '暂停旋转' })
  if (await pause.count()) await pause.click()
  await page.getByRole('button', { name: '重置视角' }).click()
  const pause2 = page.getByRole('button', { name: '暂停旋转' })
  if (await pause2.count()) await pause2.click()
  await page.waitForTimeout(400)
}

async function main() {
  const browser = await chromium.launch({
    headless: true,
    args: ['--use-gl=angle', '--enable-webgl', '--ignore-gpu-blocklist'],
  })
  const report = []

  for (const vp of [
    { name: '1440', width: 1440, height: 900 },
    { name: '1920', width: 1920, height: 1080 },
    { name: 'tablet', width: 1024, height: 768 },
  ]) {
    const context = await browser.newContext({
      viewport: { width: vp.width, height: vp.height },
      deviceScaleFactor: 1,
      locale: 'zh-CN',
    })
    const page = await context.newPage()
    await page.goto(BASE, { waitUntil: 'networkidle', timeout: 60000 })
    await prepareGlobe(page)
    const info = await inspect(page, vp.name)
    report.push(info)
    const shot = path.join(ART, `v3-check-${vp.name}.png`)
    await page.screenshot({ path: shot, fullPage: false })
    await context.close()
  }

  // 登录普通用户后的顶栏与投稿入口
  {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      locale: 'zh-CN',
    })
    const page = await context.newPage()
    await page.goto(BASE, { waitUntil: 'networkidle' })
    await page.getByRole('button', { name: /登录/ }).click()
    await page.getByRole('button', { name: /示例·普通用户/ }).click()
    await page.waitForTimeout(600)
    const submitBtns = await page.getByRole('button', { name: '投稿' }).count()
    const identity = await page.locator('.identity').innerText()
    report.push({ ordinaryUser: { submitBtns, identity } })
    await page.screenshot({ path: path.join(ART, 'v3-check-ordinary.png'), fullPage: false })
    await context.close()
  }

  fs.writeFileSync(path.join(ART, 'v3-check-report.json'), JSON.stringify(report, null, 2))
  console.log(JSON.stringify(report, null, 2))

  if (CHECK_ONLY) {
    await browser.close()
    return
  }

  // 正式首屏：匿名、同数据日、暂停旋转
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 1,
    locale: 'zh-CN',
  })
  const page = await context.newPage()
  await page.goto(BASE, { waitUntil: 'networkidle', timeout: 60000 })
  await page.getByRole('button', { name: /登录/ }).click()
  await page.getByRole('button', { name: /示例·造价授权/ }).click()
  await page.waitForTimeout(700)
  await prepareGlobe(page)
  await page.evaluate(() => window.scrollTo(0, 0))
  await page.waitForTimeout(300)
  const desktop = path.join(MEDIA, 'homepage-v3-desktop.png')
  await page.screenshot({ path: desktop, fullPage: false })
  fs.copyFileSync(desktop, path.join(ART, 'homepage-v3-desktop.png'))

  await page.evaluate(() => window.scrollTo(0, 0))
  const full = path.join(MEDIA, 'homepage-v3-full.png')
  await page.screenshot({ path: full, fullPage: true })
  fs.copyFileSync(full, path.join(ART, 'homepage-v3-full.png'))
  await context.close()

  const videoDir = path.join(ART, 'pw-video-v3')
  fs.mkdirSync(videoDir, { recursive: true })
  const context2 = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    recordVideo: { dir: videoDir, size: { width: 1440, height: 900 } },
    locale: 'zh-CN',
  })
  const page2 = await context2.newPage()
  page2.on('dialog', async (d) => {
    if (d.type() === 'prompt') await d.accept('示例评论：普通用户提交待审')
    else await d.accept()
  })
  await page2.goto(BASE, { waitUntil: 'networkidle' })
  await prepareGlobe(page2)
  await page2.waitForTimeout(800)
  await page2.getByRole('button', { name: '继续旋转' }).click().catch(() => {})
  await page2.waitForTimeout(1200)
  await page2.getByRole('button', { name: '暂停旋转' }).click().catch(() => {})

  await page2.getByRole('button', { name: /登录/ }).click()
  await page2.getByRole('button', { name: /示例·普通用户/ }).click()
  await page2.waitForTimeout(700)
  await page2.locator('#experience').scrollIntoViewIfNeeded()
  await page2.waitForTimeout(400)
  await page2.getByRole('button', { name: '投稿' }).first().click()
  await page2.locator('.modal input').first().fill('普通用户示例投稿')
  await page2.getByRole('button', { name: '保存草稿' }).click()
  await page2.waitForTimeout(500)
  await page2.locator('.practice-card').first().click()
  await page2.locator('.comment-box textarea').fill('普通用户示例评论，审核前不公开')
  await page2.getByRole('button', { name: '提交评论' }).click()
  await page2.waitForTimeout(400)
  await page2.locator('.modal').getByRole('button', { name: '关闭' }).click().catch(() => {})
  await page2.getByRole('button', { name: '我的提交与审核' }).click()
  await page2.waitForTimeout(600)
  const submitReview = page2.getByRole('button', { name: '提交审核' }).first()
  if (await submitReview.count()) await submitReview.click()
  await page2.waitForTimeout(400)
  await page2.getByRole('button', { name: '关闭' }).click()

  await page2.getByRole('button', { name: '退出登录' }).click()
  await page2.waitForTimeout(400)
  await page2.getByRole('button', { name: /登录/ }).click()
  await page2.getByRole('button', { name: /示例·内容审核/ }).click()
  await page2.waitForTimeout(500)
  await page2.getByRole('button', { name: '内容审核清单' }).click()
  await page2.waitForTimeout(700)
  const approve = page2.getByRole('button', { name: '通过' }).first()
  if (await approve.count()) await approve.click()
  await page2.waitForTimeout(400)
  const publish = page2.getByRole('button', { name: '发布' }).first()
  if (await publish.count()) await publish.click()
  await page2.waitForTimeout(500)
  await page2.getByRole('button', { name: '关闭' }).click()

  await page2.locator('#cost').scrollIntoViewIfNeeded()
  await page2.waitForTimeout(500)
  await page2.locator('#hot').scrollIntoViewIfNeeded()
  await page2.waitForTimeout(500)
  await page2.locator('#ccpm').scrollIntoViewIfNeeded()
  await page2.waitForTimeout(600)
  await page2.evaluate(() => window.scrollTo(0, 0))
  await page2.waitForTimeout(500)

  const vpath = await page2.video().path()
  await context2.close()
  await browser.close()

  const destMedia = path.join(MEDIA, 'homepage-v3-demo.mp4')
  const destArt = path.join(ART, 'homepage-v3-demo.mp4')
  if (vpath && fs.existsSync(vpath)) {
    const ff = spawnSync(
      'ffmpeg',
      ['-y', '-i', vpath, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', destMedia],
      { encoding: 'utf8' },
    )
    if (ff.status !== 0) {
      console.warn('ffmpeg failed', ff.stderr)
      fs.copyFileSync(vpath, destMedia.replace(/\.mp4$/, '.webm'))
    } else {
      fs.copyFileSync(destMedia, destArt)
    }
  }

  console.log(
    JSON.stringify(
      {
        desktop,
        full,
        video: fs.existsSync(destMedia) ? destMedia : null,
      },
      null,
      2,
    ),
  )
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
