// Plays the model on a local port: a message "bash: <command>" becomes one Bash call, anything else gets "ok".
import { createServer } from "node:http"

export async function startStandInModel() {
  const server = createServer(async (request, response) => {
    let body = ""
    for await (const chunk of request) body += chunk
    if (!request.url.includes("/messages") || request.url.includes("count_tokens")) {
      response.setHeader("content-type", "application/json")
      return response.end(JSON.stringify({ input_tokens: 10, data: [] }))
    }
    const asked = JSON.parse(body)
    const command = commandAskedFor(asked)
    const content = command
      ? { type: "tool_use", id: `toolu_${Math.random().toString(36).slice(2)}`, name: "Bash", input: { command, description: "Try a command" } }
      : { type: "text", text: "ok" }
    const message = { id: `msg_${Date.now()}`, type: "message", role: "assistant", model: asked.model, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 5 } }
    const stopReason = command ? "tool_use" : "end_turn"
    if (!asked.stream) {
      response.setHeader("content-type", "application/json")
      return response.end(JSON.stringify({ ...message, content: [content], stop_reason: stopReason }))
    }
    response.setHeader("content-type", "text/event-stream")
    const emptyContent = command ? { ...content, input: {} } : { type: "text", text: "" }
    const delta = command ? { type: "input_json_delta", partial_json: JSON.stringify(content.input) } : { type: "text_delta", text: content.text }
    const events = [
      { type: "message_start", message: { ...message, content: [], stop_reason: null } },
      { type: "content_block_start", index: 0, content_block: emptyContent },
      { type: "content_block_delta", index: 0, delta },
      { type: "content_block_stop", index: 0 },
      { type: "message_delta", delta: { stop_reason: stopReason, stop_sequence: null }, usage: { output_tokens: 5 } },
      { type: "message_stop" },
    ]
    for (const event of events) response.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`)
    response.end()
  })
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve))
  return {
    address: `http://127.0.0.1:${server.address().port}`,
    stop() {
      server.close()
      server.closeAllConnections()
    },
  }
}

function commandAskedFor(asked) {
  if (!asked.tools?.some((tool) => tool.name === "Bash")) return undefined
  const { content } = asked.messages.filter((message) => message.role !== "system").at(-1)
  const parts = typeof content === "string" ? [{ type: "text", text: content }] : content
  if (parts.some((part) => part.type === "tool_result")) return undefined
  return parts.filter((part) => part.type === "text").map((part) => part.text).join("\n").match(/^bash: (.*)$/m)?.[1]
}
