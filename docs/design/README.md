# README visuals

The four animated images in `docs/assets/` are generated, not drawn: `node docs/design/build.mjs` (Node 22,
no dependencies) rewrites them, and CI fails if they are out of date.

| Image | Built from |
|---|---|
| `banner.svg` | The Python demo's verified-line count in `transcript-python.txt` (one cell per line of the port, hollow = never ran), and the median Python speedup from `benchmarks/results/` |
| `demo.svg` | `transcript-python.txt`, a real `fast-anything` run on `examples/fuzzy-dedupe` with `NO_COLOR=1`. The run's own temp path is rewritten to `.fast/`. Lines over 104 characters are cut with `...`; nothing else is edited |
| `speedup.svg` | Every `benchmarks/results/*.json`: the bar is the median of the runs, the whisker the min to max |
| `pipeline.svg` | The five commands, with the stages this repository extends outlined |

The transcript was captured once, at commit `4878478`, on the machine described in `BENCHMARKS.md`. It contains a
bench step whose A/A noise (29%) was high because other apps were running; the animated terminal therefore shows
only the `verify --coverage` step. To refresh it, rerun the commands in the transcript and replace the file.

The images use system fonts and pure SVG/CSS, so they animate when embedded with `<img>` on GitHub, and they
stop moving when the viewer's system asks for reduced motion.
