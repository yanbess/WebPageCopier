// Shown when the page could not write to the clipboard: the screenshot with Copy and Download buttons.
const msg = (key) => chrome.i18n.getMessage(key)
const img = document.getElementById('shot')
const hint = document.getElementById('hint')
const copyBtn = document.getElementById('copy')
const downloadBtn = document.getElementById('download')

hint.textContent = msg('resultHint')
copyBtn.textContent = msg('copy')
downloadBtn.textContent = msg('download')

let dataUrl = ''
chrome.runtime.sendMessage({ type: 'getImage' }, (url) => {
  dataUrl = url || ''
  if (dataUrl) img.src = dataUrl
  else hint.textContent = msg('resultGone')
})

copyBtn.addEventListener('click', async () => {
  if (!dataUrl) return
  try {
    const blob = await (await fetch(dataUrl)).blob()
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })])
    copyBtn.textContent = msg('copiedShort')
  } catch (e) {
    hint.textContent = msg('failed') + ' ' + e
  }
})

downloadBtn.addEventListener('click', () => {
  if (!dataUrl) return
  const a = document.createElement('a')
  a.href = dataUrl
  a.download = `screenshot-${new Date().toISOString().slice(0, 19).replace(/[T:]/g, '-')}.png`
  a.click()
})
