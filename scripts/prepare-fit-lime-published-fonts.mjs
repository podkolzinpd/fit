import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { verifyRelease } from './frontend-release.mjs'
import { limeFonts, prepareFitLimeFonts } from './prepare-fit-lime-fonts.mjs'

const repository = 'podkolzinpd/fit'
const legacyWorkflow = '.github/workflows/deploy-yandex-frontend.yml'
const vmWorkflow = '.github/workflows/release-yandex-vm.yml'
const workflows = [vmWorkflow, legacyWorkflow]
export function selectPublishedFrontendRun(runs) {
  const run = runs.find(run => workflows.includes(run.path) && run.head_branch === 'main'
    && run.head_repository?.full_name === repository && run.status === 'completed'
    && run.conclusion === 'success' && /^[a-f0-9]{40}$/.test(run.head_sha)
    && Number.isSafeInteger(run.id) && run.id > 0)
  if (!run) throw new Error('No verified published frontend release available')
  return run
}

export function selectPublishedFontArtifact(run, artifacts) {
  selectPublishedFrontendRun([run])
  const name = run.path === vmWorkflow ? `fit-yandex-vm-${run.head_sha}` : 'yandex-frontend-release'
  const matching = artifacts.filter(artifact => artifact.name === name && artifact.expired === false)
  if (matching.length === 0) return null
  // VM bundles contain the API image too. Keep each format explicitly bounded.
  const limit = (run.path === vmWorkflow ? 256 : 100) * 1024 * 1024
  if (matching.length !== 1 || !Number.isSafeInteger(matching[0].size_in_bytes)
    || matching[0].size_in_bytes <= 0 || matching[0].size_in_bytes > limit) {
    throw new Error('Published frontend artifact invalid')
  }
  return name
}

export function publishedFontEnvironment(bundle, expectedCommit, fonts = limeFonts) {
  verifyRelease(bundle)
  if (bundle.commit !== expectedCommit) throw new Error('Published frontend commit mismatch')
  const env = { FIT_LIME_FONTS_REQUIRED: 'true' }
  for (const font of fonts) {
    const file = bundle.files.find(file => file.key === `fonts/${font.name}`)
    if (!file || file.contentType !== 'font/woff2' || file.sha256 !== font.sha256) {
      throw new Error('Approved published font missing or changed')
    }
    env[font.env + '_PART1'] = file.content
  }
  return env
}

// Only already-published public assets. No production secrets, source trees,
// unpublished candidates or other users' data are read or exported.
export function prepareFitLimePublishedFonts({ directory = 'public/fonts' } = {}) {
  const gh = args => {
    try { return execFileSync('gh', args, { encoding: 'utf8', maxBuffer: 4 * 1024 * 1024, timeout: 120000, stdio: ['ignore', 'pipe', 'pipe'] }) }
    catch { throw new Error('Published frontend artifact retrieval failed') }
  }
  const runs = workflows.flatMap(workflow => JSON.parse(gh([
    'api', `repos/${repository}/actions/workflows/${workflow.split('/').at(-1)}/runs?status=success&per_page=20`,
  ])).workflow_runs).sort((a, b) => b.id - a.id)
  let run, artifactName
  for (const candidate of runs) {
    // Ignore unavailable/unrelated runs, never trust their branch, owner or SHA.
    if (!workflows.includes(candidate.path) || candidate.head_branch !== 'main'
      || candidate.head_repository?.full_name !== repository || candidate.status !== 'completed'
      || candidate.conclusion !== 'success' || !/^[a-f0-9]{40}$/.test(candidate.head_sha)
      || !Number.isSafeInteger(candidate.id) || candidate.id <= 0) continue
    const official = selectPublishedFrontendRun([candidate])
    const artifacts = JSON.parse(gh(['api', `repos/${repository}/actions/runs/${official.id}/artifacts`])).artifacts
    const name = selectPublishedFontArtifact(official, artifacts)
    if (!name) continue
    run = official; artifactName = name; break
  }
  if (!run) throw new Error('Published frontend artifact unavailable')
  const temporary = mkdtempSync(join(tmpdir(), 'fit-published-fonts-'))
  try {
    gh(['run', 'download', String(run.id), '--repo', repository, '--name', artifactName, '--dir', temporary])
    const bundle = JSON.parse(readFileSync(join(temporary, 'frontend-release.json'), 'utf8'))
    const env = publishedFontEnvironment(bundle, run.head_sha)
    const names = prepareFitLimeFonts({ directory, env })
    console.log(`Verified public webfonts from published release ${run.head_sha}: ${names.length}/${limeFonts.length}`)
    return names
  } finally { rmSync(temporary, { recursive: true, force: true }) }
}
