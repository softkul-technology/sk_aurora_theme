# Copyright 2026 Salman Malik
# License LGPL-3 (https://www.gnu.org/licenses/lgpl).

import json
import re

from markupsafe import Markup

from odoo.addons.web.controllers.database import Database
from odoo.modules.module import get_manifest

ADDON = "sk_aurora_theme"
STATIC_ROOT = f"/{ADDON}/static/src"

# No database is selected on these pages, so the settings cannot be read:
# they always use the Plain White look with the default colors.
DB_PAGE_PAYLOAD = {
    "mode": "snow",
    "effect": "orbit",
    "orbit": {
        "tints": ["#4285F4", "#F9244F", "#FBBC04"],
        "total": 2200,
        "dotScale": 0.6,
    },
}
DB_PAGE_STYLE = {
    "layout": "duo",
    "body_class": "o_ska_auth o_ska_auth--bright o_ska_auth--snow",
    "style": "--ska-tint-a:#4285F4;--ska-tint-b:#F9244F;--ska-tint-c:#FBBC04",
}
DB_PAGE_TEXTS = {
    True: (
        "Manage your databases",
        "Create, back up, restore, duplicate or delete a database.",
        "Databases",
    ),
    False: (
        "Choose your workspace",
        "Select the database you want to sign in to.",
        "Select a database",
    ),
}

LIST_OPENING = re.compile(
    r'<div class="row">\s*<div class="col-lg-6 offset-lg-3 o_database_list">'
)

# modules of the backdrop, loaded natively through an import map
BACKDROP_MODULES = ("fx/orbit_field", "fx/orbit_gl", "fx/mesh_drift", "signin/backdrop")
STYLESHEETS = ("signin/backdrop.css", "signin/branded_page.css", "dbpage/dbpage.css")


def _asset(path, version):
    # browsers keep static files for a week: the version busts that cache
    return f"{STATIC_ROOT}/{path}?v={version}"


def _backdrop_head(payload):
    """Head tags starting the backdrop on a page rendered without assets.

    The import map gives the Odoo module names used by the sources a real
    URL, so the very same files run here as plain ES modules.
    """
    version = get_manifest(ADDON).get("version", "")
    import_map = {
        "@odoo/owl": _asset("dbpage/owl_bridge.js", version),
        "@web/core/templates": _asset("dbpage/templates_bridge.js", version),
    }
    import_map.update(
        (f"@{ADDON}/{name}", _asset(f"{name}.js", version)) for name in BACKDROP_MODULES
    )
    tags = [
        Markup('<meta name="sk_aurora_theme.dbpage" content="%s"/>') % json.dumps(payload),
        Markup('<meta name="viewport" content="width=device-width, initial-scale=1"/>'),
    ]
    tags += [
        Markup('<link rel="stylesheet" href="%s"/>') % _asset(sheet, version)
        for sheet in STYLESHEETS
    ]
    tags += [
        Markup('<script src="/web/static/lib/owl/owl.js"></script>'),
        Markup('<script type="importmap">%s</script>')
        % Markup(json.dumps({"imports": import_map})),
        Markup('<script type="module">import "@sk_aurora_theme/signin/backdrop";</script>'),
    ]
    return Markup("").join(tags)


def _branded_opening(style, manage):
    """Markup opening the branded layout, in place of the database list's."""
    title, subtitle, caption = DB_PAGE_TEXTS[bool(manage)]
    return str(
        Markup(
            '<div id="o_ska_shell" class="o_ska_shell--%s o_ska_shell--database">'
            '<section class="o_ska_lead">'
            '<div class="o_ska_mark">'
            '<img class="o_ska_logo" src="/web/static/img/logo2.png" alt="Logo"/>'
            "</div>"
            "<h1>%s</h1><p>%s</p>"
            "</section>"
            '<div class="o_ska_panel card o_database_list">'
            '<h2 class="o_ska_caption"><i class="fa fa-database" aria-hidden="true"></i>%s</h2>'
        )
        % (style["layout"], title, subtitle, caption)
    )


class SkAuroraDatabase(Database):
    """Bring the backdrop to the database selector and manager.

    Those pages run without a database: the override is only loaded when
    the addon is part of ``server_wide_modules``.
    """

    def _render_template(self, **values):
        html = str(super()._render_template(**values))
        # every replacement is a no-op if the core markup changes one day
        html = html.replace("</head>", f"{_backdrop_head(DB_PAGE_PAYLOAD)}</head>", 1)
        if not LIST_OPENING.search(html):
            html = html.replace('o_database_list"', 'o_database_list card"', 1)
            return Markup(html)
        opening = _branded_opening(DB_PAGE_STYLE, values.get("manage", True))
        html = LIST_OPENING.sub(lambda _match: opening, html, count=1)
        # classes on <body>: the modals live outside the card and need them too
        body_tag = Markup('<body class="o_ska_dbpage %s" style="%s">') % (
            DB_PAGE_STYLE["body_class"],
            DB_PAGE_STYLE["style"],
        )
        html = html.replace("<body>", body_tag, 1)
        return Markup(html)
