# Copyright 2026 Salman Malik
# License LGPL-3 (https://www.gnu.org/licenses/lgpl).
{
    "name": "Aurora Backend Theme",
    "summary": "Modern Odoo backend theme with light & dark mode, custom colors, "
    "gradient top bar, app menu styling & interactive login pages",
    "version": "19.0.1.0.0",
    "category": "Themes/Backend",
    "license": "LGPL-3",
    "author": "Softkul Technology",
    "support": "softkultechnology@gmail.com",
    "maintainer": "Softkul Technology",
    "images": [
        "static/description/cover.gif",
        "static/description/banner.png",
        "static/description/preview_app_menu.png",
        "static/description/preview_login_custom.png",
        "static/description/preview_login_default.png",
        "static/description/preview_orbit_light.jpg",
        "static/description/preview_orbit_dark.jpg",
        "static/description/preview_mesh.jpg",
    ],
    "depends": ["web"],
    "data": [
        "security/ir.model.access.csv",
        "data/sk_aurora_settings_data.xml",
        "views/sk_aurora_settings_views.xml",
        "views/signin_templates.xml",
        "views/desk_templates.xml",
    ],
    "assets": {
        "web.assets_backend": [
            "sk_aurora_theme/static/src/desk/desk.scss",
        ],
        "web.assets_web_dark": [
            ("before", "web/static/src/scss/primary_variables.scss",
             "sk_aurora_theme/static/src/desk/palette.dark.scss"),
            ("before", "web/static/src/scss/bootstrap_overridden.scss",
             "sk_aurora_theme/static/src/desk/bootstrap.dark.scss"),
        ],
        "web.assets_backend_lazy_dark": [
            ("before", "web/static/src/scss/primary_variables.scss",
             "sk_aurora_theme/static/src/desk/palette.dark.scss"),
            ("before", "web/static/src/scss/bootstrap_overridden.scss",
             "sk_aurora_theme/static/src/desk/bootstrap.dark.scss"),
        ],
        "web.assets_frontend": [
            "sk_aurora_theme/static/src/signin/backdrop.css",
            "sk_aurora_theme/static/src/signin/branded_page.css",
            "sk_aurora_theme/static/src/fx/fx_templates.xml",
            "sk_aurora_theme/static/src/signin/backdrop.xml",
            "sk_aurora_theme/static/src/fx/orbit_gl.js",
            "sk_aurora_theme/static/src/fx/orbit_field.js",
            "sk_aurora_theme/static/src/fx/mesh_drift.js",
            "sk_aurora_theme/static/src/signin/backdrop.js",
        ],
    },
    "application": False,
    "installable": True,
    "auto_install": False,
}
