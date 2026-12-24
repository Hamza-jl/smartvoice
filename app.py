"""SmartVoice: local voiceover transcription (faster-whisper, fits in 4 GB of VRAM).

Audio never leaves this machine. The only network access is the one-time
download of the model into ./models.
"""

import json
import os
import socket
import sys
import tempfile
import threading
import webbrowser
from pathlib import Path
from urllib.parse import unquote

ROOT = Path(__file__).resolve().parent
HOST, PORT = "127.0.0.1", int(os.environ.get("SMARTVOICE_PORT", 8765))
MODEL = os.environ.get("SMARTVOICE_MODEL", "large-v3-turbo")
MODEL_DIR = ROOT / "models" / MODEL.replace("/", "--")

# CTranslate2 looks the CUDA libraries up on PATH; pip puts them in site-packages.
for _bin in Path(sys.prefix).glob("Lib/site-packages/nvidia/*/bin"):
    os.environ["PATH"] = f"{_bin}{os.pathsep}{os.environ['PATH']}"

# Plain HTTP downloads resume after a stall; the default accelerated ones restart.
os.environ.setdefault("HF_HUB_DISABLE_XET", "1")

import av
import numpy as np
import uvicorn
from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from faster_whisper import WhisperModel, download_model
from starlette.concurrency import iterate_in_threadpool
from starlette.middleware.trustedhost import TrustedHostMiddleware

state = {"status": "loading", "device": None, "model": MODEL, "error": None}
model: WhisperModel | None = None
gpu_lock = threading.Lock()  # one transcription at a time: 4 GB is not for sharing


def load_model() -> None:
    global model
    try:
        complete = MODEL_DIR / "complete.txt"  # an interrupted download resumes
        if not complete.exists():
            state["status"] = "downloading"
            download_model(MODEL, output_dir=str(MODEL_DIR))
            complete.write_text("ok")
        state["status"] = "loading"
        try:
            candidate = WhisperModel(str(MODEL_DIR), device="cuda", compute_type="int8")
            # Missing CUDA libraries only show up at the first inference, so run one.
            list(candidate.transcribe(np.zeros(16000, dtype=np.float32), language="en")[0])
            state["device"] = "GPU"
        except Exception as exc:
            print(f"GPU unavailable, using the CPU instead: {exc}")
            candidate = WhisperModel(str(MODEL_DIR), device="cpu", compute_type="int8")
            state["device"] = "CPU"
        model = candidate
        state["status"] = "ready"
    except Exception as exc:
        state.update(status="error", error=str(exc))
        print(f"Could not load the model: {exc}")


app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
app.add_middleware(TrustedHostMiddleware, allowed_hosts=["127.0.0.1", "localhost"])


@app.get("/api/status")
def status():
    return state


def split(segment):
    """Cut a segment into subtitle-sized (start, end, text) lines, by sentence."""
    start, text = None, ""
    for word in segment.words or []:
        start = word.start if start is None else start
        text += word.word
        length = len(text.strip())
        sentence_end = word.word.rstrip().endswith((".", "?", "!", "\u2026", "\u061f"))
        if (sentence_end and length >= 12) or length >= 90:
            yield start, word.end, text.strip()
            start, text = None, ""
    if text.strip():
        yield start, segment.end, text.strip()


def run(path: str, language: str | None, vocabulary: str | None):
    """Yield one JSON line per event; always frees the GPU and the temp file."""

    def line(**event):
        return json.dumps(event, ensure_ascii=False) + "\n"

    locked = False
    try:
        yield line(type="queued")
        gpu_lock.acquire()
        locked = True
        segments, info = model.transcribe(
            path,
            language=language,
            hotwords=vocabulary,
            beam_size=5,
            vad_filter=True,  # skip silences, where Whisper tends to invent text
            condition_on_previous_text=False,  # stops one error from repeating
            word_timestamps=True,  # needed by split()
        )
        yield line(type="info", language=info.language, duration=info.duration)
        for s in segments:
            for start, end, text in split(s):
                yield line(type="segment", start=start, end=end, text=text)
        yield line(type="done")
    except (av.error.FFmpegError, IndexError) as exc:  # IndexError: no audio track
        print(f"Unreadable file: {exc!r}")
        yield line(type="error", message="fichier illisible ou sans piste audio")
    except Exception as exc:
        print(f"Transcription failed: {exc!r}")
        yield line(type="error", message=str(exc) or type(exc).__name__)
    finally:
        if locked:
            gpu_lock.release()
        Path(path).unlink(missing_ok=True)


async def stream(events):
    try:
        async for event in iterate_in_threadpool(events):
            yield event
    finally:
        events.close()  # when the user cancels, free the GPU now


@app.post("/api/transcribe")
async def transcribe(request: Request):
    # The custom header also blocks other websites: browsers will not send it
    # cross-origin without a CORS approval that this server never gives.
    raw = request.headers.get("x-options")
    if raw is None:
        raise HTTPException(400, "Missing X-Options header")
    try:
        options = json.loads(unquote(raw))
    except ValueError:
        raise HTTPException(400, "Invalid X-Options header")
    if model is None:
        raise HTTPException(503, "Model not ready")

    fd, path = tempfile.mkstemp(prefix="smartvoice-")
    try:
        with os.fdopen(fd, "wb") as out:
            async for chunk in request.stream():
                out.write(chunk)
    except BaseException:
        Path(path).unlink(missing_ok=True)
        raise
    events = run(path, options.get("language") or None, options.get("vocabulary") or None)
    return StreamingResponse(
        stream(events),
        media_type="application/x-ndjson",
    )


@app.get("/")
def index():
    return FileResponse(ROOT / "static" / "index.html")


app.mount("/static", StaticFiles(directory=ROOT / "static"), name="static")


if __name__ == "__main__":
    url = f"http://localhost:{PORT}"
    open_browser = "--no-browser" not in sys.argv
    with socket.socket() as probe:
        already_running = probe.connect_ex((HOST, PORT)) == 0
    if already_running:
        print(f"Port {PORT} is already in use; opening {url}")
        if open_browser:
            webbrowser.open(url)
        sys.exit()
    threading.Thread(target=load_model, daemon=True).start()
    if open_browser:
        threading.Timer(1.5, webbrowser.open, [url]).start()
    print(f"SmartVoice: {url}  (close this window to stop)")
    uvicorn.run(app, host=HOST, port=PORT, log_level="warning")
