let ml;
let focusLevel = 0.65;          // 0 = distracted, 1 = fully focused
let lastPredictionTime = 0;

let renderLayer;
let blobs = [];
const MAXIMUM_BLOBS = 20;

let assessmentComplete = false;
let sessionStartTime;
let sessionDurationMilliseconds = 60000;  // a min
let focusHistory = [];

function setup() {
  createCanvas(windowWidth, windowHeight);
  renderLayer = createGraphics(width, height);
  renderLayer.background(255);

  // Initialise ink blobs around the canvas centre
  for (let i = 0; i < MAXIMUM_BLOBS; i++) {
    blobs.push(createBlob());
  }

  ml = new MLBridge();

  ml.onPrediction((predictionData) => {
    if (predictionData && predictionData.regression != null) {
      focusLevel = extractRegressionValue(predictionData.regression);
      lastPredictionTime = millis();

      // Keep a history of focus readings to calculate final average
      focusHistory.push(focusLevel);
      if (focusHistory.length > 100) {
        focusHistory.shift(); // Removes the oldest reading if we exceed 100 entries
      }
    }
  });

  sessionStartTime = millis();
}

function draw() {
  // "Live" means we received a prediction within the last 700ms
  const isReceivingLiveData = (millis() - lastPredictionTime) < 700;

  // Check whether the session time limit has been reached
  if (!assessmentComplete && millis() - sessionStartTime > sessionDurationMilliseconds) {
    assessmentComplete = true;
    console.log("Assessment complete!");
  }

  renderLayer.background(255);


  // Low focus (0):  more blobs, more jitter, larger spread, lighter dots
  // High focus (1): fewer blobs, calmer movement, tighter cluster, heavier dots

  const activeBlobCount = int(map(focusLevel, 0, 1, MAXIMUM_BLOBS, 20));

  // How much each blob drifts per frame 
  const blobJitterAmount = isReceivingLiveData ? map(focusLevel, 0, 2, 1, 0.5) : 0;

  
  const metaballInsideThreshold = map(focusLevel, 0, 1, 1, 0.5);

  // Opacity of the stipple dots 
  const dotOpacity = map(focusLevel, 0, 1, 8, 120);

  // Blur and threshold filter amounts applied after drawing
  const blurAmount = map(focusLevel, 0, 1, 0.5, 1);
  const thresholdAmount = map(focusLevel, 0, 1, 0.85, 0.38);

  // Drift each active blob slightly each frame
  for (let i = 0; i < activeBlobCount; i++) {
    blobs[i].x += random(-blobJitterAmount, blobJitterAmount);
    blobs[i].y += random(-blobJitterAmount, blobJitterAmount);
    blobs[i].x = constrain(blobs[i].x, 0, width);
    blobs[i].y = constrain(blobs[i].y, 0, height);
  }

  // Draw the stippled metaball field onto the off-screen render layer
  drawStippledBlobField(activeBlobCount, metaballInsideThreshold, dotOpacity);

  // Composite the render layer onto the main canvas, then apply post-processing filters
  background(255);
  image(renderLayer, 0, 0);
  filter(BLUR, blurAmount);
  filter(THRESHOLD, thresholdAmount);

  // Calculate how many seconds remain in the session
  let timeRemainingMilliseconds = max(0, sessionDurationMilliseconds - (millis() - sessionStartTime));
  let secondsRemaining = int(timeRemainingMilliseconds / 1000);

  // Draw the heads-up display (focus level, live status, timer)
  drawHUD(isReceivingLiveData, metaballInsideThreshold, secondsRemaining);

  // Once the session ends, overlay the final score screen
  if (assessmentComplete) {
    displayFinalScore();
  }
}


// Each pixel in the grid is tested against the summed influence of all active blobs.
// If the total influence exceeds the threshold, a noise-weighted dot is drawn.
function drawStippledBlobField(activeBlobCount, metaballInsideThreshold, dotOpacity) {
  let noiseOffsetX = 0;
  let noiseOffsetY = 0;

  for (let y = 60; y < height - 60; y += 5) {
    noiseOffsetX = 0;

    for (let x = 60; x < width - 60; x += 5) {

      // Sum the metaball field strength at this pixel from every active blob
      let fieldStrength = 0;
      for (let i = 0; i < activeBlobCount; i++) {
        const blob = blobs[i];
        const deltaX = x - blob.x;
        const deltaY = y - blob.y;
        const distanceSquared = deltaX * deltaX + deltaY * deltaY + 0.0001; // +0.0001 avoids division by zero
        fieldStrength += (blob.radius * blob.radius) / distanceSquared;
      }

      const isInsideBlob = fieldStrength > metaballInsideThreshold;

      if (isInsideBlob) {
        // Use Perlin noise to vary the dot size across the surface
        const noiseValue = noise(noiseOffsetX, noiseOffsetY);
        const noiseDotSize = map(noiseValue, 0, 1, 0.5, 6.0);

        // Dots closer to the blob centre are heavier than dots near the edge
        const dotWeight = map(fieldStrength, metaballInsideThreshold, metaballInsideThreshold * 3.0, 0.6, 5.0, true);

        renderLayer.push();
        renderLayer.stroke(0, dotOpacity);
        renderLayer.strokeWeight(noiseDotSize * dotWeight * 0.35);
        renderLayer.point(x, y);

        // Mirror each dot horizontally for a Rorschach inkblot symmetry effect
        renderLayer.point(width - x, y);

        renderLayer.pop();
      }

      noiseOffsetX += 0.05;
    }
    noiseOffsetY += 0.05;
  }
}

function displayFinalScore() {
  // Calculate the average focus level across all recorded readings
  let averageFocusLevel = focusHistory.reduce((runningTotal, value) => runningTotal + value, 0) / focusHistory.length;
  let focusPercentage = int(averageFocusLevel * 100);
  let outcomeLabel = focusPercentage >= 65 ? 'PASS' : 'FAIL';

  // Semi-transparent dark overlay behind the score
  push();
  fill(0, 200);
  rect(0, 0, width, height);

  // Score text
  fill(255);
  textAlign(CENTER, CENTER);
  textSize(64);
  text(`SCORE: ${focusPercentage}%`, width / 2, height / 2 - 80);

  // Pass/fail outcome in green or red
  if (outcomeLabel === 'PASS') {
    fill(0, 255, 0);
  } else {
    fill(255, 50, 50);
  }
  textSize(80);
  text(outcomeLabel, width / 2, height / 2);

  // Machine-readable output line for receipt printing
  fill(255, 255, 0);
  textSize(36);
  text(`${focusPercentage},${outcomeLabel}`, width / 2, height / 2 + 150);

  fill(255);
  textSize(18);
  text(`Press Enter to print receipt`, width / 2, height / 2 + 200);

  textSize(16);
  text(`Press 'R' to restart assessment`, width / 2, height / 2 + 250);
  pop();
}

// Creates a single blob object with a random position near the canvas centre and a random radius
function createBlob() {
  return {
    x: width / 2 + random(-120, 120),
    y: height / 2 + random(-120, 120),
    radius: random(45, 110)
  };
}

// Safely reads the regression output from MLBridge and clamps it to the 0–1 range
function extractRegressionValue(regressionOutput) {
  if (typeof regressionOutput === "number") return constrain(regressionOutput, 0, 1);
  const keys = Object.keys(regressionOutput);
  if (!keys.length) return 0.5;
  return constrain(Number(regressionOutput[keys[0]]), 0, 1);
}

// Draws a translucent HUD panel showing the current focus level, live status, and time remaining
function drawHUD(isReceivingLiveData, metaballInsideThreshold, secondsRemaining) {
  noStroke();
  fill(255, 220);
  rect(20, 20, width - 40, 100, 12);

  fill(0);
  textAlign(LEFT, CENTER);
  textSize(14);
  text(`Focus: ${nf(focusLevel, 1, 2)} | ${isReceivingLiveData ? "LIVE" : "PAUSED"} | Threshold: ${nf(metaballInsideThreshold, 1, 2)}`, 35, 40);
  text(`Time remaining: ${secondsRemaining}s`, 35, 65);

  if (assessmentComplete) {
    fill(200, 0, 0);
    text("ASSESSMENT COMPLETE", 35, 90);
  }
}

function keyPressed() {
  // Press 'R' to reset and restart the assessment from the beginning
  if (key === 'r' || key === 'R') {
    sessionStartTime = millis();
    assessmentComplete = false;
    focusHistory = [];
    console.log("Assessment restarted");
  }

  // Press 'P' to manually force the assessment to end (useful for testing)
  if (key === 'p' || key === 'P') {
    assessmentComplete = true;
    console.log("Assessment manually completed");
  }
}