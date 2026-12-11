/**
 * Demo 1 — drag and drop with the native HTML5 DnD API.
 *
 * Rows are `draggable="true"`; the dragged index travels through
 * `dataTransfer` ("text/plain") and is validated on drop.
 */

import { Component, proxy, useProps } from "@odoo/owl";

const INITIAL_TODOS = [
    { id: 1, title: "Design wireframes", done: false },
    { id: 2, title: "Set up Odoo 20 environment", done: true },
    { id: 3, title: "Implement OWL components", done: false },
    { id: 4, title: "Write QUnit tests", done: false },
];

const makeTodos = () => INITIAL_TODOS.map((todo) => ({ ...todo }));

/** Native HTML5 DnD demo component (see dnd_api.xml). */
export class DndApi extends Component {
    static template = "cheat_dnd.DndApi";
    props = useProps();

    setup() {
        this.state = proxy({
            todos: makeTodos(),
            draggingIndex: null,
            trashActive: false,
        });
    }

    /* Drag handlers (native HTML5 DnD)                                      */

    onDragStart(ev, index) {
        this.state.draggingIndex = index;
        ev.dataTransfer.effectAllowed = "move";
        ev.dataTransfer.setData("text/plain", String(index));
    }

    onDragOver(ev) {
        ev.preventDefault(); // Required to allow drop
        ev.dataTransfer.dropEffect = "move";
    }

    onDrop(ev, targetIndex) {
        ev.preventDefault();

        const fromIndex = this.takeDraggedIndex(ev);
        if (fromIndex === null || fromIndex === targetIndex) {
            this.resetDragState();
            return;
        }

        const [movedItem] = this.state.todos.splice(fromIndex, 1);
        this.state.todos.splice(targetIndex, 0, movedItem);
        this.resetDragState();
    }

    onDragEnd() {
        this.resetDragState();
    }

    /* Trash zone                                                            */

    onTrashDragOver(ev) {
        ev.preventDefault();
        ev.dataTransfer.dropEffect = "move";
        this.state.trashActive = true;
    }

    onTrashDragLeave() {
        this.state.trashActive = false;
    }

    onTrashDrop(ev) {
        ev.preventDefault();

        const index = this.takeDraggedIndex(ev);
        if (index !== null) {
            this.state.todos.splice(index, 1);
        }
        this.resetDragState();
    }

    /* Helpers                                                               */

    /** Dragged index, validated against the current list. */
    takeDraggedIndex(ev) {
        const raw = ev.dataTransfer ? ev.dataTransfer.getData("text/plain") : "";
        const index = raw === "" ? this.state.draggingIndex : Number(raw);
        const isValid = Number.isInteger(index) && index >= 0 && index < this.state.todos.length;
        return isValid ? index : null;
    }

    reset() {
        this.state.todos = makeTodos();
        this.resetDragState();
    }

    resetDragState() {
        this.state.draggingIndex = null;
        this.state.trashActive = false;
    }

    toggleDone(todo) {
        todo.done = !todo.done;
    }
}
