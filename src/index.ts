/**
 * dsh-tui-skill-mcp-panel — Cordis plugin entry.
 *
 * DSH supplies the slash command. Plain-chat shortcuts and the scene
 * can also run without the DSH configuration and command services.
 *
 * @module dsh-tui-skill-mcp-panel
 */
import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import { ManagerRuntime } from './host/manager-runtime.js'
import { registerManagerCommands, registerManagerScene, registerManagerShortcut } from './host/register.js'

export const name = 'dsh-tui-skill-mcp-panel'

/** Every key has a default; a missing value must never fail boot. */
export type Config = {
  /** Scene id registered on `tuiScenes` (kebab-case, globally unique). */
  sceneId?: string
  /** Slash-command name that opens the scene (avoid built-in `skills`/`mcp`). */
  commandName?: string
  /** Plain chat only. Empty disables registration. */
  shortcut?: string
}

export const Config: Schemastery<Config> = z.object({
  sceneId: z.string().default('skill-mcp-panel'),
  shortcut: z.string().default('alt+j'),
  commandName: z.string().default('skill-mcp'),
})

/** Register the scene, the entry command and the manager runtime. */
export function apply(ctx: Context, config: Config = {}): void {
  const sceneId = config.sceneId ?? 'skill-mcp-panel'
  const commandName = config.commandName ?? 'skill-mcp'
  const runtime = new ManagerRuntime(ctx, { deferStartup: true })
  ctx.effect(() => () => runtime.dispose())
  // A shortcut-only host must never run DSH metadata recovery or trash cleanup.
  for (const service of ['configEditor', 'settings']) {
    ctx.inject(['commands', service], () => { if (runtime.hasDshProfile()) runtime.startDsh() })
  }
  registerManagerScene(ctx, runtime, sceneId)
  registerManagerCommands(ctx, runtime, sceneId, commandName)
  registerManagerShortcut(ctx, runtime, sceneId, (config.shortcut ?? 'alt+j').trim())
}
