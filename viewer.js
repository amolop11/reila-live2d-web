const button = document.querySelector('#greet');
const status = document.querySelector('#status');
let started;
let nextBlink;
let reaction;
let previousPose = [0, 0, 0, 1, 1, 0, 0];
let parameterIndexes;
let bounds;

const parameterIds = [
  'ParamAngleX', 'ParamAngleY', 'ParamMouthOpenY',
  'ParamEyeLOpen', 'ParamEyeROpen', 'ParamEyeLSmile', 'ParamEyeRSmile',
];

const blinkGap = () => 2700 + Math.random() * 2700;

function blinkOpenness(elapsed) {
  // Hold each silhouette long enough to be drawn, including both half states.
  if (elapsed < 0 || elapsed >= 180) return 1;
  if (elapsed < 45) return 0.5;
  if (elapsed < 110) return 0;
  return 0.5;
}

function smoothRise(value) {
  const t = Math.min(1, Math.max(0, value));
  return t * t * (3 - 2 * t);
}

button.addEventListener('click', () => {
  reaction = {
    started: performance.now(),
    wink: Math.random() < 0.3,
    from: previousPose.slice(3),
  };
});

export function applyLivingPose(model) {
  const now = performance.now();
  if (started === undefined) {
    started = now;
    nextBlink = now + blinkGap();
    parameterIndexes = parameterIds.map(id => model._model.parameters.ids.indexOf(id));
  }

  if (now - nextBlink >= 180) nextBlink = now + blinkGap();
  const phase = (now - started) / 1000;
  const open = blinkOpenness(now - nextBlink);
  let eyes = [open, open, 0, 0];

  if (reaction) {
    const elapsed = now - reaction.started;
    if (elapsed >= 1050) {
      reaction = undefined;
      nextBlink = now + blinkGap();
      eyes = [1, 1, 0, 0];
    } else {
      const smile = smoothRise(elapsed / 175) * smoothRise((1050 - elapsed) / 310);
      const wink = reaction.wink
        ? smoothRise((elapsed - 220) / 95) * smoothRise((650 - elapsed) / 120)
        : 0;
      const target = [1 - wink, 1, smile * (1 - wink), smile];
      const blend = smoothRise(elapsed / 120);
      eyes = target.map((value, index) => reaction.from[index] * (1 - blend) + value * blend);
    }
  }

  previousPose = [
    6 * Math.sin(phase * 0.86),
    3.5 * Math.sin(phase * 0.67),
    0,
    ...eyes,
  ];
  parameterIndexes.forEach((index, slot) => model.setParameterValueByIndex(index, previousPose[slot]));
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
