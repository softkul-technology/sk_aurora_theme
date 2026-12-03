/** @odoo-module **/

import { Component, onMounted, onWillUnmount, useRef } from "@odoo/owl";

const FULL_TURN = Math.PI * 2;
const FORM_CONTROLS = "input,button,a,select,textarea,label";
const between = (low, high) => low + Math.random() * (high - low);

/**
 * Drifting Mesh: Canvas 2D dots joined by lines, drawn toward the pointer.
 * Selectable as an effect, and the automatic fallback without WebGL2.
 */
export class MeshDrift extends Component {
    static template = "sk_aurora_theme.MeshDrift";
    static props = {
        area: { type: Number, optional: true },
        cap: { type: Number, optional: true },
        joinDistance: { type: Number, optional: true },
        reach: { type: Number, optional: true },
        pace: { type: Number, optional: true },
        bright: { type: Boolean, optional: true },
    };
    static defaultProps = {
        area: 9000, // CSS px² of screen per dot: lower means more dots
        cap: 180,
        joinDistance: 130,
        reach: 220,
        pace: 1,
        bright: false,
    };

    setup() {
        this.canvasRef = useRef("canvas");
        this.dots = [];
        this.blobs = [];
        this.waves = [];
        this.screen = { w: 0, h: 0 };
        this.cursor = { x: 0, y: 0 };
        this.cursorMovedAt = -1e9; // nobody moved the pointer yet
        this.magnet = null;
        this.loopId = null;
        this.prevStamp = 0;
        this.rebuildTimer = null;
        this.calm = Boolean(
            window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches
        );
        this.tick = (stamp) => this.onFrame(stamp);
        this.listeners = this.makeListeners();

        onMounted(() => {
            this.pen = this.canvasRef.el.getContext("2d");
            if (!this.pen) {
                return;
            }
            this.toggleListeners(true);
            this.populate();
            this.resume();
        });
        onWillUnmount(() => {
            this.pause();
            clearTimeout(this.rebuildTimer);
            this.toggleListeners(false);
        });
    }

    makeListeners() {
        const track = (x, y) => {
            this.cursor.x = x;
            this.cursor.y = y;
            this.cursorMovedAt = performance.now();
        };
        const passive = { passive: true };
        return [
            [window, "mousemove", (ev) => track(ev.clientX, ev.clientY), passive],
            [
                window,
                "touchmove",
                (ev) => {
                    const touch = ev.touches[0];
                    if (touch) {
                        track(touch.clientX, touch.clientY);
                    }
                },
                passive,
            ],
            [window, "mousedown", (ev) => this.spawnWave(ev), passive],
            [window, "touchstart", (ev) => this.spawnWave(ev), passive],
            [
                window,
                "resize",
                () => {
                    clearTimeout(this.rebuildTimer);
                    this.rebuildTimer = setTimeout(() => this.populate(), 150);
                },
            ],
            [
                document,
                "mouseleave",
                () => {
                    this.cursorMovedAt = -1e9;
                },
            ],
            [document, "visibilitychange", () => (document.hidden ? this.pause() : this.resume())],
        ];
    }

    toggleListeners(on) {
        for (const [target, type, handler, flags] of this.listeners) {
            if (on) {
                target.addEventListener(type, handler, flags);
            } else {
                target.removeEventListener(type, handler);
            }
        }
    }

    spawnWave(ev) {
        const target = ev.target;
        if (target && target.closest && target.closest(FORM_CONTROLS)) {
            return;
        }
        const origin = ev.touches ? ev.touches[0] : ev;
        if (origin) {
            this.waves.push({ x: origin.clientX, y: origin.clientY, radius: 0, limit: 340 });
        }
    }

    resume() {
        if (this.loopId || this.calm || !this.pen) {
            return;
        }
        this.prevStamp = 0;
        this.loopId = requestAnimationFrame(this.tick);
    }

    pause() {
        if (this.loopId) {
            cancelAnimationFrame(this.loopId);
            this.loopId = null;
        }
    }

    /** Sizes the canvas and creates the dots and background blobs. */
    populate() {
        const canvas = this.canvasRef.el;
        const ratio = Math.min(window.devicePixelRatio || 1, 2);
        const w = window.innerWidth;
        const h = window.innerHeight;
        canvas.width = w * ratio;
        canvas.height = h * ratio;
        this.pen.setTransform(ratio, 0, 0, ratio, 0, 0);
        this.screen = { w, h };

        const wanted = Math.floor((w * h) / this.props.area);
        const amount = Math.max(40, Math.min(this.props.cap, wanted));
        this.dots = Array.from({ length: amount }, () => {
            const heading = between(0, FULL_TURN);
            const cruise = between(0.25, 0.9);
            const baseHue = between(195, 285);
            const x = between(0, w);
            const y = between(0, h);
            const size = between(1, 2.6);
            const seed = between(0, FULL_TURN);
            return {
                x,
                y,
                vx: Math.cos(heading) * cruise,
                vy: Math.sin(heading) * cruise,
                heading,
                cruise,
                size,
                baseHue,
                hue: baseHue,
                seed,
            };
        });

        this.blobs = Array.from({ length: 5 }, () => {
            const x = between(0, w);
            const y = between(0, h);
            const radius = between(160, 320);
            const vx = between(-0.25, 0.25);
            const vy = between(-0.2, 0.2);
            const hue = between(205, 290);
            const seed = between(0, FULL_TURN);
            return { x, y, radius, vx, vy, hue, seed };
        });

        if (this.calm) {
            // reduced motion: a single still picture
            this.magnet = null;
            this.draw(0);
        }
    }

    onFrame(stamp) {
        const dt = this.prevStamp ? Math.min((stamp - this.prevStamp) / 16.67, 3) : 1;
        this.prevStamp = stamp;
        this.update(stamp, dt);
        this.draw(stamp);
        this.loopId = requestAnimationFrame(this.tick);
    }

    /** Point attracting the dots: the pointer, or a wandering point when idle. */
    magnetAt(stamp) {
        if (stamp - this.cursorMovedAt < 2500) {
            return { x: this.cursor.x, y: this.cursor.y, weight: 1 };
        }
        const { w, h } = this.screen;
        return {
            x: w * 0.5 + Math.sin(stamp * 0.0004) * w * 0.35,
            y: h * 0.5 + Math.sin(stamp * 0.00063 + 1) * h * 0.3,
            weight: 0.6,
        };
    }

    update(stamp, dt) {
        const { w, h } = this.screen;
        const reach = this.props.reach;
        const pace = this.props.pace;
        const magnet = (this.magnet = this.magnetAt(stamp));

        this.waves = this.waves.filter((wave) => {
            wave.radius += 9 * dt;
            return wave.radius <= wave.limit;
        });

        for (const blob of this.blobs) {
            blob.x += blob.vx * dt;
            blob.y += blob.vy * dt;
            blob.x = wrapAround(blob.x, -blob.radius, w + blob.radius);
            blob.y = wrapAround(blob.y, -blob.radius, h + blob.radius);
        }

        for (const dot of this.dots) {
            // wandering heading, eased into the velocity
            dot.heading += Math.sin(stamp * 0.0007 + dot.seed + dot.y * 0.004) * 0.03 * dt;
            const aimX = Math.cos(dot.heading) * dot.cruise * pace;
            const aimY = Math.sin(dot.heading) * dot.cruise * pace;
            dot.vx += (aimX - dot.vx) * 0.04 * dt;
            dot.vy += (aimY - dot.vy) * 0.04 * dt;

            const toX = magnet.x - dot.x;
            const toY = magnet.y - dot.y;
            const gap = Math.sqrt(toX * toX + toY * toY) || 1;
            if (gap < reach) {
                const pull = (1 - gap / reach) * magnet.weight;
                if (gap < 70) {
                    // too close: pushed away
                    dot.vx -= (toX / gap) * pull * 0.18 * dt;
                    dot.vy -= (toY / gap) * pull * 0.18 * dt;
                } else {
                    // attracted, with a swirl
                    dot.vx += ((toX / gap) * 0.03 + (-toY / gap) * 0.06) * pull * dt;
                    dot.vy += ((toY / gap) * 0.03 + (toX / gap) * 0.06) * pull * dt;
                }
            }

            for (const wave of this.waves) {
                const fromX = dot.x - wave.x;
                const fromY = dot.y - wave.y;
                const away = Math.sqrt(fromX * fromX + fromY * fromY) || 1;
                const front = Math.abs(away - wave.radius);
                if (front < 40) {
                    const push = (1 - front / 40) * (1 - wave.radius / wave.limit) * 1.8;
                    dot.vx += (fromX / away) * push * dt;
                    dot.vy += (fromY / away) * push * dt;
                }
            }

            const speedSq = dot.vx * dot.vx + dot.vy * dot.vy;
            if (speedSq > 36) {
                const cut = 6 / Math.sqrt(speedSq);
                dot.vx *= cut;
                dot.vy *= cut;
            }

            dot.x = wrapAround(dot.x + dot.vx * dt, -20, w + 20);
            dot.y = wrapAround(dot.y + dot.vy * dt, -20, h + 20);
            dot.hue = dot.baseHue + Math.sin(stamp * 0.0005 + dot.seed) * 20;
        }
    }

    draw(stamp) {
        const pen = this.pen;
        const { w, h } = this.screen;
        const { joinDistance, reach, bright } = this.props;
        const dots = this.dots;
        // darker tones on a bright page, so the mesh stays visible
        const lineTone = bright ? 45 : 70;
        const coreTone = bright ? 48 : 75;
        const glowTone = bright ? 50 : 65;
        pen.clearRect(0, 0, w, h);

        pen.globalCompositeOperation = bright ? "source-over" : "lighter";
        for (const blob of this.blobs) {
            const hue = blob.hue + Math.sin(stamp * 0.0002 + blob.seed) * 25;
            const shade = pen.createRadialGradient(blob.x, blob.y, 0, blob.x, blob.y, blob.radius);
            shade.addColorStop(0, `hsla(${hue},85%,60%,${bright ? 0.1 : 0.16})`);
            shade.addColorStop(1, `hsla(${hue},85%,60%,0)`);
            fillDisc(pen, shade, blob.x, blob.y, blob.radius);
        }
        pen.globalCompositeOperation = "source-over";

        pen.lineWidth = 1;
        const joinSq = joinDistance * joinDistance;
        dots.forEach((first, index) => {
            for (let other = index + 1; other < dots.length; other++) {
                const second = dots[other];
                const dx = first.x - second.x;
                const dy = first.y - second.y;
                const distSq = dx * dx + dy * dy;
                if (distSq < joinSq) {
                    const alpha = (1 - Math.sqrt(distSq) / joinDistance) * 0.45;
                    const hue = (first.hue + second.hue) / 2;
                    strokeLine(pen, `hsla(${hue},80%,${lineTone}%,${alpha})`, first, second);
                }
            }
        });

        const magnet = this.magnet;
        if (magnet) {
            const span = reach * 1.1;
            for (const dot of dots) {
                const dx = magnet.x - dot.x;
                const dy = magnet.y - dot.y;
                const gap = Math.sqrt(dx * dx + dy * dy);
                if (gap < span) {
                    const alpha = (1 - gap / span) * 0.7 * magnet.weight;
                    strokeLine(pen, `hsla(220,90%,${lineTone}%,${alpha})`, magnet, dot);
                }
            }
            const glow = pen.createRadialGradient(magnet.x, magnet.y, 0, magnet.x, magnet.y, 40);
            glow.addColorStop(0, `hsla(220,95%,${lineTone}%,${0.35 * magnet.weight})`);
            glow.addColorStop(1, `hsla(220,95%,${lineTone}%,0)`);
            fillDisc(pen, glow, magnet.x, magnet.y, 40);
        }

        for (const dot of dots) {
            fillDisc(pen, `hsla(${dot.hue},85%,${glowTone}%,0.12)`, dot.x, dot.y, dot.size * 4);
            fillDisc(pen, `hsla(${dot.hue},90%,${coreTone}%,0.9)`, dot.x, dot.y, dot.size);
        }

        pen.lineWidth = 1.5;
        for (const wave of this.waves) {
            pen.strokeStyle = `hsla(220,95%,${lineTone}%,${(1 - wave.radius / wave.limit) * 0.5})`;
            pen.beginPath();
            pen.arc(wave.x, wave.y, wave.radius, 0, FULL_TURN);
            pen.stroke();
        }
    }
}

/** Past one edge, reappear at the other one. */
function wrapAround(value, low, high) {
    if (value < low) {
        return high;
    }
    if (value > high) {
        return low;
    }
    return value;
}

function fillDisc(pen, style, x, y, radius) {
    pen.fillStyle = style;
    pen.beginPath();
    pen.arc(x, y, radius, 0, FULL_TURN);
    pen.fill();
}

function strokeLine(pen, style, from, to) {
    pen.strokeStyle = style;
    pen.beginPath();
    pen.moveTo(from.x, from.y);
    pen.lineTo(to.x, to.y);
    pen.stroke();
}
