import { onMounted } from "@odoo/owl";
import { patch } from "@web/core/utils/patch";
import { FormRenderer } from "@web/views/form/form_renderer";
import { ListRenderer } from "@web/views/list/list_renderer";

import { tagRenderedDom } from "./arch_index";
import { editorState, editingState } from "./editor_state";

/**
 * Layer 2: the Renderer.
 *
 * The renderer owns the DOM of the view. After each render we:
 *  - map the generated elements back to their XML node (`data-pv-node`),
 *  - capture pointer events in the capture phase, so the view stays inert and
 *    a click selects an element instead of editing a record.
 *
 * This is the part the video calls "injecting the editor mechanics into the
 * rendering pipeline".
 */

function refreshTags(renderer) {
    if (!editingState.isEditing) {
        return;
    }
    const rootEl = renderer.rootRef();
    const archInfo = renderer.props.archInfo;
    if (!rootEl || !archInfo || !archInfo.xmlDoc) {
        return;
    }
    // A list inside a form (one2many) is rendered by the same patched renderer.
    // Only the outermost view is the editor's target.
    if (rootEl.parentElement?.closest("[data-pv-owner]")) {
        return;
    }
    rootEl.setAttribute("data-pv-owner", "1");
    const { nodes } = tagRenderedDom(rootEl, archInfo.xmlDoc);
    editorState.nodes = nodes;
    if (editorState.selectedId && !nodes[editorState.selectedId]) {
        editorState.selectedId = null;
    }
}

function bindDesignEvents(rootEl) {
    if (rootEl.dataset.pvrBound) {
        return;
    }
    rootEl.dataset.pvrBound = "1";
    rootEl.addEventListener(
        "pointerdown",
        (ev) => {
            if (!editingState.isEditing) {
                return;
            }
            // Capture phase: the widget underneath never sees the event, so no
            // input takes the focus and no button runs its action.
            ev.preventDefault();
            ev.stopPropagation();
            const element = ev.target.closest?.("[data-pv-node]");
            if (!element) {
                return;
            }
            for (const other of rootEl.querySelectorAll(".o_pvr_selected")) {
                other.classList.remove("o_pvr_selected");
            }
            element.classList.add("o_pvr_selected");
            editorState.selectedId = element.dataset.pvNode;
        },
        true
    );
    rootEl.addEventListener(
        "focusin",
        (ev) => {
            if (!editingState.isEditing) {
                return;
            }
            if (ev.target.closest?.("[data-pv-node]")) {
                ev.target.blur?.();
            }
        },
        true
    );
}

function patchRenderer(Renderer) {
    patch(Renderer.prototype, {
        setup() {
            super.setup();
            onMounted(() => {
                const rootEl = this.rootRef();
                if (rootEl) {
                    bindDesignEvents(rootEl);
                }
                refreshTags(this);
            });
        },
    });
}

patchRenderer(FormRenderer);
patchRenderer(ListRenderer);
