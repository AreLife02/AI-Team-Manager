# AI Team Manager

A free-first Windows desktop workspace for coordinating AI assistants and a local Ollama model.

## Current prototype

- Role-specific task prompts for ChatGPT, Claude, Gemini and DeepSeek.
- Opens each provider's official chat website; the user manually sends prompts and brings responses back.
- Connects to a local Ollama server through Electron's main process.
- Detects installed local models and can send a prompt to the first detected model.
- No provider passwords, cookies, browser automation, paid API keys or subscription bypasses.

## Requirements

- Node.js 20.19+ or 22.12+
- npm
- Windows for the packaged installer
- Ollama running locally for local-model features

## Development

```powershell
npm install
npm run dev
```

The Vite UI runs in browser mode for layout work. Ollama IPC is available in the Electron desktop runtime; the Electron launch/build scripts are added in the next setup milestone.

## Build status

This is the initial scaffold. The Windows installer workflow, persistent project/task history, response comparison and multi-model orchestration are not implemented yet.

## Privacy

The app does not collect credentials for AI provider websites. Prompts are copied or opened by the user. Local Ollama requests are sent to `127.0.0.1:11434`.
