import { Component, onWillDestroy, onWillStart, proxy, toRaw, useProps } from "@odoo/owl";
import { registry } from "@web/core/registry";
import { useService } from "@web/core/utils/hooks";
import { View } from "@web/views/view";

import { editorState, editingState } from "./editor_state";

const MODELS = [
    { model: "cheat.basic", label: "Cheat Basic" },
    { model: "cheat.relation.main", label: "Cheat Relation" },
    { model: "res.partner", label: "Contacts" },
];

const VIEW_TYPES = [
    { type: "form", label: "Form" },
    { type: "list", label: "List" },
];

/**
 * Client action of the demonstration.
 *
 * It renders a real Odoo view through the generic `View` component, therefore
 * through the default ArchParser, Controller and Renderer. The three patches of
 * this module turn that pipeline into a read-only, selectable design surface.
 * 
 * Please remember that this is for demonstration only, while it can run on simple views,
 * it's full of glitches and bugs, e.g. not all view types are supported,
 * computed fields are always computed every .
 */

export class PatchedViewRenderer extends Component {
    static template = "cheat_dnd.PatchedViewRenderer";
    static components = { View };

    props = useProps();

    setup() {
        this.orm = useService("orm");
        this.state = proxy({
            resModel: MODELS[0].model,
            viewType: "form",
            resId: false,
            ready: false,
            error: "",
            meta: "",
        });

        // Enable the patches before the first View is created.
        editingState.isEditing = true;
        editorState.selectedId = null;
        editorState.nodes = {};

        onWillStart(() => this.reload());
        onWillDestroy(() => {
            editingState.isEditing = false;
            editorState.selectedId = null;
            editorState.nodes = {};
        });
    }

    get models() {
        return MODELS;
    }

    get viewTypes() {
        return VIEW_TYPES;
    }

    get selectedNode() {
        return editorState.nodes[editorState.selectedId] || null;
    }

    get nodeCount() {
        return Object.keys(editorState.nodes).length;
    }

    get formViewProps() {
        return {
            resModel: toRaw(this.state.resModel),
            type: "form",
            resId: toRaw(this.state.resId),
            readonly: true,
            display: { controlPanel: false },
        };
    }

    get listViewProps() {
        return {
            resModel: toRaw(this.state.resModel),
            type: "list",
            readonly: true,
        };
    }

    async reload() {
        this.state.ready = false;
        this.state.error = "";
        this.state.meta = "";
        this.state.resId = false;
        editorState.selectedId = null;
        editorState.nodes = {};
        try {
            if (this.state.viewType === "form") {
                const records = await this.orm.call(
                    this.state.resModel,
                    "search_read",
                    [[], ["id"]],
                    { limit: 1 }
                );
                if (!records.length) {
                    this.state.error = `No record of ${this.state.resModel} to show.`;
                    return;
                }
                this.state.resId = records[0].id;
                this.state.meta = `record #${records[0].id}`;
            } else {
                this.state.meta = "all records";
            }
            this.state.ready = true;
        } catch (error) {
            this.reportError(error);
        }
    }

    reportError(error) {
        this.state.error =
            (error && error.data && error.data.message) ||
            (error && error.message) ||
            String(error);
        console.error("[patched_view_renderer]", error);
    }

    onModelChange() {
        this.reload();
    }

    onViewTypeChange() {
        this.reload();
    }

    /**
     * The renderer stops `pointerdown`, but some Odoo handlers (view buttons,
     * list row click) listen to `click` on an ancestor. Stop those events on the
     * canvas as well, so the view is really inert.
     */
    onCanvasClick(ev) {
        if (!editingState.isEditing) {
            return;
        }
        ev.preventDefault();
        ev.stopPropagation();
    }
}

registry.category("actions").add("patched_view_renderer", PatchedViewRenderer);
