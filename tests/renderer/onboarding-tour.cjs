const { app, BrowserWindow } = require('electron')
const assert = require('node:assert/strict')
const { spawnSync } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { setTimeout: delay } = require('node:timers/promises')
const { assertNoVisibleWindows, enableHeadless, headlessEnv } = require('./headless.cjs')

enableHeadless()

// The parent launches the built app once per scenario, so quitting and relaunching are real.
const [profile, scenario] = process.argv.slice(2)
const settingsPath = dir => path.join(dir, 'adapter-settings.json')
const readSettings = dir => JSON.parse(fs.readFileSync(settingsPath(dir), 'utf8'))
const centralRoot = dir => path.join(dir, '.agents')
// Set HCA_TOUR_SCREENSHOTS to a folder to save an image of every step.
const screenshots = process.env.HCA_TOUR_SCREENSHOTS

/** Claude Code's files (.claude/ and .claude.json), to prove the tour never writes to a harness. */
function harnessFiles(dir) {
  return Object.fromEntries(fs.readdirSync(dir, { recursive: true })
    .filter(file => file.startsWith('.claude') && fs.statSync(path.join(dir, file)).isFile())
    .map(file => [file, fs.readFileSync(path.join(dir, file), 'utf8')]))
}

/** Everything in the central folder, to prove the tour creates and changes nothing. */
function centralFiles(dir) {
  const root = centralRoot(dir)
  return Object.fromEntries(fs.readdirSync(root, { recursive: true }).sort().map(file => {
    const full = path.join(root, file)
    return [file, fs.statSync(full).isFile() ? fs.readFileSync(full, 'utf8') : null]
  }))
}

async function drive() {
  const win = BrowserWindow.getAllWindows()[0]
  await new Promise(resolve => win.webContents.once('did-finish-load', resolve))
  assertNoVisibleWindows(BrowserWindow)
  const evaluate = script => win.webContents.executeJavaScript(script)
  async function waitFor(script, label = script) {
    for (let i = 0; i < 200; i++) {
      if (await evaluate(script)) return
      await delay(50)
    }
    const shown = await evaluate(`JSON.stringify({
      popup: document.querySelector('[data-tour-popup]')?.textContent, dialogs: [...document.querySelectorAll('[aria-modal]')].map(dialog => dialog.ariaLabel) })`)
    throw new Error(`Timed out waiting for ${label} (${shown})`)
  }
  // The tour's own buttons come first, because Agent Builder has Next and Back buttons too.
  const button = label => `[...document.querySelectorAll('[data-tour-popup] button'), ...document.querySelectorAll('button')].find(
    element => element.ariaLabel === ${JSON.stringify(label)} || element.textContent.trim() === ${JSON.stringify(label)})`
  const click = async label => {
    await waitFor(`Boolean(${button(label)})`, `the ${label} button`)
    await evaluate(`${button(label)}.click()`)
  }
  const popup = `document.querySelector('[data-tour-popup]')`
  const mark = name => `document.querySelector('[data-tour="${name}"]')`
  const title = `${popup}?.querySelector('h2').firstChild.textContent`
  // Vite adds this tag when the app first asks for the tour.
  const tourLoaded = `document.querySelector('link[href*="OnboardingTour"]') !== null`
  const overview = () => waitFor(`document.querySelector('main h1')?.textContent === 'Overview' &&
    !document.querySelector('[aria-modal]')`, 'Overview')
  const key = keyCode => {
    win.webContents.sendInputEvent({ type: 'keyDown', keyCode })
    win.webContents.sendInputEvent({ type: 'keyUp', keyCode })
  }
  async function shot(name) {
    if (!screenshots) return
    await delay(450)
    fs.mkdirSync(screenshots, { recursive: true })
    fs.writeFileSync(path.join(screenshots, `${name}.png`), (await win.capturePage()).toPNG())
  }

  const targets = {
    skills: 'nav-skills', 'new-skill': 'new-skill', 'skill-name': 'skill-name',
    mcps: 'nav-mcps', 'agent-builder': 'nav-agent-builder', 'agent-toolkit': 'agent-toolkit', preview: 'preview-sync', review: 'preview-summary'
  }
  const layout = target => evaluate(`(() => {
    const box = element => {
      const { left, top, right, bottom } = element.getBoundingClientRect()
      return { left, top, right, bottom }
    }
    const target = ${mark(target)}
    const highlight = document.querySelector('[data-tour-highlight] > div')
    if (!target || !highlight || !${popup}) return null
    const { left, top, right, bottom } = box(target)
    const under = document.elementFromPoint((left + right) / 2, (top + bottom) / 2)
    return { target: box(target), highlight: box(highlight), popup: box(${popup}),
      usable: target.contains(under) || under?.contains(target),
      width: innerWidth, height: innerHeight }
  })()`)
  /** The popup is beside the target, on screen and never over it, and the highlight fits it. */
  function layoutProblem(seen) {
    if (!seen) return 'the target, highlight or popup is missing'
    const { target, highlight, popup, usable, width, height } = seen
    const near = Math.max(popup.left - target.right, target.left - popup.right,
      popup.top - target.bottom, target.top - popup.bottom)
    if (near < 4) return 'the popup covers the target'
    if (near > 60) return 'the popup is far from the target'
    if (popup.left < 0 || popup.top < 0 || popup.right > width || popup.bottom > height) return 'the popup is off screen'
    for (const [side, sign] of [['left', -1], ['top', -1], ['right', 1], ['bottom', 1]]) {
      if (Math.abs(highlight[side] - sign * 5 - target[side]) > 2) return 'the highlight does not fit the target'
    }
    return usable ? null : 'the target cannot be clicked'
  }
  async function atStep(id, target = targets[id]) {
    await waitFor(`${popup}?.dataset.tourPopup === '${id}'`, `the ${id} step`)
    let seen
    for (let i = 0; i < 60; i++) {
      seen = await layout(target)
      if (!layoutProblem(seen)) return
      await delay(50)
    }
    assert.fail(`${id}: ${layoutProblem(seen)} ${JSON.stringify(seen)}`)
  }
  /** A real mouse click, so anything covering the control makes the step fail. */
  async function clickTarget(name) {
    const { x, y } = await evaluate(`(() => {
      const { left, top, width, height } = ${mark(name)}.getBoundingClientRect()
      return { x: Math.round(left + width / 2), y: Math.round(top + height / 2) }
    })()`)
    for (const type of ['mouseDown', 'mouseUp']) {
      win.webContents.sendInputEvent({ type, x, y, button: 'left', clickCount: 1 })
    }
  }
  async function closed() {
    await waitFor(`!document.querySelector('[data-tour-popup], [data-tour-highlight]') && !${button('Resume tour')}`, 'the tour to close')
    assert.equal(await evaluate(`document.documentElement.getAttribute('style') ?? ''`), '', 'no tour styles are left behind')
    assert.equal(await evaluate(`[...document.querySelectorAll('button')].some(b => b.textContent.startsWith('Resume tour'))`), false)
  }
  async function staysClosed() {
    await overview()
    await delay(1500)
    await closed()
    assert.equal(await evaluate(tourLoaded), false, 'the tour code stays unloaded')
  }
  async function finishSetup() {
    await waitFor(`Boolean(document.querySelector('[aria-label="Welcome to Harness Config Adapter"]'))`, 'the setup wizard')
    assert.equal(await evaluate(`Boolean(${popup})`), false, 'the tour waits for setup')
    await click('Continue')
    await click('Continue')
    await click('Open Workspace')
  }
  const resize = async (width, height) => {
    win.setSize(width, height)
    await delay(150)
  }
  const heading = `document.querySelector('main h1')?.textContent`
  const warning = /Save your open agent first/
  const popupText = () => evaluate(`${popup}.textContent`)
  const replay = async () => {
    await click('Overview')
    await overview()
    await click('Take the tour')
  }

  const scenarios = {
    async 'first use, following each action'() {
      const before = harnessFiles(profile)
      await finishSetup()
      await atStep('skills')
      assert.equal(readSettings(profile).onboardingTour, 'shown', 'the first appearance is saved at once')
      const library = centralFiles(profile)
      assert.equal(await evaluate(`${popup}.contains(document.activeElement)`), true, 'the tour has focus')
      assert.equal(await evaluate(tourLoaded), true)
      await shot('01-open-skills')
      await clickTarget('nav-skills')
      await atStep('new-skill')
      await shot('02-add-a-skill')
      await clickTarget('new-skill')
      await atStep('skill-name')
      await shot('03-name-it')
      await clickTarget('skill-name')
      await waitFor(`document.activeElement === ${mark('skill-name')}`)
      key('Escape')
      await waitFor(`!${mark('skill-name')}`, 'Escape to close the form')
      await atStep('mcps')
      await shot('04-open-mcp-servers')
      await clickTarget('nav-mcps')
      await atStep('agent-builder')
      await shot('05-open-agent-builder')
      await clickTarget('nav-agent-builder')
      await atStep('agent-toolkit')
      await shot('06-give-it-a-toolkit')
      await clickTarget('agent-toolkit')
      await atStep('preview')
      await waitFor(`Boolean(document.querySelector('main input[placeholder^="Search 1 mcps"]'))`, 'the toolkit')
      await shot('07-preview-your-sync')
      await clickTarget('preview-sync')
      await atStep('review')
      assert.equal(await evaluate(title), 'Check, then apply')
      await shot('08-check-then-apply')
      await clickTarget('preview-close')
      await closed()
      await shot('09-finished')
      assert.deepEqual(harnessFiles(profile), before, 'the harness files are untouched')
      assert.deepEqual(centralFiles(profile), library, 'the central folder is untouched')
    },

    async 'first use, interrupted'() {
      await finishSetup()
      await waitFor(`Boolean(${popup})`, 'the tour')
      process.stdout.write('Force quitting\n', () => process.kill(process.pid, 'SIGKILL'))
      await new Promise(() => {})
    },

    async 'first use, skipped'() {
      await finishSetup()
      await atStep('skills')
      await click('Skip tour')
      await closed()
      await waitFor(`document.body.textContent.includes('Tour skipped. Take it again any time from Overview.')`)
    },

    async 'setup finished before the tour could open'() {
      await atStep('skills')
      assert.equal(readSettings(profile).onboardingTour, 'shown')
      await click('Skip tour')
      await closed()
    },

    'relaunch stays closed': staysClosed,

    async 'manual replay, advancing without acting'() {
      await staysClosed()
      const settings = fs.readFileSync(settingsPath(profile), 'utf8')
      const before = harnessFiles(profile)
      const library = centralFiles(profile)
      await replay()
      const order = Object.keys(targets)
      for (const id of order) {
        await atStep(id)
        if (id !== 'review') await click('Next')
      }
      for (const id of order.toReversed().slice(1)) {
        await click('Back')
        await atStep(id)
      }
      assert.equal(await evaluate(`Boolean(${button('Back')})`), false)
      assert.equal(await evaluate(`${popup}.contains(document.activeElement)`), true)
      // Skills is open already, so choosing it again counts as the action.
      await waitFor(`${popup}.querySelector('h2').textContent.includes('Done')`)
      await clickTarget('nav-skills')
      await atStep('new-skill')
      for (const id of order.slice(2)) {
        await click('Next')
        await atStep(id)
      }
      await click('Finish')
      await closed()
      await waitFor(`Boolean(${mark('preview-summary')})`, 'the preview to stay open')
      key('Escape')
      await overviewAfterPreview()
      assert.equal(fs.readFileSync(settingsPath(profile), 'utf8'), settings, 'replaying saves nothing')
      assert.deepEqual(harnessFiles(profile), before)
      assert.deepEqual(fs.readdirSync(path.join(centralRoot(profile), 'skills')), [])
      assert.deepEqual(centralFiles(profile), library)
    },

    async 'existing profile, changing layouts'() {
      await staysClosed()
      assert.equal('onboardingTour' in readSettings(profile), false)
      const saved = fs.readFileSync(settingsPath(profile), 'utf8')

      // Settings offers the tour too.
      await click('Settings')
      await waitFor(`Boolean(${button('Take the tour')})`)
      await click('Take the tour')
      await atStep('skills')
      await click('Skip tour')
      await closed()
      assert.equal(fs.readFileSync(settingsPath(profile), 'utf8'), saved)

      // Minimise, work, and resume. The tour notices what happened meanwhile.
      await replay()
      await atStep('skills')
      key('Escape')
      await waitFor(`!${popup} && document.activeElement.textContent.startsWith('Resume tour')`, 'the minimised tour')
      await shot('10-minimised')
      await evaluate(`${mark('nav-skills')}.click()`)
      await waitFor(`document.activeElement.textContent.endsWith('2/8')`)
      await evaluate(`${mark('nav-settings')}.click()`)
      key('Enter')
      win.webContents.sendInputEvent({ type: 'char', keyCode: '\r' })
      await atStep('new-skill', 'nav-skills')
      assert.equal(await evaluate(`${popup}.contains(document.activeElement)`), true)
      assert.equal(await evaluate(`document.querySelector('main h1').textContent`), 'Settings', 'resuming stays on the open page')
      await clickTarget('nav-skills')
      await atStep('new-skill')
      await evaluate(`${popup}.focus()`)
      key('F6')
      await waitFor(`document.activeElement === ${mark('new-skill')}`, 'F6 to reach the highlighted control')
      key('F6')
      await waitFor(`${popup}.contains(document.activeElement)`, 'F6 to come back')

      // Follow the target while scrolling, and offer a way back when it is out of sight.
      await evaluate(`document.querySelector('main').scrollTop = 20`)
      await atStep('new-skill')
      await evaluate(`document.querySelector('main').scrollTop = 600`)
      await waitFor(`Boolean(${button('Show it')}) && !document.querySelector('[data-tour-highlight]')`)
      await shot('11-scrolled-away')
      await click('Show it')
      await atStep('new-skill')
      await resize(960, 640)
      await atStep('new-skill')

      // Leaving the page points back to it.
      await evaluate(`${mark('nav-settings')}.click()`)
      await atStep('new-skill', 'nav-skills')
      assert.equal(await evaluate(title), 'Back to Skills')
      await shot('12-way-back')

      // Another dialog hides the tour until it closes.
      await click('Run setup wizard')
      await waitFor(`Boolean(document.querySelector('[aria-modal]')) && !${popup}`, 'the tour to make way for setup')
      await finishSetup()
      await atStep('new-skill', 'nav-skills')
      await clickTarget('nav-skills')
      await atStep('new-skill')
      await click('Skip tour')
      await closed()
      assert.equal('onboardingTour' in readSettings(profile), false, 'repeating setup does not schedule the tour')

      // Every step fits the smallest window, in both appearance styles, with and without motion.
      const debuggerClient = win.webContents.debugger
      debuggerClient.attach()
      for (const style of ['classic', 'tabular']) {
        await click('Settings')
        await click(style === 'classic' ? 'Classic' : 'Tabular Grid')
        for (const motion of ['no-preference', 'reduce']) {
          await debuggerClient.sendCommand('Emulation.setEmulatedMedia', {
            features: [{ name: 'prefers-reduced-motion', value: motion }]
          })
          await replay()
          for (const id of Object.keys(targets)) {
            await atStep(id)
            if (motion === 'reduce') {
              await waitFor(`document.querySelector('[data-tour-highlight]').getAnimations({ subtree: true })
                .every(animation => animation.playState !== 'running')`, 'the highlight to stay still')
              assert.equal(await evaluate(`getComputedStyle(${popup}).transitionDuration.split(', ')
                .every(value => parseFloat(value) < 0.001)`), true)
            }
            await shot(`small-${style}-${motion === 'reduce' ? 'reduced-motion-' : ''}${id}`)
            await click(id === 'review' ? 'Finish' : 'Next')
          }
          await closed()
          await evaluate(`${mark('preview-close')}.click()`)
          await waitFor(`!${mark('preview-summary')}`)
        }
      }
    },

    async 'keeping an unsaved agent'() {
      await overview()
      const before = [centralFiles(profile), harnessFiles(profile), readSettings(profile)]
      const existing = fs.readdirSync(path.join(centralRoot(profile), 'agents')).length > 0
      const style = existing ? 'existing' : 'new'
      // The agent's name is the first field of the Role & Access tab and of the wizard.
      const name = `document.querySelector('main [data-tour="agent-unsaved"] input[placeholder^="e.g. security"]')?.value`
      const draftKept = async () => {
        assert.equal(await evaluate(heading), 'Agent Builder', 'the tour stays on the page')
        assert.match(await evaluate(name), /tour draft/, 'the draft is unchanged')
      }

      // Minimise here, leave, and resume: the popup points back.
      await replay()
      for (const id of Object.keys(targets).slice(0, 5)) {
        await atStep(id)
        assert.doesNotMatch(await popupText(), warning)
        await click('Next')
      }
      await atStep('agent-toolkit')
      await click('Minimize tour')
      await click('Overview')
      await overview()
      await evaluate(`[...document.querySelectorAll('button')].find(b => b.textContent.startsWith('Resume tour')).click()`)
      await atStep('agent-toolkit', 'nav-agent-builder')
      assert.equal(await evaluate(title), 'Back to Agent Builder')
      await shot(`agent-${style}-way-back`)
      await clickTarget('nav-agent-builder')
      await atStep('agent-toolkit')
      await evaluate(`${popup}.focus()`)
      key('F6')
      await waitFor(`document.activeElement === ${mark('agent-toolkit')}`, 'F6 to reach the toolkit')

      if (existing) await click('Role & Access')
      const field = `document.querySelector('main input[placeholder^="e.g. security"]')`
      await waitFor(`Boolean(${field})`, 'the agent name')
      await evaluate(`${field}.focus()`)
      await win.webContents.insertText('tour draft')
      await draftKept()

      // Going back would leave the page for Skills. The popup points there and says what to do first.
      await click('Back')
      await atStep('agent-builder')
      assert.doesNotMatch(await popupText(), warning)
      await click('Back')
      await atStep('mcps')
      assert.match(await popupText(), warning)
      for (const id of ['skill-name', 'new-skill']) {
        await click('Back')
        await atStep(id, 'nav-skills')
        assert.equal(await evaluate(title), 'Back to Skills')
        assert.match(await popupText(), warning)
        await draftKept()
      }
      await shot(`agent-${style}-unsaved`)
      await click('Next')
      await atStep('skill-name', 'nav-skills')
      await click('Next')
      await atStep('mcps')
      // Agent Builder is open already, so its step is passed over.
      await click('Next')
      await atStep('agent-toolkit')
      await draftKept()
      await clickTarget('agent-toolkit')
      await atStep('preview')
      assert.doesNotMatch(await popupText(), warning)

      // Picking a part only changes the draft.
      await evaluate(`[...document.querySelectorAll('main div')].find(row =>
        row.className.includes('cursor-pointer') && row.textContent.startsWith('docs')).click()`)
      await waitFor(`document.querySelector('main').textContent.includes('MCPs (1/1)')`, 'the picked server')
      await click('Next')
      await atStep('review')
      await click('Finish')
      await closed()
      await evaluate(`${mark('preview-close')}.click()`)
      await waitFor(`!${mark('preview-summary')}`)
      await click(existing ? 'Role & Access' : 'Identity & Access')
      await waitFor(`Boolean(${name})`, 'the draft')
      await draftKept()
      assert.deepEqual([centralFiles(profile), harnessFiles(profile), readSettings(profile)], before, 'nothing is saved')
    },

    async 'creating a skill, with no harness enabled'() {
      await overview()
      await replay()
      await clickTarget('nav-skills')
      await atStep('new-skill')
      await clickTarget('new-skill')
      await atStep('skill-name')
      await clickTarget('skill-name')
      await waitFor(`document.activeElement === ${mark('skill-name')}`)
      await win.webContents.insertText('tour-example')
      await click('Create')
      await atStep('mcps')
      assert.equal(fs.existsSync(path.join(centralRoot(profile), 'skills', 'tour-example', 'SKILL.md')), true)
      await clickTarget('nav-mcps')
      await atStep('agent-builder')
      await click('Next')
      await atStep('agent-toolkit')
      await click('Next')
      await atStep('preview')
      await clickTarget('preview-sync')
      await atStep('review')
      assert.equal(await evaluate(title), 'Nothing to sync yet')
      assert.match(await evaluate(`${popup}.textContent`), /Turn on a harness/)
      await click('Finish')
      await closed()
    }
  }
  async function overviewAfterPreview() {
    await waitFor(`!${mark('preview-summary')}`, 'Escape to close the preview')
    await click('Overview')
    await overview()
  }

  await scenarios[scenario]()
}

function testProfiles() {
  const profiles = []
  function newProfile(settings, skills = 0) {
    const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'hca-tour-')))
    profiles.push(dir)
    fs.mkdirSync(path.join(dir, '.claude'))
    fs.writeFileSync(path.join(dir, '.claude', 'settings.json'), '{}\n')
    if (settings) fs.writeFileSync(settingsPath(dir), JSON.stringify(settings))
    for (let i = 0; i < skills; i++) {
      const skill = path.join(centralRoot(dir), 'skills', `skill-${i}`)
      fs.mkdirSync(skill, { recursive: true })
      fs.writeFileSync(path.join(skill, 'SKILL.md'), `---\nname: skill-${i}\ndescription: Example\n---\nExample.\n`)
    }
    return dir
  }
  function launch(dir, name) {
    const env = headlessEnv({ HOME: dir, USERPROFILE: dir, APPDATA: dir, LOCALAPPDATA: dir, XDG_CONFIG_HOME: dir })
    const result = spawnSync(process.execPath, [__filename, dir, name], { env, encoding: 'utf8', timeout: 120000 })
    if (result.error) throw result.error
    if (name.endsWith('interrupted')) assert.match(result.stdout, /Force quitting/, result.stderr)
    else assert.equal(result.status, 0, `${name}\n${result.stderr}`)
    console.log(`Passed: ${name}`)
  }

  try {
    // An enabled MCP server gives the preview something to show without touching the harness.
    const seeded = { mcps: { version: 1, servers: { docs: { transport: 'stdio', command: 'docs-mcp', enabled: true } } } }
    const fresh = newProfile()
    const addServer = dir => {
      fs.mkdirSync(centralRoot(dir), { recursive: true })
      fs.writeFileSync(path.join(centralRoot(dir), 'mcps.json'), JSON.stringify(seeded.mcps))
    }
    addServer(fresh)
    launch(fresh, 'first use, following each action')
    launch(fresh, 'relaunch stays closed')

    const interrupted = newProfile()
    launch(interrupted, 'first use, interrupted')
    assert.equal(readSettings(interrupted).onboardingTour, 'shown')
    launch(interrupted, 'manual replay, advancing without acting')
    launch(interrupted, 'relaunch stays closed')

    const skipped = newProfile()
    launch(skipped, 'first use, skipped')
    launch(skipped, 'relaunch stays closed')

    const pending = newProfile({ onboardingCompleted: true, onboardingTour: 'pending' })
    launch(pending, 'setup finished before the tour could open')
    launch(pending, 'relaunch stays closed')

    const addAgents = (dir, count = 1) => {
      const agents = path.join(centralRoot(dir), 'agents')
      fs.mkdirSync(agents, { recursive: true })
      for (let i = 0; i < count; i++) {
        fs.writeFileSync(path.join(agents, `reviewer-${i}.md`), `---\nname: reviewer-${i}\ndescription: Reviews changes\n---\nReview.\n`)
      }
    }
    const used = { onboardingCompleted: true, enabledHarnesses: { 'claude-code': true } }
    const existing = newProfile(used, 40)
    // Enough agents to push the Edit Toolkit tab off the smallest window.
    addAgents(existing, 12)
    launch(existing, 'existing profile, changing layouts')

    for (const withAgent of [false, true]) {
      const drafting = newProfile({ onboardingCompleted: true })
      addServer(drafting)
      if (withAgent) addAgents(drafting)
      launch(drafting, 'keeping an unsaved agent')
    }
    launch(newProfile({ onboardingCompleted: true, enabledHarnesses: { 'claude-code': false } }),
      'creating a skill, with no harness enabled')
  } finally {
    for (const dir of profiles) fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 })
  }
}

function fail(error) {
  console.error(error)
  app.exit(1)
}

if (profile) {
  app.setPath('userData', profile)
  delete process.env.ELECTRON_RENDERER_URL
  require('../../out/main/index.js')
  app.whenReady().then(drive).then(() => app.quit(), fail)
} else {
  app.whenReady().then(testProfiles).then(() => app.quit(), fail)
}
