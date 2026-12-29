"""Build the OpenVoice V2 inference graphs for the static site."""
from pathlib import Path
import torch
from conversion import load_model

dest = Path(".testing/site")
dest.mkdir(exist_ok=True, parents=True)


class Converter(torch.nn.Module):
    def __init__(self, net):
        super().__init__()
        self.net = net

    def forward(self, spec, source, target):
        length = torch._shape_as_tensor(spec)[2:3]
        return self.net.voice_conversion(spec, length, source, target, tau=.3)[0]


if __name__ == "__main__":
    net = load_model()
    for layer in net.modules():
        if hasattr(layer, "weight_g"):
            torch.nn.utils.remove_weight_norm(layer)
    spec = torch.rand(1, 513, 160)
    speaker = torch.rand(1, 256, 1)
    torch.onnx.export(net.ref_enc, (spec.transpose(1, 2),), str(dest/"speaker.onnx"),
                      input_names=["spec"], output_names=["embedding"],
                      dynamic_axes={"spec": {1: "frames"}}, opset_version=17, dynamo=False)
    tmp = dest.parent/"converter.onnx"
    torch.onnx.export(Converter(net).eval(), (spec, speaker, speaker.clone()), str(tmp),
                      input_names=["spec","source","target"], output_names=["wave"],
                      dynamic_axes={"spec": {2: "frames"}, "wave": {2: "samples"}},
                      opset_version=17, dynamo=False)
    with tmp.open("rb") as f:
        for i in range(3):
            (dest/f"voice-{i}.bin").write_bytes(f.read(44000000))
        assert not f.read()
