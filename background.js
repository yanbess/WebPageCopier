// WebPageCopier: a click on the toolbar icon (or Alt+Shift+S) takes a screenshot
// of the whole page, scrolling it frame by frame, and copies it to the clipboard.

// Chrome allows at most 2 captureVisibleTab calls a second.
const CAPTURE_GAP_MS = 550
// Canvas limits: the longest side and the area, in pixels.
const MAX_SIDE = 32000
const MAX_AREA = 250_000_000
// Endless pages are cut at this height, in CSS pixels.
const MAX_PAGE_HEIGHT = 30000

const msg = (key) => chrome.i18n.getMessage(key)

let busy = false
/** The last screenshot as a data URL, for the result page when copying failed. */
let lastImage = ''

chrome.action.onClicked.addListener((tab) => {
  if (!busy) void run(tab)
})

chrome.runtime.onMessage.addListener((message, _sender, reply) => {
  if (message?.type === 'getImage') reply(lastImage)
})

async function run(tab) {
  busy = true
  setBadge('…', '#5b6cff')
  let ok = false
  try {
    const blob = await captureFullPage(tab)
    const dataUrl = await blobToDataUrl(blob)
    const copied = await copyInPage(tab.id, dataUrl)
    if (copied === true) {
      ok = true
      await toast(tab.id, msg('copied'), false)
    } else {
      // The page could not write to the clipboard (for example, it lost focus):
      // show the screenshot in a tab with Copy and Download buttons.
      console.warn('WebPageCopier: clipboard write failed:', copied)
      lastImage = dataUrl
      await chrome.tabs.create({ url: 'result.html', index: tab.index + 1 })
      ok = true
    }
  } catch (e) {
    console.error('WebPageCopier:', e)
    await toast(tab.id, msg('failed'), true).catch(() => {})
  } finally {
    busy = false
    setBadge(ok ? '✓' : '!', ok ? '#1f9d55' : '#d93025')
    setTimeout(() => setBadge(''), 2500)
  }
}

function setBadge(text, color) {
  void chrome.action.setBadgeText({ text })
  if (color) void chrome.action.setBadgeBackgroundColor({ color })
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function exec(tabId, func, args = []) {
  const [res] = await chrome.scripting.executeScript({ target: { tabId }, func, args })
  return res?.result
}

// ---------------- capture ----------------

async function captureFullPage(tab) {
  const m = await exec(tab.id, preparePage)
  const total = Math.min(m.scrollHeight, MAX_PAGE_HEIGHT)
  const shots = []
  let lastCapture = 0
  try {
    for (let y = 0, i = 0; y < total; y += m.viewHeight, i++) {
      // fixed and sticky parts (headers, chat buttons) stay only in the first frame
      const actualY = await exec(tab.id, scrollPage, [y, i > 0])
      const wait = lastCapture + CAPTURE_GAP_MS - Date.now()
      if (wait > 0) await sleep(wait)
      const url = await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'png' })
      lastCapture = Date.now()
      shots.push({ y: actualY, url })
    }
  } finally {
    await exec(tab.id, restorePage).catch(() => {})
  }
  return stitch(shots, m, total)
}

async function stitch(shots, m, total) {
  const bitmaps = await Promise.all(shots.map(async (s) => createImageBitmap(await (await fetch(s.url)).blob())))
  // image pixels per CSS pixel (devicePixelRatio and zoom)
  const ratio = bitmaps[0].width / m.innerWidth
  // crop the vertical and horizontal scrollbars
  const srcW = Math.round(m.clientWidth * ratio)
  const srcH = Math.round(m.viewHeight * ratio)
  const fullH = Math.round(total * ratio)
  const scale = Math.min(1, MAX_SIDE / fullH, MAX_SIDE / srcW, Math.sqrt(MAX_AREA / (srcW * fullH)))

  const canvas = new OffscreenCanvas(Math.round(srcW * scale), Math.round(fullH * scale))
  const ctx = canvas.getContext('2d')
  ctx.imageSmoothingQuality = 'high'
  shots.forEach((s, i) => {
    const destY = Math.round(s.y * ratio * scale)
    // the last frame can run past the cut of an endless page
    const h = Math.min(srcH, fullH - Math.round(s.y * ratio))
    if (h <= 0) return
    ctx.drawImage(bitmaps[i], 0, 0, srcW, h, 0, destY, Math.round(srcW * scale), Math.round(h * scale))
    bitmaps[i].close()
  })
  return canvas.convertToBlob({ type: 'image/png' })
}

async function blobToDataUrl(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer())
  let bin = ''
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return 'data:image/png;base64,' + btoa(bin)
}

// ---------------- functions run in the page ----------------

function preparePage() {
  const root = document.scrollingElement || document.documentElement
  window.__wpc = {
    x: scrollX,
    y: scrollY,
    behavior: document.documentElement.style.scrollBehavior,
    hidden: null,
  }
  // smooth scrolling would capture frames in the middle of a scroll
  document.documentElement.style.scrollBehavior = 'auto'
  return {
    scrollHeight: Math.max(root.scrollHeight, document.body ? document.body.scrollHeight : 0),
    viewHeight: document.documentElement.clientHeight || innerHeight,
    clientWidth: document.documentElement.clientWidth || innerWidth,
    innerWidth,
  }
}

async function scrollPage(y, hideFixed) {
  const st = window.__wpc
  if (hideFixed && !st.hidden) {
    st.hidden = []
    for (const el of document.querySelectorAll('body *')) {
      const pos = getComputedStyle(el).position
      if (pos === 'fixed' || pos === 'sticky') {
        st.hidden.push([el, el.style.getPropertyValue('visibility'), el.style.getPropertyPriority('visibility')])
        el.style.setProperty('visibility', 'hidden', 'important')
      }
    }
  }
  window.scrollTo(0, y)
  // let the page paint the new position and lazy images start
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
  await new Promise((r) => setTimeout(r, 120))
  return scrollY
}

function restorePage() {
  const st = window.__wpc
  if (!st) return
  for (const [el, value, priority] of st.hidden || []) el.style.setProperty('visibility', value, priority)
  window.scrollTo(st.x, st.y)
  document.documentElement.style.scrollBehavior = st.behavior
  delete window.__wpc
}

async function copyInPage(tabId, dataUrl) {
  return exec(tabId, writeClipboard, [dataUrl])
}

async function writeClipboard(dataUrl) {
  try {
    const bin = atob(dataUrl.slice(dataUrl.indexOf(',') + 1))
    const bytes = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
    const blob = new Blob([bytes], { type: 'image/png' })
    window.focus()
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })])
    return true
  } catch (e) {
    return String(e)
  }
}

function toast(tabId, text, isError) {
  return exec(tabId, showToast, [text, isError])
}

function showToast(text, isError) {
  const el = document.createElement('div')
  el.textContent = text
  el.style.cssText = [
    'position:fixed', 'z-index:2147483647', 'top:16px', 'right:16px', 'padding:10px 16px',
    'border-radius:10px', 'font:600 14px/1.3 system-ui,Segoe UI,sans-serif', 'color:#fff',
    `background:${isError ? '#d93025' : '#1f9d55'}`, 'box-shadow:0 6px 24px rgba(0,0,0,.25)',
    'transition:opacity .3s', 'pointer-events:none',
  ].join(';')
  document.documentElement.appendChild(el)
  setTimeout(() => (el.style.opacity = '0'), 2000)
  setTimeout(() => el.remove(), 2400)
}
