import {
    Component,
    onMounted,
    onPatched,
    onWillDestroy,
    onWillStart,
    proxy,
    signal,
    useListener,
    useProps,
} from "@odoo/owl";
import { registry } from "@web/core/registry";
import { useService } from "@web/core/utils/hooks";
import { View } from "@web/views/view";

import {
    buildArchIndexFromXml,
    hitTestOverlay,
    mapDomToArchNodes,
} from "./overlay_arch_mapper";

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
 * Client action demonstrating Strategy 3: Transparent Overlay.
 *
 * The Odoo `<View>` is mounted completely unmodified (no patches on
 * ArchParser, Renderer, or Controller). A transparent overlay sits on top of
 * the view stage, intercepts all pointer interactions, uses
 * `document.elementsFromPoint()` to pierce through to the underlying DOM,
 * maps that element back to its XML architecture node, and renders hover and
 * selection boxes directly on the overlay.
 */
export class OverlayViewRenderer extends Component {
    static template = "cheat_dnd.OverlayViewRenderer";
    static components = { View };

    /**
     * State shared between the overlay and the real Odoo View.
     *   selectedId/hoverBox/hoverTag/selectedBox track which element
     *   under the overlay is being highlighted.
     */
    props = useProps();

    setup() {
        this.orm = useService("orm");
        this.canvasRef = signal.ref();
        this.stageRef = signal.ref();
        this.viewContainerRef = signal.ref();

        this.state = proxy({
            resModel: MODELS[0].model,
            viewType: "form",
            resId: false,
            ready: false,
            error: "",
            meta: "",
            viewProps: {}
        });
        this.overlayState = proxy({
            selectedId: null,
            hoverBox: null,
            hoverTag: "",
            selectedBox: null,
        })

        this.nodes = {};
        this.elementToNode = new WeakMap();
        this.hoveredElement = null;
        this.selectedElement = null;
        this.resizeObserver = null;

        onWillStart(() => this.reload());
        onMounted(() => {
            this.setupResizeObserver();
            this.rebuildMapping();
        });
        onPatched(() => {
            this.rebuildMapping();
        });
        onWillDestroy(() => {
            if (this.resizeObserver) {
                this.resizeObserver.disconnect();
            }
        });
        useListener(window, "resize", () => this.syncHighlightBoxes());
    }

    get models() {
        return MODELS;
    }

    get viewTypes() {
        return VIEW_TYPES;
    }

    get selectedNode() {
        return this.nodes[this.overlayState.selectedId] || null;
    }

    get nodeCount() {
        return Object.keys(this.nodes).length;
    }

    get viewProps() {
        return this.state.viewProps;
    }

    setupResizeObserver() {
        const stage = this.stageRef();
        if (!stage || typeof ResizeObserver === "undefined") {
            return;
        }
        this.resizeObserver = new ResizeObserver(() => {
            this.syncHighlightBoxes();
        });
        this.resizeObserver.observe(stage);
    }

    async reload() {
        this.state.ready = false;
        this.state.error = "";
        this.state.meta = "";
        this.state.resId = false;
        this.clearSelection();

        try {
            const view = await this.orm.call(this.state.resModel, "get_view", [], {
                view_type: this.state.viewType,
            });
            this.nodes = buildArchIndexFromXml(view.arch);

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

                Object.assign(this.state.viewProps, {
                    resModel: this.state.resModel,
                    type: "form",
                    resId: this.state.resId,
                    readonly: true,
                    display: { controlPanel: false },
                });
            } else {
                this.state.meta = "all records";
                Object.assign(this.state.viewProps, {
                    resModel: this.state.resModel,
                    type: "list",
                    readonly: true,
                });
            }
            this.state.ready = true;
        } catch (error) {
            this.reportError(error);
        }
    }

    rebuildMapping() {
        const container = this.viewContainerRef();
        if (!container || !this.state.ready) {
            return;
        }
        const isList = this.state.viewType === "list";
        this.elementToNode = mapDomToArchNodes(container, this.nodes, isList);
    }

    clearSelection() {
        this.overlayState.selectedId = null;
        this.overlayState.hoverBox = null;
        this.overlayState.hoverTag = "";
        this.overlayState.selectedBox = null;
        this.hoveredElement = null;
        this.selectedElement = null;
    }

    /**
     * Compute coordinates of `targetEl` relative to `.o_ovr_stage` so the
     * overlay highlight box aligns cleanly regardless of canvas scroll position.
     */
    measureRelativeRect(targetEl) {
        const stage = this.stageRef();
        if (!stage || !targetEl || !targetEl.isConnected) {
            return null;
        }
        const stageRect = stage.getBoundingClientRect();
        const elRect = targetEl.getBoundingClientRect();
        if (elRect.width === 0 && elRect.height === 0) {
            return null;
        }
        return {
            top: elRect.top - stageRect.top,
            left: elRect.left - stageRect.left,
            width: elRect.width,
            height: elRect.height,
        };
    }

    boxStyle(box) {
        if (!box) {
            return "";
        }
        return `top: ${box.top}px; left: ${box.left}px; width: ${box.width}px; height: ${box.height}px;`;
    }

    syncHighlightBoxes() {
        this.overlayState.hoverBox = this.measureRelativeRect(this.hoveredElement);
        this.overlayState.selectedBox = this.measureRelativeRect(this.selectedElement);
    }

    /* Overlay Event Handlers                                                */

    onOverlayPointerMove(ev) {
        const hit = hitTestOverlay(
            ev.clientX,
            ev.clientY,
            this.viewContainerRef(),
            this.elementToNode
        );
        if (!hit || hit.element === this.selectedElement) {
            this.hoveredElement = null;
            this.overlayState.hoverBox = null;
            this.overlayState.hoverTag = "";
            return;
        }
        this.hoveredElement = hit.element;
        this.overlayState.hoverTag = hit.node.tag;
        this.overlayState.hoverBox = this.measureRelativeRect(hit.element);
    }

    onOverlayPointerLeave() {
        this.hoveredElement = null;
        this.overlayState.hoverBox = null;
        this.overlayState.hoverTag = "";
    }

    onOverlayPointerDown(ev) {
        if (ev.button !== 0) {
            return;
        }
        const hit = hitTestOverlay(
            ev.clientX,
            ev.clientY,
            this.viewContainerRef(),
            this.elementToNode
        );
        if (!hit) {
            this.selectedElement = null;
            this.overlayState.selectedId = null;
            this.overlayState.selectedBox = null;
            return;
        }
        this.selectedElement = hit.element;
        this.overlayState.selectedId = hit.node.id;
        this.overlayState.selectedBox = this.measureRelativeRect(hit.element);

        // Clear hover box since the selected box now covers this element
        this.hoveredElement = null;
        this.overlayState.hoverBox = null;
        this.overlayState.hoverTag = "";
    }

    /**
     * Prevent keyboard navigation (e.g., Tab key) from focusing inputs or
     * buttons inside the underlying untouched view.
     */
    onUnderlyingFocusIn(ev) {
        ev.preventDefault();
        ev.stopPropagation();
        ev.target?.blur?.();
    }

    async onModelChange() {
        await this.reload();
    }

    async onViewTypeChange() {
        await this.reload();
    }

    reportError(error) {
        this.state.error =
            (error && error.data && error.data.message) ||
            (error && error.message) ||
            String(error);
        console.error("[overlay_view_renderer]", error);
    }
}

registry.category("actions").add("overlay_view_renderer", OverlayViewRenderer);