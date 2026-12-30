#!/usr/bin/env python3
"""Convert a written block (TXT master) into program JSON. Text fields are copied verbatim.
Usage: python3 scripts/import_block_txt.py docs/blocks/block2_source.txt data/block2.json athletic-strength-8-block2 [version] [change note]
A re-import keeps the block's own paceDefaults and change history."""
import json, re, sys, hashlib

src, out, block_id = sys.argv[1:4]
version = int(sys.argv[4]) if len(sys.argv) > 4 else 1
note = sys.argv[5] if len(sys.argv) > 5 else ""
try: prior = json.load(open(out))
except FileNotFoundError: prior = {}
raw = open(src, encoding="utf-8").read()
lines = raw.split("\n")
base = json.load(open("data/program.json"))
DAYS = {"Mon": "Monday", "Tue": "Tuesday", "Wed": "Wednesday", "Thu": "Thursday", "Fri": "Friday", "Sat": "Saturday", "Sun": "Sunday"}
RUN_NAMES = {"Easy running", "Relaxed strides", "Cruise interval", "Repetition run", "Interval run", "Tempo run", "Long easy run", "2-mile pace run", "Cruise interval + reps", "2-mile time trial"}
ID_OVERRIDE = {"Conventional deadlift": "conventional-barbell-deadlift", "Conventional deadlift (EMOM)": "conventional-deadlift-emom"}
TAGS = {"WU", "RAMP", "CD", "RUN", "FIN", "WORK"}

def slug(s):
    s = re.sub(r"\([^)]*\)", "", s).lower()
    return re.sub(r"-+", "-", re.sub(r"[^a-z0-9]+", "-", s)).strip("-")

def load_unit(name):
    n = name.lower()
    if "voltra" in n: return "device setting"
    if "dumbbell" in n or "rear-foot" in n: return "lb per hand"
    if "weighted chin" in n or n.startswith("pull-up"): return "lb added / assistance"
    if any(k in n for k in ("body saw", "copenhagen", "hanging", "sit-up", "push-up", "broad jump", "calf raise")): return "bodyweight"
    return "lb total"

def reps_for(p):
    m = re.match(r"^Top (\d+) \+ (\d+)x(\d+)$", p)
    if m: return [int(m[1])] + [int(m[3])] * int(m[2])
    if re.match(r"^\d+x\d+(?:, \d+x\d+)+", p):
        out = []
        for n, r in re.findall(r"(\d+)x(\d+)", p): out += [int(r)] * int(n)
        return out
    m = re.match(r"^(\d+)x(\d+)$", p)
    if m: return [int(m[2])] * int(m[1])
    m = re.match(r"^(\d+)( / \d+)+$", p)
    if m: return [int(x) for x in p.split(" / ")]
    m = re.match(r"^(\d+) x (\d+)(?:-\d+)?(?: reps|/side|/leg|,|$)", p)
    if m: return [int(m[2])] * int(m[1])
    return None

def sets_for(p):
    m = re.match(r"^Top (\d+) \+ (\d+)x(\d+)$", p)
    if m: return 1 + int(m[2]), f"1 + {m[2]}"
    if re.match(r"^\d+x\d+(?:, \d+x\d+)+", p):
        n = sum(int(a) for a, _ in re.findall(r"(\d+)x(\d+)", p)); return n, str(n)
    m = re.match(r"^(\d+)x\d+$", p)
    if m: return int(m[1]), m[1]
    if re.match(r"^\d+( / \d+)+$", p):
        n = len(p.split(" / ")); return n, str(n)
    if p == "3 x 6 min, then 4 x 200 m": return 7, "7"
    m = re.match(r"^(\d+) (?:rounds )?x ", p)
    if m: return int(m[1]), m[1]
    return 1, "1"

def exercise(i, tag, name, pres, inten, rest):
    warm = tag in ("WU", "RAMP", "CD")
    kind = "run" if name in RUN_NAMES else "strength"
    sets, st = sets_for(pres)
    rpe = re.search(r"RPE (\d+(?:\.\d+)?)(?:-(\d+(?:\.\d+)?))?", inten)
    rir = re.search(r"(\d+)(?:-\d+)? RIR", inten)
    rep = re.match(r"^(\d+)(?:-(\d+))?\s*(?:reps|/|jumps)", pres)
    num = lambda x: int(x) if float(x) == int(float(x)) else float(x)
    e = {
        "id": f"{tag.lower()}-{slug(name)}", "exerciseId": ID_OVERRIDE.get(name, slug(name)), "name": name,
        "group": tag, "order": i, "sets": sets, "setsText": st, "prescription": pres, "intensity": inten, "rest": rest,
        "warmup": warm, "optional": False, "unilateral": bool(re.search(r"/side|/leg", pres)),
        "loadUnit": load_unit(name), "device": "voltra" in name.lower(), "kind": kind,
        "repRange": [int(rep[1]), int(rep[2] or rep[1])] if rep else None,
        "rir": int(rir[1]) if rir else None,
        "rpeCap": num(rpe[2] or rpe[1]) if rpe else None,
        "top": None,
    }
    t = re.match(r"^Top (\d+) \+ (\d+)x(\d+)$", pres)
    if t:
        m = re.match(r"^Top (\d+)% \(RPE (\d+(?:\.\d+)?)\); back-offs (\d+)% \(RPE (\d+(?:\.\d+)?)\)", inten)
        assert m, f"top intensity not parseable: {inten}"
        e["top"] = {"reps": int(t[1]), "backSets": int(t[2]), "backReps": int(t[3]), "loadBasis": "e1rm-percent",
                    "topPercent": int(m[1]), "topRpe": num(m[2]), "backPercentE1rm": int(m[3]), "backRpe": num(m[4])}
    sr = reps_for(pres)
    if sr and not warm: e["setReps"] = sr
    if name == "Barbell strict press (ascending pairs)": e["rpePerSet"] = True
    if pres == "3 x 6 min, then 4 x 200 m":
        e["segments"] = [{"sets": 3, "timed": 360, "type": "T"}, {"sets": 4, "meters": 200, "type": "R"}]
    return e

sessions, athlete, week = [], None, 0
cur = None
body_start = next(i for i, l in enumerate(lines) if l.startswith("========"))
overview = [l for l in lines[:body_start] if l.strip()]
def flush_week_rest():
    pass
for l in lines[body_start:]:
    if l.startswith("========"):
        athlete = "z" if "ZACK" in l else "h"
    elif re.match(r"^WEEK \d+$", l):
        week = int(l.split()[1])
    elif re.match(r"^(Mon|Tue|Wed|Thu|Fri|Sat) \| ", l):
        d, title = l.split(" | ", 1)
        cur = {"id": f"{block_id}:w{week}-{DAYS[d].lower()}-{athlete}", "week": week, "day": DAYS[d], "athlete": athlete,
               "title": title, "restDay": False, "note": "", "reduced": week == 8, "exercises": []}
        sessions.append(cur)
    elif l.startswith("  "):
        m = re.match(r"^  (\S+)\. (.+?) \| (.+?) \| (.+?) \| rest (.+)$", l)
        assert m, l
        cur["exercises"].append(exercise(len(cur["exercises"]), *m.groups()))
    else:
        assert not l.strip(), f"unrecognised line: {l!r}"
for a in ("z", "h"):
    for w in range(1, 9):
        sessions.append({"id": f"{block_id}:w{w}-sunday-{a}", "week": w, "day": "Sunday", "athlete": a, "title": "Rest",
                         "restDay": True, "note": "", "reduced": False, "exercises": []})
order = {d: i for i, d in enumerate(DAYS.values())}
sessions.sort(key=lambda s: (s["athlete"] != "z", s["week"], order[s["day"]]))
prog = {"id": f"{block_id}-v{version}", "blockId": block_id, "version": version, "weeks": 8,
        "changeHistory": prior.get("changeHistory", []) + ([{"version": version, "note": note}] if note else []),
        "paceDefaults": prior.get("paceDefaults", base["paceDefaults"]), "sourceSha256": hashlib.sha256(raw.encode()).hexdigest(),
        "overview": overview, "sessions": sessions}
json.dump(prog, open(out, "w"), indent=2, ensure_ascii=False); open(out, "a").write("\n")
print(len(sessions), "sessions;", sum(len(s["exercises"]) for s in sessions), "exercise rows")
