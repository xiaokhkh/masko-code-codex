"use strict";

function truncateText(text, maxLength = 80) {
  if (!text || typeof text !== "string") return "";
  if (text.length <= maxLength) return text;
  const truncated = text.slice(0, maxLength);
  const lastSpace = truncated.lastIndexOf(" ");
  if (lastSpace > maxLength * 0.6) return `${truncated.slice(0, lastSpace)}...`;
  return `${truncated}...`;
}

function commandNameFromArgs(rawArgs) {
  try {
    const args = typeof rawArgs === "string" ? JSON.parse(rawArgs) : rawArgs;
    if (args && typeof args.cmd === "string" && args.cmd.trim()) {
      return args.cmd.trim().split(/\s+/)[0];
    }
  } catch {
    // Ignore parse errors.
  }
  return null;
}

function mapFunctionCall(payload) {
  const toolName = payload?.name || "tool";

  if (toolName === "exec_command" || toolName === "shell_command") {
    const cmd = commandNameFromArgs(payload.arguments);
    const actionLabel = cmd || "command";

    try {
      const args = typeof payload.arguments === "string" ? JSON.parse(payload.arguments) : payload.arguments;
      if (args?.sandbox_permissions === "require_escalated") {
        return [{
          hook_event_name: "Notification",
          title: "Codex approval needed",
          message: `Awaiting approval for ${actionLabel}`
        }];
      }
    } catch {
      // Ignore parse errors.
    }

    return [{
      hook_event_name: "PreToolUse",
      tool_name: actionLabel,
      message: `Running ${actionLabel}`
    }];
  }

  if (toolName === "apply_patch") {
    return [{ hook_event_name: "PreToolUse", tool_name: "apply_patch", message: "Editing files" }];
  }

  return [{ hook_event_name: "PreToolUse", tool_name: toolName, message: `Using ${toolName}` }];
}

function mapResponseItem(payload) {
  switch (payload?.type) {
    case "function_call":
      return mapFunctionCall(payload);

    case "custom_tool_call":
      return [{
        hook_event_name: "PreToolUse",
        tool_name: payload.name || "custom_tool",
        message: `Using ${payload.name || "custom tool"}`
      }];

    case "function_call_output":
    case "custom_tool_call_output":
      return [{ hook_event_name: "PostToolUse" }];

    case "message":
      if (payload.role === "assistant" && payload.phase === "final_answer") {
        return [{ hook_event_name: "Stop", message: "Codex finished responding" }];
      }
      if (payload.role === "assistant") {
        return [{ hook_event_name: "UserPromptSubmit", message: "Codex is responding" }];
      }
      return [];

    default:
      return [];
  }
}

function mapEventMsg(payload) {
  switch (payload?.type) {
    case "task_started":
      return [{ hook_event_name: "UserPromptSubmit", message: "Codex started a task" }];

    case "task_complete":
      return [
        { hook_event_name: "TaskCompleted", message: "Codex completed the task" },
        { hook_event_name: "SessionEnd", reason: "task_complete" }
      ];

    case "user_message":
      return [{ hook_event_name: "UserPromptSubmit", message: "New user prompt" }];

    case "agent_reasoning":
      return [{
        hook_event_name: "UserPromptSubmit",
        message: `Reasoning: ${truncateText(payload.text || "thinking")}`
      }];

    case "agent_message":
      return [{ hook_event_name: "UserPromptSubmit", message: "Codex replied" }];

    default:
      return [];
  }
}

function mapCodexToMaskoEvents(entry) {
  switch (entry?.type) {
    case "session_meta":
      return [{ hook_event_name: "SessionStart", message: "Codex session started" }];

    case "event_msg":
      return mapEventMsg(entry.payload);

    case "response_item":
      return mapResponseItem(entry.payload);

    default:
      return [];
  }
}

module.exports = {
  mapCodexToMaskoEvents
};
