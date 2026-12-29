import io
import tempfile
import unittest
import base64
from pathlib import Path
import numpy as np
import soundfile as sf
import app
from dsp import SR, PRESETS, analyze, transform, prepare, wav


class StudioTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.addCleanup(setattr, app, "DATA", app.DATA)
        app.DATA = Path(folder.name)
        app.app.testing = True
        self.client = app.app.test_client()
        self.audio = Path("static/demo.wav").read_bytes()

    def post(self, path, **data):
        return self.client.post(path, data=data, headers={"X-Studio": "1"})

    def run_voice(self, name, **kwargs):
        pitch, speed, echo = PRESETS[name]
        return self.post("/transform", source=(io.BytesIO(self.audio),"speech.wav"),
                         preset=name, pitch=pitch, speed=speed, echo=echo, **kwargs)

    def test_dsp(self):
        x = np.sin(2*np.pi*220*np.arange(SR)/SR).astype("float32")
        shifted = transform(x,"Custom",12,1.25,0)
        self.assertAlmostEqual(analyze(shifted)["f0"],440,delta=5)
        self.assertAlmostEqual(len(shifted)/SR,.8,delta=.01)
        for name in list(PRESETS)[:-1]:
            with self.subTest(name=name):
                result = self.run_voice(name).get_json()
                y, sr = sf.read(io.BytesIO(base64.b64decode(result["audio"])))
                self.assertEqual(sr, SR)
                self.assertGreater(y.std(),.001)
                self.assertLess(abs(y).max(),1)

    def test_ai(self):
        self.assertEqual(self.run_voice("AI Voice").status_code,400)
        target = Path("fixtures/reference.wav").read_bytes()
        result = self.run_voice("AI Voice",consent="yes",target=(io.BytesIO(target),"ref.wav")).get_json()
        self.assertTrue(-1 <= result["similarity"] <= 1)
        print("AI", result["similarity"], result["processing_seconds"])
        self.assertGreater(result["after"]["seconds"], 1)
        self.assertNotEqual(result["original"], result["audio"])

    def test_collection_and_metrics(self):
        self.assertEqual(app.wer("یہ ایک کتاب ہے۔","یہ کتاب ہے"),25)
        saved = self.post("/save", source=(io.BytesIO(self.audio),"speech.wav"),
                          language="English", speaker="Member 1").get_json()
        self.assertEqual(len(saved["samples"]),1)
        path = "/evaluate/"+self.run_voice("Robot").get_json()["id"]
        self.post(path, score=3)
        self.assertEqual(self.post(path,score=4).get_json()["mos"],3.5)
        self.assertEqual(self.post(path,reference="one two",heard="one").get_json()["wer"],50)
        self.assertIn(b"Robot",self.client.get("/results.csv").data)
        with self.assertRaises(ValueError):
            prepare(io.BytesIO(wav(np.zeros(SR))))


if __name__ == "__main__":
    unittest.main()
