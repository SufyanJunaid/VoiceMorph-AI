import io
import math
import numpy as np
import soundfile as sf
from scipy import signal

SR = 22050
PRESETS = {
    "Robot": (0, 1, 0), "Chipmunk": (7, 1.12, 0),
    "Monster": (-7, .88, 0), "Ghost": (2, .94, .48),
    "Alien": (4, 1, .12), "Cartoon": (3, 1.36, 0),
    "Custom": (0, 1, 0), "AI Voice": (0, 1, 0)
}


def normalize(x):
    peak = np.max(np.abs(x))
    if not np.isfinite(peak) or peak < 1e-5:
        raise ValueError("No usable sound detected. Try a louder recording.")
    return (x * (.94 / peak)).astype("float32")


def prepare(file):
    try:
        with sf.SoundFile(file) as f:
            if not 8000 <= f.samplerate <= 192000 or f.channels > 8 or f.frames > f.samplerate * 60:
                raise ValueError("Use up to 60 seconds of audio at 8–192 kHz.")
            rate = f.samplerate
            x = f.read(dtype="float32", always_2d=True).mean(axis=1)
    except sf.LibsndfileError as exc:
        raise ValueError("Cannot read this clip. Try a WAV recording.") from exc
    if len(x) < rate * .35:
        raise ValueError("Please record at least 0.35 seconds.")
    gcd = math.gcd(rate, SR)
    x = signal.resample_poly(x - x.mean(), SR // gcd, rate // gcd)
    x = normalize(x)
    active = np.flatnonzero(abs(x) > .015)
    x = x[max(0, active[0]-1102):active[-1]+1103]
    if len(x) < SR * .35:
        raise ValueError("Please record a longer phrase.")
    return x


def wav(x):
    buf = io.BytesIO()
    sf.write(buf, x, SR, format="WAV", subtype="PCM_16")
    return buf.getvalue()


def transform(x, preset, pitch, speed, echo):
    if pitch or speed != 1:
        import librosa
        # One phase-vocoder pass handles both duration and pitch.
        factor = 2 ** (pitch / 12)
        x = librosa.effects.time_stretch(x, rate=speed/factor)
        x = signal.resample(x, round(len(x)/factor))
    t = np.arange(len(x)) / SR
    if preset == "Robot":
        x = np.tanh(2*x) * (.28 + .85*np.sin(2*np.pi*67*t))
    elif preset == "Alien":
        bp = signal.butter(3, [240, 4600], fs=SR, btype="bandpass", output="sos")
        x = signal.sosfilt(bp, x) * (.6 + .65*np.sin(900*t + 8*np.sin(35*t)))
    elif preset == "Ghost":
        rt = np.arange(SR) / SR
        impulse = np.random.default_rng(9).normal(size=SR)*np.exp(-6*rt)
        x = np.pad(x, (0, SR-1)) + .012*signal.fftconvolve(x, impulse)
    elif preset == "Monster":
        x = np.tanh(2.7*x) * (1 + .2*np.sin(53*t))
    if echo:
        delay = int(.235*SR)
        mix = np.pad(x, (0, 3*delay))
        for i in range(1, 4):
            mix[i*delay:i*delay+len(x)] += x * echo**i
        x = mix
    return normalize(x)


def analyze(x):
    # Autocorrelation pitch from voiced 46 ms windows, with peak interpolation.
    frames = np.lib.stride_tricks.sliding_window_view(x, 1024)[::441]
    frames = frames - frames.mean(axis=1, keepdims=True)
    fft = np.fft.rfft(frames, 2048)
    ac = np.fft.irfft(abs(fft)**2)
    pitches = []
    for row in ac[ac[:, 0] > .01*ac[:, 0].max()]:
        peaks = signal.find_peaks(row)[0]
        peaks = peaks[(peaks >= 25) & (peaks <= 490)]
        if len(peaks):
            k = peaks[np.argmax(row[peaks])]
            if row[k] > .38*row[0]:
                a,b,c = row[k-1:k+2]
                pitches.append(SR/(k+.5*(a-c)/(a-2*b+c)))
    # Fixed-size spectrogram, low frequencies first.
    hop = max(1, (len(x)-512)//399)
    blocks = np.lib.stride_tricks.sliding_window_view(x, 512)[::hop][:400]
    mag = abs(np.fft.rfft(blocks*np.hanning(512)))[:, :186]
    db = 20*np.log10(mag/(mag.max()+1e-9)+1e-8)
    return dict(seconds=round(len(x)/SR, 2),
                f0=round(float(np.median(pitches)), 1) if pitches else None,
                spectrum=np.clip((db+72)*255/72, 0, 255).astype('uint8').tolist())
