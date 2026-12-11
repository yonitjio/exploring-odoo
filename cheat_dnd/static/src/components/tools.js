/** Geometry helpers shared by the pointer-based DnD demos. */

/**
 * Check whether a point lies inside a rectangle.
 *
 * The corner coordinates may be given in any order; they are normalised
 * with Math.min/Math.max before the comparison.
 *
 */
export function isPointInRectangle(pointX, pointY, rX1, rY1, rX2, rY2) {
    const minX = Math.min(rX1, rX2);
    const maxX = Math.max(rX1, rX2);
    const minY = Math.min(rY1, rY2);
    const maxY = Math.max(rY1, rY2);
    return pointX >= minX && pointX <= maxX && pointY >= minY && pointY <= maxY;
}
