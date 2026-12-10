#!/usr/bin/env python3
"""Turns a downloaded copy of the Pilot sheet (.xlsx) into the loader's snapshot format.

    python3 xlsx-to-ndjson.py <pilot.xlsx> <out.ndjson>

The same output as fetch-sheet.mjs (one JSON line per sheet row, plus <out>.meta.json), so the
rest of the loader cannot tell the difference. Standard library only. Dates are written the way
the sheet shows them (YYYY-MM-DD); the underlying serial number is kept in "raw".
"""
import datetime
import hashlib
import json
import os
import re
import sys
import zipfile
import xml.etree.ElementTree as ET

TABS = os.environ.get(
    "LOADER_TABS",
    "CONFIG,STARTUPS,STARTUP_PROFILE,INVESTORS,INVESTOR_CRITERIA,PIPELINE,Founders Info,TEMPLATES",
).split(",")
NS = {"m": "http://schemas.openxmlformats.org/spreadsheetml/2006/main",
      "r": "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
      "rel": "http://schemas.openxmlformats.org/package/2006/relationships"}
DATE_FMT_IDS = set(range(14, 23)) | {45, 46, 47}


def col_index(ref):
    letters = re.match(r"[A-Z]+", ref).group(0)
    n = 0
    for ch in letters:
        n = n * 26 + ord(ch) - 64
    return n - 1


def main(src, out):
    z = zipfile.ZipFile(src)
    shared = []
    if "xl/sharedStrings.xml" in z.namelist():
        for si in ET.fromstring(z.read("xl/sharedStrings.xml")).findall("m:si", NS):
            shared.append("".join(t.text or "" for t in si.iter(f"{{{NS['m']}}}t")))

    # Which cell styles are dates, so they can be shown as the sheet shows them.
    styles = ET.fromstring(z.read("xl/styles.xml"))
    custom = {int(f.get("numFmtId")): f.get("formatCode", "")
              for f in styles.findall("m:numFmts/m:numFmt", NS)}
    date_styles = set()
    for i, xf in enumerate(styles.findall("m:cellXfs/m:xf", NS)):
        fid = int(xf.get("numFmtId", 0))
        code = custom.get(fid, "").lower().replace('"', "")
        if fid in DATE_FMT_IDS or (fid in custom and re.search(r"[dy]", re.sub(r"\[[^]]*]", "", code))):
            date_styles.add(i)

    wb = ET.fromstring(z.read("xl/workbook.xml"))
    rels = {r.get("Id"): r.get("Target")
            for r in ET.fromstring(z.read("xl/_rels/workbook.xml.rels")).findall("rel:Relationship", NS)}
    sheets = {s.get("name"): "xl/" + rels[s.get(f"{{{NS['r']}}}id")].lstrip("/").removeprefix("xl/")
              for s in wb.findall("m:sheets/m:sheet", NS)}
    missing = [t for t in TABS if t not in sheets]
    if missing:
        sys.exit(f"tabs not found in the file: {', '.join(missing)}")

    lines, summary = [], {}
    for tab in TABS:
        grid = {}
        for row in ET.fromstring(z.read(sheets[tab])).iter(f"{{{NS['m']}}}row"):
            r = int(row.get("r"))
            for c in row.findall("m:c", NS):
                t, v = c.get("t"), c.find("m:v", NS)
                if t == "inlineStr":
                    raw = "".join(x.text or "" for x in c.iter(f"{{{NS['m']}}}t"))
                elif v is None:
                    continue
                elif t == "s":
                    raw = shared[int(v.text)]
                elif t == "b":
                    raw = "TRUE" if v.text == "1" else "FALSE"
                else:
                    raw = v.text or ""
                shown = raw
                if t in (None, "n") and raw:
                    num = float(raw)
                    if int(c.get("s", 0)) in date_styles:
                        d = datetime.datetime(1899, 12, 30) + datetime.timedelta(days=num)
                        shown = d.strftime("%Y-%m-%d") if num == int(num) else d.strftime("%Y-%m-%d %H:%M")
                    elif num == int(num):
                        shown = raw = str(int(num))
                grid.setdefault(r, {})[col_index(c.get("r"))] = (shown, raw)

        header_row = grid.get(1, {})
        seen, headers = {}, {}
        for ci in sorted(header_row):
            name = header_row[ci][0].strip() or f"col_{ci + 1}"
            seen[name] = seen.get(name, 0) + 1
            headers[ci] = name if seen[name] == 1 else f"{name}__{seen[name]}"
        count = 0
        for r in sorted(k for k in grid if k > 1):
            cells, raw = {}, {}
            for ci, (shown, rv) in grid[r].items():
                if ci in headers and str(shown).strip():
                    cells[headers[ci]] = str(shown)
                    raw[headers[ci]] = rv
            if cells:
                lines.append(json.dumps({"tab": tab, "sheet_row": r, "cells": cells, "raw": raw},
                                        ensure_ascii=False))
                count += 1
        summary[tab] = {"rows": count, "headers": [headers[k] for k in sorted(headers)]}

    body = "\n".join(lines) + "\n"
    old = os.umask(0o077)
    with open(out, "w", encoding="utf-8") as f:
        f.write(body)
    sha = hashlib.sha256(body.encode()).hexdigest()
    with open(src, "rb") as f:
        file_sha = hashlib.sha256(f.read()).hexdigest()
    with open(out + ".meta.json", "w") as f:
        json.dump({"sheet_id": "download:" + os.path.basename(src) + ":" + file_sha[:16],
                   "taken_at": datetime.datetime.fromtimestamp(os.path.getmtime(src), datetime.timezone.utc).isoformat(),
                   "sha256": sha, "tabs": summary}, f)
    os.umask(old)
    for tab, s in summary.items():
        print(f"{tab}: {s['rows']} rows")
    print(f"sha256 {sha}")


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit("usage: xlsx-to-ndjson.py <pilot.xlsx> <out.ndjson>")
    main(sys.argv[1], sys.argv[2])
