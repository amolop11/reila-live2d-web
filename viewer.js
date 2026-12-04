const button = document.querySelector('#greet');
const status = document.querySelector('#status');
const idleExpression = [1, 1, 0, 0, 0];
const reactions = [
  [1, 1, 1, 1, 0],       // Smile
  [0, 1, 0, 0.5, 0],     // Left wink with a right half-smile
  [1, 1, 0.5, 0.5, 0.5], // Smile-half eyes and O mouth
];
const reactionDuration = 1050;
const mouthFormHandoff = 0.001;
const parameterIds = [
  'ParamAngleX', 'ParamAngleY', 'ParamMouthOpenY',
  'ParamEyeLOpen', 'ParamEyeROpen', 'ParamEyeLSmile', 'ParamEyeRSmile',
  'ParamMouthForm',
];

let started;
let nextBlink;
let reaction;
let nextReaction = 0;
let previousExpression = idleExpression;
let parameterIndexes;
let bounds;
let motionMeshes;
let phase = 0;

const blinkGap = () => 2700 + Math.random() * 2700;

function blinkOpenness(elapsed) {
  if (elapsed < 0 || elapsed >= 180) return 1;
  if (elapsed < 45 || elapsed >= 110) return 0.5;
  return 0;
}

function smoothRise(value) {
  const t = Math.min(1, Math.max(0, value));
  return t * t * (3 - 2 * t);
}

button.addEventListener('click', () => {
  reaction = {
    started: performance.now(),
    target: reactions[nextReaction],
    from: previousExpression,
  };
  nextReaction = (nextReaction + 1) % reactions.length;
});

export function applyLivingPose(model) {
  const now = performance.now();
  if (started === undefined) {
    started = now;
    nextBlink = now + blinkGap();
    parameterIndexes = parameterIds.map(id => model._model.parameters.ids.indexOf(id));
  }

  if (reaction && now - reaction.started >= reactionDuration) {
    reaction = undefined;
    nextBlink = now + blinkGap();
  }
  if (now - nextBlink >= 180) nextBlink = now + blinkGap();

  phase = (now - started) / 1000;
  const open = blinkOpenness(now - nextBlink);
  let expression = [open, open, 0, 0, 0];
  if (reaction) {
    const elapsed = now - reaction.started;
    const enter = smoothRise(elapsed / 160);
    const exit = smoothRise((reactionDuration - elapsed) / 280);
    expression = reaction.target.map((target, i) => {
      const blend = reaction.from[i] + (target - reaction.from[i]) * enter;
      return idleExpression[i] + (blend - idleExpression[i]) * exit;
    });
  }

  previousExpression = expression;
  const pose = [6 * Math.sin(phase * 0.86), 3.5 * Math.sin(phase * 0.67), 0, ...expression];
  // L15: positive values below the first key otherwise retain Mouth Open.
  if (pose[7] > 0) pose[7] = Math.max(mouthFormHandoff, pose[7]);
  parameterIndexes.forEach((index, slot) => model.setParameterValueByIndex(index, pose[slot]));
}

export function drawWithIdleMotion(coreModel, draw) {
  const { ids, vertexPositions } = coreModel.drawables;
  if (!motionMeshes) {
    // L25's twin-tails share the back-hair mesh. The upper region holds the roots.
    motionMeshes = ['topwear', 'ArtMesh13'].map(id => {
      const index = ids.indexOf(id);
      return { index, original: new Float32Array(vertexPositions[index].length) };
    });
  }

  const [topwear, hair] = motionMeshes;
  const torso = vertexPositions[topwear.index];
  const tails = vertexPositions[hair.index];
  topwear.original.set(torso);
  hair.original.set(tails);

  const breath = 0.0024 * (1 - Math.cos(phase * 2 * Math.PI / 4.8)) / 2;
  for (let i = 0; i < torso.length; i += 2) {
    const y = torso[i + 1];
    // Keep the collar and waist anchored while lifting the chest.
    torso[i + 1] += breath * smoothRise((0.285 - y) / 0.09) * smoothRise((y - 0.13) / 0.075);
  }

  for (let i = 0; i < tails.length; i += 2) {
    const x = tails[i];
    const y = tails[i + 1];
    const weight = smoothRise((0.27 - y) / 0.29) * smoothRise((Math.abs(x) - 0.048) / 0.075);
    const swing = phase * 2 * Math.PI / 5.6 - 0.8 * weight + Math.sign(x) * 0.48;
    tails[i] += 0.0052 * weight * Math.sin(swing);
    tails[i + 1] += 0.0014 * weight * Math.sin(swing - 0.8);
  }

  // Restore the Core buffers after WebGL consumes them so motion never accumulates.
  try {
    draw();
  } finally {
    torso.set(topwear.original);
    tails.set(hair.original);
  }
}

export function framePortrait(matrix, canvas, coreModel) {
  if (!bounds) {
    let left = Infinity;
    let right = -Infinity;
    let bottom = Infinity;
    let top = -Infinity;
    for (const vertices of coreModel.drawables.vertexPositions) {
      for (let i = 0; i < vertices.length; i += 2) {
        left = Math.min(left, vertices[i]);
        right = Math.max(right, vertices[i]);
        bottom = Math.min(bottom, vertices[i + 1]);
        top = Math.max(top, vertices[i + 1]);
      }
    }
    bounds = { left, right, bottom, top };
    status.hidden = true;
    button.disabled = false;
  }

  const { width, height } = canvas;
  const { left, right, bottom, top } = bounds;
  if (!width || !height) return;
  const scale = Math.min(width * 0.87 / (right - left), height * 0.82 / (top - bottom));
  const x = 2 * scale / width;
  const y = 2 * scale / height;
  matrix.scale(x, y);
  matrix.translate(-(left + right) * x / 2, -(bottom + top) * y / 2);
}

export function showUnavailable() {
  status.hidden = false;
  status.textContent = 'Reila needs a browser with WebGL 2.';
  button.disabled = true;
}
