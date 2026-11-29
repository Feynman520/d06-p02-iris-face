# IRIS-Face · © 2026 Sejun Ham (함세준) · MIT · https://feynman520.github.io/card/#home
"""튜토리얼 덱 마무리 도구(2026-11-29 새 튜토리얼 「모두를 위한 에이전트」).

덱의 원본은 이 저장소 안에 손으로 쓴 두 파일이다(옛 판처럼 연수 발표 자료를 변환하지 않는다):
  app/tutorial/deck/slides.html — 쪽(section.slide) 11장, data-no = 쪽 번호 · data-chap = 장
  app/tutorial/deck/deck.css    — 그림자 DOM(.tu-deck) 안에서 쓰는 꼴(맨 윗줄 = :host 색 변수)
이 도구는 그 둘을 읽어 딸린 것을 다시 만든다:
  deck-kr.woff2 — Noto Sans KR 을 덱에 쓰인 글자만 남긴 것(@font-face 는 app/tutorial.css)
  manifest.json — 쪽 목록(번호 · 제목 · 장)
  img/*.webp    — 그림 원본(docs\\튜토리얼그림-원본\\새 튜토리얼-2026-11-29\\*.png, 비공개)이 있으면 다시 줄여 만든다. 없으면 있는 그림을 그대로 둔다
글이나 꼴을 고쳤으면 이 도구를 돌리고 `npm run verify:deck` · `npm run verify:tutorial` 로 확인한다.
공개 저장소(MIT)라 개인 · 기관 이름은 넣지 않는다 — 끝에서 금지 낱말 검사를 한다.
실행: python scripts/build-tutorial-deck.py
"""
import sys, re, json, hashlib, pathlib
sys.stdout.reconfigure(encoding="utf-8", errors="replace")

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / "app" / "tutorial" / "deck"
SRC_IMG = ROOT / "docs" / "튜토리얼그림-원본" / "새 튜토리얼-2026-11-29"
FONT = pathlib.Path(r"C:/Windows/Fonts/NotoSansKR-VF.ttf")
CHAPS = ["start", "agent", "iris", "scenes", "end"]
PAGES = 11
# 그림: 이름 → (가로:세로, 너비). 두 장 카드(3쪽)는 2.4:1, 세 장 카드는 2:1
IMAGES = {"tell": (2.4, 1100), "do": (2.4, 1100), "think": (2.0, 800), "work": (2.0, 800), "check": (2.0, 800)}
# 7쪽 「연장」의 실제 예시 = IRIS 가 설정 → 도구에서 쓰는 도구 아이콘(app/tool-icons/ — 덱이 따로 사본을 두지 않는다)
TOOL_ICONS = ["hwp-automation.png", "word-automation.png", "excel-automation.png", "ppt-automation.png", "pdf-automation.webp", "playwright.svg"]
BANNED_FILE = ROOT / "docs" / "공개금지낱말.txt"  # 개인 · 기관 낱말 목록은 공개 저장소에 두지 않는다(docs\ = 비공개)
BANNED = ["avatar", "QR:card"]


def webp(src, dst, ratio, width):
    from PIL import Image
    im = Image.open(src).convert("RGB")
    w, h = im.size
    if w / h > ratio:
        nw = int(h * ratio); x = (w - nw) // 2; im = im.crop((x, 0, x + nw, h))
    else:
        nh = int(w / ratio); y = (h - nh) // 2; im = im.crop((0, y, w, y + nh))
    im = im.resize((width, round(width / ratio)), Image.LANCZOS)
    im.save(dst, "WEBP", quality=84, method=6)


def main():
    html = (OUT / "slides.html").read_text(encoding="utf-8")
    css = (OUT / "deck.css").read_text(encoding="utf-8")
    if "\r" in html or "\r" in css:
        sys.exit("덱 원본의 줄끝이 LF 가 아닙니다")
    if not css.startswith(":host{--blue:") or css.count("{") != css.count("}"):
        sys.exit("deck.css 맨 윗줄(:host 색 변수)이 온전하지 않거나 괄호 짝이 맞지 않습니다")
    if re.search(r"@font-face|\b(html|body)\s*\{", css):
        sys.exit("deck.css 에 그림자 DOM 안에서 쓸 수 없는 규칙(@font-face · html · body)이 있습니다")

    secs = re.findall(r'<section class="slide([^"]*)" data-no="(\d+)" data-chap="(\w+)">(.*?)</section>', html, re.S)
    if len(secs) != PAGES or [int(s[1]) for s in secs] != list(range(1, PAGES + 1)):
        sys.exit(f"쪽 수 · 번호가 맞지 않습니다({[s[1] for s in secs]})")
    slides = []
    for cls, no, chap, inner in secs:
        if chap not in CHAPS:
            sys.exit(f"{no}쪽의 장 이름을 모릅니다: {chap}")
        m = re.search(r"<h1[^>]*>(.*?)</h1>", inner, re.S)
        if not m:
            sys.exit(f"{no}쪽에 제목(h1)이 없습니다")
        title = re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", m.group(1))).strip()
        slides.append({"no": int(no), "title": title, "chap": chap, **({"blue": True} if "cobalt" in cls else {})})
    if [s["chap"] for s in slides] != sorted((s["chap"] for s in slides), key=CHAPS.index):
        sys.exit("장의 차례가 어긋났습니다")

    # 그림: 쪽이 가리키는 그림이 모두 있어야 한다
    used = sorted(set(re.findall(r'src="/app/tutorial/deck/img/([\w-]+)\.webp"', html)))
    if used != sorted(IMAGES):
        sys.exit(f"쪽이 쓰는 그림과 그림 목록이 다릅니다: {used}")
    (OUT / "img").mkdir(exist_ok=True)
    remade = 0
    for name, (ratio, width) in IMAGES.items():
        src = SRC_IMG / f"{name}.png"
        if src.exists():
            webp(src, OUT / "img" / f"{name}.webp", ratio, width); remade += 1
        elif not (OUT / "img" / f"{name}.webp").exists():
            sys.exit(f"그림이 없습니다: img/{name}.webp (원본 {src.name} 도 없음)")
    for stale in (OUT / "img").glob("*.webp"):  # 쪽이 더는 쓰지 않는 그림은 남기지 않는다
        if stale.stem not in IMAGES:
            stale.unlink()
    icons = sorted(set(re.findall(r'src="/app/tool-icons/([\w.-]+)"', html)))
    if icons != sorted(TOOL_ICONS) or any(not (ROOT / "app" / "tool-icons" / n).exists() for n in TOOL_ICONS):
        sys.exit(f"쪽이 쓰는 도구 아이콘이 목록과 다르거나 파일이 없습니다: {icons}")
    if re.search(r'(src|href)="(?!/app/tutorial/deck/img/|/app/tool-icons/)', html):
        sys.exit("쪽이 덱 그림 폴더 · 도구 아이콘 폴더 밖의 주소를 가리킵니다")

    # 금지 낱말
    banned = BANNED + ([l.strip() for l in BANNED_FILE.read_text(encoding="utf-8").splitlines() if l.strip() and not l.startswith("#")] if BANNED_FILE.exists() else [])
    if not BANNED_FILE.exists():
        print(f"주의: {BANNED_FILE.name} 이 없어 금지 낱말 검사는 기본 {len(BANNED)}개만 합니다")
    for w in banned:
        if w.lower() in (html + css).lower():
            sys.exit(f"공개 금지 낱말이 남았습니다: {w}")

    # 글꼴: 덱에 쓰인 글자만
    from fontTools import subset
    text = re.sub(r"<[^>]+>", "", html)
    alts = "".join(re.findall(r'alt="([^"]*)"', html))
    chars = set(text) | set(alts) | set("0123456789 ·→←↓?!%(),.-〖〗「」")
    opts = subset.Options(); opts.flavor = "woff2"; opts.layout_features = ["*"]
    font = subset.load_font(str(FONT), opts)
    sub = subset.Subsetter(opts); sub.populate(text="".join(sorted(chars))); sub.subset(font)
    cmap = font.getBestCmap()
    lost = sorted(c for c in chars if ord(c) > 32 and ord(c) not in cmap)
    font.flavor = "woff2"; font.save(str(OUT / "deck-kr.woff2"))
    if lost:
        print(f"주의: 글꼴에 없는 글자 {len(lost)}개(대체 글꼴로 보임): {''.join(lost)}")

    # 지문 = 쪽 + 꼴. verify:deck 이 지금 파일과 견줘, 고친 뒤 이 도구를 돌리지 않았으면(글꼴에 새 글자가 빠졌을 수 있다) 멈춘다
    digest = hashlib.sha256((html + css).encode("utf-8")).hexdigest()[:16]
    meta = {"source": "app/tutorial/deck/slides.html + deck.css", "sourceSha256_16": digest, "title": slides[0]["title"], "chapters": CHAPS, "slides": slides}
    (OUT / "manifest.json").write_text(json.dumps(meta, ensure_ascii=False, indent=1) + "\n", encoding="utf-8", newline="\n")
    files = [f for f in OUT.rglob("*") if f.is_file()]
    print(f"ok 쪽 {len(slides)} · 그림 {len(used)}장(다시 만든 것 {remade}) · 글자 {len(chars)}자 · 파일 {len(files)}개 · {sum(f.stat().st_size for f in files) / 1e6:.2f}MB")


if __name__ == "__main__":
    main()
