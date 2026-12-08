import type { PluginOptions } from 'claude-code'

/** The settings of the background lookups, as `/config` holds them for this plugin. */
export type BackgroundDraftSettings = { lookupsPerDay: number; webResearch: boolean; projectDiscovery?: boolean }

export const DEFAULT_LOOKUPS_PER_DAY = 3
export const MOST_LOOKUPS_PER_DAY = 20

const wholeCountWithin = (value: unknown, fallback: number): number =>
  typeof value === 'number' && Number.isFinite(value) ? Math.min(MOST_LOOKUPS_PER_DAY, Math.max(0, Math.floor(value))) : fallback

/** A value missing or of the wrong type reads as its default: three lookups a day, and the web part on. */
export const backgroundDraftSettingsOf = (options: PluginOptions | undefined): BackgroundDraftSettings => ({
  lookupsPerDay: wholeCountWithin(options?.lookupsPerDay, DEFAULT_LOOKUPS_PER_DAY),
  webResearch: options?.webResearch !== false,
  ...(options?.projectDiscovery === false ? { projectDiscovery: false } : {}),
})
