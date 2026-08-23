"""CCTV video accident analysis using the bundled Indian-roads detector.

The model is a TensorFlow Object Detection frozen graph.  It produces boxes,
classes and scores; class 1 is `car accident`, and its highest score is used
as the per-frame accident probability.
"""

from __future__ import annotations

from collections import deque
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Callable, Iterator, Optional
from uuid import uuid4


ROOT = Path(__file__).resolve().parents[3]
MODEL_DIR = ROOT / "Accident-Detection-on-Indian-Roads-master" / "Python Demo"
GRAPH_PATH = MODEL_DIR / "graph" / "frozen_inference_graph.pb"
EVENT_DIR = Path(__file__).resolve().parent / "cctv_events"


@dataclass(frozen=True)
class CameraConfig:
    camera_id: str = "CAM-042"
    latitude: float = 21.8985
    longitude: float = 77.9030


class AccidentDetector:
    """Loads the repository's TF1 frozen graph once per process."""

    def __init__(self, graph_path: Path = GRAPH_PATH) -> None:
        try:
            import tensorflow as tf
        except ImportError as exc:
            raise RuntimeError(
                "TensorFlow is required for CCTV analysis. Install the CCTV requirements "
                "with a TensorFlow-supported Python version (3.10 or 3.11)."
            ) from exc

        if not graph_path.exists():
            raise RuntimeError(f"Accident model graph was not found: {graph_path}")

        self.tf = tf
        tf.compat.v1.disable_eager_execution()
        self.graph = tf.Graph()
        with self.graph.as_default():
            graph_def = tf.compat.v1.GraphDef()
            graph_def.ParseFromString(graph_path.read_bytes())
            tf.import_graph_def(graph_def, name="")
            self.image_tensor = self.graph.get_tensor_by_name("image_tensor:0")
            self.scores_tensor = self.graph.get_tensor_by_name("detection_scores:0")
            self.classes_tensor = self.graph.get_tensor_by_name("detection_classes:0")
        self.session = tf.compat.v1.Session(graph=self.graph)

    def detect(self, frame_bgr) -> tuple[float, Optional[tuple[float, float, float, float]]]:
        """Return the highest class-1 confidence and its normalized box.

        The box order is (ymin, xmin, ymax, xmax), exactly as returned by the
        TensorFlow Object Detection graph used in the project's README demo.
        """
        import numpy as np
        import cv2

        frame_rgb = cv2.cvtColor(frame_bgr, cv2.COLOR_BGR2RGB)
        boxes, scores, classes = self.session.run(
            [self.graph.get_tensor_by_name("detection_boxes:0"), self.scores_tensor, self.classes_tensor],
            feed_dict={self.image_tensor: np.expand_dims(frame_rgb, axis=0)},
        )
        accident_indices = np.where(classes[0].astype(int) == 1)[0]
        if not accident_indices.size:
            return 0.0, None
        best_index = accident_indices[np.argmax(scores[0][accident_indices])]
        return float(scores[0][best_index]), tuple(float(value) for value in boxes[0][best_index])

    def score(self, frame_bgr) -> float:
        """Compatibility helper for callers that only need confidence."""
        return self.detect(frame_bgr)[0]


def write_service_request(firestore_client, camera: CameraConfig, confidence: float) -> str:
    """Create exactly one one-way CCTV request in Firestore for a confirmed event."""
    if firestore_client is None:
        raise RuntimeError("Firebase Admin credentials are not configured; Firestore event was not written.")

    from firebase_admin import firestore

    request_id = f"cctv_{datetime.now(timezone.utc):%Y%m%dT%H%M%S}_{uuid4().hex[:8]}"
    server_time = firestore.SERVER_TIMESTAMP
    firestore_client.collection("service_requests").add({
        "request_id": request_id,
        "service_type": "ambulance",
        "status": "pending",
        "location": {"lat": camera.latitude, "lng": camera.longitude},
        "source": "cctv_ai",
        "confidence_score": confidence,
        "assigned_provider_id": "provider_001",
        "assigned_provider_name": None,
        "is_demo": True,
        "escalation_count": 0,
        "created_at": server_time,
        "updated_at": server_time,
    })
    return request_id


def analyse_video(
    video_path: Path,
    detector: AccidentDetector,
    camera: CameraConfig,
    firestore_client=None,
    sample_interval_s: float = 0.5,
    confidence_threshold: float = 0.7,
    required_consecutive: int = 3,
) -> Iterator[dict]:
    """Yield sampled-frame logs and one confirmed event after consecutive hits."""
    import cv2

    if sample_interval_s <= 0 or required_consecutive < 1:
        raise ValueError("sample_interval_s must be positive and required_consecutive must be at least 1")
    capture = cv2.VideoCapture(str(video_path))
    if not capture.isOpened():
        raise RuntimeError(f"Unable to open video: {video_path.name}")

    fps = capture.get(cv2.CAP_PROP_FPS) or 0
    if fps <= 0:
        capture.release()
        raise RuntimeError("The video has no valid FPS metadata")
    frame_step = max(1, round(fps * sample_interval_s))
    consecutive = deque(maxlen=required_consecutive)
    frame_number = 0
    confirmed = False

    try:
        while True:
            ok, frame = capture.read()
            if not ok:
                break
            if frame_number % frame_step:
                frame_number += 1
                continue

            timestamp_s = frame_number / fps
            confidence, box = detector.detect(frame)
            above_threshold = confidence >= confidence_threshold
            consecutive.append(above_threshold)
            log = {
                "type": "frame",
                "frame_number": frame_number,
                "timestamp_s": round(timestamp_s, 2),
                "confidence_score": round(confidence, 4),
                "above_threshold": above_threshold,
                "consecutive_hits": sum(consecutive) if all(consecutive) else 0,
                "bounding_box": box,
            }
            yield log

            if not confirmed and len(consecutive) == required_consecutive and all(consecutive):
                confirmed = True
                EVENT_DIR.mkdir(parents=True, exist_ok=True)
                image_path = EVENT_DIR / f"{camera.camera_id}_{datetime.now():%Y%m%dT%H%M%S}_{frame_number}.jpg"
                annotated = draw_detection_box(frame, box, confidence)
                if not cv2.imwrite(str(image_path), annotated):
                    raise RuntimeError(f"Could not save triggering frame: {image_path}")
                event = {
                    "type": "accident_confirmed",
                    "frame_number": frame_number,
                    "timestamp_s": round(timestamp_s, 2),
                    "confidence_score": round(confidence, 4),
                    "saved_frame": str(image_path),
                    "camera_id": camera.camera_id,
                }
                try:
                    event["request_id"] = write_service_request(firestore_client, camera, confidence)
                    event["firestore_written"] = True
                except Exception as exc:
                    event["firestore_written"] = False
                    event["firestore_error"] = str(exc)
                yield event
            frame_number += 1
    finally:
        capture.release()


def draw_detection_box(frame, box, confidence: float):
    """Draw the model's normalized accident box on a frame for audit/review."""
    import cv2

    annotated = frame.copy()
    if box is None:
        return annotated
    height, width = annotated.shape[:2]
    ymin, xmin, ymax, xmax = box
    x1, y1 = max(0, int(xmin * width)), max(0, int(ymin * height))
    x2, y2 = min(width - 1, int(xmax * width)), min(height - 1, int(ymax * height))
    cv2.rectangle(annotated, (x1, y1), (x2, y2), (0, 0, 255), 3)
    label = f"ACCIDENT {confidence * 100:.1f}%"
    cv2.rectangle(annotated, (x1, max(0, y1 - 28)), (min(width - 1, x1 + 190), y1), (0, 0, 255), -1)
    cv2.putText(annotated, label, (x1 + 6, max(20, y1 - 8)), cv2.FONT_HERSHEY_SIMPLEX, 0.6, (255, 255, 255), 2)
    return annotated
