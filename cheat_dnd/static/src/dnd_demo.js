/**
 * DnD showcase action — entry point of the drag-and-drop comparison.
 *
 * Renders the three demo components side by side (native HTML5 DnD,
 * raw Pointer Events and Odoo's `useDraggable` hook); all logic lives
 * in `components/dnd_api.js`, `dnd_pointer.js` and `dnd_draggable.js`.
 */

import { Component, useProps } from "@odoo/owl";
import { registry } from "@web/core/registry";
import { DndApi } from "./components/dnd_api";
import { DndPointer } from "./components/dnd_pointer";
import { DndDraggable } from "./components/dnd_draggable";

/** Root component of the `cheat_dnd` client action (see dnd_demo.xml). */
export class DndDemo extends Component {
    static template = "cheat_dnd.DndDemo";
    static components = {
        DndApi,
        DndPointer,
        DndDraggable,
    };

    props = useProps();
}

registry.category("actions").add("cheat_dnd", DndDemo);