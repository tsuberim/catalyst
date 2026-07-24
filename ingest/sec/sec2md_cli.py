#!/usr/bin/env python3
"""Convert SEC filing HTML from stdin to markdown on stdout via sec2md."""

import sys

import sec2md


def main() -> int:
    html = sys.stdin.read()
    if not html.strip():
        print("sec2md: empty HTML input", file=sys.stderr)
        return 1
    md = sec2md.convert_to_markdown(html)
    sys.stdout.write(md)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
