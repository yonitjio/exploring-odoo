/**
 * The editor's own copy of the form architecture.
 *
 * The architecture is parsed once into a live XML document. A drop edits that
 * document, `serialize()` turns it back into a string, and the string is given
 * to a real `<View>`, so the new field is rendered by Odoo itself.
 *
 * The node index has the same shape as the one of `overlay_arch_mapper.js`
 * (`id`, `tag`, `name`, `path`, `selectors`), plus the live `element`, so the
 * overlay mapper can be reused as it is. `describe` and `selectorsFor` are
 * copied here on purpose: the existing module does not export them and must
 * not be modified.
 */

function cssValue(value) {
    if (window.CSS && CSS.escape) {
        return CSS.escape(value);
    }
    return String(value).replace(/["\\]/g, "\\$&");
}

function describe(element) {
    const tag = element.tagName;
    const name = element.getAttribute("name");
    const parent = element.parentNode;
    const siblings =
        parent && parent.nodeType === Node.ELEMENT_NODE
            ? [...parent.children].filter((el) => el.tagName === tag)
            : [];
    let segment = tag;
    if (name) {
        segment += `[name=${name}]`;
    }
    if (siblings.length > 1 && !name) {
        segment += `[${siblings.indexOf(element) + 1}]`;
    }
    return segment;
}

function selectorsFor(element) {
    const tag = element.tagName;
    const name = element.getAttribute("name");
    if (tag === "field" && name) {
        const value = cssValue(name);
        return [`.o_field_widget[name="${value}"]`, `[data-field-name="${value}"]`];
    }
    if (tag === "button" && name) {
        return [`button[name="${cssValue(name)}"]`];
    }
    switch (tag) {
        case "group":
            return [".o_group", ".o_inner_group"];
        case "notebook":
            return [".o_notebook"];
        case "page":
            return [".o_notebook .nav-link"];
        case "sheet":
            return [".o_form_sheet"];
        case "header":
            return [".o_form_statusbar"];
        default:
            return [];
    }
}

export class EditorArch {
    /** @param {string} archXml the architecture returned by `get_views` */
    constructor(archXml) {
        const doc = new DOMParser().parseFromString(archXml, "text/xml");
        if (!doc.documentElement || doc.querySelector("parsererror")) {
            throw new Error("Invalid view architecture.");
        }
        this.doc = doc;
        this.root = doc.documentElement;
        /** @type {Record<string, object>} */
        this.nodes = {};
        this.index();
    }

    /** Give every node an id, in document order. Ids change after an edit. */
    index() {
        this.nodes = {};
        let counter = 0;
        const walk = (element, parentPath) => {
            const segment = describe(element);
            const path = parentPath ? `${parentPath} > ${segment}` : segment;
            const id = `ved_${counter++}`;
            this.nodes[id] = {
                id,
                tag: element.tagName,
                name: element.getAttribute("name") || "",
                path,
                element,
                selectors: selectorsFor(element),
            };
            for (const child of element.children) {
                walk(child, path);
            }
        };
        walk(this.root, "");
    }

    /** Names of the fields already in the architecture. */
    fieldNames() {
        const names = new Set();
        for (const field of this.root.querySelectorAll("field")) {
            const name = field.getAttribute("name");
            if (name) {
                names.add(name);
            }
        }
        return [...names];
    }

    serialize() {
        return new XMLSerializer().serializeToString(this.root);
    }

    /**
     * For a drop "into" a group: go down to its last nested `<group>`, so the
     * field lands in the last column instead of next to the columns.
     */
    #deepestGroup(element) {
        let current = element;
        if (current.tagName !== "group") {
            return current;
        }
        for (;;) {
            const inner = [...current.children].filter((child) => child.tagName === "group");
            if (!inner.length) {
                return current;
            }
            current = inner[inner.length - 1];
        }
    }

    /**
     * Insert `<field name="fieldName"/>`.
     *
     * @param {string|null} nodeId target node, or null for the end of the sheet
     * @param {"before"|"after"|"into"} mode
     * @param {string} fieldName
     * @returns {boolean} true when the architecture changed
     */
    insertField(nodeId, mode, fieldName) {
        let target = nodeId && this.nodes[nodeId] ? this.nodes[nodeId].element : null;
        if (!target || target === this.root) {
            target = this.root.querySelector("sheet") || this.root;
            mode = "into";
        }
        const field = this.doc.createElement("field");
        field.setAttribute("name", fieldName);

        let container;
        let reference;
        if (mode === "into") {
            container = this.#deepestGroup(target);
            reference = null;
        } else {
            container = target.parentNode;
            reference = mode === "before" ? target : target.nextSibling;
        }
        if (!container || container.nodeType !== Node.ELEMENT_NODE) {
            return false;
        }
        // A field outside a <group> is displayed without its label: wrap it.
        let inserted = field;
        if (container.tagName !== "group") {
            inserted = this.doc.createElement("group");
            inserted.append(field);
        }
        container.insertBefore(inserted, reference);
        this.index();
        return true;
    }
}
