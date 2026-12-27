// Test only. Loaded by an instrumented COPY of the panel in a disposable profile.
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const recorded = new Map()
let context, workspace, root, dirs, firstSession
const file = name => join(root, name)
function save(name, value) {
  writeFileSync(file(name + '.tmp'), JSON.stringify(value), { mode: 0o600 })
  renameSync(file(name + '.tmp'), file(name))
}

export function observe(ctx) {
  root = process.env.M0_ROOT
  if (!root || process.env.DSH_HOME !== file('dsh') || process.env.HOME !== file('user') ||
      !existsSync(file('m0-fixture'))) throw new Error('Expected isolated M0 home')
  context = ctx
  ctx.on('session/event', (session, event) => {
    if (event.type === 'environment/change') recorded.set(session.id, event.data.id)
  })
  dirs = [file('project'), file('second')]
  if (!dirs.includes(process.cwd())) throw new Error('Unexpected M0 cwd')
  ctx.inject(['workspaceRegistry'], async scope => {
    const registry = scope.get('workspaceRegistry')
    const cwd = process.cwd()
    workspace = await registry.create(cwd)
    const id = workspace.defaultEnvironmentId
    let last, busy = false
    async function update() {
      if (busy) return
      busy = true
      try {
        const order = readFileSync(file('order'), 'utf8')
        if (order === last) return
        if (!['A', 'AB', 'BA', 'B'].includes(order)) throw new Error('Unexpected fixture order')
        const resources = [...order].map(ch => ({ kind: 'dir', path: dirs[ch === 'A' ? 0 : 1] }))
        await registry.environments.setResources(id, resources)
        last = order
        save('ready', order)
      } catch (error) { save('error', String(error)) }
      finally { busy = false }
    }
    const timer = setInterval(update, 200)
    scope.effect(() => () => clearInterval(timer))
  })
}

export async function sample(channel, runtime) {
  try {
    const get = key => context.get(key, false)
    const registry = get('workspaceRegistry')
    const sid = channel.sessionRef?.sessionId
    const bySession = sid && registry.resolveBySession(sid)
    const agent = get('agents').list().find(a => a.session?.id === sid)
    if (!agent || !bySession) throw new Error('Session not bound to a workspace')
    firstSession ??= sid
    const rows = await get('tuiWorkspaces').listRegistry()
    const label = path => ['A', 'B'][dirs.indexOf(path)] ?? '?'
    const environment = registry.environments.get(bySession.defaultEnvironmentId)
    const projection = agent && get('sessionProjections').getProjections(agent.session, ['environment'])
    const event = recorded.get(sid)
    const skills = get('agentPresets')?.serviceFor?.(agent, 'skills') ?? get('skills')
    const cwd = await get('workingDirectory').ensure(agent, AbortSignal.timeout(3000))
    const snapshot = async () => {
      const catalog = await skills.snapshot({ scope: agent, cwd, signal: AbortSignal.timeout(3000) })
      if (!catalog.complete) throw new Error('Incomplete skill snapshot')
      return catalog.skills.filter(s => s.name.startsWith('mzero-')).map(s => s.description).sort()
    }
    const groupProbe = event && existsSync(file('m2-fixture'))
      ? await (await import('./groups-observer.mjs')).probe(runtime, registry, sid, root, workspace)
      : undefined
    save('sample', {
      groupProbe,
      backend: channel.sessionRef?.backendId, cwd: label(channel.cwd),
      sessionUnchanged: firstSession === sid, sessionWorkspace: bySession?.id === workspace.id,
      registryIdMatched: rows.some(row => row.id === bySession.id),
      listed: rows.map(row => label(row.path)),
      resources: environment.resources.filter(item => item.kind === 'dir').map(item => label(item.path)),
      projectionVisible: projection?.values?.environment?.id === environment.id,
      projectionMeta: projection && Object.keys(projection.meta),
      recorded: !event ? 'none' : event === environment.id ? 'match' : 'other',
      agentCwd: label(cwd), agentCatalog: await snapshot(),
    })
  } catch (error) { save('error', String(error.stack ?? error)) }
}
