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
  const trafficPanel = document.getElementById('trafficPanel');
  const parkingPanel = document.getElementById('parkingPanel');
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
          lastSeen: now,
        };
        tracks.push(match);
      } else {
        const stepDistance = Math.hypot(centerX - match.x, centerY - match.y);
        const deltaX = centerX - match.anchorX;
        const deltaY = centerY - match.anchorY;
        const anchorDistance = Math.hypot(deltaX, deltaY);
        const sizeMotionFactor = detection.class === 'truck' ? 0.035 : 0.04;
        const movementThreshold = Math.max(4, sourceWidth * 0.0025, Math.max(width, height) * sizeMotionFactor);
        const jitterThreshold = Math.max(3, sourceWidth * 0.0015);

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
    });

    tracks = tracks.filter((track) => now - track.lastSeen < 3000);
    return detections.filter((detection) => detection.isMoving);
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
    trafficTab.classList.toggle('is-active', isTraffic);
    parkingTab.classList.toggle('is-active', !isTraffic);
    trafficTab.setAttribute('aria-selected', String(isTraffic));
    parkingTab.setAttribute('aria-selected', String(!isTraffic));
    trafficTab.tabIndex = isTraffic ? 0 : -1;
    parkingTab.tabIndex = isTraffic ? -1 : 0;
    trafficPanel.hidden = !isTraffic;
    parkingPanel.hidden = isTraffic;

    if (isTraffic) {
      window.clearTimeout(parkingDetectionTimer);
      parkingDetectionTimer = null;
      scheduleDetection(0);
    } else {
      window.clearTimeout(detectionTimer);
      detectionTimer = null;
      initializeParkingCamera();
      drawParkingOverlay();
      updateParkingSummary();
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
    if (activeFeature !== 'traffic' || !detectionModel || !detectionEnabled || detectionTimer !== null) return;
    detectionTimer = window.setTimeout(runDetection, delay);
  }

  async function runDetection() {
    detectionTimer = null;
    if (activeFeature !== 'traffic' || !detectionModel || !detectionEnabled) return;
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
          vehicleTypes[prediction.class] && prediction.score >= minimumVehicleScores[prediction.class]
        ));
      const movingVehicles = findMovingVehicles(vehicles);
      if (detectionEnabled) {
        drawDetections(movingVehicles);
        const counts = { car: 0, truck: 0, motorcycle: 0, bus: 0 };
        movingVehicles.forEach((vehicle) => { counts[vehicle.class] += 1; });
        const total = counts.car + counts.truck + counts.motorcycle + counts.bus;
        vehicleCount.textContent = total
          ? `移動中 ${total} 台 · 汽車 ${counts.car} · 卡車 ${counts.truck} · 機車 ${counts.motorcycle} · 公車／遊覽車 ${counts.bus}`
          : '目前未偵測到移動車輛';
      }
    } catch (error) {
      console.warn('車輛辨識暫時中斷', error);
      if (detectionEnabled) vehicleCount.textContent = '辨識暫時中斷';
    } finally {
      detectionBusy = false;
      if (activeFeature === 'traffic') scheduleDetection(document.visibilityState === 'hidden' ? 1500 : 650);
      else scheduleParkingDetection(0);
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
  [trafficTab, parkingTab].forEach((tab) => {
    tab.addEventListener('keydown', (event) => {
      const tabs = [trafficTab, parkingTab];
      const currentIndex = tabs.indexOf(event.currentTarget);
      let nextIndex = currentIndex;
      if (event.key === 'ArrowRight' || event.key === 'ArrowDown') nextIndex = (currentIndex + 1) % tabs.length;
      else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') nextIndex = (currentIndex + tabs.length - 1) % tabs.length;
      else if (event.key === 'Home') nextIndex = 0;
      else if (event.key === 'End') nextIndex = tabs.length - 1;
      else return;
      event.preventDefault();
      tabs[nextIndex].focus();
      setActiveFeature(nextIndex === 0 ? 'traffic' : 'parking');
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
  window.setInterval(updateClock, 1000);
  startConnection();
  loadDetectionModel();
})();
