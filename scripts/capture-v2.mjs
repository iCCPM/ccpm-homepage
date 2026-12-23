/**
 * 1440 宽原生页面截图 + 演示录制素材（Playwright，无桌面边框）
 */
import { chromium } from 'playwright'
import path from 'node:path'
import fs from 'node:fs'

const MEDIA =
  '/cursor/stores/bc-37990d5f-2ff4-4c78-bfcb-903b0e26f0d2/media'
const ART = '/opt/cursor/artifacts'
const BASE = process.env.CAPTURE_BASE || 'http://127.0.0.1:5174'

fs.mkdirSync(MEDIA, { recursive: true })
fs.mkdirSync(ART, { recursive: true })

async function main() {
  const browser = await chromium.launch({ headless: true })
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 1,
    locale: 'zh-CN',
  })
  const page = await context.newPage()

  // 录制
  await context.tracing.start({ screenshots: true, snapshots: true })

  await page.goto(BASE, { waitUntil: 'networkidle', timeout: 60000 })
  await page.waitForSelector('.hero-zone', { timeout: 30000 })
  // 等地球纹理
  await page.waitForTimeout(2500)

  // 登录造价授权
  await page.getByRole('button', { name: /登录/ }).click()
  await page.getByRole('button', { name: /示例·造价授权/ }).click()
  await page.waitForTimeout(800)
  await page.waitForSelector('[data-testid="cost-watermark"], #cost .watermark-bar', {
    timeout: 15000,
  }).catch(() => {})

  // 滚回顶
  await page.evaluate(() => window.scrollTo(0, 0))
  await page.waitForTimeout(1200)

  const desktop = path.join(MEDIA, 'homepage-v2-desktop.png')
  await page.screenshot({ path: desktop, fullPage: false })
  fs.copyFileSync(desktop, path.join(ART, 'homepage-v2-desktop.png'))

  // 整页单次 fullPage（同身份）
  await page.evaluate(() => window.scrollTo(0, 0))
  await page.waitForTimeout(500)
  const full = path.join(MEDIA, 'homepage-v2-full.png')
  await page.screenshot({ path: full, fullPage: true })
  fs.copyFileSync(full, path.join(ART, 'homepage-v2-full.png'))

  // 演示视频：操作关键路径
  const videoDir = path.join(ART, 'pw-video')
  fs.mkdirSync(videoDir, { recursive: true })
  await context.close()
  await browser.close()

  // 单独开带视频上下文拍演示
  const browser2 = await chromium.launch({ headless: true })
  const context2 = await browser2.newContext({
    viewport: { width: 1440, height: 900 },
    recordVideo: { dir: videoDir, size: { width: 1440, height: 900 } },
    locale: 'zh-CN',
  })
  const page2 = await context2.newPage()
  await page2.goto(BASE, { waitUntil: 'networkidle' })
  await page2.waitForSelector('.hero-zone')
  await page2.waitForTimeout(2000)

  // 图例点击
  const chips = page2.locator('.legend-chip')
  if (await chips.count()) {
    await chips.nth(1).click()
    await page2.waitForTimeout(400)
    await chips.nth(1).click()
  }

  // 地球区域拖拽
  const globe = page2.locator('.globe-canvas')
  const box = await globe.boundingBox()
  if (box) {
    await page2.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5)
    await page2.mouse.down()
    await page2.mouse.move(box.x + box.width * 0.5 + 80, box.y + box.height * 0.5, { steps: 12 })
    await page2.mouse.up()
  }

  await page2.getByRole('button', { name: /登录/ }).click()
  await page2.getByRole('button', { name: /示例·造价授权/ }).click()
  await page2.waitForTimeout(600)
  await page2.locator('#cost').scrollIntoViewIfNeeded()
  await page2.waitForTimeout(800)
  await page2.locator('#hot').scrollIntoViewIfNeeded()
  await page2.getByRole('button', { name: '经验反馈' }).first().click().catch(() => {})
  await page2.waitForTimeout(400)
  await page2.getByRole('button', { name: '良好实践' }).first().click().catch(() => {})
  await page2.waitForTimeout(400)
  await page2.getByRole('button', { name: '同行新闻' }).first().click().catch(() => {})
  await page2.waitForTimeout(400)
  await page2.locator('#ccpm').scrollIntoViewIfNeeded()
  await page2.waitForTimeout(800)
  await page2.evaluate(() => window.scrollTo(0, 0))
  await page2.waitForTimeout(600)

  const vpath = await page2.video().path()
  await context2.close()
  await browser2.close()

  const destMedia = path.join(MEDIA, 'homepage-v2-demo.mp4')
  const destArt = path.join(ART, 'homepage-v2-demo.mp4')
  // Playwright 可能输出 webm
  if (vpath && fs.existsSync(vpath)) {
    const ext = path.extname(vpath)
    if (ext === '.webm') {
      // 尽量保留；若系统有 ffmpeg 转 mp4
      const { spawnSync } = await import('node:child_process')
      const ff = spawnSync(
        'ffmpeg',
        ['-y', '-i', vpath, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', destMedia],
        { encoding: 'utf8' },
      )
      if (ff.status !== 0) {
        fs.copyFileSync(vpath, destMedia.replace(/\.mp4$/, '.webm'))
        fs.copyFileSync(vpath, destArt.replace(/\.mp4$/, '.webm'))
        console.warn('ffmpeg 转码失败，保留 webm', ff.stderr)
      } else {
        fs.copyFileSync(destMedia, destArt)
      }
    } else {
      fs.copyFileSync(vpath, destMedia)
      fs.copyFileSync(vpath, destArt)
    }
  }

  console.log(
    JSON.stringify(
      {
        desktop,
        full,
        videoMedia: fs.existsSync(destMedia) ? destMedia : null,
        videoArt: fs.existsSync(destArt) ? destArt : null,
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
