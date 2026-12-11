# RemNote TikZJax (`remnote-tikzjax`)

Render LaTeX and **TikZ** diagrams (`tikzpicture`, `circuitikz`, `pgfplots`, `tikz-cd`, `chemfig`, `forest`, `siunitx`, `tikz-3dplot`, `tikz-feynhand`) directly inside RemNote notes and flashcards — with **native CJK (Chinese / Japanese / Korean) layout**, **44 bundled TeX packages**, **preamble snapshots**, and **one-click 3x HD PNG export**.

> Cross-platform siblings: [`obsidian-tikzjax`](https://github.com/EchoJustus/obsidian-tikzjax) · [`logseq-tikzjax`](https://github.com/EchoJustus/logseq-tikzjax) · [`clogem-plugin.tikz`](https://github.com/Cloyez/clogem-press-plugins/tree/main/tikz)

---

## Highlights

- **Native `\DeclareUnicodeCharacter` CJK Support**: Supports Chinese/Japanese/Korean labels, `text width=...` automatic line breaking with CJK punctuation rules, and **Chinese TikZ node IDs** (e.g. `\node (编码) {记忆编码}; \draw (编码) -- (复习);`).
- **One-Click Copy / Download 3x HD PNG**: Hover over any rendered diagram and click the top-left button to copy a 3x high-DPI PNG (with embedded WOFF2 Computer Modern math fonts and resolved theme colors) to the clipboard, automatically falling back to PNG download when restricted by iframe permissions.
- **44 Bundled TeX Packages & Sandboxed Resilience**: Includes `forest`, `siunitx`, `mathtools`, `xparse`/`expl3`, `circuitikz`, `pgfplots`, `chemfig`, `tikz-cd`, `tikz-3dplot`, and `tikz-feynhand`; runs cleanly in RemNote's sandboxed widget iframes with zero `localStorage` reliance.

---

## Usage

1. **Slash command `/tikz`**: Focus any Rem and type `/tikz` (or select **TikZ Diagram** / **Render TikZ Diagram** from the Rem menu) to turn the Rem into a `#TikZ` code block with a starter CJK template.
2. **Automatic `/code` block detection**: Create a standard RemNote `/code` block and either paste `\begin{tikzpicture}...\end{tikzpicture}` (or `circuitikz`, `tikzcd`, `forest`, `chemfig`, `%!tikz`) or set its code language to `tikz` — the plugin automatically attaches `#TikZ` and renders the diagram underneath.
3. Both concise `\begin{tikzpicture}...\end{tikzpicture}` blocks and full `\usepackage{...}\begin{document}...\end{document}` blocks compile automatically underneath the editor and on flashcards:

```latex
\begin{tikzpicture}[>=stealth, node distance=3cm]
  \node[draw, rounded corners] (编码) {记忆编码};
  \node[draw, rounded corners, right of=编码] (复习) {间隔重复 $\Delta t$};
  \draw[->] (编码) -- (复习);
\end{tikzpicture}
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

- [TikZJax](https://github.com/kisonecat/tikzjax) by [@kisonecat](https://github.com/kisonecat) & [@drgrice1](https://github.com/drgrice1/tikzjax)
- [tikzjax-next](https://github.com/JackVinati/tikzjax-next) by [@JackVinati](https://github.com/JackVinati)
- [obsidian-tikzjax](https://github.com/artisticat1/obsidian-tikzjax) by [@artisticat1](https://github.com/artisticat1)
- Licensed under [GPL-3.0-or-later](./LICENSE) (see [NOTICE](./NOTICE)).
