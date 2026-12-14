import { Component, useProps } from "@odoo/owl";
import { registry } from "@web/core/registry";
import { ViewEditor } from "./view_editor";
import { veState } from "./editor_state";

/**
 * Mounted through `main_components`: it lives above the web client, and only
 * renders the editor while `veState.open` is true. Closing unmounts the editor
 * and its architecture copy, so the original view is untouched.
 */
export class ViewEditorHost extends Component {
    static template = "cheat_dnd.ViewEditorHost";
    static components = { ViewEditor };

    props = useProps();

    get ve() {
        return veState;
    }
}

registry.category("main_components").add("cheat_dnd.ViewEditorHost", {
    Component: ViewEditorHost,
});