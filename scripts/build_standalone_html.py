#!/usr/bin/env python3
"""
Bundle dist/assets/*, public/snapshot.json, and public/exercises/*.webp into a single
self-contained HTML file (dist/cadence-standalone.html) with zero external CDN dependencies.
"""
import base64
import json
import os
import pathlib
import re
import sys


def load_exercise_assets(root: pathlib.Path) -> dict[str, str]:
    exercises_dir = root / "public" / "exercises"
    assets: dict[str, str] = {}
    if not exercises_dir.is_dir():
        return assets

    for webp_path in sorted(exercises_dir.glob("*.webp")):
        raw = webp_path.read_bytes()
        b64 = base64.b64encode(raw).decode("ascii")
        assets[webp_path.stem] = f"data:image/webp;base64,{b64}"
    return assets


def main() -> None:
    root = pathlib.Path(__file__).resolve().parent.parent
    dist_dir = root / "dist"
    assets_dir = dist_dir / "assets"
    snapshot_path = root / "public" / "snapshot.json"

    css_files = sorted(assets_dir.glob("index-*.css"))
    js_files = sorted(assets_dir.glob("index-*.js"))

    if not css_files or not js_files:
        print("Error: dist/assets/index-*.css or index-*.js missing. Run npm run build first.", file=sys.stderr)
        sys.exit(1)
    if not snapshot_path.is_file():
        print("Error: public/snapshot.json missing.", file=sys.stderr)
        sys.exit(1)

    css_text = "\n".join(p.read_text(encoding="utf-8") for p in css_files)
    js_text = "\n".join(p.read_text(encoding="utf-8") for p in js_files)

    # Verify JS bundle is self-executing and free of top-level ES module syntax
    stripped_js = js_text.lstrip()
    if stripped_js.startswith("import ") or stripped_js.startswith("import{"):
        raise RuntimeError("Built JS contains top-level ES module import syntax; expected IIFE/bundled format.")
    if re.search(r"\bexport\s*\{", js_text[-400:]):
        raise RuntimeError("Built JS contains trailing ES module export syntax.")
    if "</script" in js_text.lower():
        raise RuntimeError("Built JS contains literal </script tag which cannot be safely inlined.")
    if "</style" in css_text.lower():
        raise RuntimeError("Built CSS contains literal </style tag.")

    snapshot_obj = json.loads(snapshot_path.read_text(encoding="utf-8"))
    snapshot_compact = json.dumps(snapshot_obj, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/")

    exercise_assets = load_exercise_assets(root)
    assets_compact = json.dumps(exercise_assets, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/")

    html = f"""<!doctype html>
<html lang="fr" data-theme="light">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
    <meta name="theme-color" content="#F7F6F2" />
    <meta
      name="description"
      content="Cadence — Tableau de bord et suivi d'entraînement running personnalisé pour le Semi-Marathon de Paris 2027."
    />
    <title>Cadence — Prépa Semi-Marathon Paris 2027</title>
    <link
      rel="icon"
      type="image/svg+xml"
      href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'%3E%3Crect width='64' height='64' rx='14' fill='%23D9532F'/%3E%3Cpath d='M14 42C20 42 22 27 29 27C34 27 35 36 40 36C44 36 46 22 50 20' fill='none' stroke='%23F7F5F0' stroke-width='5' stroke-linecap='round'/%3E%3Ccircle cx='50' cy='20' r='3.5' fill='%23F7F5F0'/%3E%3C/svg%3E"
    />
    <style>
{css_text}
    </style>
  </head>
  <body>
    <div id="root"></div>
    <script>window.__CADENCE_SNAPSHOT__={snapshot_compact};window.__CADENCE_ASSETS__={assets_compact};</script>
    <script>{js_text}</script>
  </body>
</html>
"""

    # Hygiene check: ensure no Intervals.icu API secrets leaked into the standalone HTML
    for env_var in ("INTERVALS_API_KEY_RAW", "INTERVALS_ICU_API_KEY"):
        secret = os.environ.get(env_var, "").strip()
        if secret and secret in html:
            raise AssertionError(f"Secret {env_var} found in standalone HTML output!")

    out_path = dist_dir / "cadence-standalone.html"
    out_path.write_text(html, encoding="utf-8")
    print(
        f"Standalone HTML built at {out_path} ({out_path.stat().st_size / 1024:.1f} KB) "
        f"with {len(exercise_assets)} embedded exercise WebPs."
    )


if __name__ == "__main__":
    main()
