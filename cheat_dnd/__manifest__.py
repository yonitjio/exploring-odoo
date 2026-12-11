# Cheat Module for DnD — drag-and-drop showcase and view-renderer experiments.
# Frontend-only addon: no Python code, the demo lives in static/src/.
{
    "name": "Cheat Module for DnD",
    "version": "20.0.1.0.0",
    "author": "Yoni Tjio",
    "category": "Customizations",
    "description": """
    Cheat Module for drag and drop demo.
    """,
    "depends": ["web", "cheat_module"],
    "data": [
        'views/cheat_dnd_views.xml',
    ],
    "assets": {
        "web.assets_backend": [
            "cheat_dnd/static/src/variables.scss",
            "cheat_dnd/static/src/**/*",
            ("remove", "cheat_dnd/static/src/**/*.dark.scss"),
        ],
        "web.assets_web_dark": [
            ("before", "cheat_dnd/static/src/variables.scss", "cheat_dnd/static/src/variables.dark.scss"),
            ("remove", "cheat_dnd/static/src/variables.scss"),
            "cheat_dnd/static/src/**/*.dark.scss"
        ],
    },
    "application": False,
    "installable": True,
    "auto_install": False,
    "license": "Other OSI approved licence",
}
