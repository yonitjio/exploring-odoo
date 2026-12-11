import { patch } from "@web/core/utils/patch";
import { FormArchParser } from "@web/views/form/form_arch_parser";
import { ListArchParser } from "@web/views/list/list_arch_parser";

import { editingState } from "./editor_state";

/**
 * Layer 1: the ArchParser.
 *
 * Odoo decides which actions a view offers in `parse()`. The returned
 * `activeActions` object drives the form mode (readonly or edit), the control
 * panel buttons and the list edition. Setting every action to false is the
 * cleanest way to force a strict read-only view: the renderer itself is not
 * lied to, it simply receives a view without actions.
 */
function freezeActiveActions(archInfo) {
    if (!archInfo || !archInfo.activeActions) {
        return;
    }
    for (const key of Object.keys(archInfo.activeActions)) {
        archInfo.activeActions[key] = false;
    }
}

patch(FormArchParser.prototype, {
    parse(xmlDoc, models, modelName) {
        const archInfo = super.parse(xmlDoc, models, modelName);
        if (editingState.isEditing) {
            freezeActiveActions(archInfo);
        }
        return archInfo;
    },
});

patch(ListArchParser.prototype, {
    parse(xmlDoc, models, modelName) {
        const archInfo = super.parse(xmlDoc, models, modelName);
        if (editingState.isEditing) {
            freezeActiveActions(archInfo);
        }
        return archInfo;
    },
});
