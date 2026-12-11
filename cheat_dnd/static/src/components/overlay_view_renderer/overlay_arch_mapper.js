/**
 *
 * Maps XML architecture nodes to rendered DOM elements inside an untouched
 * Odoo `<View>` without modifying the underlying DOM or patching Odoo classes.
 * 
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

function serialize(element) {
    try {
        return new XMLSerializer().serializeToString(element);
    } catch {
        return "";
    }
}

function selectorsFor(element) {
    const tag = element.tagName;
    const name = element.getAttribute("name");
    if (tag === "field" && name) {
        const value = cssValue(name);
        return [
            `.o_field_widget[name="${value}"]`,
            `td[name="${value}"]`,
            `th[data-name="${value}"]`,
            `[data-field-name="${value}"]`,
        ];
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

function indexNode(nodes, element, path, counter) {
    const segment = describe(element);
    const nodePath = path ? `${path} > ${segment}` : segment;
    const id = `ov_${counter.value++}`;
    nodes[id] = {
        id,
        tag: element.tagName,
        name: element.getAttribute("name") || "",
        path: nodePath,
        attrs: [...element.attributes].map((attr) => [attr.name, attr.value]),
        xml: serialize(element),
        selectors: selectorsFor(element),
    };
    for (const child of element.children) {
        indexNode(nodes, child, nodePath, counter);
    }
}

/**
 * Parse an XML architecture string and index every node in document order.
 *
 * @param {string} archXml
 * @returns {Record<string, object>}
 */
export function buildArchIndexFromXml(archXml) {
    const nodes = {};
    if (!archXml) {
        return nodes;
    }
    const doc = new DOMParser().parseFromString(archXml, "text/xml");
    if (!doc.documentElement || doc.querySelector("parsererror")) {
        return nodes;
    }
    indexNode(nodes, doc.documentElement, "", { value: 0 });
    return nodes;
}

/**
 * Build an external WeakMap linking DOM elements in `rootEl` to their XML node
 * metadata. No attributes (`data-*`) are injected into the view's DOM.
 *
 * @param {HTMLElement} rootEl
 * @param {Record<string, object>} nodes
 * @param {boolean} isList
 * @returns {WeakMap<Element, object>}
 */
export function mapDomToArchNodes(rootEl, nodes, isList = false) {
    const elementToNode = new WeakMap();
    const claimed = new WeakSet();
    if (!rootEl) {
        return elementToNode;
    }

    for (const node of Object.values(nodes)) {
        if (!node.selectors.length) {
            continue;
        }
        let candidates;
        try {
            candidates = [...rootEl.querySelectorAll(node.selectors.join(", "))];
        } catch {
            continue;
        }
        // Exclude elements inside nested subviews (e.g. one2many lists inside forms)
        const free = candidates.filter((el) => {
            if (claimed.has(el)) {
                return false;
            }
            const nestedView = el.closest(".o_field_one2many, .o_field_many2many");
            return !nestedView || nestedView === el;
        });

        const targets = isList && node.tag === "field" ? free : free.slice(0, 1);
        for (const el of targets) {
            claimed.add(el);
            elementToNode.set(el, node);
        }
    }
    return elementToNode;
}

/**
 * Given viewport coordinates (clientX, clientY), pierce through the overlay
 * using `document.elementsFromPoint()` and walk up the DOM tree to find the
 * closest mapped element and its XML node.
 *
 * @param {number} clientX
 * @param {number} clientY
 * @param {HTMLElement} viewContainer
 * @param {WeakMap<Element, object>} elementToNode
 * @returns {{ element: Element, node: object } | null}
 */
export function hitTestOverlay(clientX, clientY, viewContainer, elementToNode) {
    if (!viewContainer || !elementToNode) {
        return null;
    }
    const stack = document.elementsFromPoint(clientX, clientY);
    for (const hit of stack) {
        if (!viewContainer.contains(hit)) {
            continue;
        }
        let current = hit;
        while (current && current !== viewContainer) {
            const node = elementToNode.get(current);
            if (node) {
                return { element: current, node };
            }
            current = current.parentElement;
        }
    }
    return null;
}