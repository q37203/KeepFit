#!/usr/bin/env python3
"""
KeepFit 动作教程图解批量压缩脚本。
支持通过映射 JSON 文件（{ "exerciseId": "sourceAbsPath" }）或命令行参数（exerciseId=path）
将原始生图按最大宽度 720px 等比缩放（不放大）并导出为 WebP（quality=84, method=6）。

用法示例：
  python -u scripts/compress-tutorial-images.py --map map.json
  python -u scripts/compress-tutorial-images.py ex_chest_pushup=C:/path/to/pushup.jpg
  python -u scripts/compress-tutorial-images.py --id ex_chest_pushup --src C:/path/to/pushup.jpg
"""

import argparse
import json
import os
import sys
from pathlib import Path
from PIL import Image, ImageOps


ROOT = Path(__file__).resolve().parent.parent
DEFAULT_OUT_DIR = ROOT / "public" / "data" / "tutorial-images"


def compress_one(
    exercise_id: str,
    src_path: Path,
    out_dir: Path,
    max_width: int = 720,
    quality: int = 84,
) -> tuple[int, int, Path]:
    if not src_path.is_file():
        raise FileNotFoundError(f"找不到源文件 ({exercise_id}): {src_path}")

    raw_size = src_path.stat().st_size
    out_dir.mkdir(parents=True, exist_ok=True)
    out_path = out_dir / f"{exercise_id}.webp"

    with Image.open(src_path) as img:
        img = ImageOps.exif_transpose(img)
        # 透明图铺纯白底后转 RGB，确保白底风格一致
        if img.mode in ("RGBA", "LA") or (img.mode == "P" and "transparency" in img.info):
            bg = Image.new("RGB", img.size, (255, 255, 255))
            rgba = img.convert("RGBA")
            bg.paste(rgba, mask=rgba.split()[-1])
            img = bg
        elif img.mode != "RGB":
            img = img.convert("RGB")

        w, h = img.size
        if w > max_width:
            new_h = max(1, round(h * (max_width / w)))
            img = img.resize((max_width, new_h), Image.Resampling.LANCZOS)

        img.save(out_path, format="WEBP", quality=quality, method=6)

    out_size = out_path.stat().st_size
    return raw_size, out_size, out_path


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="将 KeepFit 动作教程图解缩放并压缩为 WebP")
    parser.add_argument("--map", dest="map_file", help='映射 JSON 文件路径，格式 {"exerciseId": "sourcePath"}')
    parser.add_argument("--id", dest="single_id", help="单个动作 ID（需与 --src 搭配）")
    parser.add_argument("--src", dest="single_src", help="单个动作原图路径（需与 --id 搭配）")
    parser.add_argument("--out-dir", default=str(DEFAULT_OUT_DIR), help="输出目录（默认 public/data/tutorial-images）")
    parser.add_argument("--max-width", type=int, default=720, help="最大宽度像素（默认 720，不放大）")
    parser.add_argument("--quality", type=int, default=84, help="WebP 质量（默认 84）")
    parser.add_argument(
        "pairs",
        nargs="*",
        help="命令行键值对：exerciseId=sourcePath（可传多个）",
    )
    return parser.parse_args()


def main() -> int:
    args = parse_args()
    items: dict[str, str] = {}

    if args.map_file:
        map_path = Path(args.map_file)
        if not map_path.is_file():
            print(f"[FAIL] 映射文件不存在: {map_path}", file=sys.stderr)
            return 1
        data = json.loads(map_path.read_text(encoding="utf-8"))
        if not isinstance(data, dict):
            print("[FAIL] 映射 JSON 必须为对象格式 { exerciseId: sourcePath }", file=sys.stderr)
            return 1
        for k, v in data.items():
            items[str(k).strip()] = str(v).strip()

    if args.single_id or args.single_src:
        if not (args.single_id and args.single_src):
            print("[FAIL] --id 与 --src 必须成对使用", file=sys.stderr)
            return 1
        items[args.single_id.strip()] = args.single_src.strip()

    for pair in args.pairs:
        if "=" not in pair:
            print(f"[FAIL] 无法解析参数（需为 exerciseId=sourcePath）: {pair}", file=sys.stderr)
            return 1
        ex_id, src = pair.split("=", 1)
        items[ex_id.strip()] = src.strip()

    if not items:
        print("[FAIL] 未提供任何待压缩图片，请传入 --map、--id/--src 或 exerciseId=path", file=sys.stderr)
        return 1

    out_dir = Path(args.out_dir)
    total_raw = 0
    total_out = 0
    errors: list[str] = []

    print(f"=== KeepFit 动作图解压缩开始（共 {len(items)} 张，maxWidth={args.max_width}px, WebP q={args.quality}）===")
    for ex_id, src_str in items.items():
        try:
            raw_b, out_b, out_path = compress_one(
                ex_id,
                Path(src_str),
                out_dir,
                max_width=args.max_width,
                quality=args.quality,
            )
            total_raw += raw_b
            total_out += out_b
            ratio = (1 - out_b / raw_b) * 100 if raw_b > 0 else 0.0
            rel_out = os.path.relpath(out_path, ROOT).replace("\\", "/")
            print(
                f"  [OK] {ex_id}: {raw_b / 1024:.1f} KB -> {out_b / 1024:.1f} KB "
                f"(-{ratio:.1f}%) => {rel_out}"
            )
        except Exception as exc:
            errors.append(f"{ex_id}: {exc}")
            print(f"  [ERR] {ex_id}: {exc}", file=sys.stderr)

    if errors:
        print(f"\n[FAIL] 压缩完成但有 {len(errors)} 处失败", file=sys.stderr)
        return 1

    saved_pct = (1 - total_out / total_raw) * 100 if total_raw > 0 else 0.0
    print(
        f"\n[PASS] 全部 {len(items)} 张压缩完成：总计 {total_raw / 1024:.1f} KB -> "
        f"{total_out / 1024:.1f} KB（总压缩率 -{saved_pct:.1f}%）"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
