from __future__ import annotations

from collections import Counter
from typing import Any

DIRECT_DUEL_MODES = ("previous", "current", "context", "both", "explore", "sync", "glory", "ruler", "all-events", "glory-history")
DIRECT_DUEL_CONTEXT_COMMANDS = (
    "get.alliance.duel.season.info",
    "get.alliance.duel.group.info",
    "al.battle.week.result.info",
)
DIRECT_DUEL_REQUIRED_SYNC_RANK_LABELS = {
    "current_day_combined",
    "weekly_combined",
    "weekly_own_alliance",
}


def expected_commands(mode: str) -> Counter[str]:
    selected = str(mode or "previous").lower()
    if selected not in DIRECT_DUEL_MODES:
        raise ValueError(f"Unsupported Direct Duel mode: {selected}")
    commands = Counter(DIRECT_DUEL_CONTEXT_COMMANDS)
    if selected in {"current", "previous"}:
        commands["al.battle.rank.info"] += 1
    elif selected == "both":
        commands["al.battle.rank.info"] += 2
    elif selected == "sync":
        # Complete current Duel pull: type 0 current day, type 1 weekly combined,
        # type 2 own-alliance weekly, and type 3 completed-day history.
        commands["al.battle.rank.info"] += 4
    elif selected == "glory":
        commands = Counter({"alliance.declare.war.personal.rank": 1})
    elif selected == "glory-history":
        commands = Counter({"domain.al.his": 1})
    elif selected == "ruler":
        commands = Counter({"server.battle.user.score.rank": 1, "al.rank": 1})
    elif selected == "all-events":
        commands["al.battle.rank.info"] += 4
        commands["alliance.declare.war.personal.rank"] = 1
        commands["server.battle.user.score.rank"] = 1
        commands["al.rank"] = 1
    elif selected == "explore":
        # Explorer sends 21 bounded read-only requests. Some experimental
        # argument shapes may be ignored or may not receive a response, so the
        # UI packages on a timed grace period rather than requiring these counts.
        commands["get.alliance.duel.group.info"] = 2
        commands["al.battle.week.result.info"] = 3
        commands["al.battle.rank.info"] = 15
    return commands


def probe_complete(mode: str, observed: Counter[str]) -> bool:
    wanted = expected_commands(mode)
    return all(int(observed.get(command, 0)) >= count for command, count in wanted.items())


def validate_sync_summary(summary: dict[str, Any]) -> tuple[bool, list[str]]:
    """Require every normalized dataset needed for a safe current-week cloud sync.

    completed_days is intentionally optional because on the first active Duel day
    the type-3 request can legitimately contain no completed-day player rows.
    probe_complete() still requires the type-3 server response before validation.
    """
    quality = summary.get("captureQuality") if isinstance(summary, dict) else None
    quality = quality if isinstance(quality, dict) else {}
    captured = {str(value) for value in (quality.get("rankTypesCaptured") or [])}
    datasets = {
        str(row.get("dataset") or "")
        for row in (summary.get("datasets") or [])
        if isinstance(row, dict)
    }
    missing: list[str] = []

    for label in sorted(DIRECT_DUEL_REQUIRED_SYNC_RANK_LABELS):
        if label not in captured:
            missing.append(label)
    if not bool(quality.get("officialResultsCaptured")):
        missing.append("official_daily_results")
    if not bool(quality.get("seasonCaptured")):
        missing.append("season_context")
    if "alliance_duel_group" not in datasets:
        missing.append("duel_group_context")
    return (not missing, missing)


def _find_key(value: Any, key: str) -> Any:
    if isinstance(value, dict):
        if key in value:
            return value[key]
        for child in value.values():
            found = _find_key(child, key)
            if found is not None:
                return found
    elif isinstance(value, list):
        for child in value:
            found = _find_key(child, key)
            if found is not None:
                return found
    return None


def _flatten_player_rows(value: Any) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    if isinstance(value, dict):
        if any(key in value for key in ("uid", "name", "score", "aid")):
            rows.append(value)
        else:
            for child in value.values():
                rows.extend(_flatten_player_rows(child))
    elif isinstance(value, list):
        for child in value:
            rows.extend(_flatten_player_rows(child))
    return rows


def summarize_response(command: str, decoded: Any) -> str:
    command = str(command or "")
    if command == "al.battle.rank.info":
        source = _find_key(decoded, "rankInfo")
        if source is None:
            source = _find_key(decoded, "rankInfos")
        rows = _flatten_player_rows(source)
        own = sum(1 for row in rows if str(row.get("abbr") or row.get("allianceAbbr") or "").strip().upper() == "36C"
                  and str(row.get("serverId") or "261") == "261")
        rank_type = _find_key(decoded, "type")
        day_groups = len(source) if isinstance(source, list) and source and isinstance(source[0], list) else 0
        extra = f", {day_groups} day group(s)" if day_groups else ""
        return f"ranking type {rank_type}: {len(rows)} player row(s), {own} 36C row(s){extra}"

    if command == "get.alliance.duel.season.info":
        current = _find_key(decoded, "duelInfo")
        previous = _find_key(decoded, "lastDuelInfo")
        current_group = current.get("group") if isinstance(current, dict) else ""
        previous_group = previous.get("group") if isinstance(previous, dict) else ""
        return f"season context: current={current_group or '—'}, previous={previous_group or '—'}"

    if command == "get.alliance.duel.group.info":
        rows = _find_key(decoded, "groupInfos")
        count = len(rows) if isinstance(rows, list) else 0
        return f"duel group context: {count} alliance row(s)"

    if command == "al.battle.week.result.info":
        rows = _find_key(decoded, "resultArray")
        count = len(rows) if isinstance(rows, list) else 0
        start = _find_key(decoded, "startTime")
        return f"week results: start={start or '—'}, {count} day result(s)"

    return command or "unknown response"
