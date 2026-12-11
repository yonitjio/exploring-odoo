/**
 * Demo 2 — custom drag and drop with raw Pointer Events.
 *
 * Tracks a single pointer (pointerdown/move/up/cancel) with
 * `setPointerCapture`, moves the dragged row with a CSS translate,
 * and hit-tests the trash zone and sibling rows on drop.
 * The geometry helpers at the bottom are shared with `dnd_draggable.js`.
 */

import { Component, onMounted, onPatched, proxy, signal, useListener, useProps } from "@odoo/owl";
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

/** Pointer-events demo component (see dnd_pointer.xml). */
export class DndPointer extends Component {
    static template = "cheat_dnd.DndPointer";
    props = useProps();

    setup() {
        this.listRef = signal.ref();
        this.trashRef = signal.ref();
        this.state = proxy({
            todos: makeTodos(),
            draggingIndex: null,
            trashActive: false,
            offsetX: 0, 
            offsetY: 0, 
        });

        this.listRect = null;
        this.pointerId = null; 
        this.startX = 0; 
        this.startY = 0; 

        onMounted(() => this.refreshListRect());
        onPatched(() => this.refreshListRect());
        useListener(window, "resize", () => this.refreshListRect());
    }

    /* Drag plumbing: raw pointer events (demo-specific)                     */

    onPointerDown(ev, index) {
        if (ev.button !== 0 || ev.target.tagName === "INPUT") {
            return;
        }
        this.pointerId = ev.pointerId;
        this.startY = ev.clientY;
        this.startX = ev.clientX;
        ev.currentTarget.setPointerCapture(ev.pointerId);
        this.state.draggingIndex = index;
        this.state.offsetY = 0;
        this.state.offsetX = 0;
    }

    onPointerMove(ev, index) {
        if (ev.pointerId !== this.pointerId || this.state.draggingIndex !== index) {
            return;
        }
        this.state.offsetY = ev.clientY - this.startY;
        this.state.offsetX = ev.clientX - this.startX;
        this.state.trashActive = this.isInTrash(ev.x, ev.y);
    }

    onPointerUp(ev, index) {
        if (ev.pointerId !== this.pointerId) {
            return;
        }
        try {
            if (this.state.draggingIndex === index) {
                this.onDropAt(ev.x, ev.y);
            }
        } finally {
            this.pointerId = null;
            this.resetDragState();
        }
    }

    onPointerCancel(ev, index) {
        if (this.isActiveDrag(ev, index)) {
            this.resetDragState();
        }
    }

    isActiveDrag(ev, index) {
        return this.state.draggingIndex === index && ev.pointerId === this.pointerId;
    }

    /* Shared with dnd_draggable.js (identical)                              */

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
        this.state.offsetY = 0; 
        this.state.offsetX = 0; 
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
