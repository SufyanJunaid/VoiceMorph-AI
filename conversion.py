"""Local OpenVoice V2 inference on mono 22.05 kHz speech."""
import hashlib
import json
from functools import lru_cache
from pathlib import Path

ROOT = Path(__file__).resolve().parent / "model"
DIGEST = "9652c27e92b6b2a91632590ac9962ef7ae2b712e5c5b7f4c34ec55ee2b37ab9e"


@lru_cache(maxsize=1)
def load_model():
    import torch
    from openvoice.models import SynthesizerTrn

    path = ROOT / "checkpoint.pth"
    if not path.exists() or hashlib.sha256(path.read_bytes()).hexdigest() != DIGEST:
        raise ValueError("OpenVoice weights missing or incomplete. Run setup.cmd.")
    torch.set_num_threads(4)
    cfg = json.loads((ROOT / "config.json").read_text())
    net = SynthesizerTrn(0, 513, n_speakers=0, **cfg["model"])
    state = torch.load(path, map_location="cpu", weights_only=True)["model"]
    net.load_state_dict(state)
    return net.eval()


def convert(source, target):
    import torch
    net = load_model()

    def spectrum(x):
        wave = torch.from_numpy(x).reshape(1, -1)
        wave = torch.nn.functional.pad(wave, (384, 384), mode="reflect")
        stft = torch.stft(wave, 1024, 256, window=torch.hann_window(1024),
                          center=False, return_complex=True)
        return (stft.abs().square() + 1e-6).sqrt()

    def embedding(spec):
        return net.ref_enc(spec.transpose(1, 2)).unsqueeze(-1)

    with torch.inference_mode():
        spec = spectrum(source)
        speaker = embedding(spectrum(target))
        result = net.voice_conversion(spec, torch.tensor([spec.size(-1)]),
                                      embedding(spec), speaker, tau=0.3)
        return result[0][0, 0].numpy(), speaker


def similarity(output, target_embedding):
    import torch
    with torch.inference_mode():
        wave = torch.from_numpy(output).reshape(1, -1)
        wave = torch.nn.functional.pad(wave, (384, 384), mode="reflect")
        spec = torch.stft(wave, 1024, 256, window=torch.hann_window(1024),
                          center=False, return_complex=True)
        emb = load_model().ref_enc((spec.abs().square()+1e-6).sqrt().transpose(1, 2))
        return round(torch.cosine_similarity(emb, target_embedding.squeeze(-1)).item(), 4)
