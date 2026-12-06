"""Local-only own-alliance scan model; no CloudClient or message transport."""
from __future__ import annotations
import json
from datetime import datetime, timezone, timedelta
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit

ALLIANCE_ID = "0beb659cf5274a96952d91401ae41698"
METRICS = ("power", "playerMaxPower", "buildingPower", "sciencePower", "armyPower", "heroPower", "tankPower", "migratePower", "armyKill")

def game_sunday(timestamp: str) -> bool:
    at = datetime.fromisoformat(timestamp.replace("Z", "+00:00")).astimezone(timezone.utc)
    return (at - timedelta(hours=26)).weekday() == 6


def is_36c_sync_endpoint(endpoint: str) -> bool:
    parsed = urlsplit(endpoint)
    return parsed.scheme == "https" and parsed.netloc == "36c.state261.app" and parsed.path == "/api/sync" and not (parsed.query or parsed.fragment)


def cloud_roster(snapshot: dict) -> dict:
    on_sunday = game_sunday(snapshot["rosterObservedAt"])
    return {
        "dataset": "own_alliance_roster",
        "schemaVersion": 1,
        "source": "al.rank",
        "allianceId": snapshot["configuredAllianceId"],
        "rosterObservedAt": snapshot["rosterObservedAt"],
        "capturedAt": snapshot["capturedAt"],
        "members": [
            {"uid": row["uid"], "name": row["name"],
             "metrics": row["metrics"] if on_sunday and not row["membershipMismatch"] else {}}
            for row in snapshot["members"]
        ],
    }

def metric(value: Any) -> int | None:
    if isinstance(value, bool) or value is None or value == "":
        return None
    try:
        n = int(value)
        return n if n >= 0 and str(value).strip().isdigit() else None
    except (ValueError, TypeError, OverflowError):
        return None

def roster_members(payload: Any, alliance_id: str) -> list[dict]:
    if not isinstance(payload, dict) or payload.get("allianceId") != alliance_id:
        raise ValueError("Roster alliance ID did not match the configured alliance.")
    rows = payload.get("list")
    if not isinstance(rows, list) or not rows:
        raise ValueError("No usable roster; previous observations remain unchanged.")
    members: dict[str, dict] = {}
    for row in rows:
        if not isinstance(row, dict) or not isinstance(row.get("uid"), str) or not row["uid"].isdigit():
            raise ValueError("Malformed roster member UID; roster rejected.")
        uid = row["uid"]
        if uid in members and members[uid] != row:
            raise ValueError("Conflicting duplicate member UID.")
        members[uid] = row
    return list(members.values())

def usable_profile(uid: str, payload: Any) -> bool:
    return isinstance(payload, dict) and payload.get("uid") == uid and any(payload.get(k) is not None for k in ("name", "power", "baseLevel", "vipLevel"))

def observation(alliance_id: str, captured_at: str, members: list[dict], profiles: dict[str, dict]) -> dict:
    rows = []
    for member in members:
        uid = member["uid"]
        envelope = profiles.get(uid, {})
        profile = envelope.get("profile") if envelope.get("status") == "found" else None
        profile = profile if isinstance(profile, dict) else {}
        mismatch = "allianceId" in profile and profile["allianceId"] != alliance_id
        rows.append({"uid": uid, "name": profile.get("name") if isinstance(profile.get("name"),str) and profile["name"] else str(member.get("name") or uid),
            "allianceRole": member.get("rank"), "rosterPower": metric(member.get("power")),
            "roster": member, "profile": profile or None, "profileStatus": envelope.get("status", "not_requested"),
            "profileObservedAt": envelope.get("responseAt"), "membershipMismatch": mismatch,
            "metrics": {key: metric(profile.get(key)) for key in METRICS}})
    ranked = sorted((r for r in rows if r["metrics"]["migratePower"] is not None and not r["membershipMismatch"]), key=lambda r: (-r["metrics"]["migratePower"], r["uid"]))
    last, rank = None, 0
    for i, row in enumerate(ranked, 1):
        if row["metrics"]["migratePower"] != last:
            rank = i
        last = row["metrics"]["migratePower"]
        row["migrationPosition"] = rank
    return {"dataset": "own_alliance_power", "schemaVersion": 1, "configuredAllianceId": alliance_id,
        "capturedAt": captured_at, "localOnly": True, "rosterCompleteness": "unverified", "members": rows,
        "coverage": {"roster": len(rows), "profiles": sum(r["profileStatus"] == "found" for r in rows),
                     "migrationPower": len(ranked), "membershipMismatches": sum(r["membershipMismatch"] for r in rows)}}

def with_history(current: dict, prior: list[dict]) -> dict:
    now = datetime.fromisoformat(current["capturedAt"].replace("Z", "+00:00"))
    valid = []
    for snap in prior:
        if snap.get("dataset") != "own_alliance_power" or snap.get("configuredAllianceId") != current["configuredAllianceId"]:
            continue
        try:
            at = datetime.fromisoformat(snap["capturedAt"].replace("Z", "+00:00"))
            if now-timedelta(days=28) <= at < now:
                valid.append((at,snap))
        except (KeyError, ValueError, TypeError):
            continue
    current["rosterChanges"] = {"newlyObserved": [], "unseenInLatestRoster": [], "absenceIsConfirmedDeparture": False}
    if valid:
        at,previous=max(valid,key=lambda item:item[0])
        old_uids={r["uid"] for r in previous.get("members",[])}
        current_uids={r["uid"] for r in current["members"]}
        current["rosterChanges"].update(baselineAt=at.isoformat(),newlyObserved=sorted(current_uids-old_uids),unseenInLatestRoster=sorted(old_uids-current_uids))
    history = []
    for week in range(1,5):
        target = now-timedelta(days=7*week)
        choices = [(at,s) for at,s in valid if abs(at-target) <= timedelta(days=3.5)]
        if not choices:
            continue
        at, snap = min(choices,key=lambda item:abs(item[0]-target))
        old = {r["uid"]: r for r in snap.get("members",[])}
        deltas = {}
        for row in current["members"]:
            before = old.get(row["uid"])
            if before is None or row["membershipMismatch"] or before.get("membershipMismatch"):
                continue
            deltas[row["uid"]] = {k: row["metrics"][k]-before["metrics"][k]
                for k in METRICS if row["metrics"][k] is not None and before.get("metrics",{}).get(k) is not None}
        history.append({"weeksAgo": week, "baselineAt": at.isoformat(), "metricDeltas": deltas})
    current["historyComparisons"] = history
    return current

def write_exports(folder: Path, snapshot: dict, profiles: dict[str, dict], roster: dict) -> None:
    folder.mkdir(parents=True,exist_ok=True)
    for name, data in (("alliance-power.json",snapshot),("alliance-members.json",roster),
                       ("activation-recipients.json",{"dataset":"activation_recipient_candidates","configuredAllianceId":snapshot["configuredAllianceId"],"capturedAt":snapshot["capturedAt"],"requiresReview":True,"recipients":[{"uid":r["uid"],"name":r["name"]} for r in snapshot["members"] if not r["membershipMismatch"]]})):
        (folder/name).write_text(json.dumps(data,ensure_ascii=False,indent=2),encoding="utf-8")
    (folder/"member-uids.txt").write_text("\n".join(r["uid"] for r in snapshot["members"])+"\n",encoding="utf-8")
    (folder/"player-profiles.jsonl").write_text("".join(json.dumps(profiles.get(r["uid"],{"requestedUid":r["uid"],"status":"not_requested","attempts":0,"profile":None}),ensure_ascii=False)+"\n" for r in snapshot["members"]),encoding="utf-8")

def import_mining_jsonl(path: Path, alliance_id: str) -> tuple[dict, dict, dict]:
    """Stream exact-alliance records only; unrelated states never enter the export."""
    selected: dict[str, dict] = {}
    with path.open(encoding="utf-8-sig") as stream:
        for line in stream:
            if not line.strip():
                continue
            record=json.loads(line)
            if not isinstance(record,dict) or record.get("alliance_id")!=alliance_id:
                continue
            uid=record.get("uid")
            if not isinstance(uid,str) or not uid.isdigit():
                raise ValueError("Invalid exact UID in mining import.")
            at=record.get("minedAt")
            if not isinstance(at,str):
                raise ValueError("Mining import lacks observation time.")
            datetime.fromisoformat(at.replace("Z","+00:00"))
            previous=selected.get(uid)
            if previous is None or at>previous["minedAt"]:
                selected[uid]=record
    if not selected:
        raise ValueError("No records matched the configured alliance ID.")
    roster={"allianceId":alliance_id,"list":[{"uid":uid,"name":r.get("name"),"rank":r.get("member_role"),"power":r.get("member_list_power")} for uid,r in selected.items()]}
    members=roster_members(roster,alliance_id)
    profiles={uid:{"lookupCommand":"get.new.user.info","requestedUid":uid,"status":"found" if usable_profile(uid,r) else "incomplete_response","attempts":0,"requestedAt":r["minedAt"],"responseAt":r["minedAt"],"profile":r} for uid,r in selected.items()}
    snapshot=observation(alliance_id,max(r["minedAt"] for r in selected.values()),members,profiles)
    snapshot["captureKind"]="mining_import"
    snapshot["sourceFile"]=path.name
    return snapshot, profiles, roster

def build_message_plan(snapshot: dict, links: dict[str,str], template: str) -> dict:
    """Prepare drafts only after real per-player activation links exist."""
    recipients=[r for r in snapshot["members"] if not r["membershipMismatch"]]
    messages=[]
    used_links=set()
    for row in recipients:
        link=links.get(row["uid"])
        if not isinstance(link,str) or not link.startswith("https://36c.state261.app/"):
            raise ValueError("A valid per-player 36C activation link is required for every recipient.")
        if link in used_links:
            raise ValueError("Activation links must be unique per player.")
        used_links.add(link)
        body=template.format(name=row["name"],first_name=row["name"].split()[0] if row["name"].split() else row["name"],activation_link=link)
        if link not in body:
            raise ValueError("Each activation message must include its activation link.")
        if not body.strip():
            raise ValueError("Message body is empty.")
        messages.append({"uid":row["uid"],"body":body})
    plan={"version":1,"messages":messages}
    if len(messages)>1000 or len(json.dumps(plan,ensure_ascii=False).encode("utf-8"))>2000000:
        raise ValueError("Message plan exceeds the messaging tool's limits.")
    return plan
