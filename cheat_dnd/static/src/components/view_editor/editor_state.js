import { proxy } from "@odoo/owl";

/**
 * State shared by the systray button and the editor.
 *
 * The systray button fills it from the current form controller and opens the
 * editor. The editor reads it once when it starts, then works on its own copy
 * of the architecture: nothing here is ever written back to the server.
 */
export const veState = proxy({
    open: false,
    resModel: "",
    resId: false,
    viewId: false,
    context: {},
});
