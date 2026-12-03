/** @odoo-module **/

import { App, Component, onWillStart, onWillUnmount, useState, whenReady } from "@odoo/owl";
import { getTemplate } from "@web/core/templates";
import { MeshDrift } from "@sk_aurora_theme/fx/mesh_drift";
import { OrbitField } from "@sk_aurora_theme/fx/orbit_field";

const SETTINGS_URL = "/sk_aurora_theme/settings";
const AUTH_CLASS = "o_ska_auth";
const BRIGHT_CLASS = "o_ska_auth--bright";
const SNOW_CLASS = "o_ska_auth--snow";
const MODES = ["snow", "mist", "night"];
const AUTH_FORMS = ".oe_login_form, .oe_signup_form, .oe_reset_password_form";
// written by controllers/db_pages.py on the database pages
const DB_MARKER = "meta[name='sk_aurora_theme.dbpage']";
const HOST_CLASS = "o_ska_stage_host";

function clearBodyClasses() {
    document.body.classList.remove(AUTH_CLASS, BRIGHT_CLASS, SNOW_CLASS);
}

/** Payload embedded by the server in the database pages. */
function embeddedSettings() {
    try {
        return JSON.parse(document.querySelector(DB_MARKER).content) || {};
    } catch {
        return {};
    }
}

/**
 * Settings saved in Settings > Aurora Theme. Any problem resolves to {}:
 * the components then run with their own defaults.
 */
async function loadSettings() {
    const abort = new AbortController();
    const deadline = setTimeout(() => abort.abort(), 2500);
    try {
        // the timestamp defeats any cache between the browser and Odoo
        const reply = await fetch(`${SETTINGS_URL}?_=${Date.now()}`, {
            signal: abort.signal,
            credentials: "same-origin",
            cache: "no-store",
            headers: { Accept: "application/json" },
        });
        if (!reply.ok) {
            console.warn(
                `sk_aurora_theme: HTTP ${reply.status} on ${SETTINGS_URL}, defaults are used. ` +
                    "Restart Odoo and upgrade the module."
            );
            return {};
        }
        const payload = await reply.json();
        const usable = payload && typeof payload === "object" && Object.keys(payload).length > 0;
        if (!usable) {
            console.warn("sk_aurora_theme: empty settings, defaults are used. See the server log.");
            return {};
        }
        return payload;
    } catch (error) {
        console.warn("sk_aurora_theme: settings unavailable, defaults are used.", error);
        return {};
    } finally {
        clearTimeout(deadline);
    }
}

/**
 * Root of the sign-in background: chooses the effect, sets the page theme
 * and swaps to the Canvas 2D mesh when WebGL2 cannot be used.
 */
export class SigninBackdrop extends Component {
    static template = "sk_aurora_theme.SigninBackdrop";
    static components = { OrbitField, MeshDrift };
    static props = { embedded: { type: Boolean, optional: true } };

    setup() {
        this.settings = this.props.embedded ? embeddedSettings() : {};
        this.state = useState({ on: true, effect: "orbit" });
        this.fallBack = () => {
            this.state.effect = "mesh";
        };

        // paint a theme right away (Plain White unless told otherwise), so
        // the bare page never flashes; skipped when the server already did it
        const serverThemed = document.body.classList.contains(AUTH_CLASS);
        if (this.settings.active !== false && !serverThemed) {
            this.paintBody();
        }

        onWillStart(async () => {
            if (!this.props.embedded) {
                this.settings = await loadSettings();
            }
            this.state.on = this.settings.active !== false;
            this.state.effect = this.settings.effect === "mesh" ? "mesh" : "orbit";
            if (this.state.on) {
                this.paintBody();
            } else {
                clearBodyClasses();
            }
        });
        onWillUnmount(clearBodyClasses);
    }

    get mode() {
        return MODES.includes(this.settings.mode) ? this.settings.mode : "snow";
    }

    get bright() {
        return this.mode !== "night";
    }

    paintBody() {
        const list = document.body.classList;
        list.add(AUTH_CLASS);
        list.toggle(BRIGHT_CLASS, this.bright);
        list.toggle(SNOW_CLASS, this.mode === "snow");
    }

    get orbitProps() {
        return { ...(this.settings.orbit || {}), bright: this.bright, onNoWebgl: this.fallBack };
    }

    get meshProps() {
        return { ...(this.settings.mesh || {}), bright: this.bright };
    }
}

function mountBackdrop() {
    const embedded = Boolean(document.querySelector(DB_MARKER));
    const wanted = embedded || Boolean(document.querySelector(AUTH_FORMS));
    if (!wanted || document.querySelector(`.${HOST_CLASS}`)) {
        return;
    }
    const host = document.createElement("div");
    host.className = HOST_CLASS;
    document.body.prepend(host);

    const app = new App(SigninBackdrop, { getTemplate, env: {}, props: { embedded } });
    app.mount(host).catch((error) => {
        // a failing background must never break signing in
        console.error("sk_aurora_theme: the background could not start", error);
        clearBodyClasses();
        try {
            app.destroy();
        } catch {
            // already torn down
        }
        host.remove();
    });
}

// login, sign up, password reset and database pages only
whenReady(mountBackdrop);
