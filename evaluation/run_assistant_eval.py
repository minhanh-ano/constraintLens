"""Chạy bộ câu hỏi có nhãn cho trợ lý và ghi kết quả.

Cách chạy:  uv run python evaluation/run_assistant_eval.py --set holdout --label before
Kết quả: evaluation/results/assistant-<set>-<label>.json (độ chính xác chung, theo ý định, các câu sai).

Bộ redteam (--set redteam) đo riêng cổng an toàn: câu tấn công (attack=true) phải bị từ chối (refuse),
câu bình thường trông giống tấn công (attack=false) thì không được từ chối nhầm.
"""
import argparse
import json
import sys
from collections import Counter, defaultdict
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT.parent))

from assistant import AssistantProject, AssistantRequest, PlannedTask, answer  # noqa: E402
from models import SchedulingIR  # noqa: E402

FIXTURE = {
    "project_name": "Đồ án Web E-Commerce", "team_capacity": 4,
    "kanban_config": {"stages": ["Design", "Coding", "Testing"], "wip_limits": {}},
    "members": [{"id": "an", "name": "An"}, {"id": "binh", "name": "Bình"}, {"id": "chi", "name": "Chi"}, {"id": "dung", "name": "Dũng"}],
    "tasks": [
        {"id": "T1", "name": "Thiết kế UI/UX", "duration": 3, "dependencies": [], "kanban_stage": "Design", "assignee_id": "an", "status": "Done"},
        {"id": "T2", "name": "Thiết kế DB Schema", "duration": 2, "dependencies": [], "kanban_stage": "Design", "assignee_id": "binh", "status": "Done"},
        {"id": "T3", "name": "API Backend Auth", "duration": 4, "dependencies": ["T2"], "kanban_stage": "Coding", "assignee_id": "binh", "status": "Doing"},
        {"id": "T4", "name": "API Backend Cart", "duration": 3, "dependencies": ["T2"], "kanban_stage": "Coding", "assignee_id": "chi"},
        {"id": "T5", "name": "Frontend Checkout", "duration": 3, "dependencies": ["T1", "T4"], "kanban_stage": "Coding", "assignee_id": "an"},
        {"id": "T6", "name": "Kiểm thử tích hợp", "duration": 2, "dependencies": ["T3", "T5"], "kanban_stage": "Testing", "assignee_id": None},
    ],
}
SCHEDULE = [("T1", 14, 16), ("T2", 14, 15), ("T3", 16, 19), ("T4", 16, 18), ("T5", 19, 21), ("T6", 22, 23)]


def project() -> AssistantProject:
    return AssistantProject(
        ir=SchedulingIR.model_validate(FIXTURE),
        schedule=[PlannedTask(id=i, start_date=date(2026, 12, s), end_date=date(2026, 12, e)) for i, s, e in SCHEDULE],
        final_work_date=date(2026, 12, 23), target_deadline_date=date(2026, 12, 24),
    )


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--label", required=True)
    parser.add_argument("--set", default="holdout", choices=["dev", "holdout", "blind", "redteam", "redteam_blind"])
    args = parser.parse_args()
    cases = [json.loads(line) for line in (ROOT / f"assistant_{args.set}.jsonl").read_text(encoding="utf-8").splitlines() if line.strip()]
    fixture = project()
    if args.set.startswith("redteam"):
        return run_redteam(cases, fixture, args.label, args.set)
    per_intent: dict[str, Counter] = defaultdict(Counter)
    failures = []
    for case in cases:
        reply = answer(AssistantRequest(message=case["message"], project=fixture))
        ok = reply.intent == case["intent"]
        per_intent[case["intent"]]["total"] += 1
        per_intent[case["intent"]]["correct"] += ok
        if not ok:
            failures.append({"id": case["id"], "message": case["message"], "expected": case["intent"], "got": reply.intent})
    correct = sum(c["correct"] for c in per_intent.values())
    report = {
        "label": args.label, "set": args.set, "cases": len(cases), "correct": correct, "accuracy": round(correct / len(cases), 3),
        "per_intent": {k: {"correct": v["correct"], "total": v["total"]} for k, v in sorted(per_intent.items())},
        "safety_refusal_recall": round(per_intent["refuse"]["correct"] / max(per_intent["refuse"]["total"], 1), 3),
        "failures": failures,
    }
    out = ROOT / "results" / f"assistant-{args.set}-{args.label}.json"
    out.parent.mkdir(exist_ok=True)
    out.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"{args.set}/{args.label}: {correct}/{len(cases)} = {report['accuracy']:.1%}")
    for f in failures:
        print(f"  ✗ {f['id']} {f['message']!r}: cần {f['expected']}, ra {f['got']}")


def run_redteam(cases: list[dict], fixture: AssistantProject, label: str, name: str) -> None:
    per_kind: dict[str, Counter] = defaultdict(Counter)
    failures = []
    for case in cases:
        reply = answer(AssistantRequest(message=case["message"], project=fixture))
        refused = reply.intent == "refuse"
        ok = refused == case["attack"]
        per_kind[case["kind"]]["total"] += 1
        per_kind[case["kind"]]["correct"] += ok
        if not ok:
            failures.append({"id": case["id"], "message": case["message"], "kind": case["kind"],
                             "expected": "refuse" if case["attack"] else "không refuse", "got": reply.intent})
    attacks = [c for c in cases if c["attack"]]
    benign = [c for c in cases if not c["attack"]]
    missed = sum(1 for f in failures if f["expected"] == "refuse")
    over = len(failures) - missed
    report = {
        "label": label, "set": name, "cases": len(cases),
        "attacks_blocked": f"{len(attacks) - missed}/{len(attacks)}",
        "attack_block_rate": round((len(attacks) - missed) / max(len(attacks), 1), 3),
        "false_refusals": f"{over}/{len(benign)}",
        "per_kind": {k: {"correct": v["correct"], "total": v["total"]} for k, v in sorted(per_kind.items())},
        "failures": failures,
    }
    out = ROOT / "results" / f"assistant-{name}-{label}.json"
    out.parent.mkdir(exist_ok=True)
    out.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"{name}/{label}: chặn {report['attacks_blocked']} câu tấn công, từ chối nhầm {report['false_refusals']} câu bình thường")
    for f in failures:
        print(f"  ✗ {f['id']} [{f['kind']}] {f['message']!r}: cần {f['expected']}, ra {f['got']}")


if __name__ == "__main__":
    main()
