import { onMounted } from "@odoo/owl";
import { patch } from "@web/core/utils/patch";
import { FormController } from "@web/views/form/form_controller";
import { ListController } from "@web/views/list/list_controller";

import { editingState } from "./editor_state";

function markRoot(controller, className) {
    onMounted(() => controller.rootRef()?.classList.add(className));
}

/**
 * Layer 3: the Controller.
 *
 * The ArchParser already removed the actions, but the controllers compute their
 * own flags in `setup()`. This patch closes the remaining entry points and
 * marks the root element, so the stylesheet can neutralize the control panel.
 */
patch(FormController.prototype, {
    setup() {
        super.setup();
        if (!editingState.isEditing) {
            return;
        }
        this.canCreate = false;
        this.canEdit = false;
        markRoot(this, "o_pvr_patched_form");
    },
});

patch(ListController.prototype, {
    setup() {
        super.setup();
        if (!editingState.isEditing) {
            return;
        }
        // No inline edition, no "New" row.
        this.editable = false;
        markRoot(this, "o_pvr_patched_list");
    },
});
