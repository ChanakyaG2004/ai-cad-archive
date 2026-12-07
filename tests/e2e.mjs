// Drives the real app window. Pass a packaged executable path to test that instead of the dev build.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { _electron } from 'playwright'
import { BARS, startOllamaStub, startStub } from './stub-api.mjs'

const packaged = process.argv[2]
const dir = process.env.SHOTS ?? mkdtempSync(join(tmpdir(), 'aicad-'))
const profile = mkdtempSync(join(tmpdir(), 'aicad-profile-'))
// REAL_OLLAMA=1 uses the model on this computer instead of the stand-in.
const real = Boolean(process.env.REAL_OLLAMA)
const ollama = await startOllamaStub([{ ...BARS, reply: 'The top bar is crossed over the bottom one.' }])
const stub = await startStub([{ status: 401 }])
// First run: Ollama is there but the model isn't, until the app downloads it.
if (!real) ollama.models.length = 0
// VOICE_MODEL=path/to/ggml-small.en-q5_1.bin also tests speech, by playing a spoken phrase into the microphone (macOS).
const voiceModel = process.env.VOICE_MODEL
const wav = join(profile, 'speech.wav')
if (voiceModel) {
  execFileSync('say', ['-o', wav, '--data-format=LEI16@48000', '[[slnc 700]] Make this fifty millimeters taller. [[slnc 9000]]'])
}
// The audio sandbox can't read the fake recording, so only the voice test runs without it.
const fakeMic = voiceModel ? ['--no-sandbox', '--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${wav}`] : []
const app = await _electron.launch({
  executablePath: packaged, args: [...(packaged ? [] : ['.']), `--user-data-dir=${profile}`, ...fakeMic],
  env: { ...process.env, ANTHROPIC_BASE_URL: stub.url, ANTHROPIC_API_KEY: 'test', ...(real ? {} : { AICAD_OLLAMA_URL: ollama.url }) }
})
try {
  const page = await app.firstWindow()
  const problems = []
  page.on('pageerror', (e) => problems.push(e.message))
  page.on('console', (m) => m.type() === 'error' && problems.push(m.text()))
  const shot = (name) => page.screenshot({ path: join(dir, `${name}.png`) })
  const button = (name) => page.getByRole('button', { name, exact: true })
  const saveTo = (path) => app.evaluate(({ dialog }, filePath) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath })
  }, path)

  if (!real) {
    await page.getByText('One more step.').waitFor()
    await shot('0-setup')
    await button('Download the model').click()
  }
  await page.getByText('Describe a part.').waitFor()
  await shot('1-empty')

  await page.getByRole('textbox', { name: 'Describe what' }).fill('A 1 foot by 2 foot bar on top of a 2 foot by 1 foot bar')
  await page.keyboard.press('Enter')
  if (real) {
    await page.waitForFunction(async () => { const s = await window.cad.getState(); return s.doc.parts.length === 2 && !s.busy }, null, { timeout: 180000 })
    await page.locator('.message.ai').waitFor()
    await shot('real-ollama')
    console.log('Real Ollama built:', JSON.stringify((await page.evaluate(() => window.cad.getState())).built.map((b) => b.bounds)))
    await app.evaluate(({ app }) => app.exit(0)).catch(() => {})
    process.exit(0)
  }
  await page.getByText('crossed over the bottom one').waitFor({ timeout: 20000 })
  await page.getByText('1 in thick').waitFor()
  await page.getByText('Bottom bar is 609.6').waitFor()
  await shot('2-bars')

  // Click the model itself to select a part.
  const box = await page.locator('canvas').boundingBox()
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
  await page.getByRole('heading', { name: 'Top bar' }).waitFor()

  // Edit a dimension by hand with mixed units; the top bar must follow.
  await button('Bottom bar !').click()
  const height = page.getByLabel('Height (Z)')
  await height.fill('2 in')
  await height.press('Enter')
  await page.locator('.measure', { hasText: '609.6 × 304.8 × 50.8 mm' }).waitFor()
  let state = await page.evaluate(() => window.cad.getState())
  assert.equal(state.built[1].bounds.min[2], 50.8)
  await shot('3-edited')

  await height.fill('banana')
  await height.press('Enter')
  assert.equal(await height.getAttribute('aria-invalid'), 'true')
  await height.press('Escape')

  await button('Undo').click()
  await page.locator('.measure', { hasText: '609.6 × 304.8 × 25.4 mm' }).waitFor()

  for (const [format, min] of [['stl', 500], ['3mf', 500], ['step', 5000]]) {
    const path = join(dir, `bars.${format}`)
    await saveTo(path)
    const r = await page.evaluate((f) => window.cad.exportModel(f, null), format)
    assert.deepEqual(r, { ok: true })
    assert.ok(statSync(path).size > min, format)
  }

  // Save, start over, and reopen through the real menu.
  const file = join(dir, 'bars.aicad')
  await saveTo(file)
  const menu = (label) => app.evaluate(({ Menu }, l) => Menu.getApplicationMenu().items.find((i) => i.label === 'File').submenu.items.find((i) => i.label === l).click(), label)
  await menu('Save')
  await page.waitForFunction(async () => !(await window.cad.getState()).dirty)
  assert.equal(JSON.parse(readFileSync(file, 'utf8')).parts.length, 2)
  await menu('New')
  await page.getByText('Nothing here yet.').waitFor()
  await app.evaluate(({ dialog }, f) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [f] }) }, file)
  await menu('Open…')
  await button('Top bar !').waitFor()

  await menu('New')
  await page.getByText('Nothing here yet.').waitFor()
  await button('Box').click()
  await button('Cylinder').click()
  await page.getByRole('heading', { name: 'Cylinder 1' }).waitFor()
  await shot('4-starters')
  // Delete removes the selected part, and Undo brings it back.
  await page.keyboard.press('Backspace')
  await page.waitForFunction(() => window.cad.getState().then((s) => s.doc.parts.length === 1))
  await button('Undo').click()
  await page.waitForFunction(() => window.cad.getState().then((s) => s.doc.parts.length === 2))
  // A vague request gets a question, and tapping an answer builds it.
  const ask = page.getByRole('textbox', { name: 'Describe what' })
  ollama.replies.push(
    { question: 'How big should the lid be?', options: ['40 × 40 × 3 mm', '60 × 60 × 4 mm'] },
    { parts: [{ id: 'lid', name: 'Lid', base: { kind: 'box', x: 60, y: 60, z: 4 }, placement: { mode: 'at', position: [0, 80, 0] } }], reply: 'The lid is ready.' }
  )
  await ask.fill('Make a lid')
  await page.keyboard.press('Enter')
  await button('You decide').waitFor()
  await shot('9-question')
  await button('60 × 60 × 4 mm').click()
  await page.getByText('The lid is ready.').waitFor()
  assert.equal(await button('You decide').count(), 0)
  await button('Undo').click()
  await page.waitForFunction(() => window.cad.getState().then((s) => s.doc.parts.length === 2))

  await button('Settings').click()
  await page.getByText('qwen3.5:9b is recommended').waitFor()
  await shot('5-settings')
  await page.locator('dialog select').first().selectOption('anthropic')
  await button('Save').click()
  await page.locator('dialog').waitFor({ state: 'detached' })
  await page.getByRole('textbox', { name: 'Describe what' }).fill('Make this taller')
  await button('Build').click()
  await button('Open Settings').click()
  await page.getByLabel('Anthropic API key').waitFor()
  await page.getByLabel('Show dimensions in').selectOption('in')
  await page.getByLabel('Build as soon as I stop talking').uncheck()
  await button('Save').click()
  await page.locator('dialog').waitFor({ state: 'detached' })
  await page.locator('.measure', { hasText: '1.1811 × 1.1811 × 1.1811 in' }).waitFor()

  // Voice: without the model it offers the download instead of failing.
  await page.keyboard.press('Escape')
  const composer = page.getByRole('textbox', { name: 'Describe what' })
  await composer.fill('')
  await composer.focus()
  await page.keyboard.down('Space')
  await page.getByText('one-time 190 MB download').waitFor()
  await page.keyboard.up('Space')
  assert.equal(await composer.inputValue(), '')
  await button('Not now').click()
  if (voiceModel) {
    mkdirSync(join(profile, 'models'), { recursive: true })
    copyFileSync(voiceModel, join(profile, 'models', 'ggml-small.en-q5_1.bin'))
    assert.ok(existsSync(wav))
    // Stands in for the macOS permission prompt, which a test can't answer.
    await app.evaluate(({ systemPreferences }) => { systemPreferences.askForMediaAccess = async () => true })

    await composer.focus()
    await page.keyboard.down('Space')
    await page.getByText('Listening.').waitFor()
    await page.waitForTimeout(3500)
    await shot('7-listening')
    await page.keyboard.up('Space')
    await page.waitForFunction(() => /\w/.test(document.querySelector('textarea').value), null, { timeout: 20000 }).catch(async (e) => {
      throw new Error(`No transcript. The app said: ${await page.locator('.toast, .hint').allInnerTexts()}`, { cause: e })
    })
    const heard = await composer.inputValue()
    console.log('Heard:', heard)
    assert.match(heard, /^Make this (50|fifty) ?(mm|millimeters) taller\.?$/i)
    await shot('8-heard')

    // With text in the box, Space is just a space.
    await composer.press('End')
    await page.keyboard.press('Space')
    assert.equal(await composer.inputValue(), heard + ' ')

    // After a click on Undo, Space talks rather than undoing again.
    await composer.fill('')
    const before = (await page.evaluate(() => window.cad.getState())).doc.parts.length
    await button('Undo').click()
    await page.waitForFunction((n) => window.cad.getState().then((s) => s.doc.parts.length === n), before - 1)
    await page.keyboard.down('Space')
    await page.getByText('Listening.').waitFor()
    await page.keyboard.press('Escape')
    await page.getByText('Hold Space to talk').waitFor()
    await page.keyboard.up('Space')
    assert.equal((await page.evaluate(() => window.cad.getState())).doc.parts.length, before - 1)

    // Holding the button works too, and a quick tap explains itself.
    const mic = await page.getByRole('button', { name: 'Hold to talk' }).boundingBox()
    await page.mouse.move(mic.x + 10, mic.y + 10)
    await page.mouse.down()
    await page.getByText('Listening.').waitFor()
    await page.mouse.up()
    await page.getByText('Keep holding while you talk').waitFor()
  }

  // Unsaved work is copied aside, so a crash can't lose it.
  assert.ok((await page.evaluate(() => window.cad.getState())).dirty)
  await page.waitForTimeout(1500)
  assert.ok(existsSync(join(profile, 'recovery.json')), 'autosave')

  await page.emulateMedia({ colorScheme: 'dark' })
  await page.waitForTimeout(300)
  await shot('6-dark')
  // The 401 is ours; anything else in the console is a bug.
  assert.deepEqual(problems, [])
  console.log(`End-to-end test passed. Screenshots in ${dir}`)
} finally {
  await app.evaluate(({ app }) => app.exit(0)).catch(() => {})
  stub.close()
  ollama.close()
}
