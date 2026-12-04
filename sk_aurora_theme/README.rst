================
SK Aurora Theme
================

.. image:: static/description/banner.gif
   :alt: SK Aurora Theme

Interactive particle backgrounds for the Odoo login, sign-up, password
reset and database pages, an optional branded login layout and a matching
backend theme (light or dark), all configured from one settings form.

* Odoo version: 19.0
* Depends on: ``web``
* License: LGPL-3
* Author: Softkul Technology

.. contents::
   :local:

Features
========

* **Orbit Field (WebGL2)**: GPU-instanced particles that gather in a ring
  around the pointer, with click-and-hold "charge" and release burst.
* **Drifting Mesh (Canvas 2D)**: dots linked by lines. It is selectable as
  the effect and is used automatically when WebGL2 is unavailable.
* **Themes**: Plain White, Gentle Gradient and Dark. Particle colors are
  adjusted for light backgrounds.
* **Branded login pages**: centered or split layout, title, subtitle and
  company logo on login, sign-up and password reset.
* **Backend theme**: gradient or clean top bar, themed buttons, lists,
  kanban cards, forms, dialogs and a complete dark mode. Accent colors are
  adjusted to reach readable contrast (WCAG AA).
* **Database pages**: selector and manager themed when loaded server-wide.
* **Robust**: the background never blocks signing in. Any error falls back
  to defaults. Respects ``prefers-reduced-motion``, pauses in hidden tabs.

Installation
============

1. Put the ``sk_aurora_theme`` folder in an addons path.
2. Restart Odoo, update the apps list and install **SK Aurora Theme**.
3. Optional, to theme the database selector and manager, load the module
   server-wide and restart::

       [options]
       server_wide_modules = base,web,sk_aurora_theme

   or start Odoo with ``--load=base,web,sk_aurora_theme``.

Configuration
=============

Go to **Settings > Aurora Theme** (administrators). The form has four tabs:

General
    *Animated Background* on/off, *Effect* (Orbit Field or Drifting Mesh)
    and *Theme* (Plain White, Gentle Gradient, Dark).

Login Page
    *Default Odoo Login Page* adds only the background. *Custom Login Page*
    enables the branded layout: *Page Layout*, *Title*, *Subtitle* and
    *Show Company Logo*.

Backend
    *Backend Theme* on/off and *Top Bar* style (Gradient or Clean). Reload
    the browser after saving.

Effects
    Colors (three hex colors, mode, speed), particles (shape, count 1 to
    20,000, size, variance, depth, pulse, opacity), field and motion
    (magnet and ring radius, waves, follow speed, field strength, ambient,
    rotation), behaviour (auto animate, interactive, click burst, intro)
    and the Drifting Mesh options (max particles 1 to 1,000, speed).

Without a database, the database pages always use the Plain White theme
and the default colors.

Technical overview
==================

=====================================  ==========================================================
Part                                   Location
=====================================  ==========================================================
Settings model ``sk.aurora.settings``  ``models/sk_aurora_settings.py`` (single record
                                       ``sk_aurora_theme.sk_aurora_settings_main``)
Dark bundles switch                    ``models/ir_http.py`` (``color_scheme`` override)
Public settings route                  ``GET /sk_aurora_theme/settings`` (JSON, no cache)
Database pages                         ``controllers/db_pages.py`` (``Database._render_template``)
Login layout                           ``views/signin_templates.xml`` (inherits ``web.login_layout``)
Backend body classes and variables     ``views/desk_templates.xml`` (inherits
                                       ``web.webclient_bootstrap``)
OWL components                         ``static/src/signin/backdrop.js`` (``SigninBackdrop``),
                                       ``static/src/fx/orbit_field.js`` (``OrbitField``),
                                       ``static/src/fx/mesh_drift.js`` (``MeshDrift``)
Shaders and color ramp                 ``static/src/fx/orbit_gl.js``
Styles                                 ``static/src/signin/*.css``, ``static/src/dbpage/*.css``,
                                       ``static/src/desk/*.scss``
=====================================  ==========================================================

CSS classes use the ``o_ska_`` prefix and CSS variables the ``--ska-``
prefix, so nothing changes in Odoo when the background or the backend
theme is turned off.

Troubleshooting
===============

* *Backend unchanged after saving*: reload the browser. Switching to or from
  Dark loads other asset bundles.
* *Console warns about an HTTP error on the settings route*: restart Odoo
  and upgrade the module.
* *Drifting Mesh shown instead of Orbit Field*: the browser has no WebGL2.
* *Only one login theme at a time*: do not combine with another module that
  replaces ``web.login_layout``.

Credits
=======

* Author: Softkul Technology
* Maintainer: Softkul Technology
* The Orbit Field effect is an OWL adaptation of the "Antigravity"
  component of React Bits (https://reactbits.dev).
