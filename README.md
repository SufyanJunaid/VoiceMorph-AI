# VoiceMorph AI

A voice studio for the Speech Processing course project by Muhammad Sufyan Junaid and Masahab Javed.

[Open VoiceMorph AI in your browser](https://sufyanjunaid.github.io/VoiceMorph-AI/)

## Run on Windows

Install 64-bit Python 3.13 with the py launcher and run setup.cmd for the first installation. Double-click **Start VoiceMorph.cmd** and keep its console open. Open http://127.0.0.1:7860 in Chrome or Edge if the browser does not appear. Press Ctrl+C in the console to stop. Initial setup needs internet. Audio processing runs locally.

## Demonstration

1. Select **Try demo speech**, choose Robot and press **Transform voice**. Play both tracks and export the WAV. Click a waveform to seek.
2. Try Monster, Chipmunk, Alien, Ghost and Cartoon. The sliders show the actual preset values. Reset restores them. Custom starts without character effects. Pitch is in semitones, speed is a multiplier and echo controls delayed signal gain.
3. Select **AI Voice**, record or upload a reference from a consenting speaker, confirm permission and transform. Use 5–15 seconds of clear speech without music or overlapping voices. The two Windows synthetic speech fixtures are for functional testing. The source is static/demo.wav and the second voice is fixtures/reference.wav.
4. The first AI or pitch-shifting run may take longer. Use clips up to 60 seconds. The browser decodes supported formats such as WAV and MP3. Allow microphone access for recording.

## Collection and evaluation

Collect 30 original recordings in English and Urdu across both members, varying pitch, duration and speaking style. After recording, choose **Save to sample collection**, select language and speaker, then save. Samples lets you reuse recordings as source or target. Keep distinct reference clips for conversion. The proposal included no personal recordings, consent records or listener feedback.

The browser mixes channels and prepares PCM WAV. The server resamples to 22,050 Hz when needed, removes DC, normalizes peaks and trims quiet edges. Internal pauses remain. The original comparison track uses the prepared source. WAV exports are mono 16-bit.

- Pitch is the median autocorrelation F0 estimate over voiced windows. Effects with strong harmonics or noise can cause octave errors or unavailable F0.
- Waveforms show amplitude over time. Spectrograms show relative energy from 0 to 8 kHz, low frequencies at the bottom. Each panel spans its own duration.
- Processing time includes preprocessing, transformation and any first model load. It excludes analysis, network transfer and rendering.
- AI similarity is cosine similarity between OpenVoice reference embeddings of the target and final output. It is a model-dependent proxy, not a percentage or independent speaker identification test.
- Open **Listener evaluation** and let each listener score once from 1 to 5. The mean opinion score is per conversion. Enter the original transcript and a listener's transcription of the output to compute word error rate. WER is word-level edit distance divided by reference length, expressed as a percentage. It ignores case and punctuation. There is no automatic transcription.
- Download **Results CSV** for all runs. Scores and WER belong to the current output, so complete evaluation before replacing it. The first eight characters of the run ID appear in the exported WAV filename.

Only explicitly saved recordings persist in data as WAV files. The local SQLite database stores their labels, conversion settings, metrics and ratings. Keep this folder private. Export outputs before leaving the page.

## Implementation and verification

The interface uses Flask, HTML, CSS, Canvas and browser audio APIs. dsp.py implements preprocessing, phase-vocoder stretching with resampling, modulation, filtering, convolution reverb, delay and analysis. conversion.py runs the pretrained OpenVoice V2 tone-color converter on CPU using PyTorch. Conversion quality and word preservation depend on the recordings and require listening tests.

Run `.venv\Scripts\python.exe -m unittest -v` in PowerShell from this directory. Tests use a temporary database, synthetic speech and a known-frequency tone. They cover presets, consent checks, AI inference, sample storage, MOS, English and Urdu WER, CSV export and silence handling.

The openvoice directory contains model components from [MyShell OpenVoice](https://github.com/myshell-ai/OpenVoice/tree/74a1d147b17a8c3092dd5430504bd83ef6c7eb23) under the included MIT license, with two TorchScript decorators removed for eager execution. The [OpenVoice V2 converter](https://huggingface.co/myshell-ai/OpenVoiceV2/tree/f36e7edfe1684461a8343844af60babc2efbb727/converter) is loaded after a SHA-256 check.
