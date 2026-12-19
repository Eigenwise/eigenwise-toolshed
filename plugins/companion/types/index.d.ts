// The name sessions call the companion's presentation tool by, as the engine answered its registration.
export type PresentationToolName = string

declare module 'claude-code' {
  interface PluginState {
    companion: {
      // Published once the plugin has loaded, so another plugin can name the tool. Missing means the companion is not installed.
      presentationTool: PresentationToolName
    }
  }
}
