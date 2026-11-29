# IRIS-Face · © 2026 Sejun Ham (함세준) · MIT · https://feynman520.github.io/card/#home
"""사용 설명서의 화면 그림: scripts/capture-manual.mjs 가 찍은 PNG 를 1200px WebP 로 줄여 app/manual/img/ 에 둔다.
실행: python scripts/build-manual-images.py <PNG 가 있는 폴더>
"""
import sys, pathlib
from PIL import Image
sys.stdout.reconfigure(encoding="utf-8", errors="replace")

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / "app" / "manual" / "img"
WIDTH = 1200


def main():
    if len(sys.argv) != 2:
        sys.exit("사용: python scripts/build-manual-images.py <PNG 가 있는 폴더>")
    src = pathlib.Path(sys.argv[1])
    pngs = sorted(src.glob("*.png"))
    if not pngs:
        sys.exit(f"PNG 가 없습니다: {src}")
    OUT.mkdir(parents=True, exist_ok=True)
    for f in pngs:
        im = Image.open(f).convert("RGB")
        if im.width > WIDTH:
            im = im.resize((WIDTH, round(im.height * WIDTH / im.width)), Image.LANCZOS)
        dst = OUT / (f.stem + ".webp")
        im.save(dst, "WEBP", quality=84, method=6)
        print(f"{dst.name} {im.width}x{im.height} {dst.stat().st_size // 1024}KB")


if __name__ == "__main__":
    main()
