# 论文参考工作台

图表范式、修辞范例、引文核对和 Agent 审核，共用一个本地浏览器界面。你可以勾选参考材料，记录想借鉴的写法，再把选择交给 Agent，或审核 Agent 提出的候选。

## 快速开始

需要 **Python 3.10 或更新版本**。工作台只用 Python 标准库，无需安装依赖。

1. 从 GitHub Releases 下载并解压 ZIP，或克隆本仓库。
2. Windows 双击 `Open Workbench.cmd`，或在仓库目录运行 `python workbench.py serve --open`。macOS 和 Linux 若使用 `python3`，将下文的 `python` 换为 `python3`。
3. 浏览器访问 [127.0.0.1:8765](http://127.0.0.1:8765/)。启动终端会显示服务地址，按 `Ctrl+C` 停止。如果端口已被占用，可运行 `python workbench.py serve --port 8766 --open`。

随包提供合成修辞段落、虚构 BibTeX 和可再分发的示例图。首次打开时可用「修辞范例」里的「试用示例」查看检索结果，用示例提案测试审核。

## 工作台怎么用

| 页签 | 操作 |
| --- | --- |
| 图表范式 | 按图型、来源或关键词筛选，点开大图对照版式，勾选需要留存的范例。 |
| 修辞范例 | 粘贴原稿，选择段落所属章节和修辞目的，浏览最多八条候选。查看原文、来源行号和段落 ID，勾选后填写具体借鉴点。 |
| 引用核对 | 载入自己的 `.bib`，按题名打开 Google Scholar，粘贴候选 BibTeX，逐字段核对。可导出核对记录。 |
| 我的勾选 | 查看图表和修辞选择，编辑备注或移除单项。 |
| Agent 提案 | 查看候选及理由，逐项勾选采纳后提交。Agent 可读取每项决定。 |

## 自建修辞知识库

原版 **paper-writing** 技能的修辞知识库来自 **自然语言处理（NLP）论文**。初始样本选自 ACL、EMNLP 和 NAACL 的正式长文。示例库用来演示操作。长期使用时，建议选用自己领域、目标期刊或会议的论文建库，使检索结果更贴近你要写的章节和读者。

1. **选文。** 按目标领域、文体和发表场合选论文。尽量覆盖引言、相关工作、方法、实验设置、结果、讨论、局限和结论，保留题名、作者、DOI 或原文链接。
2. **抽取。** 用 MinerU 等工具把 PDF 转成 UTF-8 Markdown，每篇一份。保留标题层级和段落空行。抽查 PDF 与 Markdown 是否一致，修正双栏串行、断段、图注混入正文等问题。原始 PDF 和抽取稿留在本地。
3. **建索引。** 把 Markdown 放进 `local/papers/`。脚本按标题和段落切分，记录章节、原文、段落 ID、行号与哈希。建议先用少量论文抽查切段结果和章节分类。当前规则面向英文论文。
4. **加载和试查。** 启动时指定索引，用自己的一段原稿试查。核对命中的段落和来源，补充覆盖不足的章节。加文或修订抽取稿后重新建索引并重启服务。

```sh
python build_rhetoric_corpus.py local/papers local/rhetoric.json
python workbench.py --rhetoric-corpus local/rhetoric.json serve --open
```

Markdown 建议用一级标题写论文名，用二级或三级标题写 `Introduction`、`Methods`、`Results` 等章节，正文段落用空行隔开。索引包含原文，分享前请核对来源许可和引用范围。若已有 MinerU 批处理，可将兼容的进度与验收记录放在 `state/mineru-corpus/`，用 `--source-root` 指定相对 Markdown 路径的根目录。PDF 抽取由用户自己的工具链完成。

## 从选例到修稿

1. **确定段落任务。** 给出原稿、章节和修改目的，例如先交代整体结果，再说明例外。整理本稿事实、证据、分母、比较方向、适用范围和对应引文。
2. **选写法。** 在「修辞范例」检索并勾选，写明想借鉴的部分，例如怎样限定结论、怎样衔接证据与解释。也可让 Agent 先给候选，再由你审核。
3. **起草和审阅。** 按事实库另起一版草稿，逐句核对数字、单位、方向、限定语和引用。原技能用 Claude 整理大纲、Gemini 起草、Claude 审阅。也可以用自己的模型或人工完成这几步。
4. **写入和编译。** 审阅通过后，把获准采用的修改写回文稿，检查交叉引用、图表和编译结果。工作台负责检索、交接与记录审核，模型调用和文稿写回由用户的写作流程完成。

### Agent 命令

```sh
python workbench.py figure-index
python workbench.py rhetoric-index
python workbench.py propose examples/proposal.json
python workbench.py status
```

提案 JSON 包含 `title` 和 `items`。每项填写 `kind`（`figure` 或 `rhetoric`）、对应索引中的 `id`，以及可选的 `reason`。`status` 的 `selection` 带用户备注，`proposal.review.items` 的 `accepted` 表示逐项采纳结果。修辞页的 JSON 导入和导出可以连同原稿、修辞任务、候选或试稿一起交接。使用自建索引时，Agent 命令和服务端须传同一套 `--rhetoric-corpus`、`--figures` 和 `--state-dir` 参数。

## 使用自己的图库和引用库

图库可用 `--figures` 加载本地 JSON。每条图记录填写 `id`、`title`、`source`、`image` 和可选的 `types`。图像路径可绝对指定，也可相对于 JSON 所在目录。格式见 [figures.json](examples/figures.json)。已有 Plot Is All You Need 图库的用户也可使用其 `reference_index.py` 生成的 `candidates` JSON。

```sh
python workbench.py --figures local/figures.json --rhetoric-corpus local/rhetoric.json serve --bib local/references.bib --manuscript local/main.tex --open
```

`--bib` 设定默认引用库，`--manuscript` 可选，用于标记已在正文中引用的条目。手动核对的结果取决于你提供的 BibTeX。来源、版本或年份有争议时，可用正式出版页面复核。

工作台监听本机回环地址。勾选和提案写入 `state/` 或指定的 `--state-dir`。修辞编辑草稿和引用核对进度按工作台地址保存于当前浏览器。仓库默认忽略 `local/` 与 `state/`。离线可用本地检索、勾选和 BibTeX 文本比对。打开 Google Scholar 或 DOI 页面需要联网。

## 许可

原创代码、文档和合成示例采用 [PolyForm Noncommercial License 1.0.0](LICENSE)，按许可条款仅授权其允许的用途。用于商用时需另取得授权。上游图库模板、图库渲染代码的上游部分和示例图保留 [MIT 许可](LICENSE.plot-is-all-you-need)。见 [NOTICE](NOTICE)。
