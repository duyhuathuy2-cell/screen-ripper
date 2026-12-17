"""Local 16 kHz mono stream. Audio and hypotheses stay in memory."""
import json
import sys
from collections import deque
from pathlib import Path

ROOT = Path(sys.argv[1])
sys.path.insert(0, str(ROOT / "lib"))
import numpy as np
import sherpa_onnx as sherpa

model = ROOT / "sherpa-onnx-x-asr-160ms-streaming-zipformer-transducer-zh-en-int8-2026-06-05"
recognizer = sherpa.OnlineRecognizer.from_transducer(
    tokens=str(model / "tokens.txt"),
    encoder=str(model / "encoder.int8.onnx"),
    decoder=str(model / "decoder.onnx"),
    joiner=str(model / "joiner.int8.onnx"),
    num_threads=2,
)
config = sherpa.VadModelConfig()
config.silero_vad.model = str(ROOT / "silero_vad.onnx")
config.silero_vad.min_speech_duration = 0.10
config.silero_vad.min_silence_duration = 0.35
config.silero_vad.max_speech_duration = 28
vad = sherpa.VoiceActivityDetector(config, 32)
prefix = deque(maxlen=18)
generation = 0
stream = None
previous = ""
frames = 0
blocked = False


def emit(kind, text=""):
    print(json.dumps([generation, kind, text]), flush=True)


def decode(samples, finish=False):
    stream.accept_waveform(16000, samples)
    if finish:
        stream.input_finished()
    while recognizer.is_ready(stream):
        recognizer.decode_stream(stream)
    return recognizer.get_result(stream).strip()


def process(samples):
    global stream, previous, frames, blocked
    vad.accept_waveform(samples)
    speaking = vad.is_speech_detected()
    while not vad.empty():
        vad.pop()
    if blocked:
        if not speaking:
            blocked = False
        return
    if stream is None:
        prefix.append(samples)
        if not speaking:
            return
        emit("start")
        stream = recognizer.create_stream()
        previous = ""
        frames = 0
        samples = np.concatenate(prefix)
        prefix.clear()
    frames += 1
    if frames >= 750:
        # Do not split continuous background noise into executable commands.
        stream = None
        blocked = True
        emit("discard")
        return
    text = decode(samples)
    if speaking:
        if text and text != previous:
            emit("partial", text)
            previous = text
        return
    # Flush the model's right context offline, without waiting for real silence.
    text = decode(np.zeros(19200, dtype=np.float32), True)
    stream = None
    emit("final", text)


emit("ready")
pending = b""
count = 0
while True:
    packet = sys.stdin.buffer.read(644)
    if len(packet) != 644:
        break
    seq = int.from_bytes(packet[:4], "little")
    if seq != generation:
        generation = seq
        vad.reset()
        prefix.clear()
        pending = b""
        stream = None
        blocked = False
        previous = ""
    pending += packet[4:]
    if len(pending) >= 1024:
        samples = np.frombuffer(pending[:1024], dtype="<i2").astype(np.float32) / 32768
        pending = pending[1024:]
        process(samples)
    count += 1
    if count % 25 == 0:
        emit("alive")
