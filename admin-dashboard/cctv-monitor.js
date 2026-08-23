const apiUrl = "http://localhost:5050/api/v1/cctv/analyse";
const videoInput = document.getElementById("cctv-video");
const startButton = document.getElementById("start-analysis");
const statusEl = document.getElementById("cctv-status");
const logEl = document.getElementById("cctv-log");
const alertEl = document.getElementById("cctv-alert");
const preview = document.getElementById("cctv-preview");
const overlay = document.getElementById("detection-overlay");
const frameDetections = [];
let confirmedAt = null;
const confidenceThreshold = 0.7;

videoInput.addEventListener("change", () => {
  const file = videoInput.files[0];
  if (!file) return;
  preview.src = URL.createObjectURL(file);
  document.getElementById("video-stage").hidden = false;
});

preview.addEventListener("timeupdate", drawClosestDetection);
preview.addEventListener("loadedmetadata", () => { overlay.width = preview.videoWidth; overlay.height = preview.videoHeight; drawClosestDetection(); });

function drawClosestDetection() {
  const context = overlay.getContext("2d");
  context.clearRect(0, 0, overlay.width, overlay.height);
  if (!frameDetections.length || !preview.duration) return;
  const closest = frameDetections.reduce((a, b) => Math.abs(a.timestamp_s - preview.currentTime) < Math.abs(b.timestamp_s - preview.currentTime) ? a : b);
  // A low-confidence frame is never drawn as an accident. Also avoid holding
  // a sampled box over unrelated moments between samples.
  if (!closest.bounding_box || closest.confidence_score < confidenceThreshold || Math.abs(closest.timestamp_s - preview.currentTime) > 0.3) return;
  const [ymin, xmin, ymax, xmax] = closest.bounding_box;
  const x = xmin * overlay.width, y = ymin * overlay.height;
  const width = (xmax - xmin) * overlay.width, height = (ymax - ymin) * overlay.height;
  context.strokeStyle = "#ef4444"; context.lineWidth = 4; context.strokeRect(x, y, width, height);
  context.fillStyle = "#ef4444"; context.font = "bold 16px Arial";
  const label = confirmedAt !== null && preview.currentTime >= confirmedAt ? "ACCIDENT DETECTED" : "POSSIBLE ACCIDENT";
  context.fillText(`${label} ${(closest.confidence_score * 100).toFixed(1)}%`, x + 5, Math.max(20, y - 7));
}

function log(message, className = "") {
  const row = document.createElement("p");
  row.className = className;
  row.textContent = message;
  logEl.appendChild(row);
  logEl.scrollTop = logEl.scrollHeight;
}

startButton.addEventListener("click", async () => {
  const file = videoInput.files[0];
  if (!file) { statusEl.textContent = "Choose a CCTV demo video first."; return; }
  const [latitude, longitude] = document.getElementById("camera-location").value.split(",").map(Number);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) { statusEl.textContent = "Enter camera coordinates as latitude,longitude."; return; }

  const form = new FormData();
  form.append("video", file);
  form.append("camera_id", document.getElementById("camera-id").value.trim() || "CAM-042");
  form.append("latitude", latitude);
  form.append("longitude", longitude);
  form.append("sample_interval_s", "0.5");
  form.append("confidence_threshold", "0.7");
  form.append("required_consecutive", "3");
  startButton.disabled = true; alertEl.classList.remove("show"); logEl.innerHTML = ""; frameDetections.length = 0; confirmedAt = null;
  document.getElementById("overlay-status").textContent = "Analysing video…";
  statusEl.textContent = "Uploading video and loading accident model…";

  try {
    const response = await fetch(apiUrl, { method: "POST", body: form });
    if (!response.ok || !response.body) throw new Error((await response.text()) || `HTTP ${response.status}`);
    statusEl.textContent = "Analysis in progress…";
    const reader = response.body.getReader(); const decoder = new TextDecoder(); let pending = "";
    while (true) {
      const { value, done } = await reader.read();
      pending += decoder.decode(value || new Uint8Array(), { stream: !done });
      const lines = pending.split("\n"); pending = lines.pop();
      lines.filter(Boolean).forEach(line => handleEvent(JSON.parse(line)));
      if (done) break;
    }
  } catch (error) {
    const detail = error.message === "Failed to fetch"
      ? "CCTV server is unavailable. Start cctv_server.py, then refresh this page."
      : `Analysis failed: ${error.message}`;
    statusEl.textContent = detail;
    log(detail, "high");
  }
  finally { startButton.disabled = false; }
});

function handleEvent(event) {
  if (event.type === "started") log(`Started ${event.camera_id}.`, "");
  if (event.type === "frame") {
    frameDetections.push(event); drawClosestDetection();
    const hit = event.above_threshold ? " HIGH" : "";
    log(`Frame ${event.frame_number} @ ${event.timestamp_s}s — ${(event.confidence_score * 100).toFixed(1)}%${hit}`, event.above_threshold ? "high" : "");
  }
  if (event.type === "accident_confirmed") {
    confirmedAt = event.timestamp_s;
    const firebase = event.firestore_written ? ` Firestore request: ${event.request_id}.` : ` Firestore write failed: ${event.firestore_error}`;
    const text = `ACCIDENT CONFIRMED at ${event.timestamp_s}s (${(event.confidence_score * 100).toFixed(1)}%).${firebase}`;
    log(text, "confirmed"); alertEl.textContent = `${text} Trigger frame saved: ${event.saved_frame}`; alertEl.classList.add("show");
    document.getElementById("overlay-status").textContent = `ACCIDENT DETECTED at ${event.timestamp_s}s. Red box = the model’s high-confidence detection region.`;
    drawClosestDetection();
  }
  if (event.type === "complete") { statusEl.textContent = "Analysis complete."; log("Analysis complete."); }
  if (event.type === "error") { statusEl.textContent = `Analysis error: ${event.message}`; log(statusEl.textContent, "high"); }
}
