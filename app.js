(() => {
  const streamUrl = 'https://cctvtraffic.tycg.gov.tw/hls/nvr5/camera282/live.m3u8';
  const videoElement = document.getElementById('trafficVideo');
  const state = document.getElementById('liveState');
  const stateText = document.getElementById('stateText');
  const message = document.getElementById('videoMessage');
  const messageTitle = document.getElementById('messageTitle');
  const messageBody = document.getElementById('messageBody');
  const fallbackLink = document.getElementById('fallbackLink');
  const refreshButton = document.getElementById('refreshButton');
  const clock = document.getElementById('clock');
  const detectionToggle = document.getElementById('detectionToggle');
  const vehicleCount = document.getElementById('vehicleCount');
  const overlay = document.getElementById('vehicleOverlay');
  const overlayContext = overlay.getContext('2d');
  const trafficTab = document.getElementById('trafficTab');
  const parkingTab = document.getElementById('parkingTab');
  const violationTab = document.getElementById('violationTab');
  const trafficPanel = document.getElementById('trafficPanel');
  const parkingPanel = document.getElementById('parkingPanel');
  const violationPanel = document.getElementById('violationPanel');
  const violationView = document.getElementById('violationView');
  const violationViewContext = violationView.getContext('2d');
  const violationSignalState = document.getElementById('violationSignalState');
  const violationStatus = document.getElementById('violationStatus');
  const violationCount = document.getElementById('violationCount');
  const violationInstructions = document.getElementById('violationInstructions');
  const vehicleConfidenceInput = document.getElementById('vehicleConfidence');
  const vehicleConfidenceValue = document.getElementById('vehicleConfidenceValue');
  const vehicleTypeInputs = Array.from(document.querySelectorAll('input[name="vehicleType"]'));
  const signalRegionToggle = document.getElementById('signalRegionToggle');
  const stopLineToggle = document.getElementById('stopLineToggle');
  const driveDirectionToggle = document.getElementById('driveDirectionToggle');
  const clearViolationConfig = document.getElementById('clearViolationConfig');
  const violationMessage = document.getElementById('violationMessage');
  const violationLiveState = document.getElementById('violationLiveState');
  const violationStateText = document.getElementById('violationStateText');
  const parkingCamera = document.getElementById('parkingCamera');
  const parkingOverlay = document.getElementById('parkingOverlay');
  const parkingOverlayContext = parkingOverlay.getContext('2d');
  const parkingMessage = document.getElementById('parkingMessage');
  const parkingMessageTitle = document.getElementById('parkingMessageTitle');
  const parkingMessageBody = document.getElementById('parkingMessageBody');
  const parkingLiveState = document.getElementById('parkingLiveState');
  const parkingStateText = document.getElementById('parkingStateText');
  const parkingStatus = document.getElementById('parkingStatus');
  const parkingCount = document.getElementById('parkingCount');
  const parkingSetupToggle = document.getElementById('parkingSetupToggle');
  const clearParkingSpots = document.getElementById('clearParkingSpots');
  const parkingInstructions = document.getElementById('parkingInstructions');
  const parkingStorageKey = 'traffic-camera-549-parking-spots-v1';
  const violationStorageKey = 'traffic-camera-282-red-light-config-v1';
  const vehicleOptionsStorageKey = 'traffic-camera-282-vehicle-options-v1';
  const legacyViolationOptionsStorageKey = 'traffic-camera-282-red-light-options-v1';
  const parkingStreamUrl = 'http://127.0.0.1:8787/parking-stream';
  const vehicleTypes = {
    car: { label: '汽車', color: '#56e0b2', fill: 'rgba(86, 224, 178, 0.08)' },
    truck: { label: '卡車', color: '#58a6ff', fill: 'rgba(88, 166, 255, 0.10)' },
    motorcycle: { label: '機車', color: '#ff6b6b', fill: 'rgba(255, 107, 107, 0.10)' },
    bus: { label: '公車／遊覽車', color: '#ffd166', fill: 'rgba(255, 209, 102, 0.11)' },
  };
  const minimumVehicleScores = { car: 0.22, truck: 0.14, motorcycle: 0.18, bus: 0.22 };

  const setState = (nextState, label) => {
    state.dataset.state = nextState;
    stateText.textContent = label;
  };

  const setMessage = (title, body, isError = false) => {
    messageTitle.textContent = title;
    messageBody.textContent = body;
    message.classList.toggle('is-error', isError);
    fallbackLink.hidden = !isError;
    message.classList.remove('is-hidden');
  };

  const hideMessage = () => message.classList.add('is-hidden');

  function loadParkingZones() {
    try {
      const stored = JSON.parse(window.localStorage.getItem(parkingStorageKey) || '[]');
      return Array.isArray(stored) ? stored.filter((zone) => zone && (
        Number.isFinite(zone.x) && Number.isFinite(zone.y)
        && Number.isFinite(zone.width) && Number.isFinite(zone.height)
        && zone.x >= 0 && zone.y >= 0 && zone.width > 0 && zone.height > 0
        && zone.x + zone.width <= 1 && zone.y + zone.height <= 1
      )).map((zone) => ({ ...zone, occupied: null, pendingOccupancy: null, pendingVotes: 0 })) : [];
    } catch (error) {
      return [];
    }
  }

  function saveParkingZones() {
    try {
      window.localStorage.setItem(parkingStorageKey, JSON.stringify(parkingZones));
    } catch (error) {
      parkingStatus.textContent = '瀏覽器無法儲存車格設定';
    }
  }

  function loadViolationConfig() {
    try {
      const stored = JSON.parse(window.localStorage.getItem(violationStorageKey) || '{}');
      const validPoint = (point) => point
        && Number.isFinite(point.x) && Number.isFinite(point.y)
        && point.x >= 0 && point.x <= 1 && point.y >= 0 && point.y <= 1;
      const line = stored.stopLine;
      const direction = stored.driveDirection;
      const region = stored.signalRegion;
      const stopLine = line && validPoint({ x: line.x1, y: line.y1 })
        && validPoint({ x: line.x2, y: line.y2 })
        && Math.hypot(line.x2 - line.x1, line.y2 - line.y1) >= 0.01
        ? { x1: line.x1, y1: line.y1, x2: line.x2, y2: line.y2 }
        : null;
      const driveDirection = direction && validPoint({ x: direction.x1, y: direction.y1 })
        && validPoint({ x: direction.x2, y: direction.y2 })
        && Math.hypot(direction.x2 - direction.x1, direction.y2 - direction.y1) >= 0.01
        ? { x1: direction.x1, y1: direction.y1, x2: direction.x2, y2: direction.y2 }
        : null;
      const signalRegion = region
        && Number.isFinite(region.x) && Number.isFinite(region.y)
        && Number.isFinite(region.width) && Number.isFinite(region.height)
        && region.x >= 0 && region.y >= 0 && region.width > 0 && region.height > 0
        && region.x + region.width <= 1 && region.y + region.height <= 1
        ? { x: region.x, y: region.y, width: region.width, height: region.height }
        : null;
      return { stopLine, signalRegion, driveDirection };
    } catch (error) {
      return { stopLine: null, signalRegion: null, driveDirection: null };
    }
  }

  function saveViolationConfig() {
    try {
      window.localStorage.setItem(violationStorageKey, JSON.stringify({ stopLine, signalRegion, driveDirection }));
    } catch (error) {
      violationStatus.textContent = '瀏覽器無法儲存號誌與停止線設定';
    }
  }

  function loadVehicleOptions() {
    try {
      const stored = JSON.parse(
        window.localStorage.getItem(vehicleOptionsStorageKey)
          || window.localStorage.getItem(legacyViolationOptionsStorageKey)
          || '{}',
      );
      const confidence = Number.isFinite(stored.confidence)
        ? Math.min(90, Math.max(15, stored.confidence))
        : 30;
      const selectedTypes = Array.isArray(stored.vehicleTypes)
        ? stored.vehicleTypes.filter((type) => Object.prototype.hasOwnProperty.call(vehicleTypes, type))
        : Object.keys(vehicleTypes);
      return { confidence, vehicleTypes: new Set(selectedTypes) };
    } catch (error) {
      return { confidence: 30, vehicleTypes: new Set(Object.keys(vehicleTypes)) };
    }
  }

  function saveVehicleOptions() {
    try {
      window.localStorage.setItem(vehicleOptionsStorageKey, JSON.stringify({
        confidence: vehicleConfidence,
        vehicleTypes: [...selectedVehicleTypes],
      }));
    } catch (error) {
      vehicleCount.textContent = '瀏覽器無法儲存辨識設定';
    }
  }

  let player;
  let connectionTimer;
  let connectionEstablished = false;
  let detectionModel = null;
  let detectionEnabled = true;
  let detectionTimer = null;
  let detectionBusy = false;
  let tracks = [];
  let nextTrackId = 1;
  let frameCanvas = null;
  let frameCanvasContext = null;
  let detectionCanvas = null;
  let detectionCanvasContext = null;
  let activeFeature = 'traffic';
  let parkingStarted = false;
  let parkingDetectionTimer = null;
  let parkingReconnectTimer = null;
  let parkingZones = loadParkingZones();
  let parkingCalibration = false;
  let pendingParkingCorner = null;
  let lastParkingCandidates = [];
  let parkingDetectionReady = false;
  let { stopLine, signalRegion, driveDirection } = loadViolationConfig();
  let { confidence: vehicleConfidence, vehicleTypes: selectedVehicleTypes } = loadVehicleOptions();
  let violationCalibrationMode = null;
  let pendingViolationPoint = null;
  let currentSignalColor = 'unknown';
  let signalCandidateColor = 'unknown';
  let signalColorVotes = 0;
  let lastViolationDetections = [];
  let violationEventCount = 0;
  let violationRenderFrame = null;
  let lastViolationRenderAt = 0;
  const signalSampleCanvas = document.createElement('canvas');
  const signalSampleContext = signalSampleCanvas.getContext('2d', { willReadFrequently: true });

  function syncVehicleOptionControls() {
    vehicleConfidenceInput.value = String(vehicleConfidence);
    vehicleConfidenceValue.value = `${vehicleConfidence}%`;
    vehicleConfidenceValue.textContent = `${vehicleConfidence}%`;
    vehicleTypeInputs.forEach((input) => {
      input.checked = selectedVehicleTypes.has(input.value);
    });
  }

  function resetVehicleTracks() {
    tracks = [];
    lastViolationDetections = [];
    nextTrackId = 1;
    clearOverlay();
  }

  syncVehicleOptionControls();

  function clearOverlay() {
    overlayContext.setTransform(1, 0, 0, 1, 0, 0);
    overlayContext.clearRect(0, 0, overlay.width, overlay.height);
  }

  function drawDetections(detections) {
    const sourceWidth = videoElement.videoWidth;
    const sourceHeight = videoElement.videoHeight;
    const displayWidth = overlay.clientWidth;
    const displayHeight = overlay.clientHeight;
    if (!sourceWidth || !sourceHeight || !displayWidth || !displayHeight) return;

    const pixelRatio = window.devicePixelRatio || 1;
    const canvasWidth = Math.round(displayWidth * pixelRatio);
    const canvasHeight = Math.round(displayHeight * pixelRatio);
    if (overlay.width !== canvasWidth || overlay.height !== canvasHeight) {
      overlay.width = canvasWidth;
      overlay.height = canvasHeight;
    }
    overlayContext.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    overlayContext.clearRect(0, 0, displayWidth, displayHeight);

    const fitScale = Math.min(displayWidth / sourceWidth, displayHeight / sourceHeight);
    const offsetX = (displayWidth - sourceWidth * fitScale) / 2;
    const offsetY = (displayHeight - sourceHeight * fitScale) / 2;
    const scale = displayWidth / 640;
    const lineWidth = Math.max(2, 1.8 * scale);
    const fontSize = Math.max(13, 12 * scale);
    const padding = 7 * scale;
    const labelHeight = fontSize + 10 * scale;
    overlayContext.lineWidth = lineWidth;
    overlayContext.font = `600 ${fontSize}px Manrope, "Noto Sans TC", sans-serif`;
    overlayContext.textBaseline = 'middle';

    detections.forEach((detection) => {
      const vehicle = vehicleTypes[detection.class];
      if (!vehicle) return;

      const [sourceX, sourceY, sourceBoxWidth, sourceBoxHeight] = detection.bbox;
      const x = offsetX + sourceX * fitScale;
      const y = offsetY + sourceY * fitScale;
      const boxWidth = sourceBoxWidth * fitScale;
      const boxHeight = sourceBoxHeight * fitScale;
      overlayContext.fillStyle = vehicle.fill;
      overlayContext.strokeStyle = vehicle.color;
      overlayContext.fillRect(x, y, boxWidth, boxHeight);
      overlayContext.strokeRect(x, y, boxWidth, boxHeight);

      const label = `${vehicle.label} ${Math.round(detection.score * 100)}%`;
      const labelWidth = overlayContext.measureText(label).width + padding * 2;
      const labelX = Math.min(x, Math.max(0, displayWidth - labelWidth));
      const labelY = Math.max(0, y - labelHeight);
      overlayContext.fillStyle = 'rgba(7, 18, 18, 0.92)';
      overlayContext.fillRect(labelX, labelY, labelWidth, labelHeight);
      overlayContext.fillStyle = '#d9fff1';
      overlayContext.fillText(label, labelX + padding, labelY + labelHeight / 2);
    });
  }

  function segmentCrossesStopLine(from, to) {
    if (!stopLine || !driveDirection || !videoElement.videoWidth || !videoElement.videoHeight) return false;
    const directionX = (driveDirection.x2 - driveDirection.x1) * videoElement.videoWidth;
    const directionY = (driveDirection.y2 - driveDirection.y1) * videoElement.videoHeight;
    if ((to.x - from.x) * directionX + (to.y - from.y) * directionY <= 0) return false;
    const lineStart = { x: stopLine.x1 * videoElement.videoWidth, y: stopLine.y1 * videoElement.videoHeight };
    const lineEnd = { x: stopLine.x2 * videoElement.videoWidth, y: stopLine.y2 * videoElement.videoHeight };
    const movementX = to.x - from.x;
    const movementY = to.y - from.y;
    const lineX = lineEnd.x - lineStart.x;
    const lineY = lineEnd.y - lineStart.y;
    const denominator = movementX * lineY - movementY * lineX;
    if (Math.abs(denominator) < 0.001) return false;
    const startToLineX = lineStart.x - from.x;
    const startToLineY = lineStart.y - from.y;
    const movementRatio = (startToLineX * lineY - startToLineY * lineX) / denominator;
    const lineRatio = (startToLineX * movementY - startToLineY * movementX) / denominator;
    return movementRatio >= 0 && movementRatio <= 1 && lineRatio >= 0 && lineRatio <= 1;
  }

  function findMovingVehicles(detections) {
    const now = performance.now();
    const sourceWidth = videoElement.videoWidth;
    const matchedTrackIds = new Set();
    const intersectionOverUnion = (bbox, track) => {
      const left = Math.max(bbox[0], track.x - track.width / 2);
      const top = Math.max(bbox[1], track.y - track.height / 2);
      const right = Math.min(bbox[0] + bbox[2], track.x + track.width / 2);
      const bottom = Math.min(bbox[1] + bbox[3], track.y + track.height / 2);
      const intersection = Math.max(0, right - left) * Math.max(0, bottom - top);
      const union = bbox[2] * bbox[3] + track.width * track.height - intersection;
      return union > 0 ? intersection / union : 0;
    };

    detections.sort((a, b) => b.score - a.score).forEach((detection) => {
      const [x, y, width, height] = detection.bbox;
      const centerX = x + width / 2;
      const centerY = y + height / 2;
      let match = null;
      let bestMatchScore = Infinity;

      tracks.forEach((track) => {
        if (track.class !== detection.class || matchedTrackIds.has(track.id)) return;
        const distance = Math.hypot(centerX - track.x, centerY - track.y);
        const maxDimension = Math.max(width, height, track.width, track.height);
        const maxDistance = Math.max(sourceWidth * 0.015, maxDimension * 1.25);
        const overlap = intersectionOverUnion(detection.bbox, track);
        const sizeRatio = Math.max(
          width / Math.max(1, track.width), track.width / Math.max(1, width),
          height / Math.max(1, track.height), track.height / Math.max(1, height),
        );
        if ((overlap >= 0.03 || distance <= maxDistance) && sizeRatio <= 3.5) {
          const matchScore = (distance / maxDistance) * 0.65 + (1 - overlap) * 0.35;
          if (matchScore < bestMatchScore) {
            match = track;
            bestMatchScore = matchScore;
          }
        }
      });

      if (!match) {
        match = {
          id: nextTrackId++,
          class: detection.class,
          x: centerX,
          y: centerY,
          width,
          height,
          anchorX: centerX,
          anchorY: centerY,
          motionVotes: 0,
          motionCandidateAt: now,
          lastMotionDirection: null,
          movingUntil: 0,
          lastViolationAt: 0,
          violationUntil: 0,
          lastSeen: now,
        };
        tracks.push(match);
      } else {
        const previousCenter = { x: match.x, y: match.y };
        const nextCenter = { x: centerX, y: centerY };
        const stepDistance = Math.hypot(centerX - match.x, centerY - match.y);
        const deltaX = centerX - match.anchorX;
        const deltaY = centerY - match.anchorY;
        const anchorDistance = Math.hypot(deltaX, deltaY);
        const sizeMotionFactor = detection.class === 'truck' ? 0.035 : 0.04;
        const movementThreshold = Math.max(4, sourceWidth * 0.0025, Math.max(width, height) * sizeMotionFactor);
        const jitterThreshold = Math.max(3, sourceWidth * 0.0015);

        if (activeFeature === 'violation' && currentSignalColor === 'red' && stepDistance >= movementThreshold
          && segmentCrossesStopLine(previousCenter, nextCenter)
          && (!match.lastViolationAt || now - match.lastViolationAt > 8000)) {
          match.lastViolationAt = now;
          match.violationUntil = now + 8000;
          violationEventCount += 1;
        }

        if (match.movingUntil > now) {
          if (stepDistance > jitterThreshold) match.movingUntil = now + 1900;
          if (anchorDistance >= movementThreshold) {
            match.anchorX = centerX;
            match.anchorY = centerY;
          }
        } else if (anchorDistance >= movementThreshold) {
          if (now - match.motionCandidateAt > 1600) match.motionVotes = 0;
          const direction = { x: deltaX / anchorDistance, y: deltaY / anchorDistance };
          const agreement = match.lastMotionDirection
            ? direction.x * match.lastMotionDirection.x + direction.y * match.lastMotionDirection.y
            : 1;
          if (agreement < 0.15) match.motionVotes = 0;
          match.anchorX = centerX;
          match.anchorY = centerY;
          match.motionVotes += 1;
          match.motionCandidateAt = now;
          match.lastMotionDirection = direction;
          if (match.motionVotes >= 2) {
            match.movingUntil = now + 1900;
            match.motionVotes = 0;
            match.lastMotionDirection = null;
          }
        } else if (now - match.motionCandidateAt > 1600) {
          match.motionVotes = 0;
          match.lastMotionDirection = null;
        }

        match.x = centerX;
        match.y = centerY;
        match.width = width;
        match.height = height;
        match.lastSeen = now;
      }

      matchedTrackIds.add(match.id);
      detection.isMoving = match.movingUntil > now;
      detection.isViolation = match.violationUntil > now;
    });

    tracks = tracks.filter((track) => now - track.lastSeen < 3000);
    return detections.filter((detection) => detection.isMoving || (activeFeature === 'violation' && detection.isViolation));
  }

  async function detectVehicleCandidates() {
    const sourceWidth = videoElement.videoWidth;
    const sourceHeight = videoElement.videoHeight;
    const cropSize = Math.min(sourceWidth, sourceHeight);
    const horizontalOverflow = sourceWidth - cropSize;
    const verticalOverflow = sourceHeight - cropSize;

    if (Math.max(horizontalOverflow, verticalOverflow) < cropSize * 0.18) {
      return detectionModel.detect(videoElement, 60, 0.12);
    }

    if (!detectionCanvas) {
      frameCanvas = document.createElement('canvas');
      frameCanvasContext = frameCanvas.getContext('2d');
      detectionCanvas = document.createElement('canvas');
      detectionCanvasContext = detectionCanvas.getContext('2d');
    }
    if (!frameCanvasContext || !detectionCanvasContext) {
      return detectionModel.detect(videoElement, 60, 0.12);
    }
    frameCanvas.width = sourceWidth;
    frameCanvas.height = sourceHeight;
    frameCanvasContext.drawImage(videoElement, 0, 0, sourceWidth, sourceHeight);
    detectionCanvas.width = cropSize;
    detectionCanvas.height = cropSize;

    const crops = horizontalOverflow >= verticalOverflow
      ? [{ x: 0, y: 0 }, { x: horizontalOverflow, y: 0 }]
      : [{ x: 0, y: 0 }, { x: 0, y: verticalOverflow }];
    const predictions = [];

    for (const crop of crops) {
      detectionCanvasContext.drawImage(
        frameCanvas,
        crop.x, crop.y, cropSize, cropSize,
        0, 0, cropSize, cropSize,
      );
      const cropPredictions = await detectionModel.detect(detectionCanvas, 60, 0.12);
      cropPredictions.forEach((prediction) => {
        predictions.push({
          ...prediction,
          bbox: [
            prediction.bbox[0] + crop.x,
            prediction.bbox[1] + crop.y,
            prediction.bbox[2],
            prediction.bbox[3],
          ],
        });
      });
    }

    predictions.sort((a, b) => b.score - a.score);
    const intersectionOverUnion = (boxA, boxB) => {
      const left = Math.max(boxA[0], boxB[0]);
      const top = Math.max(boxA[1], boxB[1]);
      const right = Math.min(boxA[0] + boxA[2], boxB[0] + boxB[2]);
      const bottom = Math.min(boxA[1] + boxA[3], boxB[1] + boxB[3]);
      const intersection = Math.max(0, right - left) * Math.max(0, bottom - top);
      const union = boxA[2] * boxA[3] + boxB[2] * boxB[3] - intersection;
      return union > 0 ? intersection / union : 0;
    };

    return predictions.filter((prediction, index) => (
      !predictions.slice(0, index).some((previous) => (
        previous.class === prediction.class
        && intersectionOverUnion(previous.bbox, prediction.bbox) >= 0.5
      ))
    ));
  }

  function classifyLargeVehicles(prediction) {
    if (prediction.class !== 'car') return prediction.class;
    const [,, width, height] = prediction.bbox;
    const widthRatio = width / videoElement.videoWidth;
    const areaRatio = (width * height) / (videoElement.videoWidth * videoElement.videoHeight);
    const looksLikeLargeVehicle = (widthRatio >= 0.12 && areaRatio >= 0.014) || widthRatio >= 0.18;
    return looksLikeLargeVehicle ? 'truck' : 'car';
  }

  function getViolationMetrics() {
    const sourceWidth = videoElement.videoWidth;
    const sourceHeight = videoElement.videoHeight;
    const displayWidth = violationView.clientWidth;
    const displayHeight = violationView.clientHeight;
    if (!sourceWidth || !sourceHeight || !displayWidth || !displayHeight) return null;
    const scale = Math.min(displayWidth / sourceWidth, displayHeight / sourceHeight);
    return {
      sourceWidth,
      sourceHeight,
      displayWidth,
      displayHeight,
      scale,
      offsetX: (displayWidth - sourceWidth * scale) / 2,
      offsetY: (displayHeight - sourceHeight * scale) / 2,
    };
  }

  function readTrafficSignalColor() {
    if (!signalRegion || !signalSampleContext || !videoElement.videoWidth || !videoElement.videoHeight) return 'unknown';
    const sampleSize = 80;
    const x = signalRegion.x * videoElement.videoWidth;
    const y = signalRegion.y * videoElement.videoHeight;
    const width = signalRegion.width * videoElement.videoWidth;
    const height = signalRegion.height * videoElement.videoHeight;
    if (width < 1 || height < 1) return 'unknown';

    try {
      signalSampleCanvas.width = sampleSize;
      signalSampleCanvas.height = sampleSize;
      signalSampleContext.drawImage(videoElement, x, y, width, height, 0, 0, sampleSize, sampleSize);
      const pixels = signalSampleContext.getImageData(0, 0, sampleSize, sampleSize).data;
      let redPixels = 0;
      let greenPixels = 0;
      for (let index = 0; index < pixels.length; index += 16) {
        const red = pixels[index];
        const green = pixels[index + 1];
        const blue = pixels[index + 2];
        if (red > 95 && red > green * 1.35 && red > blue * 1.25) redPixels += 1;
        if (green > 85 && green > red * 1.25 && green > blue * 1.1) greenPixels += 1;
      }
      if (redPixels >= 5 && redPixels > greenPixels * 1.45) return 'red';
      if (greenPixels >= 5 && greenPixels > redPixels * 1.45) return 'green';
      return 'unknown';
    } catch (error) {
      return 'unknown';
    }
  }

  function updateTrafficSignalColor(sampledColor) {
    if (sampledColor === 'unknown') {
      signalCandidateColor = 'unknown';
      signalColorVotes = 0;
      currentSignalColor = 'unknown';
      return;
    }
    if (sampledColor === signalCandidateColor) signalColorVotes += 1;
    else {
      signalCandidateColor = sampledColor;
      signalColorVotes = 1;
    }
    currentSignalColor = signalColorVotes >= 2 ? sampledColor : 'unknown';
  }

  function drawViolationView(detections = lastViolationDetections) {
    const metrics = getViolationMetrics();
    if (!metrics) return;
    const videoReady = connectionEstablished && videoElement.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA;
    const pixelRatio = window.devicePixelRatio || 1;
    const canvasWidth = Math.round(metrics.displayWidth * pixelRatio);
    const canvasHeight = Math.round(metrics.displayHeight * pixelRatio);
    if (violationView.width !== canvasWidth || violationView.height !== canvasHeight) {
      violationView.width = canvasWidth;
      violationView.height = canvasHeight;
    }
    violationViewContext.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    violationViewContext.clearRect(0, 0, metrics.displayWidth, metrics.displayHeight);
    if (videoReady) {
      violationViewContext.drawImage(
        videoElement,
        metrics.offsetX,
        metrics.offsetY,
        metrics.sourceWidth * metrics.scale,
        metrics.sourceHeight * metrics.scale,
      );
      violationMessage.classList.add('is-hidden');
      violationLiveState.dataset.state = 'live';
      violationStateText.textContent = '共用道路即時影像';
    } else {
      violationMessage.classList.remove('is-hidden');
      violationLiveState.dataset.state = 'connecting';
      violationStateText.textContent = '等待道路即時影像';
    }

    const pointOnScreen = (x, y) => ({
      x: metrics.offsetX + x * metrics.sourceWidth * metrics.scale,
      y: metrics.offsetY + y * metrics.sourceHeight * metrics.scale,
    });
    if (stopLine) {
      const start = pointOnScreen(stopLine.x1, stopLine.y1);
      const end = pointOnScreen(stopLine.x2, stopLine.y2);
      violationViewContext.beginPath();
      violationViewContext.moveTo(start.x, start.y);
      violationViewContext.lineTo(end.x, end.y);
      violationViewContext.lineWidth = Math.max(3, metrics.displayWidth / 260);
      violationViewContext.strokeStyle = currentSignalColor === 'red' ? '#ff6b6b' : '#ffd166';
      violationViewContext.setLineDash([10, 6]);
      violationViewContext.stroke();
      violationViewContext.setLineDash([]);
    }

    if (driveDirection) {
      const start = pointOnScreen(driveDirection.x1, driveDirection.y1);
      const end = pointOnScreen(driveDirection.x2, driveDirection.y2);
      const angle = Math.atan2(end.y - start.y, end.x - start.x);
      const arrowSize = Math.max(9, metrics.displayWidth / 55);
      violationViewContext.beginPath();
      violationViewContext.moveTo(start.x, start.y);
      violationViewContext.lineTo(end.x, end.y);
      violationViewContext.moveTo(end.x, end.y);
      violationViewContext.lineTo(
        end.x - arrowSize * Math.cos(angle - Math.PI / 6),
        end.y - arrowSize * Math.sin(angle - Math.PI / 6),
      );
      violationViewContext.moveTo(end.x, end.y);
      violationViewContext.lineTo(
        end.x - arrowSize * Math.cos(angle + Math.PI / 6),
        end.y - arrowSize * Math.sin(angle + Math.PI / 6),
      );
      violationViewContext.lineWidth = Math.max(2, metrics.displayWidth / 400);
      violationViewContext.strokeStyle = '#58a6ff';
      violationViewContext.stroke();
    }

    if (signalRegion) {
      const topLeft = pointOnScreen(signalRegion.x, signalRegion.y);
      const width = signalRegion.width * metrics.sourceWidth * metrics.scale;
      const height = signalRegion.height * metrics.sourceHeight * metrics.scale;
      const signalColor = currentSignalColor === 'red'
        ? '#ff6b6b'
        : currentSignalColor === 'green' ? '#56e0b2' : '#ffd166';
      violationViewContext.lineWidth = Math.max(2, metrics.displayWidth / 420);
      violationViewContext.strokeStyle = signalColor;
      violationViewContext.fillStyle = `${signalColor}26`;
      violationViewContext.fillRect(topLeft.x, topLeft.y, width, height);
      violationViewContext.strokeRect(topLeft.x, topLeft.y, width, height);
    }

    violationViewContext.font = `600 ${Math.max(12, metrics.displayWidth / 58)}px Manrope, "Noto Sans TC", sans-serif`;
    violationViewContext.textBaseline = 'middle';
    detections.forEach((detection) => {
      if (!detection.isViolation) return;
      const [x, y, width, height] = detection.bbox;
      const boxX = metrics.offsetX + x * metrics.scale;
      const boxY = metrics.offsetY + y * metrics.scale;
      const boxWidth = width * metrics.scale;
      const boxHeight = height * metrics.scale;
      violationViewContext.lineWidth = Math.max(3, metrics.displayWidth / 300);
      violationViewContext.strokeStyle = '#ff6b6b';
      violationViewContext.fillStyle = 'rgba(255, 107, 107, 0.14)';
      violationViewContext.fillRect(boxX, boxY, boxWidth, boxHeight);
      violationViewContext.strokeRect(boxX, boxY, boxWidth, boxHeight);
      const label = `疑似闖紅燈 · ${vehicleTypes[detection.class]?.label || '車輛'}`;
      const labelHeight = Math.max(24, metrics.displayWidth / 32);
      const labelWidth = violationViewContext.measureText(label).width + 16;
      const labelX = Math.min(boxX, Math.max(0, metrics.displayWidth - labelWidth));
      const labelY = Math.max(0, boxY - labelHeight);
      violationViewContext.fillStyle = 'rgba(40, 12, 14, .94)';
      violationViewContext.fillRect(labelX, labelY, labelWidth, labelHeight);
      violationViewContext.fillStyle = '#ff9a8c';
      violationViewContext.fillText(label, labelX + 8, labelY + labelHeight / 2);
    });

    if (pendingViolationPoint) {
      const point = pointOnScreen(pendingViolationPoint.x, pendingViolationPoint.y);
      violationViewContext.fillStyle = '#58a6ff';
      violationViewContext.beginPath();
      violationViewContext.arc(point.x, point.y, 6, 0, Math.PI * 2);
      violationViewContext.fill();
    }
  }

  function renderViolationFrame(timestamp = performance.now()) {
    if (activeFeature !== 'violation') {
      violationRenderFrame = null;
      return;
    }
    if (timestamp - lastViolationRenderAt >= 80) {
      drawViolationView();
      lastViolationRenderAt = timestamp;
    }
    violationRenderFrame = window.requestAnimationFrame(renderViolationFrame);
  }

  function updateViolationSummary() {
    violationSignalState.textContent = !signalRegion
      ? '紅綠燈範圍未設定'
      : currentSignalColor === 'red'
        ? '即時號誌：紅燈'
        : currentSignalColor === 'green' ? '即時號誌：綠燈' : '即時號誌：無法辨識';
    violationCount.textContent = `疑似闖紅燈 ${violationEventCount} 次`;
    clearViolationConfig.disabled = !stopLine && !signalRegion && !driveDirection && !violationCalibrationMode;
    if (violationCalibrationMode === 'signal') {
      violationStatus.textContent = pendingViolationPoint ? '再點選號誌範圍的另一角' : '設定中：點選紅綠燈燈面的兩個角';
    } else if (violationCalibrationMode === 'line') {
      violationStatus.textContent = pendingViolationPoint ? '再點選停止線另一端' : '設定中：依序點選停止線兩端';
    } else if (violationCalibrationMode === 'direction') {
      violationStatus.textContent = pendingViolationPoint ? '再點選車輛通過停止線後的方向點' : '設定中：先點來車側，再點行進方向';
    } else if (!signalRegion || !stopLine || !driveDirection) {
      violationStatus.textContent = '請設定號誌、停止線與行車方向';
    } else if (currentSignalColor === 'red') {
      violationStatus.textContent = '紅燈監看中，追蹤車輛越線事件';
    } else if (currentSignalColor === 'green') {
      violationStatus.textContent = '綠燈中，持續追蹤車輛';
    } else {
      violationStatus.textContent = '號誌顏色不明，暫停闖紅燈判定';
    }
  }

  function setViolationCalibrationMode(mode) {
    violationCalibrationMode = violationCalibrationMode === mode ? null : mode;
    pendingViolationPoint = null;
    signalRegionToggle.setAttribute('aria-pressed', String(violationCalibrationMode === 'signal'));
    stopLineToggle.setAttribute('aria-pressed', String(violationCalibrationMode === 'line'));
    driveDirectionToggle.setAttribute('aria-pressed', String(violationCalibrationMode === 'direction'));
    signalRegionToggle.textContent = violationCalibrationMode === 'signal' ? '點選紅綠燈範圍…' : '設定紅綠燈範圍';
    stopLineToggle.textContent = violationCalibrationMode === 'line' ? '點選停止線兩端…' : '設定停止線';
    driveDirectionToggle.textContent = violationCalibrationMode === 'direction' ? '點選行車方向…' : '設定行車方向';
    violationView.classList.toggle('is-calibrating', Boolean(violationCalibrationMode));
    if (violationCalibrationMode === 'signal') {
      violationInstructions.textContent = '請在即時畫面上圈出同一組紅綠燈燈面，範圍需同時包含紅燈與綠燈；先點左上角，再點右下角。';
    } else if (violationCalibrationMode === 'line') {
      violationInstructions.textContent = '請依序點選停止線的兩端，讓虛線覆蓋道路上的停止線。';
    } else if (violationCalibrationMode === 'direction') {
      violationInstructions.textContent = '請先點車輛接近停止線的一側，再點通過停止線後的位置，箭頭需沿該車道的行車方向。';
    } else {
      violationInstructions.textContent = '先設定紅綠燈範圍、停止線兩端和行車方向。系統只提示疑似事件，請人工核對畫面。';
    }
    updateViolationSummary();
    drawViolationView();
  }

  function getViolationPoint(event) {
    const metrics = getViolationMetrics();
    if (!metrics) return null;
    const rect = violationView.getBoundingClientRect();
    const imageX = (event.clientX - rect.left - metrics.offsetX) / metrics.scale;
    const imageY = (event.clientY - rect.top - metrics.offsetY) / metrics.scale;
    if (imageX < 0 || imageY < 0 || imageX > metrics.sourceWidth || imageY > metrics.sourceHeight) return null;
    return { x: imageX / metrics.sourceWidth, y: imageY / metrics.sourceHeight };
  }

  function handleViolationViewClick(event) {
    if (!violationCalibrationMode) return;
    const point = getViolationPoint(event);
    if (!point) return;
    if (!pendingViolationPoint) {
      pendingViolationPoint = point;
      updateViolationSummary();
      drawViolationView();
      return;
    }

    const firstPoint = pendingViolationPoint;
    pendingViolationPoint = null;
    if (violationCalibrationMode === 'signal') {
      const x = Math.min(point.x, firstPoint.x);
      const y = Math.min(point.y, firstPoint.y);
      const width = Math.abs(point.x - firstPoint.x);
      const height = Math.abs(point.y - firstPoint.y);
      if (width < 0.003 || height < 0.003) {
        violationStatus.textContent = '號誌範圍太小，請重新選取兩個角';
        drawViolationView();
        return;
      }
      signalRegion = { x, y, width, height };
      currentSignalColor = 'unknown';
      signalCandidateColor = 'unknown';
      signalColorVotes = 0;
    } else if (violationCalibrationMode === 'line') {
      if (Math.hypot(point.x - firstPoint.x, point.y - firstPoint.y) < 0.01) {
        violationStatus.textContent = '停止線太短，請重新點選兩端';
        drawViolationView();
        return;
      }
      stopLine = { x1: firstPoint.x, y1: firstPoint.y, x2: point.x, y2: point.y };
    } else {
      if (Math.hypot(point.x - firstPoint.x, point.y - firstPoint.y) < 0.01) {
        violationStatus.textContent = '行車方向標記太短，請重新點選兩點';
        drawViolationView();
        return;
      }
      driveDirection = { x1: firstPoint.x, y1: firstPoint.y, x2: point.x, y2: point.y };
    }
    saveViolationConfig();
    setViolationCalibrationMode(null);
  }

  function clearViolationSettings() {
    stopLine = null;
    signalRegion = null;
    driveDirection = null;
    currentSignalColor = 'unknown';
    signalCandidateColor = 'unknown';
    signalColorVotes = 0;
    violationEventCount = 0;
    lastViolationDetections = [];
    tracks = [];
    nextTrackId = 1;
    violationCalibrationMode = null;
    pendingViolationPoint = null;
    signalRegionToggle.setAttribute('aria-pressed', 'false');
    stopLineToggle.setAttribute('aria-pressed', 'false');
    driveDirectionToggle.setAttribute('aria-pressed', 'false');
    signalRegionToggle.textContent = '設定紅綠燈範圍';
    stopLineToggle.textContent = '設定停止線';
    driveDirectionToggle.textContent = '設定行車方向';
    violationView.classList.remove('is-calibrating');
    violationInstructions.textContent = '首次使用請標出紅綠燈燈面範圍、停止線兩端，再設定行車方向。結果只作疑似提示，請人工核對。';
    saveViolationConfig();
    updateViolationSummary();
    drawViolationView();
  }

  function setParkingMessage(title, body, isError = false) {
    parkingMessageTitle.textContent = title;
    parkingMessageBody.textContent = body;
    parkingMessage.classList.toggle('is-error', isError);
    parkingMessage.classList.remove('is-hidden');
  }

  function getParkingImageMetrics() {
    const sourceWidth = parkingCamera.naturalWidth;
    const sourceHeight = parkingCamera.naturalHeight;
    const displayWidth = parkingOverlay.clientWidth;
    const displayHeight = parkingOverlay.clientHeight;
    if (!sourceWidth || !sourceHeight || !displayWidth || !displayHeight) return null;
    const scale = Math.min(displayWidth / sourceWidth, displayHeight / sourceHeight);
    return {
      sourceWidth,
      sourceHeight,
      displayWidth,
      displayHeight,
      scale,
      offsetX: (displayWidth - sourceWidth * scale) / 2,
      offsetY: (displayHeight - sourceHeight * scale) / 2,
    };
  }

  function drawParkingOverlay() {
    const metrics = getParkingImageMetrics();
    if (!metrics) return;

    const pixelRatio = window.devicePixelRatio || 1;
    const canvasWidth = Math.round(metrics.displayWidth * pixelRatio);
    const canvasHeight = Math.round(metrics.displayHeight * pixelRatio);
    if (parkingOverlay.width !== canvasWidth || parkingOverlay.height !== canvasHeight) {
      parkingOverlay.width = canvasWidth;
      parkingOverlay.height = canvasHeight;
    }
    parkingOverlayContext.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    parkingOverlayContext.clearRect(0, 0, metrics.displayWidth, metrics.displayHeight);
    parkingOverlayContext.lineWidth = Math.max(2, metrics.displayWidth / 480);
    parkingOverlayContext.font = `600 ${Math.max(12, metrics.displayWidth / 58)}px Manrope, "Noto Sans TC", sans-serif`;
    parkingOverlayContext.textBaseline = 'middle';

    parkingZones.forEach((zone, index) => {
      const x = metrics.offsetX + zone.x * metrics.sourceWidth * metrics.scale;
      const y = metrics.offsetY + zone.y * metrics.sourceHeight * metrics.scale;
      const width = zone.width * metrics.sourceWidth * metrics.scale;
      const height = zone.height * metrics.sourceHeight * metrics.scale;
      const color = parkingCalibration
        ? '#58a6ff'
        : zone.occupied === true
          ? '#ff6b6b'
          : zone.occupied === false
            ? '#56e0b2'
            : '#ffd166';
      parkingOverlayContext.fillStyle = `${color}25`;
      parkingOverlayContext.strokeStyle = color;
      parkingOverlayContext.fillRect(x, y, width, height);
      parkingOverlayContext.strokeRect(x, y, width, height);

      const status = parkingCalibration || zone.occupied === null
        ? `車格 ${index + 1}`
        : `車格 ${index + 1} · ${zone.occupied ? '已停車' : '空位'}`;
      const padding = 6;
      const labelWidth = parkingOverlayContext.measureText(status).width + padding * 2;
      const labelHeight = Math.max(22, metrics.displayWidth / 38);
      const labelX = Math.min(x, Math.max(0, metrics.displayWidth - labelWidth));
      const labelY = Math.max(0, y - labelHeight);
      parkingOverlayContext.fillStyle = 'rgba(7, 18, 18, 0.92)';
      parkingOverlayContext.fillRect(labelX, labelY, labelWidth, labelHeight);
      parkingOverlayContext.fillStyle = color;
      parkingOverlayContext.fillText(status, labelX + padding, labelY + labelHeight / 2);
    });

    if (pendingParkingCorner) {
      const x = metrics.offsetX + pendingParkingCorner.x * metrics.sourceWidth * metrics.scale;
      const y = metrics.offsetY + pendingParkingCorner.y * metrics.sourceHeight * metrics.scale;
      parkingOverlayContext.fillStyle = '#58a6ff';
      parkingOverlayContext.beginPath();
      parkingOverlayContext.arc(x, y, 6, 0, Math.PI * 2);
      parkingOverlayContext.fill();
    }
  }

  function updateParkingSummary() {
    clearParkingSpots.disabled = parkingZones.length === 0;
    if (parkingZones.length === 0) {
      parkingStatus.textContent = parkingCalibration ? '設定模式：點選停車格兩個對角' : '尚未設定停車格';
      parkingCount.textContent = '先標記車格即可計算空位';
      return;
    }

    const occupied = parkingZones.filter((zone) => zone.occupied === true).length;
    const free = parkingZones.filter((zone) => zone.occupied === false).length;
    const unknown = parkingZones.length - occupied - free;
    if (!parkingDetectionReady || unknown > 0) {
      parkingStatus.textContent = `${parkingZones.length} 格已設定`;
      parkingCount.textContent = parkingDetectionReady ? '辨識中…' : '等待影像辨識';
    } else {
      parkingStatus.textContent = `空位 ${free} 格`;
      parkingCount.textContent = `共 ${parkingZones.length} 格 · 已停 ${occupied} 格`;
    }
  }

  function getParkingPoint(event) {
    const metrics = getParkingImageMetrics();
    if (!metrics) return null;
    const rect = parkingOverlay.getBoundingClientRect();
    const imageX = (event.clientX - rect.left - metrics.offsetX) / metrics.scale;
    const imageY = (event.clientY - rect.top - metrics.offsetY) / metrics.scale;
    if (imageX < 0 || imageY < 0 || imageX > metrics.sourceWidth || imageY > metrics.sourceHeight) return null;
    return { x: imageX / metrics.sourceWidth, y: imageY / metrics.sourceHeight };
  }

  function handleParkingOverlayClick(event) {
    if (!parkingCalibration) return;
    const point = getParkingPoint(event);
    if (!point) return;
    if (!pendingParkingCorner) {
      pendingParkingCorner = point;
      parkingStatus.textContent = '再點同一車格的對角';
      drawParkingOverlay();
      return;
    }

    const x = Math.min(point.x, pendingParkingCorner.x);
    const y = Math.min(point.y, pendingParkingCorner.y);
    const width = Math.abs(point.x - pendingParkingCorner.x);
    const height = Math.abs(point.y - pendingParkingCorner.y);
    pendingParkingCorner = null;
    if (width < 0.008 || height < 0.008) {
      parkingStatus.textContent = '範圍太小，請重新點兩個角';
      drawParkingOverlay();
      return;
    }

    parkingZones.push({ x, y, width, height, occupied: null, pendingOccupancy: null, pendingVotes: 0 });
    parkingDetectionReady = false;
    saveParkingZones();
    updateParkingSummary();
    drawParkingOverlay();
    scheduleParkingDetection(0);
  }

  function setParkingCalibration(enabled) {
    parkingCalibration = enabled;
    pendingParkingCorner = null;
    parkingSetupToggle.setAttribute('aria-pressed', String(enabled));
    parkingSetupToggle.textContent = enabled ? '完成設定' : '設定停車格';
    parkingOverlay.classList.toggle('is-calibrating', enabled);
    parkingStatus.textContent = enabled ? '設定模式：每格點兩個對角' : '設定已儲存';
    updateParkingSummary();
    drawParkingOverlay();
  }

  function initializeParkingCamera() {
    if (!parkingStarted) {
      parkingStarted = true;
      parkingCamera.onload = () => {
        window.clearTimeout(parkingReconnectTimer);
        parkingReconnectTimer = null;
        parkingMessage.classList.add('is-hidden');
        parkingLiveState.dataset.state = 'live';
        parkingStateText.textContent = '即時播放中';
        parkingSetupToggle.disabled = false;
        drawParkingOverlay();
        updateParkingSummary();
        scheduleParkingDetection(0);
      };
      parkingCamera.onerror = () => {
        parkingLiveState.dataset.state = 'error';
        parkingStateText.textContent = '正在重新連線';
        setParkingMessage('停車場影像連線中斷', '正在嘗試重新連線影像來源。', true);
        window.clearTimeout(parkingReconnectTimer);
        parkingReconnectTimer = window.setTimeout(() => {
          if (activeFeature === 'parking') {
            parkingCamera.src = `${parkingStreamUrl}?t=${Date.now()}`;
          }
        }, 3000);
      };
      parkingCamera.src = parkingStreamUrl;
    }
    if (parkingLiveState.dataset.state === 'error') {
      window.clearTimeout(parkingReconnectTimer);
      parkingReconnectTimer = null;
      parkingLiveState.dataset.state = 'connecting';
      parkingStateText.textContent = '正在重新連線';
      parkingCamera.src = `${parkingStreamUrl}?t=${Date.now()}`;
    }
    scheduleParkingDetection(0);
  }

  function setActiveFeature(feature) {
    activeFeature = feature;
    const isTraffic = feature === 'traffic';
    const isParking = feature === 'parking';
    const isViolation = feature === 'violation';
    trafficTab.classList.toggle('is-active', isTraffic);
    parkingTab.classList.toggle('is-active', isParking);
    violationTab.classList.toggle('is-active', isViolation);
    trafficTab.setAttribute('aria-selected', String(isTraffic));
    parkingTab.setAttribute('aria-selected', String(isParking));
    violationTab.setAttribute('aria-selected', String(isViolation));
    trafficTab.tabIndex = isTraffic ? 0 : -1;
    parkingTab.tabIndex = isParking ? 0 : -1;
    violationTab.tabIndex = isViolation ? 0 : -1;
    trafficPanel.hidden = !isTraffic;
    parkingPanel.hidden = !isParking;
    violationPanel.hidden = !isViolation;
    window.clearTimeout(detectionTimer);
    detectionTimer = null;
    window.clearTimeout(parkingDetectionTimer);
    parkingDetectionTimer = null;
    if (violationRenderFrame !== null && !isViolation) {
      window.cancelAnimationFrame(violationRenderFrame);
      violationRenderFrame = null;
    }

    if (isParking) {
      initializeParkingCamera();
      drawParkingOverlay();
      updateParkingSummary();
    } else if (isViolation) {
      updateViolationSummary();
      if (violationRenderFrame === null) renderViolationFrame();
      scheduleDetection(0);
    } else {
      scheduleDetection(0);
    }
  }

  function updateParkingOccupancy(candidates) {
    if (!parkingCamera.naturalWidth || !parkingCamera.naturalHeight || parkingZones.length === 0) return;
    const sourceWidth = parkingCamera.naturalWidth;
    const sourceHeight = parkingCamera.naturalHeight;
    lastParkingCandidates = candidates;

    parkingZones.forEach((zone) => {
      const zoneX = zone.x * sourceWidth;
      const zoneY = zone.y * sourceHeight;
      const zoneWidth = zone.width * sourceWidth;
      const zoneHeight = zone.height * sourceHeight;
      const zoneArea = zoneWidth * zoneHeight;
      const hasVehicle = candidates.some((candidate) => {
        const [x, y, width, height] = candidate.bbox;
        const intersectionWidth = Math.max(0, Math.min(zoneX + zoneWidth, x + width) - Math.max(zoneX, x));
        const intersectionHeight = Math.max(0, Math.min(zoneY + zoneHeight, y + height) - Math.max(zoneY, y));
        const intersectionArea = intersectionWidth * intersectionHeight;
        const centerX = x + width / 2;
        const centerY = y + height / 2;
        return centerX >= zoneX && centerX <= zoneX + zoneWidth
          && centerY >= zoneY && centerY <= zoneY + zoneHeight
          || intersectionArea / zoneArea >= 0.12;
      });
      if (zone.occupied === hasVehicle) {
        zone.pendingOccupancy = null;
        zone.pendingVotes = 0;
      } else if (zone.pendingOccupancy === hasVehicle) {
        zone.pendingVotes += 1;
      } else {
        zone.pendingOccupancy = hasVehicle;
        zone.pendingVotes = 1;
      }
      if (zone.pendingVotes >= 2) {
        zone.occupied = hasVehicle;
        zone.pendingOccupancy = null;
        zone.pendingVotes = 0;
      }
    });

    parkingDetectionReady = true;
    updateParkingSummary();
    drawParkingOverlay();
  }

  function scheduleParkingDetection(delay = 1800) {
    if (activeFeature !== 'parking' || !parkingStarted || parkingZones.length === 0 || parkingDetectionTimer !== null) return;
    parkingDetectionTimer = window.setTimeout(runParkingDetection, delay);
  }

  async function runParkingDetection() {
    parkingDetectionTimer = null;
    if (activeFeature !== 'parking' || !parkingStarted || parkingZones.length === 0) return;
    if (document.visibilityState === 'hidden') {
      scheduleParkingDetection(2200);
      return;
    }
    if (!detectionModel || !parkingCamera.naturalWidth) {
      parkingStatus.textContent = parkingZones.length ? '等待影像與辨識模型' : '尚未設定停車格';
      scheduleParkingDetection(1400);
      return;
    }
    if (detectionBusy) {
      scheduleParkingDetection(350);
      return;
    }

    detectionBusy = true;
    try {
      const predictions = await detectionModel.detect(parkingCamera, 60, 0.12);
      const candidates = predictions.filter((prediction) => (
        vehicleTypes[prediction.class] && prediction.score >= minimumVehicleScores[prediction.class]
      ));
      updateParkingOccupancy(candidates);
    } catch (error) {
      console.warn('停車格辨識暫時中斷', error);
      parkingStatus.textContent = '空位辨識暫時中斷';
    } finally {
      detectionBusy = false;
      if (activeFeature === 'parking') scheduleParkingDetection(1800);
      else scheduleDetection(0);
    }
  }

  function scheduleDetection(delay = 650) {
    const shouldDetect = activeFeature === 'violation' || (activeFeature === 'traffic' && detectionEnabled);
    if (!shouldDetect || !detectionModel || detectionTimer !== null) return;
    detectionTimer = window.setTimeout(runDetection, delay);
  }

  async function runDetection() {
    detectionTimer = null;
    const shouldDetect = activeFeature === 'violation' || (activeFeature === 'traffic' && detectionEnabled);
    if (!shouldDetect || !detectionModel) return;
    if (detectionBusy) {
      scheduleDetection(350);
      return;
    }

    if (document.visibilityState === 'hidden') {
      scheduleDetection(1500);
      return;
    }

    if (videoElement.readyState < HTMLMediaElement.HAVE_CURRENT_DATA || videoElement.paused || !videoElement.videoWidth) {
      scheduleDetection(850);
      return;
    }

    detectionBusy = true;
    try {
      const predictions = await detectVehicleCandidates();
      const vehicles = predictions
        .map((prediction) => ({ ...prediction, class: classifyLargeVehicles(prediction) }))
        .filter((prediction) => (
          vehicleTypes[prediction.class]
          && (activeFeature === 'traffic'
            ? selectedVehicleTypes.has(prediction.class) && prediction.score >= vehicleConfidence / 100
            : prediction.score >= minimumVehicleScores[prediction.class])
        ));
      if (activeFeature === 'violation') updateTrafficSignalColor(readTrafficSignalColor());
      const movingVehicles = findMovingVehicles(vehicles);
      if (activeFeature === 'violation') {
        lastViolationDetections = movingVehicles;
        updateViolationSummary();
        drawViolationView(movingVehicles);
      } else if (detectionEnabled) {
        drawDetections(movingVehicles);
        if (selectedVehicleTypes.size === 0) {
          vehicleCount.textContent = '請至少勾選一種辨識車輛';
          return;
        }
        const counts = { car: 0, truck: 0, motorcycle: 0, bus: 0 };
        movingVehicles.forEach((vehicle) => { counts[vehicle.class] += 1; });
        const total = counts.car + counts.truck + counts.motorcycle + counts.bus;
        vehicleCount.textContent = total
          ? `移動中 ${total} 台 · 汽車 ${counts.car} · 卡車 ${counts.truck} · 機車 ${counts.motorcycle} · 公車／遊覽車 ${counts.bus}`
          : '目前未偵測到移動車輛';
      }
    } catch (error) {
      console.warn('車輛辨識暫時中斷', error);
      if (activeFeature === 'violation') {
        violationStatus.textContent = '辨識暫時中斷';
      } else if (detectionEnabled) {
        vehicleCount.textContent = '辨識暫時中斷';
      }
    } finally {
      detectionBusy = false;
      if (activeFeature === 'traffic' || activeFeature === 'violation') {
        scheduleDetection(document.visibilityState === 'hidden' ? 1500 : 650);
      } else {
        scheduleParkingDetection(0);
      }
    }
  }

  function setDetectionEnabled(enabled) {
    detectionEnabled = enabled;
    detectionToggle.setAttribute('aria-pressed', String(enabled));
    detectionToggle.textContent = enabled ? '移動車輛標示 · 開啟' : '移動車輛標示 · 關閉';
    detectionToggle.title = enabled ? '暫停移動車輛框選' : '繼續移動車輛框選';
    vehicleCount.textContent = enabled ? '車輛辨識已啟用' : '車輛標示已關閉';

    if (enabled) {
      scheduleDetection(0);
    } else {
      window.clearTimeout(detectionTimer);
      detectionTimer = null;
      tracks = [];
      clearOverlay();
    }
  }

  async function loadDetectionModel() {
    if (!window.tf || !window.cocoSsd) {
      detectionToggle.textContent = '辨識套件載入失敗';
      detectionToggle.title = '請確認網路連線後重新載入頁面';
      vehicleCount.textContent = '辨識套件載入失敗';
      return;
    }

    detectionToggle.textContent = '高精度模型載入中';
    vehicleCount.textContent = '首次載入模型中';
    try {
      await window.tf.ready();
      try {
        detectionModel = await window.cocoSsd.load({ base: 'mobilenet_v2' });
      } catch (primaryModelError) {
        console.warn('高精度模型載入失敗，改用輕量模型', primaryModelError);
        vehicleCount.textContent = '高精度模型載入失敗，改用輕量模型';
        detectionModel = await window.cocoSsd.load({ base: 'lite_mobilenet_v2' });
      }
      detectionToggle.disabled = false;
      setDetectionEnabled(true);
      if (activeFeature === 'parking') scheduleParkingDetection(0);
      else scheduleDetection(0);
    } catch (error) {
      console.error('車輛辨識模型載入失敗', error);
      detectionToggle.textContent = '車輛模型載入失敗';
      detectionToggle.title = '請確認模型服務可連線，並重新載入頁面';
      vehicleCount.textContent = '模型下載失敗';
    }
  }

  function startConnection() {
    window.clearTimeout(connectionTimer);
    connectionEstablished = false;
    tracks = [];
    clearOverlay();
    videoElement.crossOrigin = 'anonymous';
    setState('connecting', '正在連線');
    setMessage('正在連線至即時影像', '初次載入可能需要幾秒鐘');

    if (!player) {
      if (!window.videojs) {
        setState('error', '播放器載入失敗');
        setMessage('播放器套件載入失敗', '請確認網路連線後重新載入頁面。', true);
        return;
      }

      player = window.videojs(videoElement, {
        autoplay: true,
        muted: true,
        controls: true,
        responsive: true,
        fluid: true,
        liveui: true,
        html5: { vhs: { overrideNative: true } },
        sources: [{ src: streamUrl, type: 'application/x-mpegURL' }],
      });

      player.on('loadstart', () => {
        setState('connecting', '正在連線');
        setMessage('正在連線至即時影像', '初次載入可能需要幾秒鐘');
      });

      player.on('waiting', () => {
        connectionEstablished = false;
        clearOverlay();
        setState('connecting', '影像緩衝中');
        setMessage('影像緩衝中', '播放器正在接收即時畫面');
        vehicleCount.textContent = detectionModel ? '等待即時畫面' : '首次載入模型中';
      });

      player.on('playing', () => {
        connectionEstablished = true;
        window.clearTimeout(connectionTimer);
        setState('live', '即時播放中');
        hideMessage();
        scheduleDetection(0);
      });

      player.on('error', () => {
        window.clearTimeout(connectionTimer);
        setState('error', '暫時無法連線');
        setMessage('目前無法載入即時影像', '串流可能暫停服務，或瀏覽器網路阻擋了播放。', true);
        clearOverlay();
        vehicleCount.textContent = '影像中斷';
      });
    } else {
      player.pause();
      player.src({ src: streamUrl, type: 'application/x-mpegURL' });
      player.load();
      player.play().catch(() => {});
    }

    connectionTimer = window.setTimeout(() => {
      if (player && !connectionEstablished) {
        setState('error', '連線逾時');
        setMessage('尚未收到影像資料', '請稍後重新連線，或前往來源頁觀看。', true);
      }
    }, 20000);
  }

  detectionToggle.addEventListener('click', () => setDetectionEnabled(!detectionEnabled));
  refreshButton.addEventListener('click', startConnection);
  trafficTab.addEventListener('click', () => setActiveFeature('traffic'));
  parkingTab.addEventListener('click', () => setActiveFeature('parking'));
  violationTab.addEventListener('click', () => setActiveFeature('violation'));
  const featureTabs = [trafficTab, parkingTab, violationTab];
  featureTabs.forEach((tab) => {
    tab.addEventListener('keydown', (event) => {
      const currentIndex = featureTabs.indexOf(event.currentTarget);
      let nextIndex = currentIndex;
      if (event.key === 'ArrowRight' || event.key === 'ArrowDown') nextIndex = (currentIndex + 1) % featureTabs.length;
      else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') nextIndex = (currentIndex + featureTabs.length - 1) % featureTabs.length;
      else if (event.key === 'Home') nextIndex = 0;
      else if (event.key === 'End') nextIndex = featureTabs.length - 1;
      else return;
      event.preventDefault();
      featureTabs[nextIndex].focus();
      setActiveFeature(['traffic', 'parking', 'violation'][nextIndex]);
    });
  });
  signalRegionToggle.addEventListener('click', () => setViolationCalibrationMode('signal'));
  stopLineToggle.addEventListener('click', () => setViolationCalibrationMode('line'));
  driveDirectionToggle.addEventListener('click', () => setViolationCalibrationMode('direction'));
  clearViolationConfig.addEventListener('click', clearViolationSettings);
  violationView.addEventListener('click', handleViolationViewClick);
  vehicleConfidenceInput.addEventListener('input', () => {
    vehicleConfidence = Number(vehicleConfidenceInput.value);
    vehicleConfidenceValue.value = `${vehicleConfidence}%`;
    vehicleConfidenceValue.textContent = `${vehicleConfidence}%`;
    resetVehicleTracks();
  });
  vehicleConfidenceInput.addEventListener('change', saveVehicleOptions);
  vehicleTypeInputs.forEach((input) => {
    input.addEventListener('change', () => {
      selectedVehicleTypes = new Set(
        vehicleTypeInputs.filter((vehicleInput) => vehicleInput.checked).map((vehicleInput) => vehicleInput.value),
      );
      saveVehicleOptions();
      resetVehicleTracks();
      vehicleCount.textContent = selectedVehicleTypes.size
        ? '辨識車種設定已更新'
        : '請至少勾選一種辨識車輛';
    });
  });
  parkingSetupToggle.addEventListener('click', () => {
    setParkingCalibration(!parkingCalibration);
    parkingInstructions.textContent = parkingCalibration
      ? '設定模式已開啟：在即時影像上逐格點兩個對角，完成後按「完成設定」。'
      : '車格設定已儲存。系統會依車格內的車輛影像估算空位，並以連續畫面確認狀態。';
    if (parkingZones.length) scheduleParkingDetection(0);
  });
  clearParkingSpots.addEventListener('click', () => {
    parkingZones = [];
    lastParkingCandidates = [];
    parkingDetectionReady = false;
    pendingParkingCorner = null;
    parkingCalibration = false;
    parkingSetupToggle.setAttribute('aria-pressed', 'false');
    parkingSetupToggle.textContent = '設定停車格';
    parkingOverlay.classList.remove('is-calibrating');
    window.clearTimeout(parkingDetectionTimer);
    parkingDetectionTimer = null;
    saveParkingZones();
    updateParkingSummary();
    drawParkingOverlay();
  });
  parkingOverlay.addEventListener('click', handleParkingOverlayClick);
  window.addEventListener('resize', () => {
    drawDetections([]);
    drawParkingOverlay();
    drawViolationView();
  });

  const updateClock = () => {
    clock.textContent = new Intl.DateTimeFormat('zh-TW', {
      timeZone: 'Asia/Taipei',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).format(new Date());
  };

  updateClock();
  updateViolationSummary();
  window.setInterval(updateClock, 1000);
  startConnection();
  loadDetectionModel();
})();
