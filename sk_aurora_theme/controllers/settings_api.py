# Copyright 2026 Salman Malik
# License LGPL-3 (https://www.gnu.org/licenses/lgpl).

import logging

from odoo import http
from odoo.http import request

_log = logging.getLogger(__name__)


class SkAuroraSettingsApi(http.Controller):

    @http.route("/sk_aurora_theme/settings", type="http", auth="public", methods=["GET"])
    def sk_aurora_settings(self, **_params):
        """Read-only settings of the sign-in backdrop.

        Errors never reach the visitor: an empty payload makes the browser
        side use its own defaults, so signing in keeps working.
        """
        payload = {}
        try:
            payload = request.env["sk.aurora.settings"].sudo().sk_public_payload()
        except Exception:
            _log.exception("sk_aurora_theme: the settings could not be read")
        return request.make_json_response(payload, headers=[("Cache-Control", "no-store")])
