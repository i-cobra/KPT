# KPT Chat

A ChatGPT-style **desktop AI chat app** built with Electron. It runs **Gemma 4 (e4b)** locally via [Ollama](https://ollama.com), stores conversations in **SQLite**, and connects to an **MCP** (Model Context Protocol) server for tool-augmented chat.

## Features

- Electron desktop UI (sidebar, streaming chat, markdown)
- Local LLM: `gemma4:e4b` through Ollama HTTP API
- SQLite persistence (`%APPDATA%/kpt-chat/kpt-chat.db` on Windows)
- MCP stdio server with chat/history tools
- MCP client in Electron main process (tool calling during chat)

## Requirements

- **Node.js** 20+
- **Ollama** v0.20+ ([download](https://ollama.com/download))
- ~10 GB disk space for `gemma4:e4b`
- 16 GB RAM recommended for comfortable CPU inference

## Quick start

### 1. Install Ollama and pull the model

```powershell
npm run setup:ollama
```

Or manually:

```powershell
ollama pull gemma4:e4b
```

### 2. Install dependencies and run

```powershell
npm install
npm run dev
```

## MCP architecture

```
┌─────────────────┐     stdio      ┌──────────────────┐
│  Electron Main  │ ◄────────────► │  MCP Server      │
│  (MCP Client)   │                │  (mcp-server/)   │
└────────┬────────┘                └────────┬─────────┘
         │                                  │
         │ SQLite                           │ SQLite
         ▼                                  ▼
   kpt-chat.db  ◄───────────────────  same DB path
```

### MCP tools

| Tool | Description |
|------|-------------|
| `list_conversations` | List recent chats |
| `get_conversation_messages` | Load messages by conversation ID |
| `search_messages` | Full-text search across messages |
| `rename_conversation` | Update chat title |

Run the MCP server standalone (for debugging):

```powershell
npm run mcp:server
```

Set `KPT_DB_PATH` to point at your database file.

## Scripts

| Command | Description |
|---------|-------------|
| `npm run dev` | Start Electron app in development |
| `npm run build` | Build for production |
| `npm run setup:ollama` | Install Ollama + pull models |
| `npm run setup:gpu` | GPU driver check + Ollama GPU guide |
| `npm run mcp:server` | Run MCP server on stdio |

## Project structure

```
KPT/
├── electron/          # Main process, preload, Ollama + MCP client
├── src/               # React renderer (Chat UI)
├── shared/            # SQLite schema and types
├── mcp-server/        # MCP stdio server
└── scripts/           # Ollama setup (Windows)
```

## GPU acceleration (NVIDIA)

Ollama uses your GPU automatically when drivers work. Check with:

```powershell
nvidia-smi
ollama ps
```

`ollama ps` should **not** show `100% CPU` only — you want GPU or mixed CPU/GPU.

### Setup on this PC

You have an **NVIDIA GeForce GTX 1050 Ti (4 GB VRAM)**.

1. **Reboot Windows** if `nvidia-smi` says *"GPU is lost"* (common after driver issues).
2. Update drivers:
   ```powershell
   npm run setup:gpu
   ```
   Or download from [nvidia.com/drivers](https://www.nvidia.com/en-us/drivers/) → GeForce GTX 1050 Ti → Windows 11.
3. Quit Ollama from the system tray, then start it again.
4. Use the smaller model (fits partial GPU offload):
   ```powershell
   ollama pull gemma4:e2b
   ```
5. Verify: `ollama ps` while a chat is running.

**Note:** `gemma4:e4b` (~10 GB) is larger than 4 GB VRAM, so much of it stays on CPU even with a good GPU. `gemma4:e2b` is the better choice for speed on this card.

## Troubleshooting

**`Failed to initialize ICU` / `U_INVALID_FORMAT_ERROR`**

Electron's `icudtl.dat` is corrupted or locked. Close the app, then run:

```powershell
npm run fix:electron
```

Or fully reset dependencies:

```powershell
Remove-Item -Recurse -Force node_modules
npm install
```

**Ollama not detected** — Install from https://ollama.com/download, restart the app, and ensure the Ollama service is running.

**`412` when pulling gemma4** — Upgrade Ollama to the latest version (0.20+).

**MCP disconnected** — Toggle “Use MCP tools” off/on, or run `npm run mcp:server` to test the server alone.

**better-sqlite3 build errors** — Run `npm run postinstall` after `npm install`.
