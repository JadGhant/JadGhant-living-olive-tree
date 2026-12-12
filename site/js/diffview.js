// The "difference view" look, shared by every material in the scene.
// Like a DEM of difference: the whole scene fades to a calm, pale grey at low
// contrast and stays in place; only vertices or instances flagged with the
// aDiff attribute turn green. One uniform (uGrey, 0..1) drives it, so toggling
// costs nothing and never recompiles a shader: patchGrey() adds the code once,
// and with uGrey = 0 the output is unchanged.
// aDiff holds an age in days: 0 = unchanged, 1 = since yesterday, 2..30 =
// older. uWindow (1, 7 or 30: the day, week or month tier) says how far back
// to colour, so switching tiers changes one number and nothing recompiles.
// Since yesterday is the one fluorescent colour; older days fade through
// calmer steps to a dark olive (AGE_STEPS, shared by the shader and the sprites).
// A second uniform (uWarm) lifts the flagged parts with a gentle warm rim, used
// by the page-open animation in whatsnew.js.
// Built by Eng. Jad Ghantous

export const diffU = {
  uGrey: { value: 0 },
  uWarm: { value: 0 },
  uWindow: { value: 1 },
  uNatural: { value: 0 }, // 1: flagged parts keep their own colours (the replay)
};

// GitHub's green and red, pushed to a fluorescent strength so a change reads at
// a glance from the default view, not only when zoomed in.
export const GAIN = '#4dff6e';
export const LOSS = '#ff4545';
// Older losses: a muted brick red, like the older gains.
export const LOSS_OLD = '#b4584c';

// The colour of a change that is `age` days old, in sRGB 0..1: distinct steps,
// not a smooth fade, so neighbouring days read apart. The week walks from a
// soft green through yellow-green and straw to olive-gold; the month's older
// weeks settle into darkening olive. [up to this age, r, g, b]
const AGE_STEPS = [
  [2, 0.525, 0.831, 0.353],
  [3, 0.706, 0.812, 0.298],
  [5, 0.788, 0.722, 0.290],
  [7, 0.639, 0.604, 0.243],
  [14, 0.498, 0.541, 0.227],
  [21, 0.400, 0.439, 0.227],
  [Infinity, 0.314, 0.341, 0.227],
];
export function ageRGB(age) {
  if (age < 1.5) return [0.30, 1.0, 0.43];
  return AGE_STEPS.find((st) => age < st[0] + 0.5).slice(1);
}
const f3 = (v) => v.toFixed(3);
const AGE_GLSL = AGE_STEPS.map(([to, r, g, b]) => (to === Infinity ? `else gainD = vec3(${f3(r)}, ${f3(g)}, ${f3(b)});`
  : `else if (vDiff < ${to}.5) gainD = vec3(${f3(r)}, ${f3(g)}, ${f3(b)});`)).join('\n    ');
export const ageHex = (age) => '#' + ageRGB(age).map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join('');

// Shader text. Flat grey: lighter and flatter than the lit scene (calm, not dark).
const GREY_GLSL = `
  {
    float lumD = dot(gl_FragColor.rgb, vec3(0.2126, 0.7152, 0.0722));
    float gD = 0.58 + (lumD - 0.5) * 0.4;
    float onD = (vDiff > 0.5 && vDiff < uWindow + 0.5) ? 1.0 : 0.0;
    vec3 gainD;
    if (vDiff < 1.5) gainD = vec3(0.30, 1.0, 0.43) * clamp(0.92 + 0.3 * lumD, 0.92, 1.15);
    ${AGE_GLSL}
    if (vDiff >= 1.5) gainD *= clamp(0.9 + 0.25 * lumD, 0.9, 1.1);
    vec3 litD = mix(min(gainD, vec3(1.0)), gl_FragColor.rgb, uNatural);
    vec3 tgtD = mix(vec3(gD), litD, onD);
    gl_FragColor.rgb = mix(gl_FragColor.rgb, tgtD, uGrey);
  }
`;
// A thin warm rim on the flagged parts (Standard/Physical materials only).
const WARM_GLSL = `
  if (vDiff > 0.5 && vDiff < 1.5 && uWarm > 0.0) {
    float rimD = pow(1.0 - clamp(abs(dot(normalize(normal), normalize(vViewPosition))), 0.0, 1.0), 2.0);
    gl_FragColor.rgb += vec3(1.0, 0.62, 0.3) * uWarm * vDiff * (0.1 + 0.4 * rimD);
  }
`;

const MAIN_RE = /void\s+main\s*\(\s*\)\s*\{/;

function patchMaterial(m, withAttr) {
  if (m.userData.greyPatched || m.userData.diffKeep) return;
  const standard = m.isMeshStandardMaterial === true;
  if (!(standard || m.isMeshLambertMaterial || m.isMeshPhongMaterial || m.isMeshBasicMaterial || m.isShaderMaterial)) return;
  const before = m.onBeforeCompile;
  const key = m.customProgramCacheKey();
  m.onBeforeCompile = (shader, renderer) => {
    before.call(m, shader, renderer);
    shader.uniforms.uGrey = diffU.uGrey;
    shader.uniforms.uWarm = diffU.uWarm;
    shader.uniforms.uWindow = diffU.uWindow;
    shader.uniforms.uNatural = diffU.uNatural;
    if (withAttr) {
      shader.vertexShader = shader.vertexShader.replace(MAIN_RE, 'attribute float aDiff;\nvarying float vDiff;\nvoid main() {\n  vDiff = aDiff;');
    }
    const decl = `uniform float uGrey;\nuniform float uWarm;\nuniform float uWindow;\nuniform float uNatural;\n${withAttr ? 'varying float vDiff;' : '#define vDiff 0.0'}\n`;
    const warm = withAttr && standard ? WARM_GLSL : '';
    const f = shader.fragmentShader.replace(MAIN_RE, (s) => `${decl}${s}`);
    // main() is the last function of every shader here: append before its closing brace.
    const end = f.lastIndexOf('}');
    shader.fragmentShader = f.slice(0, end) + warm + GREY_GLSL + f.slice(end);
  };
  m.customProgramCacheKey = () => `${key}|grey${withAttr ? 'A' : ''}`;
  m.userData.greyPatched = true;
  m.needsUpdate = true;
}

/**
 * Adds the grey look to every mesh material under root. A mesh whose geometry
 * carries an aDiff attribute gets the red-marking variant.
 */
export function patchGrey(root) {
  root.traverse((o) => {
    if (!o.isMesh || !o.material) return;
    const withAttr = !!o.geometry.getAttribute('aDiff');
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) patchMaterial(m, withAttr);
  });
}

// Eases uGrey toward the target (a quarter of a second to a second); jumps when asked.
export function stepGrey(dt, on, instant) {
  const v = diffU.uGrey.value, t = on ? 1 : 0;
  diffU.uGrey.value = instant ? t : Math.abs(t - v) < 0.004 ? t : v + (t - v) * Math.min(1, dt * 5);
  return diffU.uGrey.value;
}
