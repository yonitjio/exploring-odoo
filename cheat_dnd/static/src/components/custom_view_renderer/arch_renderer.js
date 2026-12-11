/**
 *
 * Custom renderer — a standalone example.
 *
 * Turns a view architecture (XML string) into plain DOM, without Odoo
 * widgets. Also exports the arch parsing/indexing helpers used by the
 * standalone read-only renderer.
 * 
 */

/** Server-side tags that describe a view but are never displayed. */
const SKIPPED_TAGS = new Set([
    "position",
    "xpath",
    "attribute",
    "data",
    "script",
    "style",
    "link",
    "meta",
    "templates",
]);

/** Tags copied as they are, because they cannot hold a value. */
const KEPT_TAGS = new Set([
    "span",
    "b",
    "strong",
    "i",
    "em",
    "u",
    "small",
    "p",
    "h1",
    "h2",
    "h3",
    "h4",
    "h5",
    "h6",
    "center",
    "code",
    "pre",
    "blockquote",
    "ul",
    "ol",
    "li",
    "table",
    "thead",
    "tbody",
    "tr",
    "td",
    "th",
    "caption",
]);

/** Editable or dangerous tags: never instantiated, shown as a neutral span. */
const NEUTRALIZED_TAGS = new Set([
    "input",
    "select",
    "textarea",
    "option",
    "optgroup",
    "form",
    "img",
    "video",
    "audio",
    "canvas",
    "svg",
    "iframe",
    "object",
    "embed",
    "a",
]);

/** Embedded subviews (`<field name="x"><list>...</list></field>`). */
const SUBVIEW_TAGS = new Set(["form", "list"]);

const VOID_TAGS = new Set(["br", "hr"]);

/** Modifier values that always hide a node, whatever the record is. */
const TRUE_LITERALS = new Set(["1", "True", "true"]);

/* DOM helpers                                                               */

function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) {
        node.className = className;
    }
    if (text !== undefined && text !== null && text !== "") {
        node.textContent = String(text);
    }
    return node;
}

function attr(node, name) {
    return (node && node.getAttribute && node.getAttribute(name)) || null;
}

/**
 * Copy the CSS class of an architecture node onto a generated element. Only
 * well formed class tokens are kept: the rest of the attributes (styles,
 * handlers, model names...) is never copied.
 */
function copyClass(source, target) {
    const raw = attr(source, "class");
    if (!raw) {
        return;
    }
    const tokens = raw.split(/\s+/).filter((token) => /^[A-Za-z0-9_-]+$/.test(token));
    if (tokens.length) {
        target.className = [target.className, ...tokens].filter(Boolean).join(" ");
    }
}

/* Architecture parsing                                                       */

/**
 * Parse the XML architecture returned by `get_view()`.
 *
 * @param {string} arch
 * @returns {Element} the root element of the architecture
 */
export function parseArch(arch) {
    if (!arch || typeof arch !== "string") {
        throw new Error("The view architecture is empty.");
    }
    const doc = new DOMParser().parseFromString(arch, "text/xml");
    const parserError = doc.querySelector("parsererror");
    if (parserError) {
        throw new Error(`Invalid view architecture: ${parserError.textContent.trim().slice(0, 300)}`);
    }
    if (!doc.documentElement) {
        throw new Error("The view architecture has no root element.");
    }
    return doc.documentElement;
}

/**
 * Every field name used by an architecture. Useful to know which definitions
 * must be asked to `fields_get()` before rendering.
 *
 * @param {string} arch
 * @returns {string[]}
 */
export function collectFieldNames(arch) {
    const root = parseArch(arch);
    const names = new Set();
    for (const field of root.querySelectorAll("field")) {
        const name = attr(field, "name");
        if (name) {
            names.add(name);
        }
    }
    return [...names];
}

export function collectArchFieldNames(arch) {
    return collectFieldNames(arch);
}

/**
 * A modifier can only be evaluated when its expression is a constant: this
 * renderer loads no record, so `invisible="state == 'done'"` cannot be decided
 * and the node is displayed. Only the literals below hide a node.
 */
function isAlwaysHidden(expression) {
    if (!expression) {
        return false;
    }
    return TRUE_LITERALS.has(String(expression).trim());
}

/* Node index                                                                 */

/** Path segment of an architecture node, e.g. `field[name=partner_id]`. */
function describe(element) {
    const tag = element.tagName;
    const name = attr(element, "name");
    const parent = element.parentNode;
    const siblings =
        parent && parent.nodeType === Node.ELEMENT_NODE
            ? [...parent.children].filter((child) => child.tagName === tag)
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

function serializeNode(element) {
    try {
        return new XMLSerializer().serializeToString(element);
    } catch {
        return "";
    }
}

/**
 * Walk the architecture in document order. Each node gets a stable id and the
 * data the inspector shows: tag, path, attributes and its raw XML.
 *
 * @param {Element} root
 * @returns {{ nodes: Object, ids: WeakMap<Element, string> }}
 */
function indexArch(root) {
    const nodes = {};
    const ids = new WeakMap();
    let counter = 0;
    const walk = (element, parentPath) => {
        const path = parentPath ? `${parentPath} > ${describe(element)}` : describe(element);
        const id = `cvr_${counter++}`;
        ids.set(element, id);
        nodes[id] = {
            id,
            tag: element.tagName,
            name: attr(element, "name") || "",
            path,
            attrs: [...element.attributes].map((attribute) => [attribute.name, attribute.value]),
            xml: serializeNode(element),
        };
        for (const child of element.children) {
            walk(child, path);
        }
    };
    walk(root, "");
    return { nodes, ids };
}

/**
 * Copy the node id onto a generated element, so a click on it selects its XML
 * node. One node can tag several elements (a list column tags its header cell
 * and its example cell).
 */
function tagArchNode(element, archNode, ctx) {
    if (!element || !archNode) {
        return element || null;
    }
    const id = ctx.ids.get(archNode);
    if (id) {
        element.dataset.cvrNode = id;
    }
    return element;
}

/* Field rendering                                                            */

/**
 * The heart of this renderer: a field is displayed by its technical name.
 *
 * @param {Object} definition the field definition from `fields_get()`
 * @param {string} name the technical field name
 * @returns {HTMLElement} `<span class="o_cvr_field_name">name</span>`
 */
function renderFieldName(definition, name) {
    const span = el("span", "o_cvr_field_name", name);
    if (definition && definition.type) {
        span.dataset.fieldType = definition.type;
        span.title = `${name} — ${definition.string || name} (${definition.type})`;
    }
    return span;
}

/**
 * Notes printed next to the field name, so the architecture itself is visible:
 * the field type, its widget and an embedded subview when there is one.
 */
function appendFieldNotes(target, node, definition) {
    if (definition && definition.type) {
        target.append(el("span", "o_cvr_muted", ` ${definition.type}`));
    }
    const widget = attr(node, "widget");
    if (widget) {
        target.append(el("span", "o_cvr_muted", ` · widget="${widget}"`));
    }
    const subview = [...node.children].find((child) => SUBVIEW_TAGS.has(child.tagName));
    if (subview) {
        target.append(el("span", "o_cvr_muted", ` · <${subview.tagName}> subview`));
    }
    if (attr(node, "required")) {
        target.append(el("span", "o_cvr_muted", " · required"));
    }
}

function renderField(node, ctx, options = {}) {
    const name = attr(node, "name");
    if (!name || isAlwaysHidden(attr(node, "invisible"))) {
        return null;
    }
    const definition = ctx.fields[name] || {};
    const label = options.label || attr(node, "string") || definition.string || name;
    const wrapper = el(
        options.inline ? "span" : "div",
        options.inline ? "o_cvr_field o_cvr_field_inline" : "o_cvr_field"
    );
    wrapper.dataset.field = name;
    wrapper.dataset.fieldType = definition.type || "unknown";
    if (!options.inline) {
        wrapper.append(el("div", "o_cvr_field_label", label));
    }
    const value = el(options.inline ? "span" : "div", "o_cvr_field_value");
    value.append(renderFieldName(definition, name));
    appendFieldNotes(value, node, definition);
    wrapper.append(value);
    return wrapper;
}

/* Structural nodes                                                           */

function renderStandaloneLabel(node) {
    const label = el("div", "o_cvr_label", attr(node, "string") || attr(node, "for") || "");
    return label.textContent ? label : null;
}

function renderKeptTag(node, ctx) {
    const element = document.createElement(node.tagName);
    copyClass(node, element);
    const title = attr(node, "title");
    if (title) {
        element.setAttribute("title", title);
    }
    for (const child of node.childNodes) {
        if (child.nodeType === Node.TEXT_NODE) {
            const content = child.textContent.replace(/\s+/g, " ");
            if (content.trim()) {
                element.append(document.createTextNode(content));
            }
        } else if (child.nodeType === Node.ELEMENT_NODE) {
            const rendered = renderNode(child, ctx, { inline: true });
            if (rendered) {
                element.append(rendered);
            }
        }
    }
    return element;
}

function renderButton(node) {
    if (isAlwaysHidden(attr(node, "invisible"))) {
        return null;
    }
    const chip = el("span", "o_cvr_button", attr(node, "string") || attr(node, "name") || "Button");
    chip.setAttribute("role", "button");
    chip.setAttribute("aria-disabled", "true");
    const details = [attr(node, "type"), attr(node, "name")].filter(Boolean).join(" / ");
    if (details) {
        chip.title = details;
    }
    if (attr(node, "special")) {
        chip.classList.add("o_cvr_button_special");
    }
    return chip;
}

function renderGroup(node, ctx) {
    const group = el("div", "o_cvr_group");
    copyClass(node, group);
    const children = [...node.children];
    const columns = children.filter((child) => child.tagName === "group");
    const others = children.filter((child) => child.tagName !== "group");
    if (columns.length) {
        const row = el("div", "o_cvr_group_columns");
        for (const column of columns) {
            row.append(renderNode(column, ctx));
        }
        group.append(row);
    }
    if (others.length) {
        const block = el("div", "o_cvr_block");
        appendNodes(block, others, ctx);
        group.append(block);
    }
    return group;
}

function renderNotebook(node, ctx) {
    const notebook = el("div", "o_cvr_notebook");
    const tabs = el("div", "o_cvr_tabs");
    const panels = el("div", "o_cvr_panels");
    const pages = [...node.children].filter((child) => child.tagName === "page");
    pages.forEach((page, index) => {
        const title = attr(page, "string") || attr(page, "name") || `Page ${index + 1}`;
        const active = index === 0;
        const tab = el("span", "o_cvr_tab" + (active ? " o_cvr_tab_active" : ""), title);
        tab.setAttribute("role", "tab");
        tab.setAttribute("tabindex", "0");
        tab.setAttribute("aria-selected", active ? "true" : "false");
        tagArchNode(tab, page, ctx);
        const panel = el("div", "o_cvr_panel" + (active ? " o_cvr_panel_active" : ""));
        appendNodes(panel, [...page.children], ctx);
        const activate = () => {
            for (const other of tabs.children) {
                other.classList.remove("o_cvr_tab_active");
                other.setAttribute("aria-selected", "false");
            }
            for (const other of panels.children) {
                other.classList.remove("o_cvr_panel_active");
            }
            tab.classList.add("o_cvr_tab_active");
            tab.setAttribute("aria-selected", "true");
            panel.classList.add("o_cvr_panel_active");
        };
        tab.addEventListener("click", activate);
        tab.addEventListener("keydown", (ev) => {
            if (ev.key === "Enter" || ev.key === " ") {
                ev.preventDefault();
                activate();
            }
        });
        tabs.append(tab);
        panels.append(panel);
    });
    if (!pages.length) {
        return notebook;
    }
    notebook.append(tabs, panels);
    return notebook;
}

function renderBar(node, ctx, className) {
    const bar = el("div", className);
    appendNodes(bar, [...node.children], ctx);
    return bar;
}

/**
 * Render sibling nodes. A `<label for="x"/>` is folded into field `x`, so the
 * label is not displayed twice.
 */
function appendNodes(target, children, ctx) {
    const labelTexts = new Map();
    const fieldNames = new Set(
        children.filter((child) => child.tagName === "field").map((child) => attr(child, "name"))
    );
    for (const child of children) {
        if (child.tagName !== "label") {
            continue;
        }
        const forName = attr(child, "for");
        if (forName && fieldNames.has(forName)) {
            const definition = ctx.fields[forName] || {};
            labelTexts.set(forName, attr(child, "string") || definition.string || forName);
        }
    }
    for (const child of children) {
        if (child.tagName === "label" && labelTexts.has(attr(child, "for"))) {
            continue;
        }
        const rendered = renderNode(child, ctx, {
            label: labelTexts.get(attr(child, "name")),
        });
        if (rendered) {
            target.append(rendered);
        }
    }
}

function appendRenderedChildren(target, node, ctx) {
    appendNodes(target, [...node.children], ctx);
}

/** Render one architecture node, without its node id. */
function renderNodeElement(node, ctx, options = {}) {
    if (!node || node.nodeType !== Node.ELEMENT_NODE) {
        return null;
    }
    const tag = node.tagName;
    if (SKIPPED_TAGS.has(tag)) {
        return null;
    }
    switch (tag) {
        case "field":
            return renderField(node, ctx, options);
        case "label":
            return renderStandaloneLabel(node);
        case "group":
            return renderGroup(node, ctx);
        case "notebook":
            return renderNotebook(node, ctx);
        case "page": {
            const panel = el("div", "o_cvr_page");
            appendRenderedChildren(panel, node, ctx);
            return panel;
        }
        case "header":
            return renderBar(node, ctx, "o_cvr_header");
        case "footer":
            return renderBar(node, ctx, "o_cvr_footer");
        case "button":
            return renderButton(node);
        case "separator": {
            const separator = el("div", "o_cvr_separator");
            const label = attr(node, "string");
            if (label) {
                separator.append(el("span", "o_cvr_separator_label", label));
            }
            return separator;
        }
        case "div":
        case "sheet": {
            const block = el("div", "o_cvr_block");
            copyClass(node, block);
            appendRenderedChildren(block, node, ctx);
            return block;
        }
        default: {
            if (VOID_TAGS.has(tag)) {
                return document.createElement(tag);
            }
            if (KEPT_TAGS.has(tag)) {
                return renderKeptTag(node, ctx);
            }
            if (NEUTRALIZED_TAGS.has(tag)) {
                return el("span", "o_cvr_neutralized", `<${tag}>`);
            }
            const block = el("div", "o_cvr_block");
            block.dataset.cvrTag = tag;
            appendRenderedChildren(block, node, ctx);
            return block;
        }
    }
}

/** Render one architecture node and tag the result with its node id. */
function renderNode(node, ctx, options = {}) {
    return tagArchNode(renderNodeElement(node, ctx, options), node, ctx);
}

/* View layouts                                                              */

function renderForm(root, ctx) {
    const form = el("div", "o_cvr_form");
    tagArchNode(form, root, ctx);
    for (const child of root.children) {
        if (child.tagName === "sheet") {
            const sheet = el("div", "o_cvr_sheet");
            copyClass(child, sheet);
            tagArchNode(sheet, child, ctx);
            appendRenderedChildren(sheet, child, ctx);
            form.append(sheet);
        } else {
            const rendered = renderNode(child, ctx);
            if (rendered) {
                form.append(rendered);
            }
        }
    }
    return form;
}

function renderList(root, ctx) {
    const wrapper = el("div", "o_cvr_list");
    tagArchNode(wrapper, root, ctx);
    const columns = [...root.children].filter(
        (child) =>
            child.tagName === "field" &&
            attr(child, "name") &&
            !isAlwaysHidden(attr(child, "column_invisible"))
    );
    if (!columns.length) {
        wrapper.append(el("div", "o_cvr_notice", "This list view has no visible column."));
        return wrapper;
    }
    const grid = el("div", "o_cvr_list_grid");
    grid.style.setProperty("--o-cvr-columns", String(columns.length));
    grid.append(el("div", "o_cvr_list_caption", attr(root, "string") || ""));
    const header = el("div", "o_cvr_list_row o_cvr_list_header");
    for (const column of columns) {
        const name = attr(column, "name");
        const cell = el(
            "div",
            "o_cvr_list_cell o_cvr_list_header_cell",
            attr(column, "string") || (ctx.fields[name] || {}).string || name
        );
        tagArchNode(cell, column, ctx);
        header.append(cell);
    }
    grid.append(header);
    // A list view is a template for many records: one example row is enough to
    // show which field goes in which column.
    const row = el("div", "o_cvr_list_row");
    for (const column of columns) {
        const name = attr(column, "name");
        const cell = el("div", "o_cvr_list_cell");
        tagArchNode(cell, column, ctx);
        cell.append(renderFieldName(ctx.fields[name] || {}, name));
        row.append(cell);
    }
    grid.append(row);
    wrapper.append(grid);
    return wrapper;
}

/* Entry point                                                                */

/**
 * Render a view architecture showing field names instead of values.
 *
 * No `records` parameter: this renderer never looks at a record.
 *
 * The returned element also carries `cvrNodes`: the table of architecture
 * nodes, keyed by id, for the XML inspector.
 */
export function renderArch({ arch, viewType = "form", fields = {}, model } = {}) {
    const root = parseArch(arch);
    const { nodes, ids } = indexArch(root);
    const ctx = { fields, model, nodes, ids };
    const wrapper = el(
        "div",
        `o_cvr_rendered o_cvr_rendered_${viewType} o_cvr_rendered_mode_names`
    );
    switch (root.tagName) {
        case "form":
            wrapper.append(renderForm(root, ctx));
            break;
        case "list":
        case "tree":
            wrapper.append(renderList(root, ctx));
            break;
        default:
            wrapper.append(
                el(
                    "div",
                    "o_cvr_notice",
                    `The <${root.tagName}> view type is not supported by this renderer.`
                )
            );
    }
    wrapper.cvrNodes = nodes;
    return wrapper;
}
