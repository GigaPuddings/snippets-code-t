# /// script
# requires-python = ">=3.11"
# dependencies = ["pillow", "matplotlib"]
# ///
"""Offline screenshot quality evaluation. Use uv run scripts/evaluate-screenshot-ocr.py --help."""

import argparse
import hashlib
import html
import io
import json
import math
import random
import statistics
import subprocess
import tempfile
import time
from collections import Counter
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

# Fixed transcripts include fields where one missing character changes the meaning.
TEMPLATES = {
    "mixed": (
        "zh",
        "msyh.ttc",
        ["订单状态 Order status", "编号 A-00182", "金额 ¥1,209.50"],
    ),
    "code": (
        "en",
        "consola.ttf",
        ["class Invoice:", "    def __init__(self):", "        self.id = 1042"],
    ),
    "table": (
        "en",
        "segoeui.ttf",
        ["Field", "Value", "Order ID", "00418", "Total", "139.70"],
    ),
    "japanese": ("ja", "YuGothM.ttc", ["注文内容", "受付番号 A-102", "合計 1200 円"]),
    "korean": ("ko", "malgun.ttf", ["주문 내역", "접수 번호 A-102", "합계 1200 원"]),
}
MODELS = {
    "zh": ("rec_ch_PP-OCRv4_infer.onnx", "dict_chinese.txt"),
    "en": ("rec_en_PP-OCRv3_infer.onnx", "dict_en.txt"),
    "ja": ("rec_japan_PP-OCRv3_infer.onnx", "dict_japan.txt"),
    "ko": ("rec_korean_PP-OCRv3_infer.onnx", "dict_korean.txt"),
}


def fixtures(folder, fonts):
    cases = []
    for template, (lang, font_file, lines) in TEMPLATES.items():
        for dark in [False, True]:
            for scale in [1, 1.25, 1.5, 2]:
                name = f"{template}-{'dark' if dark else 'light'}-{scale:g}"
                image = Image.new(
                    "RGB",
                    (round(368 * scale), round(126 * scale)),
                    "#242424" if dark else "#ffffff",
                )
                draw = ImageDraw.Draw(image)
                font = ImageFont.truetype(str(fonts / font_file), round(16 * scale))
                labels = []
                for i, line in enumerate(lines):
                    row, col = divmod(i, 2) if template == "table" else (i, 0)
                    xy = (
                        round((16 + col * 160) * scale),
                        round((10 + row * 35) * scale),
                    )
                    draw.text(
                        xy, line, fill="#eeeeee" if dark else "#252525", font=font
                    )
                    labels.append(
                        {
                            "text": line,
                            "bbox": draw.textbbox(xy, line, font=font),
                            "key": template in ("table", "code")
                            or any(c.isdigit() for c in line),
                        }
                    )
                file = folder / (name + ".png")
                image.save(file)
                cases.append(
                    {
                        "id": name,
                        "image": str(file),
                        "language": lang,
                        "category": template,
                        "theme": "深色" if dark else "浅色",
                        "scale": f"{scale:.0%}",
                        "blocks": labels,
                    }
                )
    return cases


def infer(exe, case):
    model, keys = MODELS[case["language"]]
    command = [
        str(exe),
        "--models=models",
        "--det=ch_PP-OCRv4_det_infer.onnx",
        "--cls=ch_ppocr_mobile_v2.0_cls_infer.onnx",
        "--rec=" + model,
        "--keys=" + keys,
        "--image_path=" + case["image"],
        "--ensureAscii=1",
    ]
    start = time.perf_counter()
    result = subprocess.run(
        command, cwd=exe.parent, capture_output=True, timeout=60, check=True
    )
    for line in reversed(result.stdout.decode("utf-8", errors="replace").splitlines()):
        if not line.startswith("{"):
            continue
        data = json.loads(line)
        if data.get("code") not in (100, 101):
            raise ValueError("Unsuccessful RapidOCR response")
        blocks = []
        for item in data["data"] if data["code"] == 100 else []:
            xs, ys = zip(*item["box"])
            blocks.append(
                {
                    "text": item["text"],
                    "bbox": [min(xs), min(ys), max(xs), max(ys)],
                    "confidence": item.get("score"),
                }
            )
        return blocks, time.perf_counter() - start
    raise ValueError("No RapidOCR JSON response")


def distance(left, right):
    prev = list(range(len(right) + 1))
    for i, a in enumerate(left, 1):
        row = [i]
        for j, b in enumerate(right, 1):
            row.append(min(prev[j] + 1, row[-1] + 1, prev[j - 1] + (a != b)))
        prev = row
    return prev[-1]


def overlap(a, b):
    w = max(0, min(a[2], b[2]) - max(a[0], b[0]))
    h = max(0, min(a[3], b[3]) - max(a[1], b[1]))
    area = lambda box: max(0, box[2] - box[0]) * max(0, box[3] - box[1])
    return w * h / max(1, area(a) + area(b) - w * h)


def measure(case, predicted):
    truth = case["blocks"]
    pairs = sorted(
        (
            (overlap(a["bbox"], b["bbox"]), i, j)
            for i, a in enumerate(truth)
            for j, b in enumerate(predicted)
        ),
        reverse=True,
    )
    matched, order, used = {}, {}, set()
    for iou, i, j in pairs:
        if iou < 0.25:
            break
        if i not in matched and j not in used:
            matched[i] = predicted[j]["text"]
            order[j] = i
            used.add(j)
    original = "\n".join(b["text"] for b in truth)
    actual = "\n".join(b["text"] for b in predicted)
    exact = lambda i: matched.get(i) == truth[i]["text"]
    indices = [order[j] for j in sorted(order)]
    metrics = Counter(
        chars=len(original),
        edits=distance(original, actual),
        blocks=len(truth),
        missed=len(truth) - len(matched),
        extra=len(predicted) - len(used),
        key=sum(bool(b.get("key")) for b in truth),
        key_right=sum(exact(i) for i, b in enumerate(truth) if b.get("key")),
        order_pairs=len(indices) * (len(indices) - 1) // 2,
        inversions=sum(a > b for i, a in enumerate(indices) for b in indices[i + 1 :]),
    )
    scores = [
        (b["confidence"], int(j in order and exact(order[j])))
        for j, b in enumerate(predicted)
        if b.get("confidence") is not None and 0 <= b["confidence"] <= 1
    ]
    return metrics, scores


def percent(numerator, denominator):
    return f"{100 * numerator / denominator:.2f}%" if denominator else "—"


def plot(groups):
    import matplotlib

    matplotlib.use("Agg")
    import matplotlib.pyplot as plt

    fig, (ax, risk) = plt.subplots(1, 2, figsize=(10, 4), layout="constrained")
    ax.plot([0, 1], [0, 1], ls="--", color="#aaa")
    ax.set(
        xlabel="Mean raw block score",
        ylabel="Exact block match rate",
        xlim=(0, 1),
        ylim=(-0.03, 1.05),
    )
    risk.set(
        xlabel="Fraction of scored detections retained",
        ylabel="Block error rate",
        xlim=(0, 1),
        ylim=(-0.03, 1.05),
    )
    records = [r for g in groups for r in g]
    bins = lambda g, k: [v for s, v in g if min(9, int(s * 10)) == k]
    rng = random.Random(317)
    for k in range(10):
        scores = [s for s, v in records if min(9, int(s * 10)) == k]
        values = bins(records, k)
        if not scores:
            continue
        clusters = [bins(g, k) for g in groups]
        means = []
        for _ in range(400):
            sample = [v for _ in groups for v in rng.choice(clusters)]
            if sample:
                means.append(statistics.mean(sample))
        m = statistics.mean(values)
        x = statistics.mean(scores)
        means.sort()
        if means:
            ax.vlines(
                x,
                means[int(len(means) * 0.025)],
                means[min(len(means) - 1, int(len(means) * 0.975))],
                color="#3973cc",
            )
        ax.scatter([x], [m], color="#245ca7")
        ax.annotate(
            str(len(values)), (x, m), xytext=(-7, 5), textcoords="offset points"
        )
    # Retain ties together: changing input order must not change the curve.
    ranked = sorted(records, reverse=True)
    covered, incorrect = [], []
    errors = 0
    for i, (score, ok) in enumerate(ranked, 1):
        errors += 1 - ok
        if i == len(ranked) or ranked[i][0] != score:
            covered.append(i / len(ranked))
            incorrect.append(errors / i)
    risk.step(covered, incorrect, where="post", color="#245ca7")
    buf = io.StringIO()
    fig.savefig(buf, format="svg")
    plt.close(fig)
    return buf.getvalue()[buf.getvalue().index("<svg") :]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--sidecar",
        type=Path,
        required=True,
        help="RapidOCR-json executable beside models/",
    )
    parser.add_argument(
        "--output", type=Path, required=True, help="standalone HTML report"
    )
    parser.add_argument("--fonts", type=Path, default=Path("C:/Windows/Fonts"))
    parser.add_argument(
        "--cases",
        type=Path,
        help="Optional JSON list of {id,image,language,category,blocks:[{text,bbox:[left,top,right,bottom],key}]} with image paths relative to this file",
    )
    parser.add_argument("--runs", type=int, default=2)
    parser.add_argument(
        "--translation-reviews",
        type=Path,
        help="Optional JSON list of paired human judgments {id,engine,input:reference|ocr,omission,error,field_error,latency_ms}. Flags are booleans.",
    )
    parser.add_argument(
        "--translation-inputs",
        type=Path,
        help="Write paired reference and observed OCR transcripts for separate translation runs and human review. Opt-in, may contain original text.",
    )
    args = parser.parse_args()
    if args.runs < 1:
        parser.error("--runs must be positive")
    exe = args.sidecar.resolve(strict=True)
    by_category, by_display, groups, by_language, times = {}, {}, [], {}, []
    translation_inputs = []
    changed = failures = comparisons = 0
    with tempfile.TemporaryDirectory() as tmp:
        if args.cases:
            cases = json.loads(args.cases.read_text(encoding="utf-8"))
            for case in cases:
                case["image"] = str(
                    (args.cases.parent / case["image"]).resolve(strict=True)
                )
        else:
            cases = fixtures(Path(tmp), args.fonts)
        if not cases:
            parser.error("At least one case is required")
        for case in cases:
            runs = []
            for _ in range(args.runs):
                try:
                    blocks, elapsed = infer(exe, case)
                    runs.append(blocks)
                    times.append(elapsed)
                except (ValueError, subprocess.SubprocessError):
                    failures += 1
                    runs.append(None)
            if args.translation_inputs:
                translation_inputs.append(
                    {
                        "id": case["id"],
                        "language": case["language"],
                        "reference": "\n".join(b["text"] for b in case["blocks"]),
                        "ocr": "\n".join(b["text"] for b in runs[0])
                        if runs[0] is not None
                        else None,
                    }
                )
            counts, scores = measure(case, runs[0] or [])
            by_category.setdefault(case["category"], Counter()).update(counts)
            groups.append(scores)
            by_language.setdefault(case["language"], []).append(scores)
            for field in ("theme", "scale"):
                if field in case:
                    by_display.setdefault(str(case[field]), Counter()).update(counts)
            for repeat in runs[1:]:
                if runs[0] is not None and repeat is not None:
                    comparisons += 1
                    changed += repeat != runs[0]
    if args.translation_inputs:
        args.translation_inputs.parent.mkdir(parents=True, exist_ok=True)
        args.translation_inputs.write_text(
            json.dumps(translation_inputs, ensure_ascii=False, indent=2),
            encoding="utf-8",
        )
    summary = sum(by_category.values(), Counter())
    rows = []
    for category, m in [("全部", summary), *by_category.items(), *by_display.items()]:
        cells = [
            html.escape(category),
            percent(m["edits"], m["chars"]),
            percent(m["missed"], m["blocks"]),
            str(m["extra"]),
            percent(m["key_right"], m["key"]),
            percent(m["inversions"], m["order_pairs"]),
        ]
        rows.append("<tr>" + "".join(f"<td>{x}</td>" for x in cells) + "</tr>")
    latency = sorted(times)[math.ceil(0.95 * len(times)) - 1] if times else float("nan")
    title = "截图文字识别质量评测"
    version = hashlib.sha256(exe.read_bytes()).hexdigest()[:16]
    translation = ""
    if args.translation_reviews:
        reviews = json.loads(args.translation_reviews.read_text(encoding="utf-8"))
        reviewed = {}
        for row in reviews:
            key = (row["engine"], row["id"])
            variants = reviewed.setdefault(key, {})
            if row["input"] not in ("reference", "ocr") or row["input"] in variants:
                raise ValueError(
                    "Expected unique reference/ocr review per engine and case"
                )
            for flag in ["omission", "error", "field_error"]:
                if not isinstance(row[flag], bool):
                    raise TypeError("Quality judgments must be booleans")
            variants[row["input"]] = row
        if any(set(v) != {"reference", "ocr"} for v in reviewed.values()):
            raise ValueError("Unpaired translation review")
        translation = "<h2>人工翻译评审</h2><table><tr><th>引擎</th><th>输入</th><th>样本</th><th>漏译</th><th>错译</th><th>字段错误</th><th>P95 延迟</th></tr>"
        for engine in sorted({key[0] for key in reviewed}):
            for variant in ("reference", "ocr"):
                batch = [v[variant] for (e, _), v in reviewed.items() if e == engine]
                ms = sorted(row["latency_ms"] for row in batch)
                rates = [
                    percent(sum(row[f] for row in batch), len(batch))
                    for f in ("omission", "error", "field_error")
                ]
                translation += (
                    "<tr>"
                    + "".join(
                        f"<td>{v}</td>"
                        for v in [
                            html.escape(engine),
                            variant,
                            len(batch),
                            *rates,
                            f"{ms[math.ceil(0.95 * len(ms)) - 1]} ms",
                        ]
                    )
                    + "</tr>"
                )
        translation += "</table>"
    samples = [r for group in groups for r in group]
    ece = brier = "—"
    if samples:
        bins = [[] for _ in range(10)]
        for score, correct in samples:
            bins[min(9, int(score * 10))].append((score, correct))
        ece = percent(
            sum(
                abs(sum(score - correct for score, correct in bucket))
                for bucket in bins
            ),
            len(samples),
        )
        brier = f"{statistics.mean((score - correct) ** 2 for score, correct in samples):.4f}"
    language_curves = "".join(
        f"<details><summary>{html.escape(lang)} · {len(cluster)} 张</summary>{plot(cluster)}</details>"
        for lang, cluster in sorted(by_language.items())
    )
    source = (
        "自定义标注截图"
        if args.cases
        else "固定转写的合成截图，浅深背景及 100%、125%、150%、200% 缩放"
    )
    report = f"""<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>{title}</title>
<style>body{{max-width:960px;margin:40px auto;padding:0 22px;font:15px/1.6 system-ui,sans-serif;color:#263244}}table{{border-collapse:collapse;width:100%}}th,td{{text-align:left;padding:7px;border-bottom:1px solid #ddd}}svg{{width:100%;height:auto}}code{{overflow-wrap:anywhere}}</style>
<h1>{title}</h1><p>{source}。共 {len(cases)} 张，每张运行 {args.runs} 次。使用指定语言直接运行 RapidOCR，首次结果用于质量统计。模型文件见下方。</p>
<table><tr><th>类别</th><th>字符错误率</th><th>漏块率</th><th>额外块数</th><th>关键字段完全匹配率</th><th>阅读顺序逆序率</th></tr>{"".join(rows)}</table>
<p>失败 {failures}/{len(cases) * args.runs} 次，成功运行的 P95 耗时 {latency:.2f} 秒。可比较的重复运行 {comparisons} 次，文字、框或分数发生变化 {changed} 次。</p>
<h2>置信度与复核阈值</h2><p>原始分数的分箱校准误差 ECE 为 {ece}，Brier 分数为 {brier}。可展开查看各语言模型的曲线。</p>{plot(groups)}{language_curves}
<p>左图按原始模型分数分十箱，点旁为检测块数。纵轴为匹配标注框且文本完全相同的比例，误差线以截图为单位重采样 400 次。右图按分数从高到低保留检测块，漏检单独计入上表。框匹配采用 IoU ≥ 0.25 的一对一匹配。稀疏分箱不足以确定产品阈值。</p>{translation}
<p>引擎 SHA-256 前缀 <code>{version}</code>。模型指纹 <code>{", ".join(html.escape(n) + ": " + hashlib.sha256((exe.parent / "models" / n).read_bytes()).hexdigest()[:12] for n in sorted({MODELS[c["language"]][0] for c in cases} | {"ch_PP-OCRv4_det_infer.onnx", "ch_ppocr_mobile_v2.0_cls_infer.onnx"}))}</code>。</p></html>"""
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(report, encoding="utf-8")
    print(
        f"{len(cases)} images, {failures} failed runs, CER {percent(summary['edits'], summary['chars'])}, missing {percent(summary['missed'], summary['blocks'])}, changed {changed}/{comparisons}, P95 {latency:.2f}s"
    )
    if failures:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
