#!/usr/bin/env python3
"""Archive a completed season's stats into data/player-history.json for multi-season player profiles."""
import json, sys, pathlib

def main():
    season_label = sys.argv[1] if len(sys.argv) > 1 else "Season 3"
    root = pathlib.Path(__file__).resolve().parent.parent
    stats_file = root / "data" / "season-stats.json"
    hist_file = root / "data" / "player-history.json"
    if not stats_file.exists():
        print("No data/season-stats.json found; nothing to archive.")
        return
    stats = json.loads(stats_file.read_text(encoding="utf-8"))
    hist = json.loads(hist_file.read_text(encoding="utf-8")) if hist_file.exists() else {"seasons": [], "players": {}}
    if season_label not in hist["seasons"]:
        hist["seasons"].append(season_label)
    for row in stats.get("players", []):
        key = row.get("name", "").strip().lower()
        if not key:
            continue
        gp = row.get("gp", 0) or 0
        if gp == 0:
            continue
        entry = {
            "season": season_label,
            "team": row.get("team", ""),
            "number": row.get("number", ""),
            "gp": gp,
            "ppg": round((row.get("pts", 0) or 0) / gp, 1),
            "rpg": round((row.get("reb", 0) or 0) / gp, 1),
            "apg": round((row.get("ast", 0) or 0) / gp, 1),
            "eff": row.get("eff", 0) or 0
        }
        plist = hist["players"].setdefault(key, [])
        plist = [x for x in plist if x.get("season") != season_label]
        plist.append(entry)
        hist["players"][key] = plist
    hist_file.write_text(json.dumps(hist, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"Archived {season_label} into {hist_file}")

if __name__ == "__main__":
    main()
