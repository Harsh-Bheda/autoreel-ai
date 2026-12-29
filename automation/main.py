#!/usr/bin/env python3
"""
AutoReel AI — Standalone $0/month Vertical Shorts & Reels Automation Pipeline.

Stages:
1. Read automation/history.json to avoid repeating previously published topics.
2. Call Gemini API (gemini-3.5-flash-lite) in JSON mode for a 5-scene vertical script.
3. Generate 5 vertical 9:16 images via Cloudflare Workers AI (@cf/black-forest-labs/flux-1-schnell).
4. Synthesize voiceover MP3 per scene with edge-tts and measure exact duration via ffprobe.
5. Render 1080x1920 30fps clips with alternating FFmpeg zoompan motion, concatenate them,
   and burn centered bold uppercase SRT captions (3 words at a time) into build/final_short.mp4.
6. If DRY_RUN=true, exit cleanly after rendering so the MP4 artifact can be previewed.
7. If DRY_RUN=false:
   - Upload to YouTube Shorts via YouTube Data API v3 (privacyStatus="public").
   - Temporarily upload final_short.mp4 to a public Supabase Storage bucket.
   - Publish to Instagram Reels & Facebook Reels via Meta Graph API v21.0 (polling IG status).
   - Always delete the temporary Supabase file in a finally block.
   - Append the published topic to automation/history.json.
"""

from __future__ import annotations

import asyncio
import base64
import inspect
import json
import os
import re
import subprocess
import sys
import time
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import edge_tts
import requests
from google import genai
from google.genai import types
from google.oauth2.credentials import Credentials
from googleapiclient.discovery import build
from googleapiclient.http import MediaFileUpload

REPO_ROOT = Path(__file__).resolve().parent.parent
HISTORY_PATH = REPO_ROOT / "automation" / "history.json"
BUILD_DIR = REPO_ROOT / "build"
FINAL_MP4 = BUILD_DIR / "final_short.mp4"

GEMINI_MODEL = "gemini-3.5-flash-lite"
GEMINI_FALLBACK_MODELS = ["gemini-3.5-flash-lite", "gemini-helium"]
GEMINI_TTS_MODEL = "gemini-3.8-flash-lite-tts"
CLOUDFLARE_FLUX_MODEL = "@cf/black-forest-labs/flux-1-schnell"
META_GRAPH_VERSION = "v21.0"
VIDEO_WIDTH = 1080
VIDEO_HEIGHT = 1920
VIDEO_FPS = 30
WORDS_PER_CAPTION = 3

FALLBACK_EDGE_VOICES: dict[str, list[str]] = {
    "english": [
        "en-US-AndrewNeural",
        "en-US-GuyNeural",
        "en-US-ChristopherNeural",
        "en-US-AriaNeural",
        "en-US-SteffanNeural",
    ],
    "hindi": [
        "hi-IN-MadhurNeural",
        "hi-IN-SwaraNeural",
    ],
    "gujarati": [
        "gu-IN-NiranjanNeural",
        "gu-IN-DhwaniNeural",
    ],
}

LANGUAGE_META: dict[str, dict[str, str]] = {
    "english": {"locale": "en-US", "gtts": "en", "gemini_voice": "Charon"},
    "hindi": {"locale": "hi-IN", "gtts": "hi", "gemini_voice": "Charon"},
    "gujarati": {"locale": "gu-IN", "gtts": "gu", "gemini_voice": "Charon"},
}


def env_bool(name: str, default: bool = True) -> bool:
    raw = os.getenv(name)
    if raw is None or raw.strip() == "":
        return default
    return raw.strip().lower() in {"1", "true", "yes", "on"}


def require_env(name: str) -> str:
    value = os.getenv(name, "").strip()
    if not value:
        raise RuntimeError(f"Missing required environment variable: {name}")
    return value


def load_history() -> list[Any]:
    if not HISTORY_PATH.exists():
        HISTORY_PATH.parent.mkdir(parents=True, exist_ok=True)
        HISTORY_PATH.write_text("[]\n", encoding="utf-8")
        return []
    try:
        data = json.loads(HISTORY_PATH.read_text(encoding="utf-8"))
        return data if isinstance(data, list) else []
    except json.JSONDecodeError:
        return []


def extract_topic_strings(history: list[Any]) -> list[str]:
    topics: list[str] = []
    for entry in history:
        if isinstance(entry, str) and entry.strip():
            topics.append(entry.strip())
        elif isinstance(entry, dict) and isinstance(entry.get("topic"), str):
            topic = entry["topic"].strip()
            if topic:
                topics.append(topic)
    return topics


def save_history_entry(entry: dict[str, Any]) -> None:
    history = load_history()
    history.append(entry)
    HISTORY_PATH.write_text(json.dumps(history, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")


def _is_transient_gemini_error(exc: Exception) -> bool:
    msg = str(exc).lower()
    markers = (
        "503",
        "unavailable",
        "high demand",
        "overloaded",
        "429",
        "resource_exhausted",
        "500",
        "502",
        "504",
        "internal",
        "timeout",
        "deadline",
        "temporar",
    )
    return any(marker in msg for marker in markers)


def _extract_json_object(raw_text: str) -> dict[str, Any]:
    cleaned = raw_text.strip()
    if cleaned.startswith("```"):
        cleaned = re.sub(r"^```(?:json)?\s*", "", cleaned)
        cleaned = re.sub(r"\s*```$", "", cleaned)
    return json.loads(cleaned)


def _get_script_model_candidates() -> list[str]:
    override = os.getenv("GEMINI_MODEL", "").strip()
    candidates: list[str] = []
    for name in [override, *GEMINI_FALLBACK_MODELS]:
        if name and name not in candidates:
            candidates.append(name)
    return candidates


def generate_script(niche: str, language: str, past_topics: list[str]) -> dict[str, Any]:
    api_key = require_env("GEMINI_API_KEY")
    client = genai.Client(api_key=api_key)

    avoid_block = (
        "Do NOT repeat or closely paraphrase any of these previously used topics:\n- "
        + "\n- ".join(past_topics[-60:])
        if past_topics
        else "No previous topics exist yet. Choose a fresh, high-retention viral topic."
    )

    schema = {
        "type": "OBJECT",
        "properties": {
            "topic": {"type": "STRING"},
            "title": {"type": "STRING"},
            "caption": {"type": "STRING"},
            "hashtags": {"type": "ARRAY", "items": {"type": "STRING"}},
            "scenes": {
                "type": "ARRAY",
                "items": {
                    "type": "OBJECT",
                    "properties": {
                        "scene_number": {"type": "INTEGER"},
                        "narration": {"type": "STRING"},
                        "image_prompt": {"type": "STRING"},
                    },
                    "required": ["scene_number", "narration", "image_prompt"],
                },
            },
        },
        "required": ["topic", "title", "caption", "hashtags", "scenes"],
    }

    system_instruction = (
        "You are an expert short-form vertical video scriptwriter for YouTube Shorts, Instagram Reels, "
        "and Facebook Reels. Generate an engaging 35 to 45 second script with exactly 5 scenes. "
        "Scene 1 must immediately hook viewers within 3 seconds without generic greetings. "
        "Write narration, title, and caption naturally in the requested language "
        "(use Devanagari for Hindi, Gujarati script for Gujarati, natural English for English). "
        "Write every image_prompt in English describing a vertical 9:16 photorealistic cinematic scene "
        "with no text, captions, logos, or watermarks."
    )

    prompt = (
        f"Channel niche: {niche}\n"
        f"Language: {language}\n"
        f"{avoid_block}\n\n"
        "Return valid JSON matching the schema with exactly 5 scenes totaling ~95-120 spoken words."
    )

    errors: list[str] = []
    candidates = _get_script_model_candidates()
    max_attempts_per_model = 3

    for model_name in candidates:
        for attempt in range(1, max_attempts_per_model + 1):
            try:
                response = client.models.generate_content(
                    model=model_name,
                    contents=prompt,
                    config=types.GenerateContentConfig(
                        system_instruction=system_instruction,
                        response_mime_type="application/json",
                        response_schema=schema,
                    ),
                )

                raw_text = (response.text or "").strip()
                if not raw_text:
                    raise RuntimeError(f"Gemini ({model_name}) returned an empty script response.")

                data = _extract_json_object(raw_text)
                scenes = data.get("scenes", [])
                if len(scenes) != 5:
                    raise RuntimeError(f"Expected 5 scenes from Gemini ({model_name}), got {len(scenes)}.")

                if model_name != GEMINI_MODEL:
                    print(f"Script generated using fallback model: {model_name}")
                return data
            except Exception as exc:  # noqa: BLE001
                errors.append(f"{model_name} (attempt {attempt}/{max_attempts_per_model}): {exc}")
                print(f"  -> Script generation failed on {model_name} (attempt {attempt}/{max_attempts_per_model}): {exc}")
                if not _is_transient_gemini_error(exc):
                    break
                if attempt < max_attempts_per_model:
                    delay = 4 * (2 ** (attempt - 1))
                    print(f"  -> Retrying {model_name} in {delay}s...")
                    time.sleep(delay)

    raise RuntimeError("All Gemini script models failed:\n- " + "\n- ".join(errors))


def generate_cloudflare_image(prompt: str, output_path: Path, account_id: str, api_token: str) -> None:
    url = f"https://api.cloudflare.com/client/v4/accounts/{account_id}/ai/run/{CLOUDFLARE_FLUX_MODEL}"
    headers = {
        "Authorization": f"Bearer {api_token}",
        "Content-Type": "application/json",
    }
    vertical_prompt = (
        f"{prompt}. Vertical 9:16 portrait composition, photorealistic, cinematic lighting, "
        "sharp focus, high detail, no text, no watermark."
    )
    payload = {
        "prompt": vertical_prompt,
        "steps": 4,
    }

    last_err: Exception | None = None
    for attempt in range(1, 4):
        try:
            resp = requests.post(url, headers=headers, json=payload, timeout=90)
            resp.raise_for_status()
            content_type = resp.headers.get("Content-Type", "")
            if "application/json" in content_type:
                body = resp.json()
                image_b64 = body.get("result", {}).get("image")
                if not image_b64:
                    raise RuntimeError(f"Cloudflare response missing image data: {body}")
                output_path.write_bytes(base64.b64decode(image_b64))
            else:
                output_path.write_bytes(resp.content)
            return
        except Exception as exc:  # noqa: BLE001
            last_err = exc
            if attempt < 3:
                time.sleep(2 * attempt)
    raise RuntimeError(f"Cloudflare Flux image generation failed: {last_err}")


def build_edge_voice_candidates(primary_voice: str, language: str) -> list[str]:
    lang_key = language.strip().lower()
    if lang_key not in FALLBACK_EDGE_VOICES:
        if primary_voice.lower().startswith("hi-"):
            lang_key = "hindi"
        elif primary_voice.lower().startswith("gu-"):
            lang_key = "gujarati"
        else:
            lang_key = "english"

    candidates = [primary_voice.strip()]
    for backup in FALLBACK_EDGE_VOICES[lang_key]:
        if backup not in candidates:
            candidates.append(backup)
    return candidates


def get_language_meta(language: str, voice: str) -> dict[str, str]:
    lang_key = language.strip().lower()
    if lang_key in LANGUAGE_META:
        return LANGUAGE_META[lang_key]
    if voice.lower().startswith("hi-"):
        return LANGUAGE_META["hindi"]
    if voice.lower().startswith("gu-"):
        return LANGUAGE_META["gujarati"]
    return LANGUAGE_META["english"]


def _build_edge_communicate(text: str, voice: str) -> edge_tts.Communicate:
    kwargs: dict[str, Any] = {"text": text, "voice": voice}
    params = inspect.signature(edge_tts.Communicate.__init__).parameters
    if "max_retries" in params:
        kwargs["max_retries"] = 4
    if "retry_delay" in params:
        kwargs["retry_delay"] = 2.0
    return edge_tts.Communicate(**kwargs)


async def synthesize_voiceover(text: str, voice: str, output_path: Path) -> None:
    if output_path.exists():
        output_path.unlink()
    communicate = _build_edge_communicate(text, voice)
    await communicate.save(str(output_path))
    if not output_path.exists() or output_path.stat().st_size < 1000:
        raise RuntimeError(f"edge-tts produced empty or truncated audio for voice {voice}.")


def synthesize_gemini_tts(text: str, language: str, voice: str, output_path: Path) -> None:
    api_key = require_env("GEMINI_API_KEY")
    meta = get_language_meta(language, voice)
    url = "https://generativelanguage.googleapis.com/v1beta/interactions"
    headers = {
        "Content-Type": "application/json",
        "x-goog-api-key": api_key,
    }
    payload = {
        "model": GEMINI_TTS_MODEL,
        "input": [
            {
                "type": "text",
                "text": text,
                "annotations": [
                    {
                        "type": "speech_metadata",
                        "style": "Clear, engaging short-form video narrator",
                    }
                ],
            }
        ],
        "response_format": {"type": "audio"},
        "generation_config": {
            "speech_config": [
                {
                    "language": meta["locale"],
                    "voice": meta["gemini_voice"],
                }
            ]
        },
        "store": False,
    }

    resp = requests.post(url, headers=headers, json=payload, timeout=90)
    resp.raise_for_status()
    data = resp.json()

    audio_b64 = None
    output_audio = data.get("output_audio")
    if isinstance(output_audio, dict) and output_audio.get("data"):
        audio_b64 = output_audio["data"]
    if not audio_b64:
        for step in data.get("steps", []):
            if not isinstance(step, dict):
                continue
            for block in step.get("content", []):
                if isinstance(block, dict) and block.get("type") == "audio" and block.get("data"):
                    audio_b64 = block["data"]
                    break
            if audio_b64:
                break

    if not audio_b64:
        raise RuntimeError("Gemini TTS response did not include audio data.")

    temp_wav = output_path.with_suffix(".wav")
    try:
        temp_wav.write_bytes(base64.b64decode(audio_b64))
        run_cmd(
            [
                "ffmpeg",
                "-y",
                "-i",
                str(temp_wav),
                "-codec:a",
                "libmp3lame",
                "-qscale:a",
                "2",
                str(output_path),
            ]
        )
    finally:
        if temp_wav.exists():
            temp_wav.unlink()

    if not output_path.exists() or output_path.stat().st_size < 1000:
        raise RuntimeError("Gemini TTS conversion produced an empty MP3.")


def synthesize_gtts(text: str, language: str, voice: str, output_path: Path) -> None:
    from gtts import gTTS  # type: ignore[import-untyped]

    meta = get_language_meta(language, voice)
    if output_path.exists():
        output_path.unlink()
    tts = gTTS(text=text, lang=meta["gtts"], slow=False)
    tts.save(str(output_path))
    if not output_path.exists() or output_path.stat().st_size < 1000:
        raise RuntimeError("gTTS produced an empty MP3.")


def generate_voiceover_with_fallback(
    text: str,
    primary_voice: str,
    language: str,
    output_path: Path,
    preferred_provider: str | None = None,
    preferred_edge_voice: str | None = None,
) -> tuple[str, str]:
    """Generate voiceover MP3 with resilient fallback chain.

    Returns (provider_used, edge_voice_used) so subsequent scenes stay consistent.
    """
    errors: list[str] = []

    if preferred_provider == "gemini":
        try:
            synthesize_gemini_tts(text, language, primary_voice, output_path)
            return ("gemini", primary_voice)
        except Exception as exc:  # noqa: BLE001
            errors.append(f"gemini-tts: {exc}")

    if preferred_provider == "gtts":
        try:
            synthesize_gtts(text, language, primary_voice, output_path)
            return ("gtts", primary_voice)
        except Exception as exc:  # noqa: BLE001
            errors.append(f"gtts: {exc}")

    if preferred_provider in (None, "edge"):
        candidates = build_edge_voice_candidates(preferred_edge_voice or primary_voice, language)
        # Keep attempts bounded on blocked datacenter IPs so we fall back quickly
        max_voices = 2 if preferred_provider is None else len(candidates)
        for candidate in candidates[:max_voices]:
            attempts = 2 if candidate == (preferred_edge_voice or primary_voice) else 1
            for attempt in range(1, attempts + 1):
                try:
                    asyncio.run(synthesize_voiceover(text, candidate, output_path))
                    if candidate != primary_voice:
                        print(f"  -> Used backup edge-tts voice: {candidate}")
                    return ("edge", candidate)
                except Exception as exc:  # noqa: BLE001
                    errors.append(f"edge-tts[{candidate}#{attempt}]: {exc}")
                    print(f"  -> edge-tts failed ({candidate}, attempt {attempt}/{attempts}): {exc}")
                    if output_path.exists():
                        output_path.unlink()
                    time.sleep(2.0 * attempt)

    if preferred_provider != "gemini":
        print("  -> Falling back to Gemini TTS (gemini-3.8-flash-lite-tts)...")
        try:
            synthesize_gemini_tts(text, language, primary_voice, output_path)
            return ("gemini", primary_voice)
        except Exception as exc:  # noqa: BLE001
            errors.append(f"gemini-tts: {exc}")
            print(f"  -> Gemini TTS fallback failed: {exc}")

    if preferred_provider != "gtts":
        print("  -> Falling back to gTTS...")
        try:
            synthesize_gtts(text, language, primary_voice, output_path)
            return ("gtts", primary_voice)
        except Exception as exc:  # noqa: BLE001
            errors.append(f"gtts: {exc}")
            print(f"  -> gTTS fallback failed: {exc}")

    raise RuntimeError("All TTS providers failed:\n- " + "\n- ".join(errors))


def run_cmd(cmd: list[str]) -> subprocess.CompletedProcess[str]:
    result = subprocess.run(cmd, capture_output=True, text=True, check=False)
    if result.returncode != 0:
        raise RuntimeError(
            f"Command failed ({result.returncode}): {' '.join(cmd)}\n"
            f"STDERR:\n{result.stderr}"
        )
    return result


def get_audio_duration(audio_path: Path) -> float:
    result = run_cmd(
        [
            "ffprobe",
            "-v",
            "error",
            "-show_entries",
            "format=duration",
            "-of",
            "default=noprint_wrappers=1:nokey=1",
            str(audio_path),
        ]
    )
    duration = float(result.stdout.strip())
    return max(duration, 1.0)


def format_srt_timestamp(seconds: float) -> str:
    ms_total = max(0, int(round(seconds * 1000)))
    hours = ms_total // 3_600_000
    minutes = (ms_total % 3_600_000) // 60_000
    secs = (ms_total % 60_000) // 1000
    ms = ms_total % 1000
    return f"{hours:02d}:{minutes:02d}:{secs:02d},{ms:03d}"


def build_chunked_srt(scene_entries: list[tuple[str, float]], srt_path: Path) -> None:
    lines: list[str] = []
    cue_index = 1
    current_time = 0.0

    for narration, duration in scene_entries:
        words = [w for w in re.split(r"\s+", narration.strip()) if w]
        if not words:
            current_time += duration
            continue

        chunks = [
            " ".join(words[i : i + WORDS_PER_CAPTION]).upper()
            for i in range(0, len(words), WORDS_PER_CAPTION)
        ]
        chunk_duration = duration / len(chunks)

        for chunk in chunks:
            start = current_time
            end = current_time + chunk_duration
            lines.append(str(cue_index))
            lines.append(f"{format_srt_timestamp(start)} --> {format_srt_timestamp(end)}")
            lines.append(chunk)
            lines.append("")
            cue_index += 1
            current_time = end

    srt_path.write_text("\n".join(lines), encoding="utf-8")


def render_scene_clip(
    image_path: Path,
    audio_path: Path,
    duration: float,
    output_path: Path,
    zoom_in: bool,
) -> None:
    total_frames = max(int(round(duration * VIDEO_FPS)), VIDEO_FPS)
    # Render at 1080x1920 30fps with smooth alternating zoom-in / zoom-out motion
    if zoom_in:
        zoom_expr = f"min(zoom+0.0008,1.12)"
    else:
        zoom_expr = f"if(eq(on,1),1.12,max(zoom-0.0008,1.0))"

    vf = (
        f"scale={VIDEO_WIDTH * 2}:{VIDEO_HEIGHT * 2}:force_original_aspect_ratio=increase,"
        f"crop={VIDEO_WIDTH * 2}:{VIDEO_HEIGHT * 2},"
        f"zoompan=z='{zoom_expr}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':"
        f"d={total_frames}:s={VIDEO_WIDTH}x{VIDEO_HEIGHT}:fps={VIDEO_FPS},"
        "format=yuv420p"
    )

    run_cmd(
        [
            "ffmpeg",
            "-y",
            "-i",
            str(image_path),
            "-i",
            str(audio_path),
            "-vf",
            vf,
            "-t",
            f"{duration:.3f}",
            "-c:v",
            "libx264",
            "-preset",
            "veryfast",
            "-crf",
            "20",
            "-r",
            str(VIDEO_FPS),
            "-pix_fmt",
            "yuv420p",
            "-c:a",
            "aac",
            "-b:a",
            "192k",
            "-ar",
            "44100",
            "-shortest",
            str(output_path),
        ]
    )


def concatenate_and_burn_captions(
    clip_paths: list[Path],
    srt_path: Path,
    output_path: Path,
) -> None:
    concat_list = BUILD_DIR / "concat.txt"
    concat_list.write_text(
        "\n".join(f"file '{clip.resolve().as_posix()}'" for clip in clip_paths) + "\n",
        encoding="utf-8",
    )

    raw_concat = BUILD_DIR / "merged_raw.mp4"
    run_cmd(
        [
            "ffmpeg",
            "-y",
            "-f",
            "concat",
            "-safe",
            "0",
            "-i",
            str(concat_list),
            "-c:v",
            "libx264",
            "-preset",
            "veryfast",
            "-crf",
            "20",
            "-pix_fmt",
            "yuv420p",
            "-c:a",
            "aac",
            "-b:a",
            "192k",
            str(raw_concat),
        ]
    )

    # Escape path for FFmpeg subtitles filter
    escaped_srt = srt_path.resolve().as_posix().replace(":", r"\:")
    subtitle_style = (
        "FontName=DejaVu Sans,FontSize=20,Bold=1,"
        "PrimaryColour=&H00FFFFFF,OutlineColour=&H00000000,"
        "BorderStyle=1,Outline=3,Shadow=1,"
        "Alignment=5,MarginL=80,MarginR=80,MarginV=0"
    )

    run_cmd(
        [
            "ffmpeg",
            "-y",
            "-i",
            str(raw_concat),
            "-vf",
            f"subtitles='{escaped_srt}':force_style='{subtitle_style}'",
            "-c:v",
            "libx264",
            "-preset",
            "medium",
            "-crf",
            "20",
            "-pix_fmt",
            "yuv420p",
            "-c:a",
            "aac",
            "-b:a",
            "192k",
            "-movflags",
            "+faststart",
            str(output_path),
        ]
    )


def upload_to_youtube_shorts(mp4_path: Path, title: str, description: str, tags: list[str]) -> str:
    creds = Credentials(
        token=None,
        refresh_token=require_env("YOUTUBE_REFRESH_TOKEN"),
        token_uri="https://oauth2.googleapis.com/token",
        client_id=require_env("YOUTUBE_CLIENT_ID"),
        client_secret=require_env("YOUTUBE_CLIENT_SECRET"),
        scopes=["https://www.googleapis.com/auth/youtube.upload"],
    )
    youtube = build("youtube", "v3", credentials=creds, cache_discovery=False)

    clean_tags = [t.lstrip("#") for t in tags if t.strip()][:15]
    short_title = title.strip()[:90]
    if "#shorts" not in short_title.lower():
        short_title = f"{short_title} #Shorts"[:100]

    body = {
        "snippet": {
            "title": short_title,
            "description": description,
            "tags": clean_tags,
            "categoryId": "22",
        },
        "status": {
            "privacyStatus": "public",
            "selfDeclaredMadeForKids": False,
        },
    }

    media = MediaFileUpload(str(mp4_path), mimetype="video/mp4", chunksize=-1, resumable=True)
    request = youtube.videos().insert(part="snippet,status", body=body, media_body=media)

    response = None
    while response is None:
        _, response = request.next_chunk()

    video_id = response["id"]
    print(f"Uploaded to YouTube Shorts: https://youtube.com/shorts/{video_id}")
    return video_id


def supabase_upload_temp(mp4_path: Path, object_name: str) -> str:
    supabase_url = require_env("SUPABASE_URL").rstrip("/")
    service_key = require_env("SUPABASE_SERVICE_KEY")
    bucket = require_env("SUPABASE_BUCKET")

    upload_url = f"{supabase_url}/storage/v1/object/{bucket}/{object_name}"
    headers = {
        "Authorization": f"Bearer {service_key}",
        "apikey": service_key,
        "Content-Type": "video/mp4",
        "x-upsert": "true",
    }
    with mp4_path.open("rb") as fh:
        resp = requests.post(upload_url, headers=headers, data=fh, timeout=180)
    resp.raise_for_status()

    public_url = f"{supabase_url}/storage/v1/object/public/{bucket}/{object_name}"
    print(f"Uploaded temporary video to Supabase Storage: {object_name}")
    return public_url


def supabase_delete_temp(object_name: str) -> None:
    supabase_url = os.getenv("SUPABASE_URL", "").rstrip("/")
    service_key = os.getenv("SUPABASE_SERVICE_KEY", "")
    bucket = os.getenv("SUPABASE_BUCKET", "")
    if not (supabase_url and service_key and bucket):
        return

    delete_url = f"{supabase_url}/storage/v1/object/{bucket}/{object_name}"
    headers = {
        "Authorization": f"Bearer {service_key}",
        "apikey": service_key,
    }
    try:
        resp = requests.delete(delete_url, headers=headers, timeout=30)
        if resp.status_code in (200, 204, 404):
            print(f"Cleaned up temporary Supabase object: {object_name}")
        else:
            print(f"Warning: Supabase cleanup returned {resp.status_code}: {resp.text}")
    except Exception as exc:  # noqa: BLE001
        print(f"Warning: Failed to delete temp Supabase object {object_name}: {exc}")


def publish_instagram_reel(video_url: str, caption: str) -> str:
    ig_user_id = require_env("IG_USER_ID")
    access_token = require_env("META_ACCESS_TOKEN")

    create_url = f"https://graph.facebook.com/{META_GRAPH_VERSION}/{ig_user_id}/media"
    create_resp = requests.post(
        create_url,
        data={
            "media_type": "REELS",
            "video_url": video_url,
            "caption": caption,
            "share_to_feed": "true",
            "access_token": access_token,
        },
        timeout=60,
    )
    create_resp.raise_for_status()
    creation_id = create_resp.json()["id"]
    print(f"Created Instagram Reel container: {creation_id}")

    status_url = f"https://graph.facebook.com/{META_GRAPH_VERSION}/{creation_id}"
    for _ in range(30):
        status_resp = requests.get(
            status_url,
            params={"fields": "status_code,status", "access_token": access_token},
            timeout=30,
        )
        status_resp.raise_for_status()
        status_data = status_resp.json()
        status_code = status_data.get("status_code")
        print(f"IG container {creation_id} status: {status_code}")
        if status_code == "FINISHED":
            break
        if status_code in ("ERROR", "EXPIRED"):
            raise RuntimeError(f"Instagram container failed: {status_data}")
        time.sleep(10)
    else:
        raise RuntimeError(f"Timed out waiting for IG container {creation_id} to finish.")

    publish_url = f"https://graph.facebook.com/{META_GRAPH_VERSION}/{ig_user_id}/media_publish"
    publish_resp = requests.post(
        publish_url,
        data={
            "creation_id": creation_id,
            "access_token": access_token,
        },
        timeout=60,
    )
    publish_resp.raise_for_status()
    media_id = publish_resp.json()["id"]
    print(f"Published Instagram Reel: {media_id}")
    return media_id


def publish_facebook_reel(video_url: str, description: str) -> str:
    page_id = require_env("FB_PAGE_ID")
    page_token = require_env("FB_PAGE_ACCESS_TOKEN")

    start_url = f"https://graph.facebook.com/{META_GRAPH_VERSION}/{page_id}/video_reels"
    start_resp = requests.post(
        start_url,
        data={"upload_phase": "start", "access_token": page_token},
        timeout=60,
    )
    start_resp.raise_for_status()
    start_data = start_resp.json()
    video_id = start_data["video_id"]
    upload_url = start_data["upload_url"]

    upload_resp = requests.post(
        upload_url,
        headers={
            "Authorization": f"OAuth {page_token}",
            "file_url": video_url,
        },
        timeout=120,
    )
    upload_resp.raise_for_status()

    finish_resp = requests.post(
        start_url,
        data={
            "upload_phase": "finish",
            "video_id": video_id,
            "video_state": "PUBLISHED",
            "description": description,
            "access_token": page_token,
        },
        timeout=60,
    )
    finish_resp.raise_for_status()
    print(f"Published Facebook Reel: {video_id}")
    return video_id


def main() -> int:
    niche = os.getenv("CHANNEL_NICHE", "Mind-Blowing Psychology & Human Behavior Facts").strip()
    language = os.getenv("VIDEO_LANGUAGE", "English").strip()
    voice = os.getenv("TTS_VOICE", "en-US-AndrewNeural").strip()
    dry_run = env_bool("DRY_RUN", default=True)

    print(f"AutoReel AI starting | niche={niche!r} | language={language} | voice={voice} | DRY_RUN={dry_run}")

    BUILD_DIR.mkdir(parents=True, exist_ok=True)
    history = load_history()
    past_topics = extract_topic_strings(history)

    script = generate_script(niche=niche, language=language, past_topics=past_topics)
    topic = script["topic"].strip()
    title = script["title"].strip()
    caption = script["caption"].strip()
    hashtags = [h if h.startswith("#") else f"#{h}" for h in script.get("hashtags", [])]
    full_caption = f"{caption}\n\n{' '.join(hashtags)}".strip()

    print(f"Generated topic: {topic}")
    print(f"YouTube title: {title}")

    cf_account_id = require_env("CF_ACCOUNT_ID")
    cf_api_token = require_env("CF_API_TOKEN")

    scene_entries: list[tuple[str, float]] = []
    clip_paths: list[Path] = []
    active_tts_provider: str | None = None
    active_edge_voice: str | None = None

    for idx, scene in enumerate(script["scenes"], start=1):
        narration = scene["narration"].strip()
        image_prompt = scene["image_prompt"].strip()

        image_path = BUILD_DIR / f"scene_{idx}.png"
        audio_path = BUILD_DIR / f"scene_{idx}.mp3"
        clip_path = BUILD_DIR / f"scene_{idx}.mp4"

        print(f"[Scene {idx}/5] Generating 9:16 image via Cloudflare Flux Schnell...")
        generate_cloudflare_image(image_prompt, image_path, cf_account_id, cf_api_token)

        label = active_tts_provider or f"edge-tts ({voice})"
        print(f"[Scene {idx}/5] Generating voiceover via {label}...")
        active_tts_provider, active_edge_voice = generate_voiceover_with_fallback(
            text=narration,
            primary_voice=voice,
            language=language,
            output_path=audio_path,
            preferred_provider=active_tts_provider,
            preferred_edge_voice=active_edge_voice,
        )

        # Gentle pause between edge-tts requests to avoid burst throttling on CI runners
        if active_tts_provider == "edge" and idx < 5:
            time.sleep(1.2)

        duration = get_audio_duration(audio_path)
        print(f"[Scene {idx}/5] Voiceover duration: {duration:.2f}s — rendering zoompan clip...")
        render_scene_clip(
            image_path=image_path,
            audio_path=audio_path,
            duration=duration,
            output_path=clip_path,
            zoom_in=(idx % 2 == 1),
        )

        scene_entries.append((narration, duration))
        clip_paths.append(clip_path)

    srt_path = BUILD_DIR / "captions.srt"
    build_chunked_srt(scene_entries, srt_path)
    concatenate_and_burn_captions(clip_paths, srt_path, FINAL_MP4)
    print(f"Rendered final video: {FINAL_MP4} ({FINAL_MP4.stat().st_size} bytes)")

    if dry_run:
        print("DRY_RUN=true — skipping uploads and history update. Preview MP4 is ready.")
        return 0

    youtube_id = upload_to_youtube_shorts(FINAL_MP4, title, full_caption, hashtags)

    temp_object_name = f"autoreel-{datetime.now(timezone.utc).strftime('%Y%m%d-%H%M%S')}-{uuid.uuid4().hex[:8]}.mp4"
    try:
        public_video_url = supabase_upload_temp(FINAL_MP4, temp_object_name)
        ig_id = publish_instagram_reel(public_video_url, full_caption)
        fb_id = publish_facebook_reel(public_video_url, full_caption)
    finally:
        supabase_delete_temp(temp_object_name)

    save_history_entry(
        {
            "topic": topic,
            "title": title,
            "language": language,
            "voice": voice,
            "niche": niche,
            "date": datetime.now(timezone.utc).strftime("%Y-%m-%d"),
            "youtube_id": youtube_id,
            "instagram_id": ig_id,
            "facebook_id": fb_id,
        }
    )
    print(f"Appended topic to {HISTORY_PATH}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
