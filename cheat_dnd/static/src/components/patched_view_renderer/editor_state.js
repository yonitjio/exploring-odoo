import { proxy } from "@odoo/owl";

/**
 * State shared by the action, the patched renderers and the inspector.
 *
 * `enabled` is true while the demo action is mounted. The patches check it at
 * runtime, so they stay inert on other views of the web client.
 */
export const editingState = {
    isEditing: false
}

export const editorState = proxy({
    selectedId: null,
    /** Map of XML node id -> { id, tag, name, path, attrs, xml }. */
    nodes: {},
});
