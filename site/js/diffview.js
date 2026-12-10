// The "difference view" look, shared by every material in the scene.
// Like a DEM of difference: the whole scene fades to a calm, pale grey at low
// contrast and stays in place; only vertices or instances flagged with the
// aDiff attribute turn green. One uniform (uGrey, 0..1) drives it, so toggling
// costs nothing and never recompiles a shader: patchGrey() adds the code once,
// and with uGrey = 0 the output is unchanged.
// A second uniform (uWarm) lifts the flagged parts with a gentle warm rim, used
// by the page-open animation in whatsnew.js.
// Built by Eng. Jad Ghantous

export const diffU = {
  uGrey: { value: 0 },
  uWarm: { value: 0 },
};

// GitHub's green and red, pushed to a fluorescent strength so a change reads at
// a glance from the default view, not only when zoomed in.
export const GAIN = '#4dff6e';
export const LOSS = '#ff4545';

// Shader text. Flat grey: lighter and flatter than the lit scene (calm, not dark).
const GREY_GLSL = `
  {
    float lumD = dot(gl_FragColor.rgb, vec3(0.2126, 0.7152, 0.0722));
    float gD = 0.58 + (lumD - 0.5) * 0.4;
    vec3 gainD = vec3(0.30, 1.0, 0.43) * clamp(0.92 + 0.3 * lumD, 0.92, 1.15);
    vec3 tgtD = mix(vec3(gD), min(gainD, vec3(1.0)), clamp(vDiff, 0.0, 1.0));
    gl_FragColor.rgb = mix(gl_FragColor.rgb, tgtD, uGrey);
  }
`;
// A thin warm rim on the flagged parts (Standard/Physical materials only).
const WARM_GLSL = `
  if (vDiff > 0.0 && uWarm > 0.0) {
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
    if (withAttr) {
      shader.vertexShader = shader.vertexShader.replace(MAIN_RE, 'attribute float aDiff;\nvarying float vDiff;\nvoid main() {\n  vDiff = aDiff;');
    }
    const decl = `uniform float uGrey;\nuniform float uWarm;\n${withAttr ? 'varying float vDiff;' : '#define vDiff 0.0'}\n`;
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
