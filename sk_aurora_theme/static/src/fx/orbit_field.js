/** @odoo-module **/

import { Component, onMounted, onPatched, onWillUnmount, onWillUpdateProps, useRef } from "@odoo/owl";
import {
    BASE_TINTS,
    MAX_PIXELS,
    RAMP_WIDTH,
    SCENE_UNITS,
    beginProgram,
    clampNum,
    completeProgram,
    disposeProgram,
    makeRampPixels,
    normalizeOptions,
    seededRng,
} from "@sk_aurora_theme/fx/orbit_gl";

const FORM_CONTROLS = "input,button,a,select,textarea,label";
const FIELD_SEED = 1337;
const FIELD_MARGIN = 0.06; // particles also live slightly outside the viewport
const ENTRY_LENGTH = 3; // seconds during which the entry animation is tracked
const IDLE_DELAY = 2000; // ms without pointer moves before the field drives itself

/**
 * Everything happening inside the canvas: GL resources, particle physics,
 * pointer handling and the frame loop. One engine lives per WebGL context.
 */
class OrbitEngine {
    /**
     * @param {HTMLElement} box element measured and observed
     * @param {HTMLCanvasElement} canvas
     * @param {Object} host { options(), firstRun, fail(), rebuild() }
     */
    constructor(box, canvas, host) {
        this.box = box;
        this.canvas = canvas;
        this.host = host;
        this.reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        this.view = { w: 1, h: 1, dpr: 1 };
        this.focus = { x: 0, y: 0, vx: 0, vy: 0, goalX: 0, goalY: 0, placed: false };
        this.pointer = { x: 0, y: 0, inside: false, pressed: false, movedAt: -Infinity };
        this.field = null;
        this.rampKey = "";
        this.clock = 0;
        this.hueShift = 0;
        this.power = 0;
        this.entryClock = 0;
        this.rafHandle = 0;
        this.prevStamp = 0;
        this.onScreen = true;
        this.tabShown = document.visibilityState !== "hidden";
        this.dead = false;
        this.needsFit = false;
        this.tick = (stamp) => this.drawFrame(stamp);
    }

    /** False when WebGL2 or the shaders are not available. */
    init() {
        const gl = this.canvas.getContext("webgl2", {
            alpha: true,
            premultipliedAlpha: true,
            antialias: false,
            depth: false,
            stencil: false,
            powerPreference: "high-performance",
        });
        if (!gl) {
            return false;
        }
        this.parallelExt = gl.getExtension("KHR_parallel_shader_compile");
        this.pending = beginProgram(gl);
        if (!this.pending) {
            return false;
        }
        this.program = this.parallelExt ? null : completeProgram(gl, this.pending);
        if (!this.parallelExt && !this.program) {
            return false;
        }
        this.gl = gl;
        const options = this.host.options();
        this.entryClock = options.entry && !this.reduced && this.host.firstRun ? 0 : Infinity;
        this.createResources();
        this.listen();
        this.requestFit();
        this.wake();
        return true;
    }

    createResources() {
        const gl = this.gl;
        this.vao = gl.createVertexArray();
        gl.bindVertexArray(this.vao);

        this.quadBuffer = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuffer);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
        gl.enableVertexAttribArray(0);
        gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

        this.stateBuffer = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, this.stateBuffer);
        gl.enableVertexAttribArray(1);
        gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 0, 0);
        gl.vertexAttribDivisor(1, 1);

        this.randBuffer = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, this.randBuffer);
        gl.enableVertexAttribArray(2);
        gl.vertexAttribPointer(2, 4, gl.FLOAT, false, 0, 0);
        gl.vertexAttribDivisor(2, 1);

        this.rampTexture = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, this.rampTexture);
        const params = [
            [gl.TEXTURE_MIN_FILTER, gl.LINEAR],
            [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
            [gl.TEXTURE_WRAP_S, gl.REPEAT],
            [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
        ];
        for (const [name, value] of params) {
            gl.texParameteri(gl.TEXTURE_2D, name, value);
        }
    }

    // ------------------------------------------------------------------
    // Field layout
    // ------------------------------------------------------------------

    syncRamp(options) {
        if (options.rampKey === this.rampKey) {
            return;
        }
        const gl = this.gl;
        this.rampKey = options.rampKey;
        const pixels = makeRampPixels(options.tints, options.bright);
        gl.bindTexture(gl.TEXTURE_2D, this.rampTexture);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, RAMP_WIDTH, 2, 0, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    }

    /** Lays the particles out on a jittered grid; keeps the motion of the previous layout. */
    layoutField(total, width, height, previous) {
        const gl = this.gl;
        const rng = seededRng(FIELD_SEED);
        const spanX = width * (1 + FIELD_MARGIN * 2);
        const spanY = height * (1 + FIELD_MARGIN * 2);
        const columns = Math.max(1, Math.ceil(Math.sqrt((total * spanX) / spanY)));
        const lines = Math.max(1, Math.ceil(total / columns));

        // shuffled cells: a smaller count still covers the whole screen
        const order = [];
        for (let cell = 0; cell < columns * lines; cell++) {
            order.push(cell);
        }
        for (let last = order.length - 1; last > 0; last--) {
            const pick = Math.floor(rng() * (last + 1));
            const kept = order[last];
            order[last] = order[pick];
            order[pick] = kept;
        }
        const depths = [];
        for (let index = 0; index < total; index++) {
            depths.push(rng() * 2 - 1);
        }
        depths.sort((left, right) => left - right);

        const buffer = () => new Float32Array(total);
        const field = {
            total,
            width,
            height,
            homeX: buffer(),
            homeY: buffer(),
            lane: buffer(),
            phase: buffer(),
            nimble: buffer(),
            lag: buffer(),
            twist: buffer(),
            posX: buffer(),
            posY: buffer(),
            velX: buffer(),
            velY: buffer(),
            gpuState: new Float32Array(total * 4),
            gpuRand: new Float32Array(total * 4),
        };
        const keep = previous ? previous.total : 0;
        for (let index = 0; index < total; index++) {
            const cell = order[index];
            const homeX =
                -width * FIELD_MARGIN +
                (((cell % columns) + 0.5 + (rng() - 0.5) * 0.85) / columns) * spanX;
            const homeY =
                -height * FIELD_MARGIN +
                ((Math.floor(cell / columns) + 0.5 + (rng() - 0.5) * 0.85) / lines) * spanY;
            field.homeX[index] = homeX;
            field.homeY[index] = homeY;
            field.lane[index] = rng() * 2 - 1;
            field.phase[index] = rng() * Math.PI * 2;
            field.nimble[index] = 0.75 + rng() * 0.5;
            field.lag[index] = rng();
            if (index < keep) {
                field.posX[index] = (previous.posX[index] / previous.width) * width;
                field.posY[index] = (previous.posY[index] / previous.height) * height;
                field.velX[index] = previous.velX[index];
                field.velY[index] = previous.velY[index];
                field.twist[index] = previous.twist[index];
            } else {
                field.posX[index] = homeX;
                // entry animation: everything starts below its home
                field.posY[index] =
                    this.entryClock === 0 ? homeY + height * (0.45 + field.lag[index] * 0.4) : homeY;
            }
            const slot = index * 4;
            field.gpuRand[slot] = depths[index];
            field.gpuRand[slot + 1] = field.phase[index];
            field.gpuRand[slot + 2] = rng();
            field.gpuRand[slot + 3] = rng();
        }
        gl.bindBuffer(gl.ARRAY_BUFFER, this.randBuffer);
        gl.bufferData(gl.ARRAY_BUFFER, field.gpuRand, gl.STATIC_DRAW);
        gl.bindBuffer(gl.ARRAY_BUFFER, this.stateBuffer);
        gl.bufferData(gl.ARRAY_BUFFER, field.gpuState.byteLength, gl.DYNAMIC_DRAW);
        return field;
    }

    fitToBox() {
        const options = this.host.options();
        const bounds = this.box.getBoundingClientRect();
        const cssW = Math.max(1, bounds.width);
        const cssH = Math.max(1, bounds.height);
        const dpr = Math.min(
            window.devicePixelRatio || 1,
            options.maxDpr,
            Math.sqrt(MAX_PIXELS / (cssW * cssH))
        );
        const pixelW = Math.max(1, Math.round(cssW * dpr));
        const pixelH = Math.max(1, Math.round(cssH * dpr));
        if (this.canvas.width !== pixelW || this.canvas.height !== pixelH) {
            this.canvas.width = pixelW;
            this.canvas.height = pixelH;
        }
        this.view.w = cssW;
        this.view.h = cssH;
        this.view.dpr = pixelW / cssW;
        const focus = this.focus;
        if (!focus.placed) {
            focus.x = focus.goalX = cssW / 2;
            focus.y = focus.goalY = cssH / 2;
            focus.placed = true;
        }
        const field = this.field;
        const stale =
            !field ||
            field.total !== options.total ||
            Math.abs(field.width - cssW) > 0.5 ||
            Math.abs(field.height - cssH) > 0.5;
        if (stale) {
            this.field = this.layoutField(options.total, cssW, cssH, field);
        }
    }

    requestFit() {
        this.needsFit = true;
        this.wake();
    }

    // ------------------------------------------------------------------
    // Physics
    // ------------------------------------------------------------------

    /** Each particle is a damped spring pulled toward a target on the ring. */
    advance(options, dt) {
        const field = this.field;
        if (!field) {
            return;
        }
        const { w, h } = this.view;
        const unit = h / SCENE_UNITS;
        const ringRadius = options.halo * unit * (1 - 0.38 * this.power);
        const captureRadius = Math.max(options.pull * unit, 1);
        const laneSpread = (5 / (options.focus + 0.1)) * unit;
        const rippleSize = options.rippleHeight * unit * 0.5;
        const baseOmega = 2.2 + options.chase * 80;
        const spin = (options.spin + this.power * 3) * (this.reduced ? 0.3 : 1);
        const midX = w / 2;
        const midY = h / 2;
        const fade = captureRadius * 0.18;
        const clock = this.clock;
        const { homeX, homeY, lane, phase, nimble, lag, twist, posX, posY, velX, velY } = field;
        const { gpuState, gpuRand } = field;

        for (let index = 0; index < field.total; index++) {
            const parallax = 1 - gpuRand[index * 4] * 0.12 * options.depth;
            const centerX = midX + (this.focus.x - midX) * parallax;
            const centerY = midY + (this.focus.y - midY) * parallax;
            const restX = homeX[index];
            const restY =
                homeY[index] + Math.sin(clock * 0.7 + phase[index]) * unit * 0.12 * options.rippleHeight;
            const dx = restX - centerX;
            const dy = restY - centerY;
            const distance = Math.sqrt(dx * dx + dy * dy);
            const grip = 1 - clampNum((distance - (captureRadius - fade)) / (fade * 2), 0, 1);
            const smooth = grip * grip * (3 - 2 * grip);

            // rotation gained inside the ring, unwound once released
            let angleOffset = twist[index] + spin * smooth * dt;
            angleOffset -=
                Math.atan2(Math.sin(angleOffset), Math.cos(angleOffset)) *
                (1 - smooth) *
                Math.min(1, dt * 2.5);
            twist[index] = angleOffset;

            let goalX = restX;
            let goalY = restY;
            if (smooth > 0 || Math.abs(angleOffset) > 1e-4) {
                const angle = Math.atan2(dy, dx) + angleOffset;
                const ripple =
                    rippleSize *
                    (0.6 * Math.sin(angle * options.lobes - clock * options.rippleRate * 2) +
                        0.4 * Math.sin(phase[index] + clock * options.rippleRate * 1.3));
                const radius =
                    distance + (ringRadius + ripple + lane[index] * laneSpread - distance) * smooth;
                goalX = centerX + Math.cos(angle) * radius;
                goalY = centerY + Math.sin(angle) * radius;
            }

            const omega = this.entryClock < lag[index] * 0.9 ? 0 : baseOmega * nimble[index];
            const friction = 1.64 * omega;
            const spring = omega * omega;
            const substeps = Math.min(4, Math.max(1, Math.ceil(omega * dt * 2)));
            const slice = dt / substeps;
            for (let pass = 0; pass < substeps; pass++) {
                velX[index] += ((goalX - posX[index]) * spring - velX[index] * friction) * slice;
                velY[index] += ((goalY - posY[index]) * spring - velY[index] * friction) * slice;
                posX[index] += velX[index] * slice;
                posY[index] += velY[index] * slice;
            }
            const slot = index * 4;
            gpuState[slot] = posX[index];
            gpuState[slot + 1] = posY[index];
            gpuState[slot + 2] = velX[index];
            gpuState[slot + 3] = velY[index];
        }
    }

    /** Release of a click: pushes the nearby particles away. */
    blast(options, strength) {
        const field = this.field;
        if (!field) {
            return;
        }
        const unit = this.view.h / SCENE_UNITS;
        const reach = Math.max(options.pull, options.halo) * unit * 1.8;
        const { posX, posY, velX, velY, nimble } = field;
        for (let index = 0; index < field.total; index++) {
            const dx = posX[index] - this.focus.x;
            const dy = posY[index] - this.focus.y;
            const distance = Math.sqrt(dx * dx + dy * dy) + 1e-3;
            const impulse =
                unit * 110 * strength * Math.exp(-Math.pow(distance / reach, 2)) * nimble[index];
            velX[index] += (dx / distance) * impulse;
            velY[index] += (dy / distance) * impulse;
        }
    }

    /** Moves the focus toward the pointer, or along a Lissajous path when idle. */
    steerFocus(options, dt) {
        const focus = this.focus;
        const pointer = this.pointer;
        const idle = performance.now() - pointer.movedAt > IDLE_DELAY || !pointer.inside;
        if (options.selfDrive && !this.reduced && (idle || !options.follow)) {
            focus.goalX = this.view.w / 2 + Math.sin(this.clock * 0.5) * (this.view.w / 4);
            focus.goalY = this.view.h / 2 + Math.cos(this.clock) * (this.view.h / 4);
        } else if (options.follow && pointer.inside) {
            focus.goalX = pointer.x;
            focus.goalY = pointer.y;
        }
        focus.vx += ((focus.goalX - focus.x) * 49 - focus.vx * 14) * dt;
        focus.vy += ((focus.goalY - focus.y) * 49 - focus.vy * 14) * dt;
        focus.x += focus.vx * dt;
        focus.y += focus.vy * dt;
    }

    // ------------------------------------------------------------------
    // Frame loop
    // ------------------------------------------------------------------

    /** Polls the parallel compilation; true once the program can be used. */
    programReady(stamp) {
        if (this.program) {
            return true;
        }
        const gl = this.gl;
        if (this.dead || !this.parallelExt || gl.isContextLost()) {
            return false;
        }
        if (!gl.getProgramParameter(this.pending.program, this.parallelExt.COMPLETION_STATUS_KHR)) {
            this.prevStamp = Math.max(this.prevStamp, stamp);
            this.scheduleNext();
            return false;
        }
        this.program = completeProgram(gl, this.pending);
        if (!this.program) {
            this.dead = true;
            this.host.fail();
            return false;
        }
        return true;
    }

    drawFrame(stamp) {
        this.rafHandle = 0;
        if (!this.programReady(stamp)) {
            return;
        }
        if (this.needsFit) {
            this.needsFit = false;
            this.fitToBox();
        }
        if (this.dead || !this.field) {
            return;
        }
        const options = this.host.options();
        this.syncRamp(options);

        const dt = clampNum((stamp - this.prevStamp) / 1000 || 0, 0, 1 / 30);
        this.prevStamp = Math.max(this.prevStamp, stamp);
        const pace = this.reduced ? 0.3 : 1;
        this.clock += dt * pace;
        this.hueShift += dt * options.drift * pace;
        if (this.entryClock < ENTRY_LENGTH) {
            this.entryClock += dt;
        }
        // holding the button "charges" the field, releasing it decays fast
        this.power = this.pointer.pressed
            ? Math.min(1, this.power + dt / 0.9)
            : Math.max(0, this.power - dt * 4);

        this.steerFocus(options, dt);
        this.advance(options, dt);
        this.render(options);
        this.scheduleNext();
    }

    render(options) {
        const gl = this.gl;
        const field = this.field;
        const unit = this.view.h / SCENE_UNITS;
        gl.viewport(0, 0, this.canvas.width, this.canvas.height);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        gl.useProgram(this.program.program);
        gl.bindVertexArray(this.vao);
        gl.bindBuffer(gl.ARRAY_BUFFER, this.stateBuffer);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, field.gpuState);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, this.rampTexture);

        const loc = this.program.uniforms;
        const entering = this.entryClock < ENTRY_LENGTH;
        gl.uniform1i(loc.uRamp, 0);
        gl.uniform2f(loc.uViewport, this.view.w, this.view.h);
        gl.uniform2f(loc.uFocus, this.focus.x, this.focus.y);
        const scalars = {
            uDpr: this.view.dpr,
            uHalo: options.halo * unit * (1 - 0.38 * this.power),
            uHaloWidth: Math.max(unit * 6, 1),
            uDotBase: options.scale * unit * 0.6,
            uIdle: options.idle,
            uClock: this.clock,
            uThrob: options.throb,
            uJitter: options.jitter,
            uDepthK: options.depth,
            uForm: options.form,
            uPattern: options.pattern,
            uTintCount: options.tints.length,
            uHueShift: this.hueShift,
            uFadeIn: entering ? clampNum(this.entryClock / 0.6, 0, 1) : 1,
            uSmear: unit * 30,
            uPower: this.power,
            uAlpha: options.alpha,
        };
        for (const name in scalars) {
            gl.uniform1f(loc[name], scalars[name]);
        }
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, field.total);
    }

    scheduleNext() {
        if (this.onScreen && this.tabShown) {
            this.rafHandle = requestAnimationFrame(this.tick);
        }
    }

    wake() {
        if (this.rafHandle || this.dead || !this.onScreen || !this.tabShown) {
            return;
        }
        this.prevStamp = performance.now();
        this.rafHandle = requestAnimationFrame(this.tick);
    }

    // ------------------------------------------------------------------
    // Events
    // ------------------------------------------------------------------

    pointerSpot(event) {
        const bounds = this.box.getBoundingClientRect();
        const { clientX, clientY } = event;
        return {
            x: clientX - bounds.left,
            y: clientY - bounds.top,
            inside:
                clientX >= bounds.left &&
                clientX <= bounds.right &&
                clientY >= bounds.top &&
                clientY <= bounds.bottom,
        };
    }

    listen() {
        const pointer = this.pointer;
        const handlers = {
            move: (event) => {
                const spot = this.pointerSpot(event);
                pointer.inside = spot.inside;
                if (spot.inside) {
                    pointer.x = spot.x;
                    pointer.y = spot.y;
                    pointer.movedAt = performance.now();
                }
            },
            press: (event) => {
                const options = this.host.options();
                const spot = this.pointerSpot(event);
                if (!spot.inside || !options.follow) {
                    return;
                }
                // clicks on the form must not charge the field
                const target = event.target;
                if (target && target.closest && target.closest(FORM_CONTROLS)) {
                    return;
                }
                Object.assign(pointer, {
                    x: spot.x,
                    y: spot.y,
                    inside: true,
                    movedAt: performance.now(),
                });
                if (options.blast && !this.reduced) {
                    pointer.pressed = true;
                }
            },
            release: (event) => {
                if (pointer.pressed) {
                    this.blast(this.host.options(), 0.45 + this.power);
                }
                pointer.pressed = false;
                if (event.pointerType !== "mouse") {
                    pointer.inside = false;
                }
            },
            leave: () => {
                pointer.inside = false;
                pointer.pressed = false;
            },
            contextLost: (event) => {
                event.preventDefault();
                this.dead = true;
                cancelAnimationFrame(this.rafHandle);
                this.rafHandle = 0;
            },
            contextRestored: () => this.host.rebuild(),
            visibility: () => {
                this.tabShown = document.visibilityState !== "hidden";
                this.wake();
            },
        };
        const passive = { passive: true };
        const bindings = [
            [window, "pointermove", handlers.move, passive],
            [window, "pointerdown", handlers.press, passive],
            [window, "pointerup", handlers.release, passive],
            [window, "pointercancel", handlers.release, passive],
            [document.documentElement, "pointerleave", handlers.leave],
            [this.canvas, "webglcontextlost", handlers.contextLost],
            [this.canvas, "webglcontextrestored", handlers.contextRestored],
            [document, "visibilitychange", handlers.visibility],
        ];
        for (const [target, type, handler, flags] of bindings) {
            target.addEventListener(type, handler, flags);
        }
        this.bindings = bindings;

        this.sizeWatch = new ResizeObserver(() => {
            this.requestFit();
            this.wake();
        });
        this.sizeWatch.observe(this.box);
        this.viewWatch = new IntersectionObserver((entries) => {
            this.onScreen = entries.some((entry) => entry.isIntersecting);
            this.wake();
        });
        this.viewWatch.observe(this.box);
    }

    destroy() {
        cancelAnimationFrame(this.rafHandle);
        this.sizeWatch.disconnect();
        this.viewWatch.disconnect();
        for (const [target, type, handler] of this.bindings) {
            target.removeEventListener(type, handler);
        }
        const gl = this.gl;
        if (gl.isContextLost()) {
            return;
        }
        gl.deleteBuffer(this.quadBuffer);
        gl.deleteBuffer(this.stateBuffer);
        gl.deleteBuffer(this.randBuffer);
        gl.deleteTexture(this.rampTexture);
        gl.deleteVertexArray(this.vao);
        if (!this.canvas.isConnected) {
            const loseExt = gl.getExtension("WEBGL_lose_context");
            if (loseExt) {
                loseExt.loseContext();
            }
        } else if (!this.dead) {
            disposeProgram(gl, this.parallelExt, this.pending);
        }
    }
}

/**
 * Orbit Field background (WebGL2, instanced particles gathering in a ring
 * around the pointer). OWL adaptation of React Bits' "Antigravity".
 */
export class OrbitField extends Component {
    static template = "sk_aurora_theme.OrbitField";
    static props = {
        total: { type: Number, optional: true },
        pullRadius: { type: Number, optional: true },
        haloRadius: { type: Number, optional: true },
        rippleRate: { type: Number, optional: true },
        rippleHeight: { type: Number, optional: true },
        rippleLobes: { type: Number, optional: true },
        dotScale: { type: Number, optional: true },
        chaseRate: { type: Number, optional: true },
        tint: { type: String, optional: true },
        tints: { type: Array, optional: true },
        tintPattern: { type: String, optional: true },
        tintDrift: { type: Number, optional: true },
        selfDrive: { type: Boolean, optional: true },
        dotJitter: { type: Number, optional: true },
        spinRate: { type: Number, optional: true },
        depthStrength: { type: Number, optional: true },
        throbRate: { type: Number, optional: true },
        dotShape: { type: String, optional: true },
        haloFocus: { type: Number, optional: true },
        idleGlow: { type: Number, optional: true },
        followPointer: { type: Boolean, optional: true },
        tapBlast: { type: Boolean, optional: true },
        entryAnim: { type: Boolean, optional: true },
        bright: { type: Boolean, optional: true },
        dotAlpha: { type: Number, optional: true },
        maxPixelRatio: { type: Number, optional: true },
        onNoWebgl: { type: Function, optional: true },
    };
    static defaultProps = {
        total: 1500,
        pullRadius: 9,
        haloRadius: 7,
        rippleRate: 0.4,
        rippleHeight: 1,
        rippleLobes: 3,
        dotScale: 0.9,
        chaseRate: 0.05,
        tints: BASE_TINTS,
        tintPattern: "conic",
        tintDrift: 0.05,
        selfDrive: true,
        dotJitter: 1,
        spinRate: 0,
        depthStrength: 1,
        throbRate: 3,
        dotShape: "capsule",
        haloFocus: 10,
        idleGlow: 0.25,
        followPointer: true,
        tapBlast: true,
        entryAnim: true,
        bright: false,
        dotAlpha: 1,
        maxPixelRatio: 2,
    };

    setup() {
        this.boxRef = useRef("box");
        this.canvasRef = useRef("canvas");
        this.options = normalizeOptions(this.props);
        this.runs = 0;
        this.engine = null;

        onWillUpdateProps((next) => {
            this.options = normalizeOptions({ ...OrbitField.defaultProps, ...next });
        });
        onMounted(() => this.launch());
        // new props: measure again and restart the loop if it was idle
        onPatched(() => this.engine?.requestFit());
        onWillUnmount(() => this.shutdown());
    }

    launch() {
        const box = this.boxRef.el;
        const canvas = this.canvasRef.el;
        if (!box || !canvas) {
            return;
        }
        const engine = new OrbitEngine(box, canvas, {
            options: () => this.options,
            firstRun: this.runs === 0,
            fail: () => this.props.onNoWebgl?.(),
            rebuild: () => this.relaunch(),
        });
        if (engine.init()) {
            this.engine = engine;
        } else {
            this.props.onNoWebgl?.();
        }
    }

    /** After a restored WebGL context every resource is created again. */
    relaunch() {
        this.shutdown();
        this.runs++;
        this.launch();
    }

    shutdown() {
        if (this.engine) {
            this.engine.destroy();
            this.engine = null;
        }
    }
}
