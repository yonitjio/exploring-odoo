/**
 * Systray button "Edit view": only shown while a form view is displayed.
 *
 * It copies what the editor needs from the current action controller into
 * `veState` and opens the editor (see dnd_view_editor.js).
 */

import { Component, onMounted, proxy, useListener, useProps } from "@odoo/owl";
import { router } from "@web/core/browser/router";
import { registry } from "@web/core/registry";
import { useService } from "@web/core/utils/hooks";

import { veState } from "./editor_state";

export class EditViewSystray extends Component {
    static template = "cheat_dnd.EditViewSystray";

    props = useProps();

    setup() {
        this.action = useService("action");
        this.state = proxy({ visible: false });
        const refresh = () => {
            this.state.visible = !!this.currentFormController();
        };
        onMounted(refresh);
        useListener(this.env.bus, "ACTION_MANAGER:UI-UPDATED", refresh);
    }

    /** The controller of the displayed action, when it shows a form view. */
    currentFormController() {
        const controller = this.action.currentController;
        const props = controller && controller.props;
        return props && props.type === "form" && props.resModel ? controller : null;
    }

    openEditor() {
        const controller = this.currentFormController();
        if (!controller) {
            return;
        }
        const props = controller.props;
        // The form view the action uses, when the props do not say it.
        const formView = ((controller.action && controller.action.views) || []).find(
            (view) => view[1] === "form"
        );
        // The router knows the record displayed now (the pager may have moved).
        const routerResId = router.current && router.current.resId;
        Object.assign(veState, {
            resModel: props.resModel,
            resId: Number.isInteger(routerResId) ? routerResId : props.resId || false,
            viewId: props.viewId || (formView && formView[0]) || false,
            context: { ...(props.context || (controller.action && controller.action.context) || {}) },
            open: true,
        });
    }
}

registry
    .category("systray")
    .add("cheat_dnd.EditViewSystray", { Component: EditViewSystray }, { sequence: 5 });
