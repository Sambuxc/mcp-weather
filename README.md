# Usage (example prompts)
### Explicit
Sometimes you may want to explicitly call the tool if you're unsure if its selected or being used.
You can do this by starting your question with the tool name followed by a colon.
- Use the MCP tool get-alerts with state CA
- Call get-forecast for latitude 37.7749 and longitude -122.4194

### Implicit
- What is the weather like in San Francisco?
- What is the weather like in Seattle?

# What's happening under the hood
When you ask a question:

The client sends your question to the LLM
The LLM analyzes the available tools and decides which one(s) to use
The client executes the chosen tool(s) through the MCP server
The results are sent back to the LLM
The LLM formulates a natural language response
The response is displayed to you

## Taken from
https://github.com/modelcontextprotocol/typescript-sdk/blob/main/docs/server-quickstart.md
