# RemNote TikZJax (`remnote-tikzjax`)

Render LaTeX and **TikZ** diagrams (`tikzpicture`, `circuitikz`, `pgfplots`, `tikz-cd`, `chemfig`, `forest`, `siunitx`, `tikz-3dplot`, `tikz-feynhand`) directly inside RemNote notes and flashcards — with **native CJK (Chinese / Japanese / Korean) layout**, **44 bundled TeX packages**, **preamble snapshots**, and **one-click 3x HD PNG export**.

[![Support me on Ko-fi](https://img.shields.io/badge/Support%20me%20on-Ko--fi-a464d9?logo=ko-fi&logoColor=white)](https://ko-fi.com/echojustus)

> Cross-platform siblings: [`obsidian-tikzjax`](https://github.com/EchoJustus/obsidian-tikzjax) · [`logseq-tikzjax`](https://github.com/EchoJustus/logseq-tikzjax) · [`clogem-plugin.tikz`](https://github.com/Cloyez/clogem-press-plugins/tree/main/tikz)

---

## Highlights

- **44 Bundled TeX Packages & Sandboxed Resilience**: Includes `forest`, `siunitx`, `mathtools`, `xparse`/`expl3`, `circuitikz`, `pgfplots`, `chemfig`, `tikz-cd`, `tikz-3dplot`, and `tikz-feynhand`; runs cleanly in RemNote's sandboxed widget iframes with zero `localStorage` reliance.
- **One-Click Copy / Download 3x HD PNG**: Hover over any rendered diagram and click the top-left button to copy a 3x high-DPI PNG (with embedded WOFF2 Computer Modern math fonts and resolved theme colors) ~~to the clipboard~~, automatically falling back to PNG download when restricted by iframe permissions.
- **Native `\DeclareUnicodeCharacter` CJK Support**: Supports Chinese/Japanese/Korean labels, `text width=...` automatic line breaking with CJK punctuation rules, and **Chinese TikZ node IDs** (e.g. `\node (编码) {记忆编码}; \draw (编码) -- (复习);`).

---

## Usage

**Slash command `/tikz`**: Focus any Rem and type `/tikz` (or select **TikZ Diagram** / **Render TikZ Diagram** from the Rem menu) to turn the Rem into a `#TikZ` code block with a starter CJK template.

> Both concise `\begin{tikzpicture}...\end{tikzpicture}` blocks and full `\usepackage{...}\begin{document}...\end{document}` blocks compile automatically underneath the editor and on flashcards:



<img width="456" align="right" src="./imgs/capture-plot1.png">



```latex
\begin{tikzpicture}[domain=0:4]
  \draw[very thin,color=gray] (-0.1,-1.1) grid (3.9,3.9);
  \draw[->] (-0.2,0) -- (4.2,0) node[right] {$x$};
  \draw[->] (0,-1.2) -- (0,4.2) node[above] {$f(x)$};
  \draw[color=red]    plot (\x,\x)             node[right] {$f(x) =x$};
  \draw[color=blue]   plot (\x,{sin(\x r)})    node[right] {$f(x) = \sin x$};
  \draw[color=orange] plot (\x,{0.05*exp(\x)}) node[right] {$f(x) = \frac{1}{20} \mathrm e^x$};
\end{tikzpicture}
```



<img width="456" align="right" src="./imgs/capture-plot2.png">



```latex
\usepackage{tikz}
\usepackage{amsmath}
\usetikzlibrary{arrows.meta, positioning, calc, backgrounds}
\definecolor{TrueWhite}{RGB}{254, 254, 254}
\definecolor{TrueBlack}{RGB}{10, 10, 10}
\definecolor{EconBlue}{RGB}{30, 90, 180}
\definecolor{EconRed}{RGB}{200, 45, 45}
\definecolor{EconGreen}{RGB}{35, 135, 75}
\definecolor{EconOrange}{RGB}{215, 115, 20}
\definecolor{EconGray}{RGB}{120, 120, 120}
\begin{document}
\begin{tikzpicture}[
    background rectangle/.style={fill=TrueWhite, draw=TrueBlack!20, rounded corners=4pt},
    show background rectangle,
    inner frame sep=10pt,
    draw=TrueBlack,
    text=TrueBlack,
    >=Stealth,
    font=\small,
    styleAxis/.style={->, thick, draw=TrueBlack}
]
\fill[EconGreen!20] (0,1.6) rectangle (2.2,3.2);
\fill[EconOrange!35] (2.2,1.6) -- (2.2,3.2) -- (3.3,2.4) -- cycle;
\draw[styleAxis] (0,0) -- (6.2,0) node[below] {产量 $Q$};
\draw[styleAxis] (0,0) -- (0,5.0) node[left] {价格 $P$};
\node[below left] at (0,0) {$O$};
\draw[very thick, draw=EconBlue] (0,4.8) -- (5.2,1.02) node[right] {需求曲线 $D$};
\draw[very thick, draw=EconRed] (0,0.0) -- (5.2,3.78) node[right] {税前供给 $S$};
\draw[thick, dashed, draw=EconRed] (0,1.6) -- (4.4,4.8) node[right] {税后供给 $S + t$};
\draw[dashed, draw=EconGray] (0,3.2) node[left, text=TrueBlack] {$P_d$} -- (2.2,3.2);
\draw[dashed, draw=EconGray] (0,2.4) node[left, text=TrueBlack] {$P^*$} -- (3.3,2.4) -- (3.3,0) node[below, text=TrueBlack] {$Q^*$};
\draw[dashed, draw=EconGray] (0,1.6) node[left, text=TrueBlack] {$P_s$} -- (2.2,1.6) -- (2.2,0) node[below, text=TrueBlack] {$Q_t$};
\draw[thick, <->, draw=TrueBlack] (2.2,1.6) -- (2.2,3.2) node[midway, left] {$t$};
\node[text=EconGreen] at (1.1,2.75) {政府税收 $T$};
\node[text=EconOrange] at (2.8,2.4) {无谓损失};
\fill[TrueBlack] (3.3,2.4) circle (2pt) node[right] {均衡点 $E^*$};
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

- [TikZJax](https://github.com/kisonecat/tikzjax) by [@kisonecat](https://github.com/kisonecat) & [@drgrice1](https://github.com/drgrice1/tikzjax)
- [tikzjax-next](https://github.com/JackVinati/tikzjax-next) by [@JackVinati](https://github.com/JackVinati)
- [obsidian-tikzjax](https://github.com/artisticat1/obsidian-tikzjax) by [@artisticat1](https://github.com/artisticat1)
- Licensed under [GPL-3.0-or-later](./LICENSE) (see [NOTICE](./NOTICE)).
