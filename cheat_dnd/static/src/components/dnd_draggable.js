/**
 * Demo 3 — drag and drop with Odoo's built-in `useDraggable` hook.
 *
 * The hook manages the pointer plumbing and the ghost element; this
 * component only tracks the dragged index, the trash zone highlight
 * and the drop target. The geometry helpers at the bottom are shared
 * with `dnd_pointer.js`.
 */

import { Component, onMounted, onPatched, proxy, signal, useListener, useProps } from "@odoo/owl";
import { useDraggable } from "@web/core/utils/draggable";
import { isPointInRectangle } from "./tools";

const INITIAL_TODOS = Object.freeze([
    { id: 1, title: "Design wireframes", done: false },
    { id: 2, title: "Set up Odoo 20 environment", done: true },
    { id: 3, title: "Implement OWL components", done: false },
    { id: 4, title: "Write QUnit tests", done: false },
]);

function makeTodos() {
    return INITIAL_TODOS.map((todo) => ({ ...todo }));
}

/** `useDraggable` demo component (see dnd_draggable.xml). */
export class DndDraggable extends Component {
    static template = "cheat_dnd.DndDraggable";
    props = useProps();

    setup() {
        this.mainRef = signal.ref();
        this.listRef = signal.ref();
        this.trashRef = signal.ref();
        this.state = proxy({
            todos: makeTodos(),
            draggingIndex: null,
            trashActive: false,
        });

        this.listRect = null;

        onMounted(() => this.refreshListRect());
        onPatched(() => this.refreshListRect());
        useListener(window, "resize", () => this.refreshListRect());

        /* Drag plumbing: useDraggable hook (demo-specific)                  */

        useDraggable({
            ref: this.mainRef,
            elements: ".o_draggable_todo",
            cursor: "grabbing",
            onDragStart: ({ element }) => {
                this.state.draggingIndex = Number(element.dataset.index);
            },
            onDrag: ({ x, y }) => {
                this.state.trashActive = this.isInTrash(x, y);
            },
            onDrop: ({ x, y }) => {
                this.onDropAt(x, y);
                this.resetDragState();
            },
            onDragEnd: () => {
                this.resetDragState();
            },
        });
    }

    /* Shared with dnd_pointer.js (identical)                                */

    /**
     * Re-measure only while no drag is running: the hook takes the dragged
     * row out of flow before onDragStart, and onPatched runs after
     * onDragEnd's cleanup.
     */
    refreshListRect() {
        if (this.state.draggingIndex !== null || !this.listRef()) {
            return;
        }
        this.listRect = this.listRef().getBoundingClientRect();
    }

    isInList(x, y) {
        if (!this.listRect) {
            return false;
        }
        const { left, top, right, bottom } = this.listRect;
        return isPointInRectangle(x, y, left, top, right, bottom);
    }

    isInTrash(x, y) {
        const trash = this.trashRef();
        if (!trash) {
            return false;
        }
        const { left, top, right, bottom } = trash.getBoundingClientRect();
        return isPointInRectangle(x, y, left, top, right, bottom);
    }

    targetIndexAt(x, y) {
        const fromIndex = this.state.draggingIndex;
        const els = [...this.listRef().querySelectorAll(".o_draggable_todo")].filter(
            (el) => Number(el.dataset.index) !== fromIndex
        );
        for (const el of els) {
            const rect = el.getBoundingClientRect();
            if (isPointInRectangle(x, y, rect.left, rect.top, rect.right, rect.bottom)) {
                return Number(el.dataset.index);
            }
        }
        if (this.isInList(x, y)) {
            return this.state.todos.length - 1; // last item
        }
        return -1;
    }

    onDropAt(x, y) {
        if (this.state.draggingIndex === null) {
            return;
        }
        if (this.isInTrash(x, y)) {
            this.removeDragged();
            return;
        }
        this.moveItem(this.state.draggingIndex, this.targetIndexAt(x, y));
    }

    moveItem(fromIndex, targetIndex) {
        if (fromIndex === null || targetIndex < 0 || fromIndex === targetIndex) {
            return;
        }
        const [movedItem] = this.state.todos.splice(fromIndex, 1);
        if (!movedItem) {
            return;
        }
        this.state.todos.splice(targetIndex, 0, movedItem);
    }

    removeDragged() {
        if (this.state.draggingIndex === null) {
            return;
        }
        this.state.todos.splice(this.state.draggingIndex, 1);
    }

    resetDragState() {
        this.state.draggingIndex = null;
        this.state.trashActive = false;
    }

    /* Handlers                                                              */

    reset() {
        this.resetDragState();
        this.state.todos = makeTodos();
    }

    toggleDone(todo) {
        todo.done = !todo.done;
    }
}
