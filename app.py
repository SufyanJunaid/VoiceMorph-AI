import base64
import csv
import io
import json
import sqlite3
import threading
import time
import uuid
from contextlib import contextmanager, closing
from pathlib import Path

from flask import Flask, request, send_file, abort
from dsp import PRESETS, prepare, transform, wav, analyze

app = Flask(__name__)
app.config["MAX_CONTENT_LENGTH"] = 55 * 1024**2
DATA = Path(__file__).resolve().parent / "data"
lock = threading.Lock()


@contextmanager
def database():
    DATA.mkdir(exist_ok=True)
    con = sqlite3.connect(DATA / "studio.db")
    con.executescript("""
        CREATE TABLE IF NOT EXISTS samples(id TEXT PRIMARY KEY,language TEXT,speaker TEXT);
        CREATE TABLE IF NOT EXISTS runs(id TEXT PRIMARY KEY,settings TEXT,wer REAL);
        CREATE TABLE IF NOT EXISTS ratings(run TEXT,score INTEGER);
    """)
    with closing(con), con:
        yield con


@app.before_request
def local_only():
    if request.host.split(':')[0] not in ('localhost', '127.0.0.1'):
        abort(403)
    if request.method == "POST" and request.headers.get("X-Studio") != "1":
        abort(403)


@app.errorhandler(ValueError)
def invalid(err):
    return {"error": str(err)}, 400


@app.errorhandler(413)
def large(err):
    return {"error": "Combined upload exceeds 55 MB."}, 413


@app.get("/")
def index():
    return app.send_static_file("index.html")


@app.get("/studio")
def studio():
    with database() as db:
        samples = db.execute("SELECT * FROM samples ORDER BY rowid DESC").fetchall()
    return dict(samples=samples, presets=PRESETS)


@app.get("/sample/<uuid:key>")
def sample(key):
    path = DATA / f"{key}.wav"
    if not path.exists():
        abort(404)
    return send_file(path)


@app.post("/save")
def save():
    lang = request.form["language"]
    speaker = request.form["speaker"]
    if lang not in ("English", "Urdu") or speaker not in ("Member 1", "Member 2"):
        abort(400)
    key = str(uuid.uuid4())
    clip = prepare(request.files["source"].stream)
    with database() as db:
        (DATA / f"{key}.wav").write_bytes(wav(clip))
        db.execute("INSERT INTO samples VALUES(?,?,?)", (key, lang, speaker))
    return studio()


@app.post("/transform")
def process():
    name = request.form["preset"]
    pitch, speed, echo = (float(request.form[k]) for k in ("pitch", "speed", "echo"))
    if name not in PRESETS or not (-12 <= pitch <= 12 and .5 <= speed <= 2 and 0 <= echo <= .8):
        raise ValueError("Invalid voice settings.")
    with lock:
        start = time.perf_counter()
        original = x = prepare(request.files["source"].stream)
        similarity = None
        if name == "AI Voice":
            if request.form.get("consent") != "yes" or "target" not in request.files:
                raise ValueError("Add a reference clip and confirm permission.")
            target = prepare(request.files["target"].stream)
            if len(target) < 44100:
                raise ValueError("Use at least two seconds of reference speech.")
            import conversion
            x, embedding = conversion.convert(x, target)
        output = transform(x, name, pitch, speed, echo)
        elapsed = round(time.perf_counter()-start, 4)
        if name == "AI Voice":
            similarity = conversion.similarity(output, embedding)
        before, after = analyze(original), analyze(output)
        settings = dict(preset=name, pitch=pitch, speed=speed, echo=echo,
                        input_f0=before["f0"], output_f0=after["f0"],
                        processing_seconds=elapsed, similarity=similarity)
        key = str(uuid.uuid4())
        with database() as db:
            db.execute("INSERT INTO runs VALUES(?,?,NULL)", (key, json.dumps(settings)))
        return dict(id=key, before=before, after=after, **settings,
                    original=base64.b64encode(wav(original)).decode(),
                    audio=base64.b64encode(wav(output)).decode())


def wer(reference, heard):
    import unicodedata
    def words(s):
        return ''.join(' ' if unicodedata.category(c).startswith('P') else c
                       for c in s.casefold()).split()
    a, b = words(reference), words(heard)
    if not a or max(len(a), len(b)) > 500:
        raise ValueError("Enter a reference sentence and use up to 500 words.")
    row = list(range(len(b)+1))
    for i, word in enumerate(a, 1):
        prev, row = row, [i]
        for j, other in enumerate(b, 1):
            row.append(min(prev[j]+1, row[-1]+1, prev[j-1]+(word != other)))
    return round(100*row[-1]/len(a), 2)


@app.post("/evaluate/<uuid:key>")
def evaluate(key):
    key = str(key)
    with database() as db:
        if not db.execute("SELECT id FROM runs WHERE id=?", (key,)).fetchone():
            abort(404)
        if "score" in request.form:
            score = int(request.form["score"])
            if not 1 <= score <= 5:
                abort(400)
            db.execute("INSERT INTO ratings VALUES(?,?)", (key,score))
        else:
            rate = wer(request.form["reference"], request.form["heard"])
            db.execute("UPDATE runs SET wer=? WHERE id=?", (rate,key))
        mos,count = db.execute("SELECT round(avg(score),2),count(*) FROM ratings WHERE run=?", (key,)).fetchone()
        return dict(mos=mos, count=count, wer=db.execute("SELECT wer FROM runs WHERE id=?", (key,)).fetchone()[0])


@app.get("/results.csv")
def report():
    out = io.StringIO()
    writer = csv.writer(out)
    with database() as db:
        for i,(key,settings,rate,mean,n) in enumerate(db.execute("""
            SELECT id, settings, wer, round(avg(score),2),count(score)
            FROM runs LEFT JOIN ratings ON run=id GROUP BY id ORDER BY runs.rowid""")):
            row = json.loads(settings)
            if not i:
                writer.writerow(["run", *row, "wer_percent", "mos", "ratings"])
            writer.writerow([key,*row.values(),rate,mean,n])
    return send_file(io.BytesIO(out.getvalue().encode()),download_name="results.csv",as_attachment=True)


if __name__ == "__main__":
    import sys
    import webbrowser
    if "--open" in sys.argv:
        threading.Timer(1, lambda: webbrowser.open("http://127.0.0.1:7860")).start()
    app.run(port=7860)
