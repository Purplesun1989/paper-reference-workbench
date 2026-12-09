"""Render the figure gallery from registered local images."""

from collections import defaultdict
from dataclasses import dataclass
import json
from pathlib import Path
from itertools import zip_longest
from urllib.parse import quote



CATEGORY_LABELS = {
    "bar": "柱状图",
    "line": "折线与曲线图",
    "scatter": "散点与气泡图",
    "heatmap": "热图",
    "histogram": "直方图",
    "area_density": "面积与密度图",
    "box_violin": "箱线与小提琴图",
    "pie_donut": "饼图与环形图",
    "radar": "雷达图",
    "multi_axes": "多轴图",
    "combo_multi_panel": "组合与多面板图",
    "diagram": "流程、架构与示意图",
    "other_chart": "其他图表",
    "unclassified": "未归类",
}

IMAGE_EXTENSIONS = {".png", ".jpg", ".jpeg", ".webp"}


@dataclass(frozen=True)
class Figure:
    id: str
    title: str
    source: str
    image: Path
    types: tuple[str, ...]


def load_figures(index):
    data = json.loads(index.read_text(encoding="utf-8-sig"))
    rows = data.get("candidates") if isinstance(data, dict) else data
    if not isinstance(rows, list):
        raise ValueError(f"Expected an array of figures or a candidates array in {index}")
    figures = []
    seen = set()
    for row in rows:
        if not isinstance(row, dict) or any(
            not isinstance(row.get(key), str) or not row[key].strip()
            for key in ("id", "title", "source", "image")
        ):
            raise ValueError(f"Each figure in {index} needs id, title, source, and image strings")
        types = row.get("types", [])
        if not isinstance(types, list) or any(not isinstance(value, str) for value in types):
            raise ValueError(f"Invalid types for {row['id']}")
        if row["id"] in seen:
            raise ValueError(f"Duplicate figure ID: {row['id']}")
        image = (index.parent / row["image"]).resolve()
        if image.suffix.lower() not in IMAGE_EXTENSIONS or not image.is_file():
            raise ValueError(f"Expected an existing PNG, JPEG, or WebP image for {row['id']}: {image}")
        seen.add(row["id"])
        figures.append(Figure(row["id"], row["title"], row["source"], image, tuple(dict.fromkeys(types))))
    return figures


def interleave(groups):
    for row in zip_longest(*groups):
        yield from (item for item in row if item is not None)


def gallery_data(refs):
    groups = defaultdict(lambda: defaultdict(list))
    for index, ref in enumerate(refs):
        for chart_type in ref.types or ("unclassified",):
            groups[chart_type][ref.source].append(index)

    order = dict.fromkeys((*CATEGORY_LABELS, *sorted(groups)))
    return {
        "figures": [
            {
                "id": ref.id,
                "title": ref.title,
                "source": ref.source,
                "image": f"/images/{quote(ref.id, safe='')}",
            }
            for ref in refs
        ],
        "categories": [
            {
                "id": key,
                "label": CATEGORY_LABELS.get(key, key),
                "figures": list(interleave(groups[key][source] for source in sorted(groups[key]))),
            }
            for key in order if groups.get(key)
        ],
    }


def render_gallery(data):
    template = Path(__file__).with_name("figure_gallery.html.in").read_text(encoding="utf-8")
    # Keep metadata in the same HTML file so it can be opened without a server.
    payload = json.dumps(data, ensure_ascii=False, separators=(",", ":")).replace("<", "\\u003c")
    return template.replace("__FIGURE_GALLERY_DATA__", payload)
