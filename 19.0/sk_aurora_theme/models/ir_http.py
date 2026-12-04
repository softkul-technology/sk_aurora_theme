# Copyright 2026 Salman Malik
# License LGPL-3 (https://www.gnu.org/licenses/lgpl).

from odoo import models
from odoo.http import request

SCHEME_COOKIE = "color_scheme"


class IrHttp(models.AbstractModel):
    _inherit = "ir.http"

    def color_scheme(self):
        """Switch the web client to its dark bundles for the Night palette."""
        desk = self.env["sk.aurora.settings"].sk_desk_context()
        return "dark" if desk and desk["dark"] else super().color_scheme()

    def webclient_rendering_context(self):
        values = super().webclient_rendering_context()
        # graph colors and a few other widgets follow this cookie
        wanted = values["color_scheme"]
        current = request.httprequest.cookies.get(SCHEME_COOKIE, "light")
        if current != wanted:
            request.future_response.set_cookie(SCHEME_COOKIE, wanted)
        return values
