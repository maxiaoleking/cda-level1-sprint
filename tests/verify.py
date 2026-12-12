#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Automated integrity & regression verification for CDA Level 1 Sprint v2.0."""
import json
import os
import py_compile
import shutil
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def main():
    # 1. Python syntax check
    py_compile.compile(os.path.join(ROOT, "server", "api_server.py"), doraise=True)
    print("[PASS] server/api_server.py syntax OK")

    # 2. Question bank schema & 8-PART weight check
    q_path = os.path.join(ROOT, "app", "assets", "data-questions.json")
    with open(q_path, encoding="utf-8") as f:
        qb = json.load(f)

    parts = qb["parts"]
    qs = qb["questions"]
    assert len(parts) == 8, f"Expected 8 official PARTs, got {len(parts)}"
    weight_sum = sum(p["weight"] for p in parts)
    assert weight_sum == 100, f"Weights must sum to 100, got {weight_sum}"

    part_ids = {p["id"] for p in parts}
    seen_ids = set()
    missing_imgs = []
    for q in qs:
        qid = q["id"]
        assert qid not in seen_ids, f"Duplicate question id: {qid}"
        seen_ids.add(qid)
        assert q["p"] in part_ids, f"Invalid part {q['p']} on {qid}"
        assert q["o"] and q["a"], f"Missing options/answer on {qid}"
        if q.get("img"):
            img_file = os.path.join(ROOT, "app", q["img"])
            if not os.path.isfile(img_file):
                missing_imgs.append((qid, q["img"]))

    assert not missing_imgs, f"Missing image assets: {missing_imgs[:5]}"
    print(f"[PASS] data-questions.json OK: {len(qs)} questions across 8 PARTs (weight sum = 100%)")

    # 3. Cheatsheet check
    cs_path = os.path.join(ROOT, "app", "assets", "data-cheatsheet.json")
    with open(cs_path, encoding="utf-8") as f:
        cs = json.load(f)
    assert len(cs.get("traps", [])) >= 38, "Expected >= 38 traps"
    assert len(cs.get("conflicts", [])) >= 5, "Expected >= 5 conflict items"
    assert len(cs.get("mnemonics", [])) >= 10, "Expected >= 10 mnemonics"
    print(f"[PASS] data-cheatsheet.json OK: {len(cs['traps'])} traps, {len(cs['conflicts'])} conflicts, {len(cs['mnemonics'])} mnemonics")

    # 4. Optional Node.js syntax & FSRS math check
    node = shutil.which("node") or ("/usr/local/bin/node" if os.path.isfile("/usr/local/bin/node") else None)
    if node:
        for js in ("fsrs.js", "app.js"):
            subprocess.run([node, "--check", os.path.join(ROOT, "app", "assets", js)], check=True)
        subprocess.run(
            [
                node,
                "-e",
                """
                const fs = require('fs');
                global.window = {};
                eval(fs.readFileSync(process.argv[1], 'utf8'));
                const FSRS = window.FSRS;
                const now = Date.now();
                let c = FSRS.initFromLegacyWrong({ t: 3, c: 1 }, now);
                if (!FSRS.isDue(c, now)) throw new Error('Should be due');
                c = FSRS.review(c, 3, now);
                if (FSRS.isGraduated(c)) throw new Error('1x Good should not graduate');
                c = FSRS.review(c, 3, c.due + 1000);
                if (!FSRS.isGraduated(c)) throw new Error('2x spaced Good should graduate');
                """,
                os.path.join(ROOT, "app", "assets", "fsrs.js"),
            ],
            check=True,
        )
        print("[PASS] JS syntax & FSRS-4.5 graduation unit tests OK")
    else:
        print("[SKIP] node not installed, skipped JS checks")


if __name__ == "__main__":
    main()
