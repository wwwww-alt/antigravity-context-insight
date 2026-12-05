from __future__ import annotations

import os
from pathlib import Path

from mcp.server.mcpserver import MCPServer
from mcp.types import CallToolResult, TextContent

import analytics

PLUGIN_ROOT = Path(__file__).resolve().parent
APP_HTML_PATH = Path(os.environ.get("AGY_CONTEXT_APP_HTML", str(PLUGIN_ROOT / "ui" / "app.html")))
APP_URI = "ui://agy-context/app.html"

mcp = MCPServer("agy-context")

PANE_META = {
    "ui": {"resourceUri": APP_URI},
    "com.google.antigravity/ui": {
        "entrypoints": [
            {"type": "aux_pane", "title": "Context Insight"},
            {"type": "global", "title": "Context Insight"},
        ]
    },
}

APP_ONLY_META = {"ui": {"visibility": ["app"]}}


@mcp.resource(
    APP_URI,
    name="Context Insight UI",
    mime_type="text/html;profile=mcp-app",
    meta={"ui": {"prefersBorder": False}},
)
def context_insight_html() -> str:
    if not APP_HTML_PATH.is_file():
        return "<!doctype html><html><body><p>Context Insight UI bundle missing.</p></body></html>"
    return APP_HTML_PATH.read_text(encoding="utf-8")


def _trim_session_for_transport(s: dict, *, inline_body_tail: int = 180, keep_cmd_output: bool = True) -> dict:
    trimmed = {**s}
    items = s.get("browserItems", [])
    cutoff = max(0, len(items) - inline_body_tail)
    out_items = []
    for i, item in enumerate(items):
        if i < cutoff:
            slim = {k: v for k, v in item.items() if k not in ("content", "thinking", "answer")}
            slim["bodyTrimmed"] = True
            out_items.append(slim)
        else:
            out_items.append(item)
    trimmed["browserItems"] = out_items
    if not keep_cmd_output:
        trimmed["commands"] = [
            {k: v for k, v in c.items() if k != "outputPreview"}
            for c in s.get("commands", [])
        ]
    return trimmed


@mcp.tool(
    name="open_context_insight",
    title="Context Insight",
    description=(
        "Open the interactive Antigravity Context Insight dashboard (adapted from dsh-context) "
        "to inspect context composition, token evolution, cache hit rate, file/command activity, "
        "cross-session insights, and multi-agent Fleet collaboration."
    ),
    meta=PANE_META,
)
def open_context_insight(conversation_id: str = "", tab: str = "context") -> CallToolResult:
    valid_tab = tab if tab in ("insights", "context", "fleet") else "context"
    payload = analytics.get_session_payload(conversation_id=conversation_id)
    insights = analytics.get_insights_payload(range_key="30d")

    # Keep initial trajectory payload compact (<1 MiB); full browser item bodies fetched on demand
    if payload.get("ok") and payload.get("session"):
        s = payload["session"]
        st = s["stats"]
        summary = (
            f"Opened Context Insight ({valid_tab}) for '{s['title']}' ({s['conversationId'][:8]}): "
            f"current context {st['currentContext']:,} tokens ({s['occupancyPct']}%), "
            f"cache hit {st['cacheHitRate']}%, {st['modelSteps']} model steps, "
            f"{st['toolCalls']} tool calls, {st['subagentCount']} subagents."
        )
        lite_session = _trim_session_for_transport(s, inline_body_tail=40, keep_cmd_output=False)
        structured = {
            "ok": True,
            "initialTab": valid_tab,
            "session": lite_session,
            "fleet": payload["fleet"],
            "sessions": payload["sessions"],
            "insights": insights,
        }
    else:
        summary = "Opened Context Insight (no transcripts found yet)."
        structured = {
            "ok": False,
            "initialTab": "insights",
            "error": payload.get("error", "No sessions found"),
            "sessions": [],
            "insights": insights,
        }

    return CallToolResult(
        content=[TextContent(type="text", text=summary)],
        structured_content=structured,
    )


@mcp.tool(name="app_get_session", meta=APP_ONLY_META)
def app_get_session(conversation_id: str = "") -> CallToolResult:
    payload = analytics.get_session_payload(conversation_id=conversation_id)
    if payload.get("ok") and payload.get("session"):
        payload = {
            **payload,
            "session": _trim_session_for_transport(payload["session"], inline_body_tail=200, keep_cmd_output=True),
        }
    return CallToolResult(
        content=[TextContent(type="text", text="Session loaded")],
        structured_content=payload,
    )


@mcp.tool(name="app_get_browser_item", meta=APP_ONLY_META)
def app_get_browser_item(conversation_id: str, item_id: str) -> CallToolResult:
    payload = analytics.get_browser_item_detail(conversation_id=conversation_id, item_id=item_id)
    return CallToolResult(
        content=[TextContent(type="text", text="Browser item loaded")],
        structured_content=payload,
    )


@mcp.tool(name="app_get_insights", meta=APP_ONLY_META)
def app_get_insights(range_key: str = "30d", day_filter: str = "") -> CallToolResult:
    payload = analytics.get_insights_payload(range_key=range_key, day_filter=day_filter)
    return CallToolResult(
        content=[TextContent(type="text", text="Insights loaded")],
        structured_content=payload,
    )


@mcp.tool(name="app_get_fleet", meta=APP_ONLY_META)
def app_get_fleet(conversation_id: str = "") -> CallToolResult:
    sess = analytics.get_session_payload(conversation_id=conversation_id)
    fleet = sess.get("fleet") if sess.get("ok") else {"members": [], "edges": [], "timeline": []}
    return CallToolResult(
        content=[TextContent(type="text", text="Fleet loaded")],
        structured_content={"ok": True, "fleet": fleet},
    )


if __name__ == "__main__":
    mcp.run(transport="stdio")
