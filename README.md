# SMARTVOICE

Turn voiceovers into text and subtitles on your own computer. SmartVoice runs
[Whisper large-v3-turbo](https://huggingface.co/mobiuslabsgmbh/faster-whisper-large-v3-turbo)
through [faster-whisper](https://github.com/SYSTRAN/faster-whisper), fits easily on a 4 GB
NVIDIA graphics card, and never sends your audio anywhere.

![SmartVoice showing the transcript of a French voiceover](docs/screenshot.jpg)

## Features

- Drop in one or more audio or video files, or record from the microphone
- Text appears sentence by sentence while the file is processed
- Click a sentence to correct it, or a time to hear that passage
- Give it names and terms to help it spell them correctly
- Copy the text, or export `.txt`, `.srt` or `.vtt`
- Automatic language detection, or choose from nine languages
- Falls back to the processor when no NVIDIA card is available

The interface is in French.

## Performance

Measured on a laptop RTX 3050 (4 GB):

| | |
|---|---|
| Speed | 7 min 44 s of audio in about 18 s |
| Video memory | under 1 GB |
| Disk space | 2.7 GB, including the model |

## Getting started (Windows)

1. Install [uv](https://docs.astral.sh/uv/getting-started/installation/).
2. Get the code:
   ```
   git clone https://github.com/Hamza-jl/SMARTVOICE.git
   ```
3. Double-click `start.bat`.

The first start downloads about 2.3 GB: a CUDA library, then the model. If the connection
drops, run `start.bat` again. After that the app works offline. It opens at
http://localhost:8765; close the console window to stop it and free the graphics card.

An up-to-date NVIDIA driver is required for GPU use. You do not need to install CUDA or
FFmpeg yourself.

## Samples

[`samples/`](samples) has two recordings of about 1 min 45 s to try. Both were generated
with the Windows text-to-speech voices, so they are easier than real recordings.

| Recording | Original script | SmartVoice transcript | Subtitles |
|---|---|---|---|
| [French](samples/voix-off-fr.wav) | [script](samples/voix-off-fr.script.txt) | [transcript](samples/voix-off-fr.transcript.txt) | [srt](samples/voix-off-fr.srt) |
| [English](samples/voiceover-en.wav) | [script](samples/voiceover-en.script.txt) | [transcript](samples/voiceover-en.transcript.txt) | [srt](samples/voiceover-en.srt) |

The transcripts are unedited, with no name hints given. Not counting numbers, which Whisper
writes as digits, there are two mistakes in the French one ("les agences" misheard, and
"conséquence grave" made plural) and one in the English one ("flower" for "flour").

## Limitations

- Proofread names. In one test, a hinted name was right 17 times out of 25.
- Expect more mistakes with background noise, music or several speakers.
- Standard Arabic is available but untested. Tunisian Derja needs heavy correction.
- Transcripts are not saved between sessions, so export before closing the page.

## Configuration

Set these environment variables before starting:

| Variable | Default | Purpose |
|---|---|---|
| `SMARTVOICE_MODEL` | `large-v3-turbo` | Another faster-whisper model, by name or Hugging Face id |
| `SMARTVOICE_PORT` | `8765` | Local port |

## How it works

| Path | Role |
|---|---|
| `app.py` | FastAPI server: loads the model and streams the transcript as JSON lines |
| `static/` | Interface in plain HTML, CSS and JavaScript, with no build step |
| `start.bat` | Installs on first run, then starts the app |
| `models/` | Downloaded model (not in the repository) |

The server only listens on `127.0.0.1` and handles one transcription at a time. Uploaded
audio goes to a temporary file that is deleted as soon as the job ends or is cancelled.

## Credits

[Whisper](https://github.com/openai/whisper) by OpenAI, faster-whisper by SYSTRAN, and the
[Montserrat](https://github.com/JulietaUla/Montserrat) font (SIL Open Font License).
The Devoteam name and logo belong to Devoteam.
