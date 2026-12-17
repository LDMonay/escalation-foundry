/**
 * Escalation's own measured templates.
 *
 * Foundry v14 deprecated MeasuredTemplate and folded it into Region: the "Measurement Controls" group is
 * hidden (`TemplateLayer.prepareSceneControls` returns `visible: false`) and the ruler-combined icon now
 * lives in the Regions group as the `templateMode` toggle. Region shapes are a closed enum, so a bespoke
 * geometry class is not an option — but the `grid` shape type takes an explicit list of grid offsets, which
 * is exactly what a generated cell pattern needs.
 *
 * Each template is therefore a Region carrying a single `grid` shape, created through
 * `canvas.regions.placeRegion` with the same document data core's template mode uses, so an Escalation
 * template is indistinguishable from a core one apart from its shape.
 */

/**
 * The templates this module offers, keyed by the id used in the scene controls and localization.
 *
 * @type {readonly string[]}
 */
export const TEMPLATE_SHAPES = /** @type {const} */ (["cross", "xShaped"]);

/**
 * The highest level offered while placing. Levels are cycled with the mouse wheel, so this only bounds
 * the wheel — {@link templateOffsets} is defined for any level.
 *
 * @type {number}
 */
const MAX_LEVEL = 8;

/**
 * The grid spaces covered by a template at a given level, relative to its origin space.
 *
 * At level `n` both templates fit the square of grid spaces within `n` of the origin, and both cover
 * `2n² + 2n + 1` of them — 5, 13, 25, 41, 61, 85, ... — but they distribute that area differently:
 *
 * - **Cross** is the diamond of spaces within `n` steps counting diagonals as two: `|di| + |dj| <= n`.
 * - **X-Shaped** is a solid centre square of radius `floor(n / 2)` plus a square of side `ceil(n / 2)` in
 *   each of the four corners of the level's bounding square.
 *
 * The two areas agreeing at every level is an exact identity rather than a coincidence:
 * `(2·floor(n/2) + 1)² + 4·ceil(n/2)² === 2n² + 2n + 1`. The templates are therefore interchangeable in
 * cost at any level, differing only in whether their reach runs along the axes or the diagonals.
 *
 * Foundry grid offsets are `{i, j}` with `i` the row (y) and `j` the column (x); both templates are
 * symmetric in the two axes, so the distinction only matters for the caller's origin.
 *
 * @param {string} shape                 One of {@link TEMPLATE_SHAPES}
 * @param {number} level                 The 1-based level
 * @param {GridOffset2D} [center]        The grid space to centre the pattern on
 * @returns {GridOffset2D[]}             The covered grid spaces
 */
export function templateOffsets(shape, level, center = { i: 0, j: 0 }) {
    const core = Math.floor(level / 2); // Radius of the X's solid centre square.
    const corner = Math.ceil(level / 2); // Side of each of the X's corner squares.
    const offsets = [];
    for (let di = -level; di <= level; di++) {
        for (let dj = -level; dj <= level; dj++) {
            const covered =
                shape === "cross"
                    ? Math.abs(di) + Math.abs(dj) <= level
                    : Math.max(Math.abs(di), Math.abs(dj)) <= core ||
                      Math.min(Math.abs(di), Math.abs(dj)) > level - corner;
            if (covered) offsets.push({ i: center.i + di, j: center.j + dj });
        }
    }
    return offsets;
}

/**
 * Place one of the system's templates on the canvas, following the cursor until the user clicks.
 *
 * The document data mirrors what core's template mode produces (see `RegionLayer#_createDragPreviewData`),
 * notably `restriction`, which clips the template's area at edges that block movement, and `highlightMode:
 * "coverage"`, which highlights the covered grid spaces rather than the shape outline.
 *
 * Both patterns are symmetric under the 90° rotation a square grid allows, so rotation is pointless here
 * and the mouse wheel is repurposed to cycle the template's level instead.
 *
 * @param {string} shape                 One of {@link TEMPLATE_SHAPES}
 * @param {object} [options]
 * @param {number} [options.level=1]     The level to start at
 * @returns {Promise<RegionDocument|null>}  The created Region, or null if the placement was cancelled
 */
export async function placeTemplate(shape, { level = 1 } = {}) {
    if (!canvas.ready) return null;
    if (!canvas.grid.isSquare) {
        ui.notifications.warn(game.i18n.localize("ESC.Templates.SquareGridOnly"));
        return null;
    }

    // Build the pattern on the origin grid space; `placeRegion` translates it to the cursor from there.
    const center = { i: 0, j: 0 };
    const label = game.i18n.localize(`ESC.Templates.${shape}`);

    return canvas.regions.placeRegion(
        {
            name: `${label} ${level}`,
            color: game.user.color,
            shapes: [
                {
                    type: "grid",
                    offsets: templateOffsets(shape, level, center),
                    origin: canvas.grid.getCenterPoint(center),
                },
            ],
            levels: [canvas.level.id],
            restriction: { enabled: true, type: "move" },
            visibility: CONST.REGION_VISIBILITY.ALWAYS,
            highlightMode: "coverage",
            ownership: { [game.user.id]: CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER },
        },
        {
            onRotate: ({ event, document, shape: placed }) => {
                // Wheel delta is positive scrolling down, which should shrink the template rather than
                // grow it, so the level moves against the delta.
                const next = Math.clamp(level - Math.sign(event.delta), 1, MAX_LEVEL);
                if (next === level) return false;
                level = next;

                // Rebuild around the space the preview currently sits on, so changing level grows and
                // shrinks the template in place instead of moving it.
                const origin = canvas.grid.getOffset(placed.origin);
                placed.updateSource({ offsets: templateOffsets(shape, level, origin) });
                document.updateSource({ name: `${label} ${level}` });

                // Suppress core's own rotation handling; the shape has already been replaced.
                return false;
            },
        },
    );
}

/**
 * Add the system's templates to the Regions control group, alongside core's own shapes.
 *
 * @param {Record<string, SceneControl>} controls
 */
export function onGetSceneControlButtons(controls) {
    const regions = controls.regions;
    if (!regions) return;

    // Fractional orders slot these in right after the template-mode toggle without renumbering core's tools.
    regions.tools.escalationCross = {
        name: "escalationCross",
        order: 2.1,
        title: "ESC.Templates.cross",
        icon: "fa-solid fa-plus",
        button: true,
        onChange: () => placeTemplate("cross"),
    };
    regions.tools.escalationXShaped = {
        name: "escalationXShaped",
        order: 2.2,
        title: "ESC.Templates.xShaped",
        icon: "fa-solid fa-xmark",
        button: true,
        onChange: () => placeTemplate("xShaped"),
    };
}
