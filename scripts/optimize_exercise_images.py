#!/usr/bin/env python3
"""
Convert the 13 generated studio exercise illustrations from the artifact directory
into optimized 720x405 WebP assets in public/exercises/.
"""
import glob
import pathlib
from PIL import Image

ARTIFACT_DIR = pathlib.Path(
    "/home/antigravity/.gemini/jetski/brain/v1/default/jetski_remote_agents_3p_devbox/7a7eeac6-b140-4e50-8482-fe708202f981"
)
OUT_DIR = pathlib.Path(__file__).resolve().parent.parent / "public" / "exercises"

MAPPING = [
    ("soleus_floor_hsr_*.jpg", "soleus-floor-hsr.webp"),
    ("gastroc_step_horizontal_*.jpg", "gastroc-step-horizontal.webp"),
    ("soleus_iso_bipodal_*.jpg", "soleus-iso-bipodal.webp"),
    ("wall_hip_abduction_*.jpg", "wall-hip-abduction.webp"),
    ("clamshell_band_*.jpg", "clamshell-band.webp"),
    ("monster_walk_band_*.jpg", "monster-walk-band.webp"),
    ("glute_bridge_single_*.jpg", "single-leg-glute-bridge.webp"),
    ("rdl_single_leg_*.jpg", "single-leg-rdl.webp"),
    ("hamstring_walkout_*.jpg", "hamstring-walkout.webp"),
    ("split_squat_hinge_*.jpg", "split-squat-hip-hinge.webp"),
    ("step_down_eccentric_*.jpg", "step-down-eccentric.webp"),
    ("side_plank_*.jpg", "side-plank.webp"),
    ("dead_bug_*.jpg", "dead-bug.webp"),
]


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    total_bytes = 0

    for pattern, out_name in MAPPING:
        matches = sorted(ARTIFACT_DIR.glob(pattern))
        if not matches:
            raise FileNotFoundError(f"Missing generated illustration matching {pattern} in {ARTIFACT_DIR}")
        src = matches[-1]
        dst = OUT_DIR / out_name

        with Image.open(src) as im:
            rgb = im.convert("RGB")
            resized = rgb.resize((720, 405), Image.Resampling.LANCZOS)
            resized.save(dst, format="WEBP", quality=78, method=6)

        size = dst.stat().st_size
        total_bytes += size
        print(f"  {out_name:30s} {size / 1024:6.1f} KB")

    print(f"Converted {len(MAPPING)} WebP illustrations. Total size: {total_bytes / 1024:.1f} KB")


if __name__ == "__main__":
    main()
