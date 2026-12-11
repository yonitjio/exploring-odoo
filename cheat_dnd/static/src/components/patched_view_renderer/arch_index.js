/**
 * Map the XML architecture of a view to the DOM that the default renderer
 * produced for it.
 *
 * The arch is never modified: the demo only reads `archInfo.xmlDoc`. That keeps
 * the compilers of the default renderers safe.
 */

function cssValue(value) {
    if (window.CSS && CSS.escape) {
        return CSS.escape(value);
    }
    return String(value).replace(/["\\]/g, "\\$&");
}

/** Path segment, e.g. `field[name=partner_id]` or `group[2]`. */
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

/** DOM selectors that may display a given arch node, best match first. */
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
    const id = `pv_${counter.value++}`;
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
 * Walk the architecture in document order and give each node a stable id.
 *
 * @param {Element} xmlDoc the root element of the architecture
 * @returns {Record<string, object>}
 */
export function buildArchIndex(xmlDoc) {
    const nodes = {};
    if (!xmlDoc) {
        return nodes;
    }
    indexNode(nodes, xmlDoc, "", { value: 0 });
    return nodes;
}

/**
 * Copy the node ids onto the rendered DOM.
 *
 * A field node can match several DOM elements: in a list, the column header and
 * every cell of the column. Tagging all of them makes the whole column
 * selectable.
 *
 * @param {HTMLElement} rootEl the root element of the patched renderer
 * @param {Element} xmlDoc the architecture root
 * @returns {{ nodes: Record<string, object>, tagged: number }}
 */
export function tagRenderedDom(rootEl, xmlDoc) {
    const nodes = buildArchIndex(xmlDoc);
    const isList = xmlDoc && xmlDoc.tagName === "list";
    let tagged = 0;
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
        const free = candidates.filter((element) => !element.hasAttribute("data-pv-node"));
        const targets = isList && node.tag === "field" ? free : free.slice(0, 1);
        for (const element of targets) {
            element.setAttribute("data-pv-node", node.id);
            element.setAttribute("data-pv-tag", node.tag);
            for (const field of element.querySelectorAll("input, textarea, select, [contenteditable]")) {
                field.tabIndex = -1;
            }
            tagged++;
        }
    }
    return { nodes, tagged };
}
