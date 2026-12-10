# RemNote TikZJax CJK (`remnote-tikzjax-cjk`)

Render LaTeX and **TikZ** diagrams (`tikzpicture`, `circuitikz`, `pgfplots`, `tikz-cd`, `chemfig`, `tikz-3dplot`) directly below `tikz` / `latex` code blocks in RemNote — **with out-of-the-box CJK (Chinese / Japanese / Korean) text compatibility** and **one-click HD PNG export**.

## Why This Repository Exists

This project builds upon the original [TikZJax](https://github.com/kisonecat/tikzjax) WebAssembly engine (by [@kisonecat](https://github.com/kisonecat) and [@drgrice1's fork](https://github.com/drgrice1/tikzjax/tree/ww-modifications)) and [obsidian-tikzjax](https://github.com/artisticat1/obsidian-tikzjax) (by [@artisticat1](https://github.com/artisticat1)).

Although TikZJax ports exist on some note-taking platforms, **almost none handle Chinese / CJK characters**: native TikZJax bundles only basic Computer Modern fonts without CJK TeX packages, so Chinese labels inside diagrams fail compilation or vanish. **`remnote-tikzjax-cjk`** brings full CJK-ready TikZ rendering to RemNote:
- **Out-of-the-box CJK Support**: Reserves exact mixed-script horizontal widths with `\makebox` during WebAssembly TeX layout and restores native CJK text into the rendered SVG.
- **One-Click Copy / Download HD PNG**: Hover over the rendered diagram and click the top-left button to copy a 3x high-DPI PNG (with embedded Computer Modern math fonts and resolved theme colors) to the clipboard (automatically falling back to PNG download if restricted by browser iframe permissions).
- **Dark Mode & Sandboxed Storage Resilience**: Automatically adapts diagram strokes for RemNote dark mode and gracefully handles sandboxed iframe storage.

> Cross-platform siblings: [`obsidian-tikzjax-cjk`](https://github.com/EchoJustus/obsidian-tikzjax-cjk) · [`logseq-tikzjax-cjk`](https://github.com/EchoJustus/logseq-tikzjax-cjk)

---

## Usage

1. Type `/tikz` (using the `/Insert TikZ Diagram (CJK)` command registered by this plugin) **or** create any RemNote Code Block (`/code`) containing `\begin{tikzpicture}` / `\begin{circuitikz}` / `\begin{tikzcd}` / `\chemfig` (or starting with `% tikz`).
2. The compiled diagram automatically renders cleanly right underneath the code block!

Example code block content:

```latex
\begin{document}
  \begin{tikzpicture}[>=stealth, node distance=2.8cm]
    \node[draw, rounded corners] (a) {记忆编码};
    \node[draw, rounded corners, right of=a] (b) {间隔重复 $\Delta t$};
    \draw[->] (a) -- (b);
  \end{tikzpicture}
\end{document}
```

---

## Building from Source

```bash
npm install
npm run build
```

This produces `dist/` and `Plugin.zip`.
- **Local Live Development**: Run `npm run dev` (serves `dist/` on `http://localhost:8080`) and click **Settings → Plugins → Build → Develop from localhost** in RemNote.
- **Manual Zip Upload**: Upload `Plugin.zip` via **Settings → Plugins → Build → Upload plugin**.

## Acknowledgements & License

- [TikZJax](https://github.com/kisonecat/tikzjax) by [@kisonecat](https://github.com/kisonecat) & [@drgrice1's fork](https://github.com/drgrice1/tikzjax/tree/ww-modifications)
- [obsidian-tikzjax](https://github.com/artisticat1/obsidian-tikzjax) by [@artisticat1](https://github.com/artisticat1)
- Licensed under the [MIT License](./LICENSE).
