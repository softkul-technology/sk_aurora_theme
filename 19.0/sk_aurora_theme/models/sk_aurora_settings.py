# Copyright 2026 Salman Malik
# License LGPL-3 (https://www.gnu.org/licenses/lgpl).

import re

from odoo import api, fields, models
from odoo.exceptions import ValidationError

TINT_PATTERN = re.compile(r"^#(?:[0-9a-fA-F]{3}){1,2}$")
FALLBACK_TINTS = ("#4285F4", "#F9244F", "#FBBC04")
# surfaces of the web client, the accents must stay legible on them
SURFACE_DAY = "#FFFFFF"
SURFACE_NIGHT = "#141A30"
MIN_CONTRAST = 4.6


def _channels(code):
    """'#abc' / '#aabbcc' -> (r, g, b) integers."""
    digits = code.lstrip("#")
    if len(digits) == 3:
        digits = "".join(digit + digit for digit in digits)
    return int(digits[0:2], 16), int(digits[2:4], 16), int(digits[4:6], 16)


def _luma(channels):
    """Relative luminance, as defined by WCAG 2."""
    weights = (0.2126, 0.7152, 0.0722)
    total = 0.0
    for weight, value in zip(weights, channels):
        unit = value / 255
        linear = unit / 12.92 if value <= 10 else ((unit + 0.055) / 1.055) ** 2.4
        total += weight * linear
    return total


def _legible(code, surface, pull_to):
    """Move ``code`` toward ``pull_to`` by 5% steps until it reaches the
    minimal contrast ratio against ``surface``."""
    start = _channels(code)
    goal = _channels(pull_to)
    surface_luma = _luma(_channels(surface))
    mixed = start
    for step in range(21):
        mixed = tuple(round(a + (b - a) * step / 20) for a, b in zip(start, goal))
        bright = max(_luma(mixed), surface_luma)
        dim = min(_luma(mixed), surface_luma)
        if (bright + 0.05) / (dim + 0.05) >= MIN_CONTRAST:
            break
    return "#{:02x}{:02x}{:02x}".format(*mixed)


class SkAuroraSettings(models.Model):
    _name = "sk.aurora.settings"
    _description = "Aurora Theme Settings"

    name = fields.Char(default="Aurora Theme", required=True)
    bg_active = fields.Boolean(string="Animated Background", default=True)
    effect_type = fields.Selection(
        selection=[
            ("orbit", "Orbit Field (WebGL)"),
            ("mesh", "Drifting Mesh (Canvas 2D)"),
        ],
        string="Effect",
        required=True,
        default="orbit",
        help="Orbit Field requires WebGL2. Browsers without it get the "
        "Drifting Mesh instead, without any configuration.",
    )
    palette_mode = fields.Selection(
        selection=[
            ("snow", "Light - Plain White"),
            ("mist", "Light - Gentle Gradient"),
            ("night", "Dark"),
        ],
        string="Theme",
        required=True,
        default="snow",
        help="Plain White: a flat white page.\n"
        "Gentle Gradient: a light page with a soft gradient.\n"
        "Dark: a dark page with a dark card.\n"
        "With both light options the Orbit Field adapts its colors to a "
        "bright background.",
    )

    # Orbit Field - tints
    tint_a = fields.Char(string="Color 1", default="#4285F4")
    tint_b = fields.Char(string="Color 2", default="#F9244F")
    tint_c = fields.Char(string="Color 3", default="#FBBC04")
    tint_pattern = fields.Selection(
        selection=[("conic", "Conic"), ("radial", "Radial"), ("random", "Random")],
        string="Color Mode",
        required=True,
        default="conic",
    )
    tint_drift = fields.Float(string="Color Speed", default=0.05)

    # Orbit Field - dots
    dot_shape = fields.Selection(
        selection=[
            ("capsule", "Capsule"),
            ("sphere", "Sphere"),
            ("box", "Box"),
            ("tetrahedron", "Tetrahedron"),
        ],
        string="Particle Shape",
        required=True,
        default="capsule",
    )
    dot_total = fields.Integer(string="Particle Count", default=2200)
    dot_scale = fields.Float(string="Particle Size", default=0.6)
    dot_jitter = fields.Float(string="Particle Variance", default=1.0)
    depth_strength = fields.Float(string="Depth Factor", default=1.0)
    throb_rate = fields.Float(string="Pulse Speed", default=3.0)
    dot_alpha = fields.Float(string="Opacity", default=1.0)

    # Orbit Field - motion
    pull_radius = fields.Float(string="Magnet Radius", default=9.0)
    halo_radius = fields.Float(string="Ring Radius", default=7.0)
    ripple_rate = fields.Float(string="Wave Speed", default=0.4)
    ripple_height = fields.Float(string="Wave Amplitude", default=1.0)
    ripple_lobes = fields.Integer(string="Wave Count", default=3)
    chase_rate = fields.Float(string="Follow Speed", default=0.05)
    halo_focus = fields.Float(string="Field Strength", default=10.0)
    idle_glow = fields.Float(string="Ambient", default=0.25)
    spin_rate = fields.Float(string="Rotation Speed", default=0.0)

    # Orbit Field - behaviour
    self_drive = fields.Boolean(
        string="Auto Animate",
        default=True,
        help="Keep moving by itself while the pointer does not move.",
    )
    follow_pointer = fields.Boolean(string="Interactive", default=True)
    tap_blast = fields.Boolean(string="Click Burst", default=True)
    entry_anim = fields.Boolean(string="Intro Animation", default=True)

    # Drifting Mesh
    mesh_limit = fields.Integer(string="Max Particles", default=180)
    mesh_pace = fields.Float(string="Speed", default=1.0)

    # Sign-in pages
    signin_mode = fields.Selection(
        selection=[("stock", "Default Odoo Login Page"), ("branded", "Custom Login Page")],
        string="Login Page",
        required=True,
        default="stock",
    )
    signin_layout = fields.Selection(
        selection=[("single", "Centered Card"), ("duo", "Text Left, Card Right")],
        string="Page Layout",
        required=True,
        default="duo",
    )
    signin_headline = fields.Char(string="Title", default="Welcome back")
    signin_tagline = fields.Text(
        string="Subtitle", default="Sign in to continue to your workspace."
    )
    signin_logo = fields.Boolean(string="Show Company Logo", default=True)

    # Web client
    desk_theme = fields.Boolean(
        string="Backend Theme",
        default=True,
        help="Apply the theme and the colors of the sign-in pages to the backend too.",
    )
    desk_topbar = fields.Selection(
        selection=[("blend", "Gradient"), ("plain", "Clean")],
        string="Top Bar",
        required=True,
        default="blend",
        help="Gradient: filled with the colors of the sign-in button.\n"
        "Clean: neutral bar underlined with the colors.",
    )

    # ------------------------------------------------------------------
    # Constraints
    # ------------------------------------------------------------------
    @api.constrains("tint_a", "tint_b", "tint_c")
    def _sk_check_tints(self):
        for settings in self:
            bad = [
                tint
                for tint in settings._sk_raw_tints()
                if tint and not TINT_PATTERN.match(tint.strip())
            ]
            if bad:
                raise ValidationError(
                    self.env._("Colors must be hex values such as #5227FF.")
                )

    @api.constrains("dot_total", "mesh_limit")
    def _sk_check_amounts(self):
        limits = (
            ("dot_total", 20000, "Particle Count must be between 1 and 20000."),
            ("mesh_limit", 1000, "Max Particles must be between 1 and 1000."),
        )
        for settings in self:
            for field_name, ceiling, message in limits:
                if not 1 <= settings[field_name] <= ceiling:
                    raise ValidationError(self.env._(message))

    # ------------------------------------------------------------------
    # Helpers
    # ------------------------------------------------------------------
    def _sk_raw_tints(self):
        return (self.tint_a, self.tint_b, self.tint_c)

    def _sk_clean_tints(self):
        """Filled colors only, stripped (they are validated hex values)."""
        return [tint.strip() for tint in self._sk_raw_tints() if tint and tint.strip()]

    @api.model
    def _sk_record(self):
        main = self.env.ref("sk_aurora_theme.sk_aurora_settings_main", raise_if_not_found=False)
        if main and main.exists():
            return main
        return self.search([], limit=1)

    def _sk_page_style(self):
        """Inline variables and body classes shared by the branded pages."""
        self.ensure_one()
        declarations = [
            f"--ska-tint-{letter}:{tint.strip()}"
            for letter, tint in zip("abc", self._sk_raw_tints())
            if tint and tint.strip()
        ]
        classes = []
        if self.bg_active:
            classes.append("o_ska_auth")
            if self.palette_mode != "night":
                classes.append("o_ska_auth--bright")
            if self.palette_mode == "snow":
                classes.append("o_ska_auth--snow")
        return {
            "style": ";".join(declarations),
            "body_class": " ".join(classes),
            "layout": self.signin_layout,
        }

    def _sk_serialize(self):
        """Shape expected by the OWL backdrop (see static/src/signin)."""
        self.ensure_one()
        orbit = {
            "total": self.dot_total,
            "pullRadius": self.pull_radius,
            "haloRadius": self.halo_radius,
            "rippleRate": self.ripple_rate,
            "rippleHeight": self.ripple_height,
            "rippleLobes": self.ripple_lobes,
            "dotScale": self.dot_scale,
            "chaseRate": self.chase_rate,
            "tintPattern": self.tint_pattern,
            "tintDrift": self.tint_drift,
            "selfDrive": self.self_drive,
            "dotJitter": self.dot_jitter,
            "spinRate": self.spin_rate,
            "depthStrength": self.depth_strength,
            "throbRate": self.throb_rate,
            "dotShape": self.dot_shape,
            "haloFocus": self.halo_focus,
            "idleGlow": self.idle_glow,
            "followPointer": self.follow_pointer,
            "tapBlast": self.tap_blast,
            "entryAnim": self.entry_anim,
            "dotAlpha": self.dot_alpha,
        }
        tints = self._sk_clean_tints()
        if tints:
            orbit["tints"] = tints
        return {
            "active": self.bg_active,
            "effect": self.effect_type,
            "mode": self.palette_mode,
            "orbit": orbit,
            "mesh": {"cap": self.mesh_limit, "pace": self.mesh_pace},
        }

    # ------------------------------------------------------------------
    # Public API (controllers, QWeb, ir.http)
    # ------------------------------------------------------------------
    @api.model
    def sk_public_payload(self):
        settings = self._sk_record()
        return settings._sk_serialize() if settings else {}

    @api.model
    def sk_signin_context(self):
        """Values of the branded sign-in pages, False for Odoo's own pages."""
        settings = self.sudo()._sk_record()
        if not settings or settings.signin_mode != "branded":
            return False
        values = settings._sk_page_style()
        values.update(
            company=self.env.company.sudo().name,
            title=settings.signin_headline,
            subtitle=settings.signin_tagline,
            show_logo=settings.signin_logo,
        )
        return values

    @api.model
    def sk_desk_context(self):
        """Values of the backend theme, False for the standard web client."""
        settings = self.sudo()._sk_record()
        if not settings or not settings.desk_theme:
            return False
        night = settings.palette_mode == "night"
        tint_a, tint_b, tint_c = (
            (tint or "").strip() or fallback
            for tint, fallback in zip(settings._sk_raw_tints(), FALLBACK_TINTS)
        )
        if night:
            href = _legible(tint_a, SURFACE_NIGHT, "#FFFFFF")
        else:
            href = _legible(tint_a, SURFACE_DAY, "#000000")
        css_vars = (
            ("--ska-tint-a", tint_a),
            ("--ska-tint-b", tint_b),
            ("--ska-tint-c", tint_c),
            # fills behind white labels
            ("--ska-key", _legible(tint_a, "#FFFFFF", "#000000")),
            ("--ska-key-alt", _legible(tint_b, "#FFFFFF", "#000000")),
            # text colored on the page itself
            ("--ska-href", href),
        )
        return {
            "dark": night,
            "body_class": "o_ska_desk o_ska_desk--%s o_ska_bar--%s"
            % (settings.palette_mode, settings.desk_topbar),
            "css": ":root{%s}" % ";".join("%s:%s" % pair for pair in css_vars),
        }
