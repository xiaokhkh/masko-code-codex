# Codex Bridge for Masko Code

This bridge adapts Codex rollout events (`~/.codex/sessions/**/*.jsonl`) into Masko hook events and posts them to `http://localhost:49152/hook`.

The implementation is based on the Codex watcher approach from `agent-paperclip` and keeps the same core ideas:

- tail JSONL incrementally
- auto-detect new `rollout-*.jsonl` files
- map Codex event types to UI-friendly runtime states

## Quick Start

1. Launch `masko-code`.
2. Install bridge dependencies:

```bash
cd codex-bridge
npm install
```

3. Start the bridge:

```bash
npm start
```

Optional debug logging:

```bash
BRIDGE_DEBUG=1 npm start
```

If your Masko hook server is on another port:

```bash
MASKO_HOOK_URL=http://localhost:50000/hook npm start
```

## Event Mapping

- `session_meta` -> `SessionStart`
- `event_msg.task_started` -> `UserPromptSubmit`
- `response_item.function_call` -> `PreToolUse`
- `response_item.function_call_output` -> `PostToolUse`
- `response_item.message (final_answer)` -> `Stop`
- `event_msg.task_complete` -> `TaskCompleted`, `SessionEnd`

## Attribution

This bridge references and adapts the Codex watcher design from:

- https://github.com/fredruss/agent-paperclip
