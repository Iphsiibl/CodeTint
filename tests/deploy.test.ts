import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { parse } from 'yaml'
import { ASSETS } from '../config/assets'
import { SITE_BASE } from '../config/site'

/**
 * The two halves of the deployment ticket.
 *
 * A build is only deployable if the page and every asset it fetches resolve
 * from the same sub-path, and the workflow is only a deployment if it runs
 * that build and hands its output to Pages. Both are checked here rather than
 * by eye: the built site is inspected after a real `vite build`, and the
 * workflow is parsed as YAML instead of grepped.
 *
 * What neither half can prove is the live site: that needs the integration
 * branch pushed to main and the Pages workflow to run. See
 * `docs/plans/0013-deploy.md`.
 */

const repoRoot = join(__dirname, '..')
const distDir = join(repoRoot, 'dist')
const deployed = `https://iphsiibl.github.io${SITE_BASE}`

beforeAll(() => {
  // The assertions below are about the build's output, so the output has to
  // exist. Building here keeps `npm test` self-contained and proves the
  // artefact the deployment uploads, not a stale directory left on disk.
  execFileSync(
    process.execPath,
    [join(repoRoot, 'node_modules', 'vite', 'bin', 'vite.js'), 'build'],
    {
      cwd: repoRoot,
      stdio: 'pipe',
      // Vitest runs with NODE_ENV=test; the deployment builds a production
      // bundle, so the test must inspect that bundle, not a debug one.
      env: { ...process.env, NODE_ENV: 'production' },
    },
  )
}, 120_000)

describe('the built site', () => {
  it('is published under the repository name', () => {
    expect(SITE_BASE).toBe('/CodeTint/')
  })

  it('points every page URL at the deployed base', () => {
    const html = readFileSync(join(distDir, 'index.html'), 'utf8')
    const urls = [...html.matchAll(/(?:src|href)="([^"]+)"/g)].map((match) => match[1] ?? '')

    expect(urls.length, 'the page references its scripts and styles').toBeGreaterThan(0)
    for (const url of urls) {
      expect(url.startsWith(SITE_BASE), `${url} resolves from ${SITE_BASE}`).toBe(true)
    }
    expect(urls.some((url) => url.endsWith('.js'))).toBe(true)
    expect(urls.some((url) => url.endsWith('.css'))).toBe(true)
  })

  it('emits every runtime asset where the loader asks for it', () => {
    for (const [served, source] of Object.entries(ASSETS)) {
      const built = join(distDir, served)
      expect(existsSync(built), served).toBe(true)
      // The map is the contract: the emitted file is the mapped file's bytes.
      expect(readFileSync(built).equals(readFileSync(join(repoRoot, source))), served).toBe(true)
    }
  })

  it('emits the analysis worker as its own module', () => {
    const emitted = readdirSync(join(distDir, 'assets'))
    expect(emitted.some((name) => /^codetint\.worker-[\w-]+\.js$/.test(name))).toBe(true)
    // The binding's wasm is shipped at codetint/wasm/web-tree-sitter.wasm and
    // handed to the binding as bytes, so the bundler's duplicate is dropped.
    expect(emitted.some((name) => /^web-tree-sitter-[\w-]+\.wasm$/.test(name))).toBe(false)
  })

  it('precaches the app shell under the worker scope', () => {
    const worker = readFileSync(join(distDir, 'sw.js'), 'utf8')
    const listed = JSON.parse(
      /const PRECACHE = (\[[\s\S]*?\])/.exec(worker)?.[1] ?? '[]',
    ) as string[]

    expect(listed).toContain('./index.html')
    for (const path of listed) {
      // Every entry is relative, so the worker's own scope decides the origin
      // and the base; none of them can leak an absolute `/`.
      expect(path.startsWith('.'), path).toBe(true)
      const url = new URL(path, deployed)
      expect(url.pathname.startsWith(SITE_BASE), url.pathname).toBe(true)

      const own = url.pathname.slice(SITE_BASE.length)
      const file = own === '' ? 'index.html' : own
      expect(existsSync(join(distDir, file)), url.pathname).toBe(true)
    }
    // The runtime assets are told apart from the shell by the same base.
    expect(worker).toContain("absolute('codetint/')")
  })
})

describe('the deployment workflow', () => {
  const workflow = parse(readFileSync(join(repoRoot, '.github', 'workflows', 'ci.yml'), 'utf8'))

  type Step = {
    name?: string
    uses?: string
    run?: string
    with?: Record<string, unknown>
    id?: string
  }
  type Job = {
    needs?: string | string[]
    if?: string
    permissions?: Record<string, string>
    environment?: Record<string, string>
    concurrency?: Record<string, unknown>
    steps: Step[]
  }

  const jobs = workflow.jobs as Record<string, Job>
  const stepsOf = (job: Job): Step[] => job.steps
  const runsOf = (job: Job): string[] =>
    stepsOf(job)
      .map((step) => step.run)
      .filter((run): run is string => typeof run === 'string')

  it('runs on every push to main, on a pull request, and on demand', () => {
    const on = workflow.on as Record<string, { branches?: string[] }>
    expect(on.push?.branches).toContain('main')
    expect(on.pull_request).toBeDefined()
    expect(on.workflow_dispatch).toBeDefined()
  })

  it('keeps the checks running in CI', () => {
    expect(jobs.check, 'the job that runs the checks').toBeDefined()
    const runs = runsOf(jobs.check as Job)
    for (const script of [
      'npm run format:check',
      'npm run typecheck',
      'npm run build',
      'npm run test',
      'npm run e2e',
    ]) {
      expect(runs, script).toContain(script)
    }
  })

  it('publishes the build to Pages from a push, not a pull request', () => {
    const deploy = jobs.deploy
    expect(deploy, 'the publishing job').toBeDefined()
    if (!deploy) return

    // The deployment waits for the checks, and only main publishes: a pull
    // request, or a dispatch from another branch, must not rewrite the site.
    expect([deploy.needs].flat()).toContain('check')
    expect(deploy.if ?? '').toMatch(/pull_request/)
    expect(deploy.if ?? '').toMatch(/refs\/heads\/main/)

    expect(deploy.permissions).toEqual({
      contents: 'read',
      pages: 'write',
      'id-token': 'write',
    })
    expect(deploy.environment).toEqual({
      name: 'github-pages',
      url: '${{ steps.deployment.outputs.page_url }}',
    })
    expect(deploy.concurrency).toEqual({ group: 'pages', 'cancel-in-progress': false })
  })

  it("uploads Vite's output with the official Pages actions", () => {
    const deploy = jobs.deploy
    if (!deploy) return
    const steps = stepsOf(deploy)

    expect(runsOf(deploy)).toContain('npm run build')

    const uses = steps.map((step) => step.uses ?? '')
    expect(uses.some((uses) => /^actions\/configure-pages@v\d+$/.test(uses))).toBe(true)
    expect(uses.some((uses) => /^actions\/deploy-pages@v\d+$/.test(uses))).toBe(true)

    const upload = steps.find((step) =>
      /^actions\/upload-pages-artifact@v\d+$/.test(step.uses ?? ''),
    )
    expect(upload, 'the artifact upload step').toBeDefined()
    expect(upload?.with).toEqual({ path: 'dist' })

    const publish = steps.find((step) => /^actions\/deploy-pages@v\d+$/.test(step.uses ?? ''))
    expect(publish?.id).toBe('deployment')
  })
})
