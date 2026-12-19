#!/bin/sh
# SessionStart: mcp_tool hooks don't run at launch, so this plain command hook
# gives Claude the session id that report_task_outcome uses to find the run.
input=$(cat)
sid=$(printf '%s' "$input" | sed -n 's/.*"session_id"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' | head -n 1)
if [ -n "$sid" ]; then
  echo "agenttimeline session id: $sid. When you call report_task_outcome, pass it as session_id."
fi
exit 0
