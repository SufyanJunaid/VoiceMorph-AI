"""Assemble the GitHub Pages branch from the shared studio and web adapter."""
from pathlib import Path
import shutil

dest = Path(".testing/site")
dest.mkdir(exist_ok=True, parents=True)
runtime = Path(".testing/node_modules/onnxruntime-web/dist")
shutil.copy(runtime/"ort-wasm-simd-threaded.mjs", dest/"runtime.js")
for name in ("ort-wasm-simd-threaded.wasm","ort.wasm.min.js"):
    shutil.copy(runtime/name, dest)
shutil.copy("openvoice/LICENSE", dest/"OpenVoice-LICENSE.txt")
(dest/".nojekyll").touch()
for path in ("static/demo.wav", "static/style.css", "web/audio.js", "web/browser.js"):
    shutil.copy(path, dest)
html = Path("static/index.html").read_text(encoding="utf-8")
html = html.replace("/static/", "./").replace("/results.csv", "#results")
html = html.replace('<script defer', '<script defer src="./browser.js"></script><script defer')
html = html.replace("Local studio", "On-device audio").replace("Use 5–15 seconds", "First use downloads about 144 MB. Conversion may take several minutes. Use 5–15 seconds")
html = html.replace("<head>", '<head><link rel="icon" href="data:,">')
html = html.replace("Save the prepared source as a local WAV.", "Save this clip in this browser on this device.")
(dest/"index.html").write_text(html, encoding="utf-8")
js = Path("static/app.js").read_text(encoding="utf-8")
js = js[:js.index("async function api(")] + "const api=browserApi;\n" + js[js.index("function button("):]
js = js.replace("/static/demo.wav","./demo.wav").replace("await (await fetch('/sample/'+key)).blob()", "(await store('samples','get',key)).source")
js = js[:js.index("    const asWav=")] + "    const blob=r.audio, original=r.original;\n" + js[js.index("    const [buffer,sourceBuffer]"):]
(dest/"app.js").write_text(js, encoding="utf-8")
