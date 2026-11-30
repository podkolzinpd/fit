import assert from 'node:assert/strict'
import { test } from 'node:test'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { fitLimeArgs, fitLimeSpecs, validateFitLimeInventory } from './run-fit-lime-ci.mjs'
import FitLimeTimingReporter from './fit-lime-timing-reporter.mjs'
import { fitLimePartitions } from './fit-lime-ci-scope.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const workflow = readFileSync(new URL('../.github/workflows/ci.yml', import.meta.url), 'utf8')
const job = workflow.slice(workflow.indexOf('  e2e-fit-lime:\n'), workflow.indexOf('  e2e:\n'))
const matrix = job.slice(job.indexOf('      matrix:\n'), job.indexOf('    env:\n'))
const engines = [...matrix.matchAll(/- project: (\S+)\n\s+browser: (\S+)/g)].map(([, project, browser]) => ({ project, browser }))
const partitions = fitLimePartitions('full')

test('CI requires behavior and every visual shard in each existing engine', () => {
  assert.deepEqual(engines, [
    { project: 'mobile-chromium', browser: 'chromium' },
    { project: 'lime-acceptance-webkit', browser: 'webkit' },
  ])
  assert.deepEqual(partitions, [
    { lane: 'behavior', shard: '1/1' }, ...[1, 2, 3, 4].map(i => ({ lane: 'visual', shard: `${i}/4` })),
  ])
  assert.match(matrix, /acceptance: \$\{\{ fromJSON\(needs\.e2e-scope\.outputs\.lime_partitions\) \}\}/)
  assert.match(workflow, /lime_partitions: \$\{\{ steps\.lime-scope\.outputs\.partitions \}\}/)
  assert.match(job, /fail-fast: false/)
  assert.doesNotMatch(job, /continue-on-error/)
  assert.match(workflow, /e2e:\n    needs: \[e2e-scope, e2e-yandex-auth, e2e-visual, e2e-chromium, e2e-webkit, e2e-fit-lime\]/)
})

test('small scoped PRs use two lanes without four-way visual setup duplication', () => {
  assert.deepEqual(fitLimePartitions('scoped'), [{ lane: 'behavior', shard: '1/1' }, { lane: 'visual', shard: '1/1' }])
  assert.throws(() => fitLimePartitions('unknown'))
})

test('lane/shard selectors cannot omit an unknown partition or inject arguments', () => {
  for (const lane of ['', 'unknown', '--grep=none']) assert.throws(() => fitLimeArgs('mobile-chromium', 'full', '', lane))
  for (const shard of ['', '0/4', '5/4', '2/1', '1/8', '1/4 --grep=none']) {
    assert.throws(() => fitLimeArgs('mobile-chromium', 'full', '', 'visual', shard))
  }
  assert.throws(() => fitLimeArgs('mobile-chromium', 'full', '', 'behavior', '1/4'))
  assert.throws(() => fitLimeArgs('mobile-chromium', 'full', '', 'all', '1/4'))
  assert.equal(validateFitLimeInventory({ suites: [{ specs: [{}] }] }, []), 1)
})

test('behavior has no image capture, CSS/geometry or font assertions', () => {
  const source = readFileSync(join(root, fitLimeSpecs.behavior), 'utf8')
  assert.doesNotMatch(source, /\.screenshot\(|\.toHaveCSS\(|\.boundingBox\(|getBoundingClientRect|document\.fonts|scrollWidth/)
  assert.match(source, /test\.skip\(!process\.env\.FIT_SCHEDULE_V2_VISUAL/)
})

test('shared fixtures declare no tests and create mutable state inside page-scoped factories', () => {
  const path = join(root, 'e2e/fit-lime-fixtures.ts')
  const ast = ts.createSourceFile(path, readFileSync(path, 'utf8'), ts.ScriptTarget.Latest, true)
  function visit(node) {
    if (ts.isCallExpression(node)) assert.notEqual(node.expression.getText(ast), 'test')
    ts.forEachChild(node, visit)
  }
  visit(ast)
  assert.ok(ast.statements.some(n => ts.isFunctionDeclaration(n) && n.name.text === 'mockPilot'))
})

test('finance/template visual matrices cannot grow back into full business chains', () => {
  const source = readFileSync(join(root, fitLimeSpecs.visual), 'utf8')
  const ast = ts.createSourceFile(fitLimeSpecs.visual, source, ts.ScriptTarget.Latest, true)
  const bodies = new Map()
  function visit(node) {
    if (ts.isCallExpression(node) && node.expression.getText(ast) === 'test') {
      const title = node.arguments[0].getText(ast)
      const callback = node.arguments.find(ts.isArrowFunction)
      if (callback && /Finance payment layout and keyboard|Template diagnostic layout/.test(title)) {
        bodies.set(title.includes('Finance') ? 'finance' : 'template', callback.getText(ast))
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(ast)
  assert.equal(bodies.size, 2)
  assert.match(bodies.get('finance'), /seedPaidFinanceFixture\(ledger\)/)
  assert.match(bodies.get('finance'), /height: 400/)
  assert.doesNotMatch(bodies.get('finance'), /menuitem|receiptIds|\.voidedAt|commands/)
  assert.match(bodies.get('template'), /copyTemplateDiagnostic\(page\)/)
  assert.doesNotMatch(bodies.get('template'), /page\.clock|page\.reload|commands|\/health|rows\.size/)
})

test('real Playwright partitions preserve the 762-case union without duplicates in either engine', () => {
  const collect = (args) => {
    const result = spawnSync(process.execPath, [join(root, 'node_modules/playwright/cli.js'), ...args, '--list', '--reporter=json'],
      { cwd: root, encoding: 'utf8', timeout: 60000, env: { ...process.env, FIT_SCHEDULE_V2_VISUAL: '1' } })
    assert.equal(result.status, 0, result.stderr)
    const report = JSON.parse(result.stdout), cases = []
    assert.ok(!report.errors?.length)
    function visit(suite) {
      for (const spec of suite.specs ?? []) cases.push(`${spec.file}:${spec.line}:${spec.column}:${spec.title}`)
      for (const child of suite.suites ?? []) visit(child)
    }
    visit(report)
    return cases
  }
  for (const { project } of engines) {
    const full = collect(fitLimeArgs(project, 'full').args)
    assert.equal(full.length, 762) // Previous 766 - 6 retired InBody scenarios + 2 measurement/history regressions.
    assert.equal(full.filter(key => /Client Lime InBody disclosures|Client InBody card and history scope/.test(key)).length, 0)
    for (const variant of ['lime', 'original']) assert.equal(full.filter(key => key.endsWith(`Client measurements retain history without retired InBody UI ${variant}`)).length, 1)
    for (const theme of ['light', 'dark']) for (const width of [390, 430]) {
      for (const route of ['/workouts/new', '/workouts/10000000-0000-4000-8000-000000000003/edit', '/workouts/10000000-0000-4000-8000-000000000003/history/fedb-barbell-squat']) {
        assert.equal(full.filter(key => key.endsWith(`Client Lime editor and exercise history ${theme} ${width} ${route}`)).length, 1)
      }
    }
    assert.equal(full.filter(key => key.endsWith('Client Lime editor validates midnight times and clears optional end after reload')).length, 1)
    for (const theme of ['light', 'dark']) for (const width of [390, 430]) {
      for (const mode of ['Список', 'Фигура']) assert.equal(full.filter(key => key.endsWith(`Client Lime body-map selection ${theme} ${width} ${mode}`)).length, 1)
      for (const surface of ['history', 'save']) assert.equal(full.filter(key => key.endsWith(`Client Lime ${surface} segments keep geometry ${theme} ${width}`)).length, 1)
    }
    assert.equal(full.filter(key => key.endsWith('Template search preserves names, editor return and picker focus without extra writes')).length, 1)
    for (const width of [375, 390, 430]) {
      assert.equal(full.filter(key => key.endsWith(`Client profile loads approved YS Geo at ${width}`)).length, 1)
    }
    assert.equal(full.filter(key => key.endsWith('Finance Lime owns readable cards, forms and payment actions')).length, 1)
    assert.equal(full.filter(key => key.endsWith('Finance Lime single attendance stays consistent in trainer and athlete cabinets')).length, 1)
    assert.equal(full.filter(key => key.endsWith('Finance package choice distinguishes periods and preserves explicit attendance accounting')).length, 1)
    assert.equal(full.filter(key => key.endsWith('Finance exact kopecks and mixed overdue debt use separate amounts')).length, 1)
    for (const title of ['Finance receipts filter, correct and delete across clients with retained context', 'Finance receipt loading, failure and retry retain the selected period and client', ...['Mono light','Mono dark','Lime light'].map(variant => `Finance receipt layout ${variant}`)]) {
      assert.equal(full.filter(key => key.endsWith(title)).length, 1, title)
    }
    for (const title of ['Finance overview search and archive preserve return context without a duplicate clients entry', 'Finance overview failure and explicit retry remain readable']) {
      assert.equal(full.filter(key => key.endsWith(title)).length, 1, title)
    }
    assert.equal(full.filter(key => key.endsWith('Finance former-client history and refreshed overview keep debt visible with unassigned sessions')).length, 1)
    assert.equal(full.filter(key => key.endsWith('Finance workout deletion clears fresh attendance and overview caches')).length, 1)
    for (const title of ['Finance accounting dates and uncertain manual retry preserve one operation', 'Finance session date editor retains its current charge and updates eligible services']) {
      assert.equal(full.filter(key => key.endsWith(title)).length, 1, title)
    }
    for (const title of ['Compact clients keep search, initials and one add flow in trainer Lime', 'First-client invitation survives the empty-to-list transition', 'Lime coach calendar shows full recorded history and preserves return, list and source data', 'Lime athlete calendar retains its existing compact history preview']) {
      assert.equal(full.filter(key => key.endsWith(title)).length, 1, title)
    }
    for (const theme of ['light', 'dark']) assert.equal(full.filter(key => key.endsWith(`Public invitation identity and controls ${theme}`)).length, 1)
    for (const title of ['Figma calendar Coach filters retain selection through unified route history', 'Figma calendar Coach compact navigation keeps date access, menu and all views', ...[320,390,736].map(width => `Figma calendar Coach compact header geometry and unchanged summary paint ${width}`), 'Figma calendar Coach fortnight compares aligned weekdays and keeps every appointment', 'Figma calendar Coach unified routes retain list, finance and template context']) assert.equal(full.filter(key => key.endsWith(title)).length, 1, title)
    for (const width of [375, 390, 430, 1440]) {
      assert.equal(full.filter(key => key.endsWith(`Figma workout Coach reference full editor ${width}`)).length, 1)
      assert.equal(full.filter(key => key.endsWith(`Figma workout Coach reference schedule guides and filters ${width}`)).length, 1)
    }
    assert.equal(full.filter(key => key.endsWith('Trainer restores archived client before sharing an invitation')).length, 1)
    assert.equal(full.filter(key => key.endsWith('Invitation denial refreshes an already-connected client')).length, 1)
    assert.equal(full.filter(key => key.endsWith('Coach copied plan replaces exercises, preserves values and retries a failed save')).length, 1)
    assert.equal(full.filter(key => key.endsWith('Lime notification settings show safe diagnostics when browser push initialization fails')).length, 1)
    assert.equal(full.filter(item => item.includes('Figma workout Coach plan input ')).length, 4)
    assert.equal(full.filter(key => key.includes('Client Lime compact Live composition ')).length, 4)
    assert.equal(full.filter(key => key.endsWith('Client Lime Live gradual keyboard keeps the edited row visible')).length, 1)
    for (const title of ['Client Lime grouped drag preserves facts drafts and exact retry', 'Client Lime pointer drag autoscrolls and preserves draft', 'Client Lime touch drag autoscrolls and preserves draft']) assert.equal(full.filter(key => key.endsWith(title)).length, 1)
    for (const role of ['client', 'trainer']) assert.equal(full.filter(key => key.endsWith(`Lime Live direct input keeps confirmed facts editable ${role}`)).length, 1)
    assert.equal(full.filter((item) => item.includes('Client Lime empty workouts creation and equal controls ')).length, 4)
    // Original 16 finance + 9 template visual configurations remain; their
    // long chains now run just once per Mono/Lime surface in each engine.
    assert.equal(full.filter(key => key.includes('Finance payment layout and keyboard')).length, 16)
    assert.equal(full.filter(key => key.includes('Template diagnostic layout')).length, 9)
    assert.equal(full.filter(key => key.includes('Finance payment lifecycle behavior')).length, 2)
    assert.equal(full.filter(key => key.includes('Template slow connection and diagnostic retry behavior')).length, 2)
    const financeTitles = [false, true].flatMap(lime => ['light', 'dark'].flatMap(theme =>
      [320, 390, 430, 1440].map(width => `Finance payment layout and keyboard ${lime ? 'Lime' : 'Mono'} ${theme} ${width}`)))
    const templateTitles = [[false, 'light'], [false, 'dark'], [true, 'dark']].flatMap(([lime, theme]) =>
      [390, 430, 1440].map(width => `Template diagnostic layout ${width} lime=${lime} ${theme}`))
    for (const title of [...financeTitles, ...templateTitles]) assert.equal(full.filter(key => key.endsWith(title)).length, 1, title)
    assert.equal(full.filter(key => key.includes('Template reliability ') && !key.includes('lime=')).length, 3)
    assert.equal(full.filter(key => key.includes('Template entry ')).length, 4)
    assert.equal(full.filter(key => key.includes('Template source ')).length, 4)
    assert.equal(full.filter(key => key.includes('Template draft safety ')).length, 4)
    const parts = partitions.flatMap(({ lane, shard }) => collect(fitLimeArgs(project, 'full', '', lane, shard).args))
    assert.equal(parts.length, full.length)
    assert.equal(new Set(parts).size, parts.length)
    assert.deepEqual(parts.sort(), full.sort())
    const scoped = collect(fitLimeArgs(project, 'scoped', 'critical,finance').args)
    const scopedParts = fitLimePartitions('scoped').flatMap(({ lane, shard }) =>
      collect(fitLimeArgs(project, 'scoped', 'critical,finance', lane, shard).args))
    assert.equal(scoped.length, 157) // Parent156 plus the independent attendance case; no existing case is omitted.
    assert.equal(scoped.filter(key => key.endsWith('Finance Lime single attendance stays consistent in trainer and athlete cabinets')).length, 1)
    assert.equal(new Set(scopedParts).size, scopedParts.length)
    assert.deepEqual(scopedParts.sort(), scoped.sort())
  }
})

test('timing report records retries and durations but excludes titles and runtime payloads', () => {
  const directory = mkdtempSync(join(tmpdir(), 'fit-lime-timing-test-'))
  try {
    const reporter = new FitLimeTimingReporter()
    reporter.onBegin({ projects: [{ outputDir: directory }] })
    reporter.onTestEnd({ id: 'synthetic-case', title: 'not-for-export', location: { file: '/workspace/e2e/fixture.spec.ts', line: 12, column: 1 },
      parent: { project: () => ({ name: 'webkit' }) } }, {
      duration: 8000, retry: 1, status: 'passed', errors: ['not-for-export'], stdout: ['not-for-export'], attachments: ['not-for-export'],
    })
    reporter.onEnd({ status: 'passed', duration: 9000 })
    const raw = readFileSync(join(directory, 'lime-timings.json'), 'utf8')
    assert.doesNotMatch(raw, /not-for-export|workspace|attachments|errors|stdout/)
    const report = JSON.parse(raw)
    assert.equal(report.attempts[0].durationMs, 8000)
    assert.equal(report.attempts[0].retry, 1)
    assert.equal(report.status, 'passed')
  } finally { rmSync(directory, { recursive: true, force: true }) }
})
