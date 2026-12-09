// Cámara + MediaPipe Hand Landmarker.
// Abre la cámara web, le pasa cada fotograma a MediaPipe y emite el evento 'frame' con las manos detectadas:
//   { hands: [{ label, score, landmarks: [21 puntos {x, y, z}] }], width, height }
// Los puntos vienen "normalizados": x e y van de 0 a 1 dentro de la imagen de la cámara.
// Todo se procesa en el navegador: el video nunca se envía a ningún servidor.

const VISION_VERSION = '0.10.14';
const VISION_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${VISION_VERSION}`;
// El modelo está guardado dentro del proyecto (carga rápido en la demo). Si faltara, se descarga de Google.
const MODEL_URLS = [
  new URL('../../models/hand_landmarker.task', import.meta.url).href,
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task',
];

export class HandTracker extends EventTarget {
  constructor(video) {
    super();
    this.video = video;
    this.landmarker = null;
    this.stream = null;
    this.running = false;
    this.lastVideoTime = -1;
  }

  /** Carga MediaPipe y el modelo de manos (primero el del proyecto; si no está, el de internet). */
  async loadModel() {
    if (this.landmarker) return;
    const { FilesetResolver, HandLandmarker } = await import(`${VISION_URL}/vision_bundle.mjs`);
    const fileset = await FilesetResolver.forVisionTasks(`${VISION_URL}/wasm`);
    const options = (modelAssetPath, delegate) => ({
      baseOptions: { modelAssetPath, delegate },
      runningMode: 'VIDEO',
      numHands: 2,
      minHandDetectionConfidence: 0.6,
      minHandPresenceConfidence: 0.6,
      minTrackingConfidence: 0.5,
    });

    let lastError;
    for (const url of MODEL_URLS) {
      for (const delegate of ['GPU', 'CPU']) { // GPU (tarjeta gráfica) es más rápido; CPU funciona en todos lados
        try {
          this.landmarker = await HandLandmarker.createFromOptions(fileset, options(url, delegate));
          this.modelSource = url;
          return;
        } catch (error) {
          lastError = error;
          console.warn(`MediaPipe no pudo cargar ${url} con ${delegate}:`, error);
        }
      }
    }
    throw lastError;
  }

  async start() {
    await this.loadModel();
    this.stream = await navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' },
      audio: false,
    });
    this.video.srcObject = this.stream;
    await this.video.play();
    this.running = true;
    this.loop();
  }

  stop() {
    this.running = false;
    this.stream?.getTracks().forEach((track) => track.stop());
    this.stream = null;
    this.video.srcObject = null;
    this.emit([]);
  }

  loop() {
    if (!this.running) return;
    requestAnimationFrame(() => this.loop());
    if (this.video.readyState < 2 || this.video.currentTime === this.lastVideoTime) return; // sin fotograma nuevo
    // Máximo ~30 detecciones por segundo: alcanza para seguir la mano y deja tiempo para dibujar el 3D (evita trabas).
    const now = performance.now();
    if (now - (this.lastDetection ?? 0) < 1000 / 30) return;
    this.lastDetection = now;
    this.lastVideoTime = this.video.currentTime;

    const result = this.landmarker.detectForVideo(this.video, performance.now());
    const handedness = result.handedness ?? result.handednesses ?? [];
    const hands = result.landmarks.map((landmarks, i) => ({
      landmarks,
      label: handedness[i]?.[0]?.categoryName ?? `mano${i}`,
      score: handedness[i]?.[0]?.score ?? 0,
    }));
    this.emit(hands);
  }

  emit(hands) {
    this.dispatchEvent(new CustomEvent('frame', {
      detail: { hands, width: this.video.videoWidth || 640, height: this.video.videoHeight || 480 },
    }));
  }
}
