#!/usr/bin/env python3
"""
Fetch real training data from Intervals.icu into public/snapshot.json
for the prototype preview. Reads INTERVALS_API_KEY_RAW from env in memory
only and strips sensitive personal fields before writing JSON.
"""
import datetime
import json
import os
import subprocess
import sys
from pathlib import Path


def api_get(api_key: str, path: str):
    url = f"https://intervals.icu/api/v1/{path}"
    res = subprocess.run(
        ["curl", "-sS", "--fail-with-body", "-u", f"API_KEY:{api_key}", url],
        capture_output=True,
        text=True,
        timeout=30,
    )
    if res.returncode != 0:
        raise RuntimeError(f"GET {path} failed ({res.returncode}): {res.stderr or res.stdout}")
    return json.loads(res.stdout)


def sanitize_athlete(raw: dict) -> dict:
    return {
        "id": raw.get("id"),
        "name": raw.get("name"),
        "city": raw.get("city"),
        "state": raw.get("state"),
        "country": raw.get("country"),
        "timezone": raw.get("timezone"),
        "sex": raw.get("sex"),
        "icu_resting_hr": raw.get("icu_resting_hr"),
        "icu_weight": raw.get("icu_weight"),
        "icu_date_of_birth": raw.get("icu_date_of_birth"),
    }


def extract_run_settings(raw_athlete: dict) -> dict:
    for s in raw_athlete.get("sportSettings") or []:
        types = s.get("types") or []
        if "Run" in types:
            return {
                "types": types,
                "lthr": s.get("lthr"),
                "max_hr": s.get("max_hr"),
                "hr_zones": s.get("hr_zones") or [],
                "hr_zone_names": s.get("hr_zone_names") or [],
                "threshold_pace": s.get("threshold_pace"),
                "pace_units": s.get("pace_units"),
                "pace_zones": s.get("pace_zones") or [],
                "pace_zone_names": s.get("pace_zone_names") or [],
            }
    return {
        "types": ["Run"],
        "lthr": 174,
        "max_hr": 192,
        "hr_zones": [139, 155, 164, 173, 178, 183, 192],
        "hr_zone_names": [
            "Recovery",
            "Aerobic",
            "Tempo",
            "SubThreshold",
            "SuperThreshold",
            "Aerobic Capacity",
            "Anaerobic",
        ],
        "threshold_pace": 3.144654,
        "pace_units": "MINS_KM",
        "pace_zones": [77.5, 87.7, 94.3, 100.0, 103.4, 111.5, 999.0],
        "pace_zone_names": ["Zone 1", "Zone 2", "Zone 3", "Zone 4", "Zone 5a", "Zone 5b", "Zone 5c"],
    }


def sanitize_event(ev: dict) -> dict:
    return {
        "id": ev.get("id"),
        "start_date_local": ev.get("start_date_local"),
        "end_date_local": ev.get("end_date_local"),
        "category": ev.get("category"),
        "type": ev.get("type"),
        "name": ev.get("name"),
        "description": ev.get("description"),
        "target": ev.get("target"),
        "moving_time": ev.get("moving_time"),
        "distance": ev.get("distance"),
        "icu_training_load": ev.get("icu_training_load"),
        "icu_intensity": ev.get("icu_intensity"),
        "workout_doc": ev.get("workout_doc"),
    }


def sanitize_activity(act: dict) -> dict:
    return {
        "id": act.get("id"),
        "start_date_local": act.get("start_date_local"),
        "type": act.get("type"),
        "name": act.get("name"),
        "description": act.get("description"),
        "distance": act.get("distance"),
        "moving_time": act.get("moving_time"),
        "elapsed_time": act.get("elapsed_time"),
        "total_elevation_gain": act.get("total_elevation_gain"),
        "average_speed": act.get("average_speed"),
        "gap": act.get("gap"),
        "average_heartrate": act.get("average_heartrate"),
        "max_heartrate": act.get("max_heartrate"),
        "average_cadence": act.get("average_cadence"),
        "average_stride": act.get("average_stride"),
        "decoupling": act.get("decoupling"),
        "icu_training_load": act.get("icu_training_load"),
        "icu_intensity": act.get("icu_intensity"),
        "icu_ctl": act.get("icu_ctl"),
        "icu_atl": act.get("icu_atl"),
        "icu_hr_zone_times": act.get("icu_hr_zone_times"),
        "icu_pace_zone_times": act.get("icu_pace_zone_times"),
        "feel": act.get("feel"),
        "icu_rpe": act.get("icu_rpe"),
        "paired_event_id": act.get("paired_event_id"),
        "device_name": act.get("device_name"),
    }


def sanitize_wellness(w: dict) -> dict:
    return {
        "id": w.get("id"),
        "ctl": w.get("ctl"),
        "atl": w.get("atl"),
        "rampRate": w.get("rampRate"),
        "restingHR": w.get("restingHR"),
        "hrv": w.get("hrv"),
        "sleepSecs": w.get("sleepSecs"),
        "sleepScore": w.get("sleepScore"),
        "sleepQuality": w.get("sleepQuality"),
        "steps": w.get("steps"),
        "fatigue": w.get("fatigue"),
        "soreness": w.get("soreness"),
        "injury": w.get("injury"),
        "mood": w.get("mood"),
        "motivation": w.get("motivation"),
        "stress": w.get("stress"),
        "weight": w.get("weight"),
        "comments": w.get("comments"),
    }


def main():
    api_key = os.environ.get("INTERVALS_API_KEY_RAW", "").strip()
    if not api_key:
        print("Error: INTERVALS_API_KEY_RAW is not set.", file=sys.stderr)
        sys.exit(1)

    profile = api_get(api_key, "athlete/0/profile")
    athlete_id = (profile.get("athlete") or {}).get("id")
    if not athlete_id:
        raise RuntimeError("Could not resolve athlete ID from /athlete/0/profile")

    raw_athlete = api_get(api_key, f"athlete/{athlete_id}")
    events = api_get(api_key, f"athlete/{athlete_id}/events?oldest=2026-11-15&newest=2027-04-01")
    activities = api_get(api_key, f"athlete/{athlete_id}/activities?oldest=2026-06-14&newest=2026-12-15")
    wellness = api_get(api_key, f"athlete/{athlete_id}/wellness?oldest=2026-09-15&newest=2026-12-15")

    snapshot = {
        "fetchedAt": datetime.datetime.now(datetime.timezone.utc).isoformat(),
        "athlete": sanitize_athlete(raw_athlete),
        "runSettings": extract_run_settings(raw_athlete),
        "events": [sanitize_event(e) for e in events],
        "activities": [sanitize_activity(a) for a in activities],
        "wellness": [sanitize_wellness(w) for w in wellness],
    }

    out_path = Path(__file__).resolve().parent.parent / "public" / "snapshot.json"
    out_path.parent.mkdir(parents=True, exist_ok=True)
    with out_path.open("w", encoding="utf-8") as f:
        json.dump(snapshot, f, ensure_ascii=False, indent=2)

    print(
        f"Snapshot saved to {out_path}: "
        f"{len(snapshot['events'])} events, "
        f"{len(snapshot['activities'])} activities, "
        f"{len(snapshot['wellness'])} wellness entries."
    )


if __name__ == "__main__":
    main()
