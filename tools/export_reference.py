"""Export the compiled plan data and a PNG of each page in its printed floor PDF."""
import argparse
import json
import re
from pathlib import Path

import pymupdf


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--html", required=True, type=Path, help="HTML written by build.py")
    parser.add_argument("--pdf", required=True, type=Path, help="PDF saved using Print both floors")
    parser.add_argument("--dest", required=True, type=Path, help="A new or empty output folder")
    args = parser.parse_args()
    html = args.html.read_text(encoding="utf-8")
    marker = re.search(r"\bconst\s+PLANS\s*=\s*", html)
    if marker is None:
        parser.error("The compiled HTML must contain the PLANS object.")
    plans, end = json.JSONDecoder().raw_decode(html, marker.end())
    if not isinstance(plans, dict) or not plans or not html[end:].lstrip().startswith(";"):
        parser.error("The HTML has an unexpected PLANS format.")
    if any(not re.fullmatch(r"[A-Za-z0-9_-]+", floor) for floor in plans):
        parser.error("Floor keys must be suitable for filenames.")
    if args.dest.exists() and (not args.dest.is_dir() or any(args.dest.iterdir())):
        parser.error("Choose a new or empty output folder.")
    with pymupdf.open(args.pdf) as document:
        if len(document) != len(plans):
            parser.error("Expected one printed PDF page per floor in the compiled HTML.")
        for floor, page in zip(plans, document):
            ids = {room["id"] for room in plans[floor]["rooms"]}
            labels = {line.strip() for line in page.get_text().splitlines()}
            if not ids.issubset(labels):
                parser.error(f"Page {page.number+1} is missing office labels for floor {floor}. "
                             "Use the PDF saved by Print both floors from this build.")
        args.dest.mkdir(parents=True, exist_ok=True)
        (args.dest / "ACT-Floor-Plans.json").write_text(
            json.dumps(plans, ensure_ascii=False, indent=2), encoding="utf-8"
        )
        for floor, page in zip(plans, document):
            image = page.get_pixmap(dpi=300, colorspace=pymupdf.csRGB, alpha=False)
            image.save(str(args.dest / f"Floor-{floor}-Print.png"))


if __name__ == "__main__":
    main()
