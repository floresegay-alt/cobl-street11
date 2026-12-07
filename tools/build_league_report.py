#!/usr/bin/env python3
"""
COBL x Street 11 Weekly League Report Builder
Reads season-stats.json, teams.json, schedule.json, data/game-recaps.json,
and previous data/league-report.json to generate data/league-report.json
matching the automated League News schema.
"""

import html as html_lib
import json
import re
from datetime import datetime, timezone
from pathlib import Path

OFFICIAL = {
    1: "Team 1 - Green",
    2: "Team 2 - Pareng Bay",
    3: "Team 3 - White Kingsmen",
    4: "Team 4 - Blue Lions",
    5: "Team 5 - Orange",
    6: "Team 6 - Red Rebels",
    7: "Team 7 - Team Aurum",
    8: "Team 8 - Greyhounds",
    9: "Team 9 - Kumpadres",
    10: "Team 10 - SAESL - Purple",
    11: "Team 11 - The Champs",
}


def load_json(path: Path, default=None):
    if not path.exists():
        return default
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except Exception:
        return default


def resolve_team(raw: str) -> str:
    s = str(raw or "").strip()
    m = re.search(r"team\s*(\d+)", s, re.I)
    if m and int(m.group(1)) in OFFICIAL:
        return OFFICIAL[int(m.group(1))]
    return s


def esc(s) -> str:
    return html_lib.escape(str("" if s is None else s), quote=True)


def build_report(root: Path) -> dict:
    validation_notes = []

    season_data = load_json(root / "season-stats.json") or load_json(root / "season_stats.json") or {"games": []}
    teams_data = load_json(root / "teams.json") or {"teams": []}
    sched_data = load_json(root / "schedule.json") or {"games": []}
    recaps_data = load_json(root / "data/game-recaps.json") or load_json(root / "game-recaps.json") or {"recaps": []}
    prev_report = load_json(root / "data/league-report.json") or {}

    prev_ranks = {}
    for row in prev_report.get("standings", []):
        if isinstance(row, dict) and row.get("team") and row.get("rank") is not None:
            prev_ranks[resolve_team(row["team"])] = int(row["rank"])
    if not prev_ranks:
        validation_notes.append("Previous week's standings were not available; rank changes default to '–'.")

    # Roster & position lookup
    rosters = {}
    missing_positions = False
    for t in teams_data.get("teams", []) if isinstance(teams_data, dict) else []:
        t_name = resolve_team(t.get("name") or t.get("team") or "")
        for p in t.get("players", []):
            p_name = str(p.get("name") or "").strip()
            pos = str(p.get("position") or p.get("pos") or "").strip() or "N/A"
            if pos == "N/A":
                missing_positions = True
            rosters[(t_name, p_name.lower())] = {
                "team": t_name,
                "name": p_name,
                "number": p.get("number") or p.get("num") or "",
                "position": pos,
            }
    if missing_positions:
        validation_notes.append("Player positions are not listed in teams.json and are marked 'N/A'.")

    raw_games = [g for g in season_data.get("games", []) if str(g.get("status", "final")).lower() == "final"]
    raw_games.sort(key=lambda g: str(g.get("date") or ""))

    if not raw_games:
        validation_notes.append("No final games found in season-stats.json yet.")

    # Compute standings & H2H
    st = {
        name: {
            "team": name, "w": 0, "l": 0, "pf": 0, "pa": 0,
            "results": [], "h2h": {}
        }
        for name in OFFICIAL.values()
    }
    for g in raw_games:
        h = resolve_team(g.get("home"))
        a = resolve_team(g.get("away"))
        hs = int(g.get("homeScore") or 0)
        as_ = int(g.get("awayScore") or 0)
        for t in (h, a):
            if t not in st:
                st[t] = {"team": t, "w": 0, "l": 0, "pf": 0, "pa": 0, "results": [], "h2h": {}}
        st[h]["pf"] += hs
        st[h]["pa"] += as_
        st[a]["pf"] += as_
        st[a]["pa"] += hs
        if hs > as_:
            st[h]["w"] += 1
            st[a]["l"] += 1
            st[h]["results"].append("W")
            st[a]["results"].append("L")
            st[h]["h2h"][a] = st[h]["h2h"].get(a, 0) + 1
            st[a]["h2h"][h] = st[a]["h2h"].get(h, 0) - 1
        elif as_ > hs:
            st[a]["w"] += 1
            st[h]["l"] += 1
            st[a]["results"].append("W")
            st[h]["results"].append("L")
            st[a]["h2h"][h] = st[a]["h2h"].get(h, 0) + 1
            st[h]["h2h"][a] = st[h]["h2h"].get(a, 0) - 1

    def streak_str(res):
        if not res:
            return "–"
        last = res[-1]
        cnt = 0
        for r in reversed(res):
            if r == last:
                cnt += 1
            else:
                break
        return f"{last}{cnt}"

    standings_list = []
    for name, d in st.items():
        gp = d["w"] + d["l"]
        pct = (d["w"] / gp) if gp else 0.0
        standings_list.append({
            "team": name,
            "w": d["w"],
            "l": d["l"],
            "win_pct": round(pct, 3),
            "pf": d["pf"],
            "pa": d["pa"],
            "diff": d["pf"] - d["pa"],
            "streak": streak_str(d["results"]),
            "last_5": "".join(d["results"][-5:]) or "–",
            "_h2h": d["h2h"],
        })

    standings_list.sort(key=lambda r: (-r["win_pct"], -r["w"], -r["diff"], -r["pf"], r["team"]))
    for idx, row in enumerate(standings_list):
        rank = idx + 1
        row["rank"] = rank
        prev = prev_ranks.get(row["team"])
        if prev is None or prev == rank:
            row["rank_change"] = "–"
        elif rank < prev:
            row["rank_change"] = f"▲{prev - rank}"
        else:
            row["rank_change"] = f"▼{rank - prev}"
        row["status"] = "Playoff Seed" if rank <= 4 else ("Playoff Bubble" if rank <= 8 else "Outside Top 8")
        row.pop("_h2h", None)

    # Tally players
    pmap = {}
    for g in raw_games:
        for p in g.get("boxScore", []):
            t_name = resolve_team(p.get("team"))
            p_name = str(p.get("name") or "").strip()
            num = str(p.get("number") or "")
            key = (t_name, num, p_name.lower())
            if key not in pmap:
                rinfo = rosters.get((t_name, p_name.lower()), {})
                pmap[key] = {
                    "team": t_name, "name": p_name, "number": num,
                    "position": rinfo.get("position", "N/A"),
                    "gp": 0, "min": 0, "pts": 0, "reb": 0, "ast": 0,
                    "stl": 0, "blk": 0, "tpm": 0, "eff": 0, "best_game_pts": 0,
                }
            row = pmap[key]
            pts = int(p.get("pts") or 0)
            row["gp"] += 1
            row["min"] += int(p.get("min") or 0)
            row["pts"] += pts
            row["reb"] += int(p.get("reb") or 0)
            row["ast"] += int(p.get("ast") or 0)
            row["stl"] += int(p.get("stl") or 0)
            row["blk"] += int(p.get("blk") or 0)
            row["tpm"] += int(p.get("fgm3") or 0)
            row["eff"] += int(p.get("eff") or 0)
            if pts > row["best_game_pts"]:
                row["best_game_pts"] = pts

    players = []
    for row in pmap.values():
        gp = row["gp"] or 1
        players.append({
            **row,
            "ppg": round(row["pts"] / gp, 1),
            "rpg": round(row["reb"] / gp, 1),
            "apg": round(row["ast"] / gp, 1),
            "spg": round(row["stl"] / gp, 1),
            "bpg": round(row["blk"] / gp, 1),
            "tpm_pg": round(row["tpm"] / gp, 1),
            "eff_pg": round(row["eff"] / gp, 1),
        })

    by_pts = sorted(players, key=lambda x: (-x["ppg"], -x["pts"], x["name"]))
    for i, p in enumerate(by_pts):
        p["scoring_rank"] = i + 1

    def top5(stat_key, pg_key):
        return [
            {
                "rank": i + 1,
                "name": p["name"],
                "team": p["team"],
                "gp": p["gp"],
                "total": p[stat_key],
                "per_game": p[pg_key],
            }
            for i, p in enumerate(sorted(players, key=lambda x: (-x[pg_key], -x[stat_key], x["name"]))[:5])
        ]

    league_leaders = {
        "pts": top5("pts", "ppg"),
        "reb": top5("reb", "rpg"),
        "ast": top5("ast", "apg"),
        "stl": top5("stl", "spg"),
        "blk": top5("blk", "bpg"),
        "tpm": top5("tpm", "tpm_pg"),
    }

    mvp_sorted = sorted(players, key=lambda x: (-x["eff_pg"], -x["ppg"], x["name"]))
    potw = (
        {
            "name": mvp_sorted[0]["name"],
            "team": mvp_sorted[0]["team"],
            "number": mvp_sorted[0]["number"],
            "stat_line": f"{mvp_sorted[0]['ppg']} PPG, {mvp_sorted[0]['rpg']} RPG, {mvp_sorted[0]['apg']} APG, {mvp_sorted[0]['eff_pg']} EFF/G",
            "reason": f"Leads the league in overall efficiency ({mvp_sorted[0]['eff_pg']} EFF/G) across {mvp_sorted[0]['gp']} game(s).",
        }
        if mvp_sorted
        else {"name": "N/A", "team": "N/A", "number": "N/A", "stat_line": "N/A", "reason": "No final games recorded yet."}
    )

    recaps_by_id = {r.get("id"): r for r in recaps_data.get("recaps", []) if isinstance(r, dict)}
    game_recaps = []
    for g in raw_games[-10:]:
        gid = g.get("id")
        r_obj = recaps_by_id.get(gid, {})
        pog = g.get("playerOfTheGame") or {}
        top_perf = f"{pog.get('name')} ({pog.get('pts', 0)} PTS, {pog.get('reb', 0)} REB, {pog.get('ast', 0)} AST)" if pog.get("name") else "N/A"
        recap_txt = r_obj.get("summary") or g.get("recap") or f"{resolve_team(g.get('home'))} and {resolve_team(g.get('away'))} finished {g.get('homeScore')}-{g.get('awayScore')}."
        game_recaps.append({
            "id": gid,
            "date": g.get("date") or "",
            "home": resolve_team(g.get("home")),
            "away": resolve_team(g.get("away")),
            "homeScore": int(g.get("homeScore") or 0),
            "awayScore": int(g.get("awayScore") or 0),
            "top_performer": top_perf,
            "turning_point": r_obj.get("turningPoint") or "See box score and play-by-play logs.",
            "recap": recap_txt,
        })

    team_players_map = {}
    for p in players:
        team_players_map.setdefault(p["team"], []).append(p)

    team_reports = []
    for row in standings_list:
        tname = row["team"]
        tplayers = sorted(team_players_map.get(tname, []), key=lambda x: (-x["eff_pg"], -x["ppg"]))
        kp = f"{tplayers[0]['name']} ({tplayers[0]['ppg']} PPG, {tplayers[0]['eff_pg']} EFF/G)" if tplayers else "N/A"
        gp = row["w"] + row["l"]
        status_txt = (
            f"{tname} stands at {row['w']}-{row['l']} (diff {row['diff']:+d}, streak {row['streak']})."
            if gp else f"{tname} has not tipped off yet in Season 3."
        )
        team_reports.append({
            "team": tname,
            "record": f"{row['w']}-{row['l']}",
            "status": status_txt,
            "key_player": kp,
            "outlook": "Strong playoff position." if row["rank"] <= 4 and gp else ("In the postseason mix." if gp else "Awaiting opening tip-off."),
        })

    power_rankings = [
        {
            "rank": row["rank"],
            "team": row["team"],
            "record": f"{row['w']}-{row['l']}",
            "justification": (
                f"{row['w']}-{row['l']} record with {row['diff']:+d} point differential ({row['pf']} PF / {row['pa']} PA)."
                if (row["w"] + row["l"]) else "Pre-season baseline ranking pending opening tip-off."
            ),
        }
        for row in standings_list
    ]

    upcoming = [
        g for g in (sched_data.get("games", []) if isinstance(sched_data, dict) else [])
        if str(g.get("status", "")).lower() != "final" and not g.get("homeScore")
    ][:3]
    st_map = {r["team"]: r for r in standings_list}
    looking_ahead = []
    for g in upcoming:
        h = resolve_team(g.get("home"))
        a = resolve_team(g.get("away"))
        hs = st_map.get(h, {"w": 0, "l": 0, "diff": 0})
        as_ = st_map.get(a, {"w": 0, "l": 0, "diff": 0})
        looking_ahead.append({
            "date": g.get("date") or "",
            "time": g.get("time") or "",
            "matchup": f"{h} vs {a}",
            "key_matchup": f"{h} ({hs['w']}-{hs['l']}) vs {a} ({as_['w']}-{as_['l']})",
            "prediction": "Evenly matched" if hs["diff"] == as_["diff"] else (f"Edge to {h}" if hs["diff"] > as_["diff"] else f"Edge to {a}"),
        })

    if raw_games:
        leader_team = standings_list[0]
        headline = f"{leader_team['team']} ({leader_team['w']}-{leader_team['l']}) Sets Season 3 Pace Across {len(raw_games)} Completed Game(s)"
        summary = (
            f"Through {len(raw_games)} official Season 3 game(s), {leader_team['team']} leads the standings at {leader_team['w']}-{leader_team['l']} "
            f"with a {leader_team['diff']:+d} point differential. "
            + (f"{potw['name']} ({potw['team']}) headlines individual efficiency at {potw['stat_line']}." if potw["name"] != "N/A" else "")
        ).strip()
    else:
        headline = "COBL x Street 11 Season 3 Tip-Off Watch"
        summary = "Season 3 rosters and schedules are locked in. Official game recaps, recalculated standings, and league leaders will populate automatically as soon as the first box scores are recorded."

    player_table = [
        {
            "team": p["team"], "name": p["name"], "position": p["position"],
            "gp": p["gp"], "ppg": p["ppg"], "rpg": p["rpg"], "apg": p["apg"], "scoring_rank": p["scoring_rank"],
        }
        for p in sorted(players, key=lambda x: (x["team"], x["scoring_rank"]))
    ]

    awards_trends = [
        f"MVP Race Top 5: " + (", ".join(f"#{i+1} {p['name']} ({p['eff_pg']} EFF/G)" for i, p in enumerate(mvp_sorted[:5])) if mvp_sorted else "Pending opening games.")
    ]

    risers_fallers = {
        "risers": [r["team"] for r in standings_list if r["rank_change"].startswith("▲")][:3],
        "fallers": [r["team"] for r in standings_list if r["rank_change"].startswith("▼")][:3],
    }

    # Build clean website_html (no inline scripts)
    standings_rows_html = "".join(
        f"<tr><td>{r['rank']}</td><td>{esc(r['team'])}</td><td>{r['w']}</td><td>{r['l']}</td>"
        f"<td>{r['win_pct']:.3f}</td><td>{r['pf']}</td><td>{r['pa']}</td><td>{r['diff']:+d}</td>"
        f"<td>{esc(r['streak'])}</td><td>{esc(r['rank_change'])}</td><td>{esc(r['status'])}</td></tr>"
        for r in standings_list
    )
    recaps_html = "".join(
        f"<p><b>{esc(gr['home'])} {gr['homeScore']} – {gr['awayScore']} {esc(gr['away'])}</b> ({esc(gr['date'])}): {esc(gr['recap'])} Top performer: {esc(gr['top_performer'])}.</p>"
        for gr in reversed(game_recaps)
    ) or "<p>No completed games recorded yet.</p>"

    website_html = (
        f"<h2>{esc(headline)}</h2>"
        f"<p>{esc(summary)}</p>"
        f"<h3>Game Recaps</h3>{recaps_html}"
        f"<h3>Standings</h3>"
        f"<table><thead><tr><th>#</th><th>Team</th><th>W</th><th>L</th><th>Win%</th><th>PF</th><th>PA</th><th>Diff</th><th>Streak</th><th>Chg</th><th>Status</th></tr></thead>"
        f"<tbody>{standings_rows_html}</tbody></table>"
        f"<h3>Player of the Week</h3>"
        f"<p><b>{esc(potw['name'])}</b> ({esc(potw['team'])}) — {esc(potw['stat_line'])}. {esc(potw['reason'])}</p>"
    )

    return {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "games_count": len(raw_games),
        "headline": headline,
        "summary": summary,
        "game_recaps": game_recaps,
        "standings": standings_list,
        "team_reports": team_reports,
        "player_of_the_week": potw,
        "league_leaders": league_leaders,
        "player_table": player_table,
        "risers_fallers": risers_fallers,
        "power_rankings": power_rankings,
        "awards_trends": awards_trends,
        "looking_ahead": looking_ahead,
        "validation_notes": validation_notes,
        "website_html": website_html,
    }


if __name__ == "__main__":
    root = Path(__file__).resolve().parent.parent
    report = build_report(root)
    out_path = root / "data" / "league-report.json"
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(report, indent=2, ensure_ascii=False), encoding="utf-8")
    print(f"Wrote {out_path} ({report['games_count']} games)")
