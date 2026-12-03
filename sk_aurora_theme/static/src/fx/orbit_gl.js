/** @odoo-module **/

/*
 * GPU side of the Orbit Field background: shaders, color ramp and program
 * helpers. The visual idea comes from the "Antigravity" component of
 * React Bits (reactbits.dev).
 */

export const MAX_PIXELS = 2.4e6; // canvas pixel budget, keeps large screens fluid
export const SCENE_UNITS = 31.5; // the viewport height, in "world" units
export const RAMP_WIDTH = 256;
export const BASE_TINTS = ["#4285F4", "#F9244F", "#FBBC04"];
export const SHAPE_CODES = { capsule: 0, sphere: 1, box: 2, tetrahedron: 3 };
export const PATTERN_CODES = { conic: 0, radial: 1, random: 2 };

const VERTEX_SOURCE = `#version 300 es
precision highp float;
layout(location = 0) in vec2 aQuad;   // quad corner, -1..1
layout(location = 1) in vec4 aState;  // xy: position, zw: velocity (CSS px)
layout(location = 2) in vec4 aRand;   // depth, phase, hue jitter, size jitter
uniform vec2 uViewport;
uniform float uDpr;
uniform vec2 uFocus;
uniform float uHalo;
uniform float uHaloWidth;
uniform float uDotBase;
uniform float uIdle;
uniform float uClock;
uniform float uThrob;
uniform float uJitter;
uniform float uDepthK;
uniform float uForm;
uniform float uPattern;
uniform float uTintCount;
uniform float uHueShift;
uniform float uFadeIn;
uniform float uSmear;
uniform float uPower;
out vec2 vPos;
out vec2 vExtent;
out float vRampU;
out float vFade;
out float vFeather;

const float TWO_PI = 6.28318530718;

void main() {
  float depthSeed = aRand.x;
  float phaseSeed = aRand.y;
  float hueSeed = aRand.z;
  float sizeSeed = aRand.w;

  vec2 offset = aState.xy - uFocus;
  float len = length(offset);
  vec2 outward = len > 1e-3 ? offset / len : vec2(1.0, 0.0);
  vec2 motion = aState.zw;
  float vel = length(motion);
  float smear = clamp(vel / uSmear, 0.0, 2.5);
  vec2 axis = outward;
  if (vel > 1e-3) {
    vec2 travel = motion / vel * sign(dot(motion, outward) + 1e-4);
    axis = normalize(mix(outward, travel, smoothstep(0.0, 1.0, smear)));
  }

  float halo = exp(-pow((len - uHalo) / uHaloWidth, 2.0));
  float swell = uIdle + (1.0 - uIdle) * halo;
  float dotSize = uDotBase
    * (1.0 + depthSeed * 0.32 * uDepthK)
    * (1.0 + sin(uClock * uThrob + phaseSeed) * 0.22 * uJitter)
    * (0.85 + 0.3 * sizeSeed)
    * (1.0 + uPower * 0.25 * halo);

  vec2 extent;
  if (uForm < 0.5) {
    float thick = dotSize * 0.17 * mix(0.55, 1.0, halo);
    extent = vec2(max(thick, dotSize * 0.5 * swell) * (1.0 + smear * 1.2), thick);
  } else {
    float ratio = uForm < 1.5 ? 0.22 : 0.26;
    extent = vec2(dotSize * ratio * mix(0.45, 1.0, swell));
  }

  float behind = max(-depthSeed, 0.0);
  float feather = 1.0 + behind * 1.6 * uDepthK;
  vec2 corner = aQuad * (extent + feather * 1.5 / uDpr);
  vec2 placed = aState.xy + axis * corner.x + vec2(-axis.y, axis.x) * corner.y;
  vec2 clip = placed / uViewport * 2.0 - 1.0;
  gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);

  vPos = corner * uDpr;
  vExtent = extent * uDpr;
  vFeather = feather;
  float hueJitter = (hueSeed - 0.5) * 0.06;
  if (uPattern < 0.5) {
    vRampU = atan(outward.y, outward.x) / TWO_PI + uHueShift + hueJitter;
  } else if (uPattern < 1.5) {
    vRampU = clamp(len / (uHalo * 2.4), 0.0, 1.0) + hueJitter;
  } else {
    vRampU = floor(hueSeed * uTintCount) / max(uTintCount - 1.0, 1.0);
  }
  vFade = mix(uIdle, 1.0, halo) * (1.0 - behind * 0.35 * uDepthK) * uFadeIn;
}`;

const FRAGMENT_SOURCE = `#version 300 es
precision highp float;
uniform sampler2D uRamp;
uniform float uForm;
uniform float uPattern;
uniform float uAlpha;
in vec2 vPos;
in vec2 vExtent;
in float vRampU;
in float vFade;
in float vFeather;
out vec4 outColor;

float shapeDistance(vec2 pt) {
  if (uForm < 0.5) {
    float rad = vExtent.y;
    float reach = max(vExtent.x - rad, 0.0);
    return length(vec2(max(abs(pt.x) - reach, 0.0), pt.y)) - rad;
  }
  if (uForm < 1.5) {
    return length(pt) - vExtent.x;
  }
  if (uForm < 2.5) {
    float rad = vExtent.x * 0.28;
    vec2 qv = abs(pt) - (vExtent - rad);
    return length(max(qv, 0.0)) + min(max(qv.x, qv.y), 0.0) - rad;
  }
  float rad = vExtent.x * 1.15;
  vec2 qv = vec2(rad * 0.5774 - pt.x, abs(pt.y));
  return max(dot(qv, vec2(0.5, 0.8660254)) - rad * 0.5, -qv.x - rad * 0.5) * 1.2;
}

void main() {
  float cover = clamp(0.5 - shapeDistance(vPos) / vFeather, 0.0, 1.0) * vFade * uAlpha;
  if (cover < 0.002) {
    discard;
  }
  bool conic = uPattern < 0.5;
  vec2 lookup = vec2(conic ? fract(vRampU) : vRampU, conic ? 0.25 : 0.75);
  outColor = vec4(texture(uRamp, lookup).rgb * cover, cover);
}`;

export function clampNum(value, low, high) {
    return Math.min(high, Math.max(low, value));
}

/** "#abc", "#aabbcc" or "rgb(a)(...)" -> [r, g, b] in 0..1, null when unknown. */
export function readTint(value) {
    const text = String(value || "").trim();
    const hexMatch = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(text);
    if (hexMatch) {
        let digits = hexMatch[1];
        if (digits.length === 3) {
            digits = [...digits].map((digit) => digit + digit).join("");
        }
        return [0, 2, 4].map((start) => parseInt(digits.substr(start, 2), 16) / 255);
    }
    const rgbMatch = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(text);
    if (rgbMatch) {
        return rgbMatch.slice(1, 4).map((part) => clampNum(parseFloat(part) / 255, 0, 1));
    }
    return null;
}

function srgbToLinear(value) {
    return value <= 0.04045 ? value / 12.92 : Math.pow((value + 0.055) / 1.055, 2.4);
}

function linearToSrgb(value) {
    if (value <= 0.0031308) {
        return value * 12.92;
    }
    return 1.055 * Math.pow(Math.max(value, 0), 1 / 2.4) - 0.055;
}

/* Oklab conversions (Björn Ottosson's reference matrices). */
function rgbToLab(rgb) {
    const [red, green, blue] = rgb.map(srgbToLinear);
    const cl = Math.cbrt(0.4122214708 * red + 0.5363325363 * green + 0.0514459929 * blue);
    const cm = Math.cbrt(0.2119034982 * red + 0.6806995451 * green + 0.1073969566 * blue);
    const cs = Math.cbrt(0.0883024619 * red + 0.2817188376 * green + 0.6299787005 * blue);
    return [
        0.2104542553 * cl + 0.793617785 * cm - 0.0040720468 * cs,
        1.9779984951 * cl - 2.428592205 * cm + 0.4505937099 * cs,
        0.0259040371 * cl + 0.7827717662 * cm - 0.808675766 * cs,
    ];
}

function labToRgb(lab) {
    const [lightness, greenRed, blueYellow] = lab;
    const cl = Math.pow(lightness + 0.3963377774 * greenRed + 0.2158037573 * blueYellow, 3);
    const cm = Math.pow(lightness - 0.1055613458 * greenRed - 0.0638541728 * blueYellow, 3);
    const cs = Math.pow(lightness - 0.0894841775 * greenRed - 1.291485548 * blueYellow, 3);
    const linear = [
        4.0767416621 * cl - 3.3077115913 * cm + 0.2309699292 * cs,
        -1.2684380046 * cl + 2.6097574011 * cm - 0.3413193965 * cs,
        -0.0041960863 * cl - 0.7034186147 * cm + 1.707614701 * cs,
    ];
    return linear.map((value) => clampNum(linearToSrgb(value), 0, 1));
}

/** Oklab stop of a tint, darkened when it would vanish on a bright page. */
function rampStop(rgb, bright) {
    const lab = rgbToLab(rgb);
    if (!bright) {
        return lab;
    }
    const hueDeg = (Math.atan2(lab[2], lab[1]) * 180) / Math.PI;
    // yellows are allowed to stay a little lighter than the other hues
    const warm = clampNum(1 - Math.abs(hueDeg - 85) / 40, 0, 1);
    const limit = 0.62 + 0.14 * warm * warm * (3 - 2 * warm);
    if (lab[0] <= limit) {
        return lab;
    }
    const gain = 1 + (lab[0] - limit) * 1.6;
    return [limit, lab[1] * gain, lab[2] * gain];
}

/**
 * RGBA pixels of a RAMP_WIDTH x 2 texture: row 0 loops through the tints
 * (conic mode), row 1 goes from the first tint to the last one.
 */
export function makeRampPixels(tints, bright) {
    const stops = [];
    for (const tint of tints) {
        const rgb = readTint(tint);
        if (rgb) {
            stops.push(rampStop(rgb, bright));
        }
    }
    if (!stops.length) {
        stops.push(rgbToLab(bright ? [0.1, 0.1, 0.12] : [1, 1, 1]));
    }
    const rows = [[...stops, stops[0]], stops.length > 1 ? stops : [stops[0], stops[0]]];
    const pixels = new Uint8Array(RAMP_WIDTH * 2 * 4);
    rows.forEach((row, rowIndex) => {
        const span = rowIndex === 0 ? RAMP_WIDTH : RAMP_WIDTH - 1;
        for (let column = 0; column < RAMP_WIDTH; column++) {
            const position = (column / span) * (row.length - 1);
            const segment = Math.min(Math.floor(position), row.length - 2);
            const local = position - segment;
            const blend = local * local * (3 - 2 * local);
            const [l0, a0, b0] = row[segment];
            const [l1, a1, b1] = row[segment + 1];
            // interpolate the chroma separately so mid tones stay saturated
            const chroma = Math.hypot(a0, b0) * (1 - blend) + Math.hypot(a1, b1) * blend;
            const aMix = a0 + (a1 - a0) * blend;
            const bMix = b0 + (b1 - b0) * blend;
            const norm = Math.hypot(aMix, bMix);
            const rescale = norm > 1e-4 ? chroma / norm : 0;
            const rgb = labToRgb([l0 + (l1 - l0) * blend, aMix * rescale, bMix * rescale]);
            const offset = (rowIndex * RAMP_WIDTH + column) * 4;
            pixels[offset] = Math.round(rgb[0] * 255);
            pixels[offset + 1] = Math.round(rgb[1] * 255);
            pixels[offset + 2] = Math.round(rgb[2] * 255);
            pixels[offset + 3] = 255;
        }
    });
    return pixels;
}

/** Small deterministic generator (mulberry32). */
export function seededRng(seed) {
    let state = seed | 0;
    return function next() {
        state = (state + 0x6d2b79f5) | 0;
        let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
        mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
        return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
    };
}

function compileStage(gl, kind, source) {
    const stage = gl.createShader(kind);
    if (stage) {
        gl.shaderSource(stage, source);
        gl.compileShader(stage);
    }
    return stage;
}

/**
 * Starts compiling and linking. The status is not read here: with
 * KHR_parallel_shader_compile it is polled later, without blocking a frame.
 */
export function beginProgram(gl) {
    const vs = compileStage(gl, gl.VERTEX_SHADER, VERTEX_SOURCE);
    const fs = compileStage(gl, gl.FRAGMENT_SHADER, FRAGMENT_SOURCE);
    const program = vs && fs ? gl.createProgram() : null;
    if (!program) {
        for (const stage of [vs, fs]) {
            if (stage) {
                gl.deleteShader(stage);
            }
        }
        return null;
    }
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    return { program, vs, fs };
}

/** Reads the link result: {program, uniforms}, or null after logging the error. */
export function completeProgram(gl, pending) {
    const { program, vs, fs } = pending;
    const ok = gl.getProgramParameter(program, gl.LINK_STATUS);
    if (!ok) {
        const broken = [vs, fs].filter((stage) => !gl.getShaderParameter(stage, gl.COMPILE_STATUS));
        broken.forEach((stage) => console.error(gl.getShaderInfoLog(stage)));
        if (!broken.length) {
            console.error(gl.getProgramInfoLog(program));
        }
    }
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!ok) {
        gl.deleteProgram(program);
        return null;
    }
    const uniforms = {};
    const total = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS);
    for (let slot = 0; slot < total; slot++) {
        const info = gl.getActiveUniform(program, slot);
        if (info) {
            uniforms[info.name] = gl.getUniformLocation(program, info.name);
        }
    }
    return { program, uniforms };
}

/** Frees a program, once its parallel compilation (if any) is over. */
export function disposeProgram(gl, parallelExt, pending) {
    const busy =
        parallelExt &&
        gl.getProgramParameter(pending.program, parallelExt.COMPLETION_STATUS_KHR) === false;
    if (busy) {
        requestAnimationFrame(() => disposeProgram(gl, parallelExt, pending));
        return;
    }
    gl.deleteShader(pending.vs);
    gl.deleteShader(pending.fs);
    gl.deleteProgram(pending.program);
}

/** Props of the component -> options read by the render loop. */
export function normalizeOptions(props) {
    let tints = BASE_TINTS;
    if (props.tint) {
        tints = [props.tint];
    } else if (Array.isArray(props.tints) && props.tints.length) {
        tints = props.tints;
    }
    return {
        total: clampNum(Math.round(props.total), 1, 20000),
        pull: Math.max(0, props.pullRadius),
        halo: Math.max(0, props.haloRadius),
        rippleRate: props.rippleRate,
        rippleHeight: Math.max(0, props.rippleHeight),
        lobes: Math.max(0, Math.round(props.rippleLobes)),
        scale: Math.max(0, props.dotScale),
        chase: clampNum(props.chaseRate, 0.001, 1),
        tints,
        rampKey: `${tints.join(",")}|${props.bright}`,
        pattern: PATTERN_CODES[props.tintPattern] ?? PATTERN_CODES.conic,
        drift: props.tintDrift,
        selfDrive: props.selfDrive,
        jitter: Math.max(0, props.dotJitter),
        spin: props.spinRate,
        depth: Math.max(0, props.depthStrength),
        throb: props.throbRate,
        form: SHAPE_CODES[props.dotShape] ?? SHAPE_CODES.capsule,
        focus: Math.max(0, props.haloFocus),
        idle: clampNum(props.idleGlow, 0, 1),
        follow: props.followPointer,
        blast: props.tapBlast,
        entry: props.entryAnim,
        bright: props.bright,
        alpha: clampNum(props.dotAlpha, 0, 1),
        maxDpr: clampNum(props.maxPixelRatio, 0.5, 3),
    };
}
