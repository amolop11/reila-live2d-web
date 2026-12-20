const button = document.querySelector('#greet');
const status = document.querySelector('#status');
// Open L/R, smile L/R, mouth form, mouth opening. Stay on drawn keys.
const idleExpression = [1, 1, 0, 0, 0, 0];
const reactions = [
  [1, 1, 1, 1, 0, 0],
  [0, 1, 0, 0.5, 0, 0],
  [1, 1, 0, 0, 0.5, 0],
  [1, 1, 0, 0, 0, 1],
];
const reactionDuration = 1050;
const parameterIds = [
  'ParamAngleX', 'ParamAngleY', 'ParamMouthOpenY',
  'ParamEyeLOpen', 'ParamEyeROpen', 'ParamEyeLSmile', 'ParamEyeRSmile',
  'ParamMouthForm', 'ParamEyeBallX', 'ParamEyeBallY', 'ParamBrowLY', 'ParamBrowRY',
  'ParamHairFront', 'ParamHairSide', 'ParamAngleZ', 'ParamBodyAngleZ', 'ParamBreath', 'ParamHairBack', 'ParamTailL', 'ParamTailR', 'ParamSurprise',
];

let started;
let nextBlink;
let reaction;
let nextReaction = 0;
let previousExpression = idleExpression;
let surprise = 0;
let parameterIndexes;
let bounds;

let phase = 0;
let gaze = { x: 0, y: 0, next: 0 };
let accent = [0, 0, 0, 0];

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
    from: previousExpression, fromSurprise: surprise,
    accent,
  };
  nextReaction = (nextReaction + 1) % reactions.length;
});

function look(now) {
  if (now >= gaze.next) {
    const away = Math.abs(gaze.x) > .19 || Math.abs(gaze.y) > .12;
    const focus = away && Math.random() < .8;
    gaze = {
      fromX: gaze.x, fromY: gaze.y, start: now,
      x: (Math.random() * 2 - 1) * (focus ? .06 : .42),
      y: (Math.random() * 2 - 1) * (focus ? .04 : .23),
      travel: 95 + 80 * Math.random(),
      next: now + (focus ? 1350 : 670) + 1700 * Math.random(),
    };
  }
  const f = smoothRise((now - gaze.start) / gaze.travel);
  return [gaze.fromX + (gaze.x - gaze.fromX) * f, gaze.fromY + (gaze.y - gaze.fromY) * f];
}

// Expose one drawing per eye. Stage the half drawing on the way in and out,
// then offset the lip change slightly from the lids. No interpolated outlines.
function expressionAt({ from, target }, ms) {
  if (ms < 34) return from;
  const [openL, openR, smileL, smileR, form, fang] = target;
  const middle = ms < 94 || ms >= 895;
  const lips = ms >= 120 && ms < (fang ? 970 : 850);
  if (ms >= 970) return idleExpression;
  return [
    middle && !openL ? .5 : openL,
    openR,
    middle && smileL === 1 ? .5 : smileL,
    middle && smileR === 1 ? .5 : smileR,
    lips ? form : 0, lips ? fang : 0,
  ];
}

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
  let expression = [open, open, 0, 0, 0, 0];
  const [gx, gy] = look(now);
  accent = [0, 0, 0, 0];
  if (reaction) {
    const ms = now - reaction.started;
    expression = expressionAt(reaction, ms);
    const enter = smoothRise(ms / 185);
    const exit = smoothRise((reactionDuration - ms) / 300);
    const [left, right] = [[.26, .26], [-.15, .35], [.55, .55], [.18, .24]][reactions.indexOf(reaction.target)];
    const nod = smoothRise(ms / 220) * (1 - smoothRise((ms - 220) / 400));
    const amount = reaction.target[4] ? 1.8 : -2.1;
    accent = [left * enter * exit, right * enter * exit, enter * exit, amount * nod]
      .map((value,i) => value + reaction.accent[i] * (1 - enter));
  }
  previousExpression = expression;
  // Ease into each turn and let the vertical follow-through arrive later.
  const turn = phase * .80 + .22 * Math.sin(phase * .59);
  const sweep = Math.sin(turn);
  const x = 5.7 * sweep * (1.22 - .22 * sweep * sweep) + .55 * Math.sin(phase * 1.28);
  const y = 2.85 * Math.sin(.66 * phase) + .68 * Math.sin(2 * turn - .45) + accent[3];
  const attention = 1 - accent[2];
  const brow = .068 * Math.sin(phase * 1.37) + .045 * Math.sin(phase * .61);
  const front = .67 * Math.sin(phase * 1.49 - .7) + .27 * Math.sin(turn - .44);
  const side = .73 * Math.sin(phase * 1.24 - 1.18) + .23 * Math.sin(turn - .82);
  // Clear any residual Z channels set by the SDK breath/look scheduler.
  const age = reaction ? now - reaction.started : Infinity;
  surprise = age < 34 ? (reaction.fromSurprise || 0) :
    Number(Boolean(reaction?.target[4]) && age >= 94 && age < 970);
  const pose = [x, y, expression[5], ...expression.slice(0,5),
    gx * attention, gy * attention, brow + accent[0], brow + accent[1], front, side, 0, 0,
    (1-Math.cos(phase*2*Math.PI/4.8))/2, Math.sin(phase*2*Math.PI/5.6),
    Math.sin(phase*2*Math.PI/5.6-.32), Math.sin(phase*2*Math.PI/5.6-1.28), surprise];
  parameterIndexes.forEach((index, slot) => model.setParameterValueByIndex(index, pose[slot]));
}

export function drawWithIdleMotion(coreModel, draw) {
    draw();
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
