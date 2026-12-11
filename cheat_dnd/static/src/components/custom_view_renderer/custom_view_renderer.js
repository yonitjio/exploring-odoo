import { Component, onMounted, onWillStart, proxy, signal } from "@odoo/owl";
import { registry } from "@web/core/registry";
import { useService } from "@web/core/utils/hooks";
// Odoo 20 runs OWL 3 through its compatibility layer (`@web/owl2/utils`),
// which is where `useEnv` is provided (Odoo core imports it the same way).
import { useEnv } from "@web/owl2/utils";

import { collectArchFieldNames, renderArch } from "./arch_renderer";

/**
 * Field attributes asked to the server, next to `fields_get()`'s defaults.
 * They cover everything the read-only renderer displays.
 */
const FIELD_ATTRIBUTES = [
    "string",
    "type",
    "relation",
    "selection",
    "digits",
    "currency_field",
    "readonly",
    "required",
    "help",
];

const VIEW_TYPES = ["form", "list"];

const MODELS = [
    { model: "cheat.basic", label: "Cheat Basic" },
    { model: "cheat.relation.main", label: "Cheat Relation" },
    { model: "res.partner", label: "Contacts" },
];

/**
 * Client action rendering a model view in read-only mode.
 *
 * All the work happens here, in the browser:
 *
 *  1. `ir.model.search_read()` lists the models to choose from.
 *  2. `model.get_view()` returns the view architecture exactly as the web
 *     client asks for it (post-processed, inheriting views applied).
 *  3. `model.fields_get()` returns the definitions of the fields the
 *     architecture uses.
 *  4. `renderArch()` (arch_renderer.js) turns the architecture into plain DOM.
 *
 * Every generated element knows the architecture node it comes from, so a click
 * on the view selects a node and the inspector shows its XML.
 */
export class CustomViewRenderer extends Component {
    static template = "custom_view_renderer.CustomViewRenderer";

    /** Container the architecture is rendered into. */
    viewRef = signal.ref();

    setup() {
        this.orm = useService("orm");
        this.odooEnv = useEnv();
        this.state = proxy({
            models: [],
            model: "",
            viewType: "form",
            loading: false,
            error: "",
            meta: "",
            selectedId: null,
        });
        /** Last loaded description: { arch, fields, model, viewType }. */
        this.viewDescription = null;
        /** Architecture nodes of the rendered view, keyed by id. */
        this.nodes = {};
        /** Element currently marked as selected in the view. */
        this.selectedElement = null;
        onWillStart(() => this.loadModels());
        onMounted(() => {
            this.bindSelection();
            this.loadView();
        });
    }

    /* Selection                                                             */
    
    get selectedNode() {
        return this.nodes[this.state.selectedId] || null;
    }

    get nodeCount() {
        return Object.keys(this.nodes).length;
    }

    /**
     * Listen once on the container: the view is re-rendered with
     * `replaceChildren()`, the container itself never changes.
     */
    bindSelection() {
        const container = this.viewRef();
        if (!container || container.dataset.cvrSelectionBound) {
            return;
        }
        container.dataset.cvrSelectionBound = "1";
        container.addEventListener("click", (ev) => this.onViewClick(ev));
    }

    onViewClick(ev) {
        const element = ev.target.closest && ev.target.closest("[data-cvr-node]");
        if (!element) {
            this.selectNode(null);
            return;
        }
        this.selectNode(element.dataset.cvrNode, element);
    }

    selectNode(id, element = null) {
        if (this.selectedElement) {
            this.selectedElement.classList.remove("o_cvr_node_selected");
        }
        this.selectedElement = element;
        if (element) {
            element.classList.add("o_cvr_node_selected");
        }
        this.state.selectedId = id && this.nodes[id] ? id : null;
    }

    resetSelection() {
        this.selectNode(null);
        this.nodes = {};
    }

    /* Server calls                                                          */
    
    loadModels() {
        this.state.models = MODELS;
        this.state.model = "cheat.basic";
    }

    /**
     * Load and render the selected view.
     *
     * `get_view` is the method the web client itself uses (`get_views` is a
     * thin wrapper around it); it is called on the model the user selected.
     */
    async loadView() {
        const model = this.state.model;
        if (!model) {
            return;
        }
        const viewType = VIEW_TYPES.includes(this.state.viewType) ? this.state.viewType : "form";
        this.state.loading = true;
        this.state.error = "";
        this.resetSelection();
        try {
            const view = await this.orm.call(model, "get_view", [], { view_type: viewType });
            const fieldNames = this.extractFieldNames(view, model);
            const fields = await this.orm.call(model, "fields_get", [fieldNames, FIELD_ATTRIBUTES]);
            const readFields = fieldNames.filter(
                (name) => fields[name] && fields[name].type !== "binary"
            );
            if (!readFields.includes("display_name")) {
                readFields.push("display_name");
            }
            this.viewDescription = { arch: view.arch, fields, model, viewType };
            this.state.meta = [
                `model ${model}`,
                `view #${view.id || "default"} (${viewType})`,
                `${fieldNames.length} fields`,
            ].join(" · ");
            this.renderView();
        } catch (error) {
            this.viewDescription = null;
            this.clearView();
            this.reportError(error);
        } finally {
            this.state.loading = false;
        }
    }

    /**
     * Field names needed by the architecture. `get_view()` sends them per
     * model in `models`; `collectArchFieldNames` is only a local fallback.
     */
    extractFieldNames(view, model) {
        const raw = view.models && view.models[model];
        let names = [];
        if (Array.isArray(raw)) {
            names = raw;
        } else if (raw && typeof raw === "object") {
            names = Array.isArray(raw.fields) ? raw.fields : Object.keys(raw.fields || raw);
        }
        const collected = new Set(names.filter(Boolean));
        if (!collected.size) {
            for (const name of collectArchFieldNames(view.arch)) {
                collected.add(name);
            }
        }
        return [...collected];
    }

    /* Rendering                                                             */

    renderView() {
        const container = this.viewRef();
        if (!container || !this.viewDescription) {
            return;
        }
        const { arch, fields, model, viewType } = this.viewDescription;
        const rendered = renderArch({
            arch,
            viewType,
            fields,
            model,
            uid: this.uid(),
            context: this.odooEnv.context || {},
        });
        this.nodes = rendered.cvrNodes || {};
        container.replaceChildren(rendered);
    }

    clearView() {
        this.resetSelection();
        const container = this.viewRef();
        if (container) {
            container.replaceChildren();
        }
    }

    uid() {
        const services = (this.odooEnv && this.odooEnv.services) || {};
        return (services.user && services.user.userId) || 0;
    }

    reportError(error) {
        const message =
            (error && error.data && error.data.message) ||
            (error && error.message) ||
            String(error);
        this.state.error = message;
        this.state.meta = "";
        console.error("[custom_view_renderer]", error);
    }

    /* Handlers                                                              */

    onModelChange(ev) {
        this.state.model = ev.target.value;
        this.state.meta = "";
        this.clearView();
    }

    onViewTypeChange(ev) {
        this.state.viewType = ev.target.value;
        this.state.meta = "";
        this.clearView();
    }

    onRefreshClick() {
        if (!this.state.loading) {
            this.loadView();
        }
    }
}

registry.category("actions").add("custom_view_renderer", CustomViewRenderer);
