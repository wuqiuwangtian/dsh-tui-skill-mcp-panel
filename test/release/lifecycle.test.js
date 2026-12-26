import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Context } from '@deepseek-ai/cordis'
import { setTimeout as sleep } from 'node:timers/promises'
import * as panel from '../../lib/types/index.js'

const settle = () => sleep(20)

test('real Cordis activation releases registrations on service removal, recovers and deactivates cleanly', async () => {
  const root = new Context()
  const commands = new Map()
  const scenes = new Map()
  let panelFiber
  const register = (table) => (entry) => {
    const id = entry.id ?? entry.name
    assert.equal(table.has(id), false, `duplicate registration ${id}`)
    table.set(id, entry)
    return () => { table.delete(id) }
  }
  const commandProvider = (ctx) => { ctx.provide('commands', { register: register(commands) }) }
  const sceneProvider = (ctx) => { ctx.provide('tuiScenes', { register: register(scenes), open: (id) => scenes.has(id) }) }
  try {
    panelFiber = root.plugin(panel)
    await settle()
    assert.equal(commands.size, 0, 'panel waits for injected services')
    let sceneFiber = root.plugin(sceneProvider)
    let commandFiber = root.plugin(commandProvider)
    await settle()
    assert.equal(commands.size, 1)
    assert.equal(commands.get('skill-mcp').recordInput, false, 'unused arguments are omitted from command/run')
    assert.equal(scenes.size, 1)
    assert.equal(commands.get('skill-mcp').handler().kind, 'success')

    await sceneFiber.dispose()
    await settle()
    assert.equal(scenes.size, 0, 'service removal releases its scene immediately')
    assert.equal(commands.get('skill-mcp').handler().kind, 'error', 'no stale scene service proxy')
    sceneFiber = root.plugin(sceneProvider)
    await settle()
    assert.equal(scenes.size, 1)
    assert.equal(commands.get('skill-mcp').handler().kind, 'success')

    await commandFiber.dispose()
    await settle()
    assert.equal(commands.size, 0, 'service removal releases its command immediately')
    commandFiber = root.plugin(commandProvider)
    await settle()
    assert.equal(commands.size, 1)

    await panelFiber.dispose()
    await settle()
    assert.equal(commands.size, 0)
    assert.equal(scenes.size, 0)
    panelFiber = root.plugin(panel)
    await settle()
    assert.equal(commands.size, 1, 'reactivation registers one command')
    assert.equal(scenes.size, 1, 'reactivation registers one scene')
    await panelFiber.dispose()
    assert.equal(commands.size, 0)
    assert.equal(scenes.size, 0)
    await sceneFiber.dispose()
    await commandFiber.dispose()
  } finally { await root.fiber.dispose() }
})

test('shortcut opens without commands and survives provider replacement without leaking handlers', async () => {
  const root = new Context()
  const keys = new Map()
  let opened
  const scenes = root.plugin(ctx => {
    ctx.provide('tuiScenes', { register: () => () => {}, open(id) { opened = id; return true } })
  })
  const provider = ctx => {
    ctx.provide('tuiShortcuts', {
      register(combo, options) {
        assert.ok(!keys.has(combo))
        keys.set(combo, options.handler)
        return () => { keys.delete(combo) }
      },
      list: () => [...keys.keys()].map(combo => ({ combo })),
    })
  }
  let shortcuts = root.plugin(provider)
  let fiber = root.plugin(panel)
  try {
    await settle()
    keys.get('alt+j')()
    assert.equal(opened, 'skill-mcp-panel')
    await shortcuts.dispose()
    await settle()
    assert.equal(keys.size, 0)
    shortcuts = root.plugin(provider)
    await settle()
    assert.equal(keys.size, 1)
    await fiber.dispose()
    assert.equal(keys.size, 0)
    fiber = root.plugin(panel, { shortcut: '' })
    await settle()
    assert.equal(keys.size, 0)
  } finally {
    await fiber.dispose()
    await shortcuts.dispose()
    await scenes.dispose()
  }
})

test('a rejected shortcut reports a conflict and releases only the returned registration', async () => {
  const { registerManagerShortcut } = await import('../../lib/types/host/register.js')
  const root = new Context()
  const errors = []
  let released = 0
  const provider = root.plugin(ctx => {
    ctx.provide('tuiShortcuts', {
      register(combo) {
        assert.equal(combo, 'alt+k')
        return () => { released++ }
      },
      list: () => [],
    })
  })
  const fiber = root.plugin(ctx => {
    registerManagerShortcut(ctx, { reportSceneError: message => errors.push(message) }, 'test-panel', 'alt+k')
  })
  try {
    await settle()
    assert.equal(errors.length, 1)
    assert.match(errors[0], /占用/u)
  } finally {
    await fiber.dispose()
    await provider.dispose()
  }
  assert.equal(released, 1)
})
