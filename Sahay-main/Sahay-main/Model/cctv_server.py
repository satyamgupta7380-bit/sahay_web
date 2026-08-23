"""Standalone server for the CCTV accident-monitoring page.

Run from this directory with:
  python cctv_server.py
"""

import json
import logging
import shutil
import tempfile
from pathlib import Path

from dotenv import load_dotenv
from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse

from cctv_accident_pipeline import AccidentDetector, CameraConfig, analyse_video

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)
load_dotenv(Path(__file__).parent.parent / ".env")

app = FastAPI(title="Saarthi CCTV Accident Monitoring API")
app.add_middleware(
    CORSMiddleware,
    # Supports the local dashboard host on any development port and file://.
    allow_origins=["null"],
    allow_origin_regex=r"https?://(localhost|127\.0\.0\.1)(:\d+)?",
    allow_credentials=False,
    allow_methods=["POST", "GET"],
    allow_headers=["*"],
)

detector = None
firestore_client = None
try:
    import os
    import firebase_admin
    from firebase_admin import credentials, firestore
    credentials_path = os.getenv("FIREBASE_CREDENTIALS_PATH", "")
    if credentials_path and Path(credentials_path).exists():
        firebase_admin.initialize_app(credentials.Certificate(credentials_path))
        firestore_client = firestore.client()
        logger.info("Firebase Admin configured for CCTV event writes.")
    else:
        logger.warning("Firebase credentials are absent; detections will still run, but Firestore writes will be reported as failed.")
except Exception as exc:
    logger.warning("Firebase initialisation failed: %s", exc)


@app.get("/health")
def health():
    return {"status": "ok", "model_loaded": detector is not None, "firebase": firestore_client is not None}


@app.post("/api/v1/cctv/analyse")
async def analyse(
    video: UploadFile = File(...),
    camera_id: str = Form("CAM-042"),
    latitude: float = Form(21.8985),
    longitude: float = Form(77.9030),
    sample_interval_s: float = Form(0.5),
    confidence_threshold: float = Form(0.7),
    required_consecutive: int = Form(3),
):
    global detector
    if not video.filename:
        raise HTTPException(400, "Choose a video file first.")
    if not (0 < sample_interval_s <= 10 and 0 < confidence_threshold <= 1 and 1 <= required_consecutive <= 20):
        raise HTTPException(400, "Invalid analysis configuration.")
    if not (-90 <= latitude <= 90 and -180 <= longitude <= 180):
        raise HTTPException(400, "Invalid camera coordinates.")

    temp = tempfile.NamedTemporaryFile(delete=False, suffix=Path(video.filename).suffix or ".mp4")
    temp_path = Path(temp.name)
    try:
        with temp:
            shutil.copyfileobj(video.file, temp)
    finally:
        await video.close()

    try:
        if detector is None:
            detector = AccidentDetector()
    except RuntimeError as exc:
        temp_path.unlink(missing_ok=True)
        raise HTTPException(503, str(exc)) from exc

    camera = CameraConfig(camera_id=camera_id, latitude=latitude, longitude=longitude)

    def logs():
        try:
            yield json.dumps({"type": "started", "camera_id": camera_id}) + "\n"
            for item in analyse_video(temp_path, detector, camera, firestore_client, sample_interval_s, confidence_threshold, required_consecutive):
                yield json.dumps(item) + "\n"
            yield json.dumps({"type": "complete"}) + "\n"
        except Exception as exc:
            logger.exception("CCTV analysis failed")
            yield json.dumps({"type": "error", "message": str(exc)}) + "\n"
        finally:
            temp_path.unlink(missing_ok=True)

    return StreamingResponse(logs(), media_type="application/x-ndjson")


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="127.0.0.1", port=5050)
