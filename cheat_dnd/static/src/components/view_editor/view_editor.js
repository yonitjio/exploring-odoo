/**
 * Drag-and-drop form editor: custom pointer handler + overlay renderer.
 *
 * Demonstration only, not for production use. Nothing is saved: the editor
 * works on a copy of the architecture, and closing it discards the copy.
 *
 * How the two techniques are combined:
 *  - Pointer handler (see components/dnd_pointer.js): a palette chip captures
 *    the pointer (`setPointerCapture`), so it keeps receiving the events of
 *    the whole drag, wherever the cursor goes. A ghost follows the cursor.
 *  - Overlay renderer (see components/overlay_view_renderer/): the form below
 *    is a real, untouched `<View>`. On every move, `elementsFromPoint()` pierces
 *    through to the form, and the element found is mapped back to its XML node.
 *    The drop indicator is drawn on a transparent overlay above the form.
 *  - On drop, the field is inserted in the XML copy and the edited arch is
 *    given to `<View>` again, so the field is rendered by Odoo itself.
 */

import { Component, markRaw, onMounted, onWillDestroy, onWillStart, proxy, signal, toRaw, useProps } from "@odoo/owl";
import { useService } from "@web/core/utils/hooks";
import { View } from "@web/views/view";

import { isPointInRectangle } from "../tools";
import {
    hitTestOverlay,
    mapDomToArchNodes,
} from "../overlay_view_renderer/overlay_arch_mapper";
import { EditorArch } from "./editor_arch";
import { veState } from "./editor_state";

/** Types the demo cannot render without more data: shown but not draggable. */
const UNSUPPORTED_TYPES = new Set([
    "one2many",
    "many2many",
    "binary",
    "properties",
    "properties_definition",
    "json",
    "reference",
    "many2one_reference",
]);

/** `get_views` only needs the language and the `*_view_ref` keys. */
function viewContext(context) {
    return Object.fromEntries(
        Object.entries(context || {}).filter(([key]) => key === "lang" || key.endsWith("_view_ref"))
    );
}

function buildFieldList(fields) {
    return Object.entries(fields)
        .map(([name, definition]) => ({
            name,
            label: definition.string || name,
            type: definition.type,
        }))
        .sort((a, b) => a.label.localeCompare(b.label));
}

export class ViewEditor extends Component {
    static template = "cheat_dnd.ViewEditor";
    static components = { View };

    props = useProps();

    setup() {
        this.orm = useService("orm");
        this.canvasRef = signal.ref();
        this.stageRef = signal.ref();
        this.viewContainerRef = signal.ref();

        this.state = proxy({
            ready: false,
            error: "",
            filter: "",
            fieldList: [],
            usedFields: [],
            viewProps: {},
            // Bumped on every drop: remounts <View>, see applyDrop().
            viewVersion: 0,
            dragging: null,
            ghostX: 0,
            ghostY: 0,
            indicator: null,
            // Highlight of the form element under the cursor (not dragging).
            hover: null,
        });

        // Not reactive on purpose: large objects, or plain bookkeeping.
        this.arch = null;
        this.allFields = {};
        this.relatedModels = {};
        this.elementToNode = new WeakMap();
        this.pointerId = null;
        this.drop = null;
        this.hoverElement = null;
        this.mutationObserver = null;
        this.rebuildFrame = null;

        onWillStart(() => this.load());
        onMounted(() => {
            this.observeView();
            // The view is already rendered when we are mounted, so the
            // observer cannot report it: map it once now.
            this.rebuildMapping();
        });
        onWillDestroy(() => {
            this.mutationObserver?.disconnect();
            if (this.rebuildFrame) {
                cancelAnimationFrame(this.rebuildFrame);
            }
        });
    }

    /* Getters                                                               */

    get subtitle() {
        return `${veState.resModel}${this.resId ? ` · record #${this.resId}` : ""}`;
    }

    get visibleFields() {
        const filter = this.state.filter.trim().toLowerCase();
        if (!filter) {
            return this.state.fieldList;
        }
        return this.state.fieldList.filter(
            (field) =>
                field.label.toLowerCase().includes(filter) ||
                field.name.toLowerCase().includes(filter)
        );
    }

    get indicatorStyle() {
        const box = this.state.indicator;
        if (!box) {
            return "";
        }
        return `top: ${box.top}px; left: ${box.left}px; width: ${box.width}px; height: ${box.height}px;`;
    }

    get hoverStyle() {
        const box = this.state.hover;
        if (!box) {
            return "";
        }
        return `top: ${box.top}px; left: ${box.left}px; width: ${box.width}px; height: ${box.height}px;`;
    }

    get ghostStyle() {
        return `left: ${this.state.ghostX}px; top: ${this.state.ghostY}px;`;
    }

    /* Loading                                                               */

    async load() {
        try {
            const resModel = veState.resModel;
            const context = toRaw(veState.context) || {};
            let resId = Number.isInteger(veState.resId) ? veState.resId : false;
            if (!resId) {
                // New record: the demo needs data to render, use the first one.
                const records = await this.orm.call(resModel, "search_read", [[], ["id"]], {
                    limit: 1,
                });
                if (!records.length) {
                    this.state.error = `No record of ${resModel} to show.`;
                    return;
                }
                resId = records[0].id;
            }
            this.resId = resId;

            const result = await this.orm.call(resModel, "get_views", [], {
                context: viewContext(context),
                views: [[veState.viewId || false, "form"]],
                options: {},
            });
            const allFields = await this.orm.call(resModel, "fields_get", [], {});
            // Fields of the view first: they carry more information.
            this.allFields = { ...allFields, ...result.models[resModel].fields };
            this.relatedModels = markRaw({
                ...result.models,
                [resModel]: { fields: this.allFields },
            });
            this.arch = new EditorArch(result.views.form.arch);

            this.state.fieldList = markRaw(buildFieldList(this.allFields));
            this.state.usedFields = this.arch.fieldNames();
            this.state.viewProps = {
                resModel,
                type: "form",
                resId,
                readonly: true,
                context,
                display: { controlPanel: false },
                // The original arch string, untouched until the first drop.
                arch: result.views.form.arch,
                fields: markRaw(this.allFields),
                relatedModels: this.relatedModels,
            };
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
        console.error("[dnd_view_editor]", error);
    }

    close() {
        veState.open = false;
    }

    /* Overlay mapping                                                       */

    /**
     * The `<View>` re-renders on its own after a drop (it loads again), so the
     * parent's `onPatched` is not enough: watch the container itself.
     */
    observeView() {
        const container = this.viewContainerRef();
        if (!container || typeof MutationObserver === "undefined") {
            return;
        }
        this.mutationObserver = new MutationObserver(() => {
            if (this.rebuildFrame) {
                return;
            }
            this.rebuildFrame = requestAnimationFrame(() => {
                this.rebuildFrame = null;
                this.rebuildMapping();
            });
        });
        this.mutationObserver.observe(container, { childList: true, subtree: true });
    }

    rebuildMapping() {
        const container = this.viewContainerRef();
        if (!container || !this.arch) {
            return;
        }
        this.elementToNode = mapDomToArchNodes(container, this.arch.nodes, false);
    }

    onUnderlyingFocusIn(ev) {
        ev.preventDefault();
        ev.stopPropagation();
        ev.target?.blur?.();
    }

    /** Coordinates of `element` relative to the stage the overlay covers. */
    measureRelativeRect(element) {
        const stage = this.stageRef();
        if (!stage || !element || !element.isConnected) {
            return null;
        }
        const stageRect = stage.getBoundingClientRect();
        const rect = element.getBoundingClientRect();
        if (rect.width === 0 && rect.height === 0) {
            return null;
        }
        return {
            top: rect.top - stageRect.top,
            left: rect.left - stageRect.left,
            width: rect.width,
            height: rect.height,
        };
    }

    /* Hover: same hit test as the drop, without dragging                   */

    onOverlayPointerMove(ev) {
        if (this.state.dragging) {
            return;
        }
        const hit = hitTestOverlay(
            ev.clientX,
            ev.clientY,
            this.viewContainerRef(),
            this.elementToNode
        );
        if (!hit) {
            this.clearHover();
            return;
        }
        if (hit.element === this.hoverElement) {
            return;
        }
        const box = this.measureRelativeRect(hit.element);
        if (!box) {
            this.clearHover();
            return;
        }
        this.hoverElement = hit.element;
        const { tag, name } = hit.node;
        this.state.hover = { ...box, label: name ? `${tag} · ${name}` : tag };
    }

    clearHover() {
        this.hoverElement = null;
        this.state.hover = null;
    }

    /* Palette                                                               */

    isUsed(field) {
        return this.state.usedFields.includes(field.name);
    }

    isUnsupported(field) {
        return UNSUPPORTED_TYPES.has(field.type);
    }

    isDisabled(field) {
        return this.isUsed(field) || this.isUnsupported(field);
    }

    isDragging(field) {
        return !!this.state.dragging && this.state.dragging.name === field.name;
    }

    chipTitle(field) {
        if (this.isUnsupported(field)) {
            return `${field.type} fields are not supported by this demo`;
        }
        if (this.isUsed(field)) {
            return "Already in the view";
        }
        return "Drag onto the form";
    }

    /* Drag: custom pointer handler on the palette chips                     */

    onChipPointerDown(ev, field) {
        if (ev.button !== 0 || this.isDisabled(field)) {
            return;
        }
        ev.preventDefault();
        // The chip now receives every pointer event until the pointer is released.
        ev.currentTarget.setPointerCapture(ev.pointerId);
        this.rebuildMapping();
        this.clearHover();
        this.pointerId = ev.pointerId;
        this.state.dragging = { name: field.name, label: field.label };
        this.state.ghostX = ev.clientX;
        this.state.ghostY = ev.clientY;
        this.updateDrop(ev.clientX, ev.clientY);
    }

    onChipPointerMove(ev) {
        if (ev.pointerId !== this.pointerId) {
            return;
        }
        this.state.ghostX = ev.clientX;
        this.state.ghostY = ev.clientY;
        this.updateDrop(ev.clientX, ev.clientY);
    }

    onChipPointerUp(ev) {
        if (ev.pointerId !== this.pointerId) {
            return;
        }
        this.updateDrop(ev.clientX, ev.clientY);
        const drop = this.drop;
        const dragging = this.state.dragging;
        this.endDrag();
        if (drop && dragging) {
            this.applyDrop(drop, dragging.name);
        }
    }

    onChipPointerCancel(ev) {
        if (ev.pointerId === this.pointerId) {
            this.endDrag();
        }
    }

    endDrag() {
        this.pointerId = null;
        this.drop = null;
        this.state.dragging = null;
        this.state.indicator = null;
    }

    /* Drag: overlay hit testing                                             */

    /**
     * Find what is under the cursor in the untouched form and compute the drop
     * target and its indicator.
     */
    updateDrop(x, y) {
        this.drop = null;
        let indicator = null;
        const container = this.viewContainerRef();
        const canvas = this.canvasRef();
        if (container && canvas) {
            const bounds = canvas.getBoundingClientRect();
            if (isPointInRectangle(x, y, bounds.left, bounds.top, bounds.right, bounds.bottom)) {
                const hit = hitTestOverlay(x, y, container, this.elementToNode);
                const target = this.resolveDrop(hit, y, container);
                this.drop = { nodeId: target.nodeId, mode: target.mode };
                indicator = this.indicatorFor(target);
            }
        }
        this.state.indicator = indicator;
    }

    /**
     * What a drop on the element means:
     *  - on a field or a notebook: before or after it (upper or lower half),
     *  - on a group, a tab or the sheet: at the end of it,
     *  - anywhere else in the canvas: at the end of the sheet.
     */
    resolveDrop(hit, y, container) {
        if (hit) {
            const rect = hit.element.getBoundingClientRect();
            switch (hit.node.tag) {
                case "field":
                case "notebook":
                    return {
                        nodeId: hit.node.id,
                        mode: y < rect.top + rect.height / 2 ? "before" : "after",
                        element: hit.element,
                    };
                case "group":
                case "page":
                case "sheet":
                    return { nodeId: hit.node.id, mode: "into", element: hit.element };
            }
        }
        return {
            nodeId: null,
            mode: "into",
            element: container.querySelector(".o_form_sheet") || container,
        };
    }

    indicatorFor(target) {
        const box = this.measureRelativeRect(target.element);
        if (!box) {
            return null;
        }
        if (target.mode === "into") {
            return { kind: "box", ...box };
        }
        const top = target.mode === "before" ? box.top - 2 : box.top + box.height - 1;
        return { kind: "line", top, left: box.left, width: box.width, height: 3 };
    }

    /* Drop                                                                  */

    /** Many2one fields display the `display_name` of their comodel. */
    async ensureRelatedModel(fieldName) {
        const definition = this.allFields[fieldName];
        if (!definition || definition.type !== "many2one" || !definition.relation) {
            return;
        }
        if (this.relatedModels[definition.relation]) {
            return;
        }
        const fields = await this.orm.call(definition.relation, "fields_get", [["display_name"]], {});
        this.relatedModels = markRaw({ ...this.relatedModels, [definition.relation]: { fields } });
    }

    async applyDrop(drop, fieldName) {
        try {
            await this.ensureRelatedModel(fieldName);
            if (!this.arch.insertField(drop.nodeId, drop.mode, fieldName)) {
                return;
            }
            this.state.error = "";
            this.state.usedFields = this.arch.fieldNames();
            // The form controller builds its model and renderer once, from the
            // arch it receives first: a changed `arch` prop is not enough.
            // A new key remounts <View> with the edited arch, and the old DOM
            // stays displayed until the new one is ready.
            this.state.viewProps = {
                ...this.state.viewProps,
                relatedModels: this.relatedModels,
                arch: this.arch.serialize(),
            };
            this.state.viewVersion++;
            this.clearHover();
            // The mutation observer rebuilds the mapping once the new view is shown.
        } catch (error) {
            this.reportError(error);
        }
    }
}