import { SYSTEM } from "./const.mjs";

const PARTIAL_PATHS = [
    "sheets/parts/capacity-header.hbs",
    "sheets/parts/melee-block.hbs",
    "sheets/parts/properties-header.hbs",
    "sheets/parts/save-box.hbs",
    "sheets/parts/ranged-block.hbs",
    "sheets/parts/unit-abilities.hbs",
    "sheets/parts/unit-defenses.hbs",
    "sheets/parts/unit-header-stats.hbs",
    "sheets/parts/unit-items.hbs",
    "sheets/parts/unit-skills.hbs",
    "sheets/parts/unit-stats-sidebar.hbs",
    "sheets/parts/unit-stats-defense.hbs",
    "sheets/parts/unit-notes.hbs",
    "sheets/parts/unit-token-effects.hbs",
    "sheets/parts/unit-weapons.hbs",
    "sheets/parts/item-effects.hbs",
    "sheets/parts/item-footer.hbs",
    "sheets/parts/barks-editor.hbs",
    "sheets/parts/item-bark-slot.hbs",
    "chat/effect-display.hbs",
    "chat/item-display.hbs",
    "chat/defense-display.hbs",
    "chat/defense-stats-display.hbs",
    "chat/skill-display.hbs",
    "chat/weapon-display.hbs",
    "chat/weapon-attack.hbs",
    "chat/parts/on-use-effects.hbs",
    "chat/parts/item-extras.hbs",
    "canvas/token-effects-tooltip.hbs",
].map((path) => `${SYSTEM.TEMPLATE_PATH}/${path}`);

/** @type {Promise<void> | null} */
let _preloadPromise = null;

const getTemplateFn = foundry?.applications?.handlebars?.getTemplate ?? globalThis.getTemplate;

/**
 * Request all template partials from the server, cache them, and register shorthand aliases.
 * Safe to call multiple times — subsequent calls return the same resolved promise.
 * Partials are available by their paths as well as through `esc.${partialName}`.
 *
 * @returns {Promise<void>}
 */
export function preloadHandlebarsTemplates() {
    if (!_preloadPromise) {
        _preloadPromise = _doPreloadHandlebarsTemplates();
    }
    return _preloadPromise;
}

async function _doPreloadHandlebarsTemplates() {
    // Fetched in parallel: the partials are independent, and requesting them one at a time serializes a
    // round trip per template into startup — barely noticeable locally, tens of ms for a remote player.
    await Promise.all(
        PARTIAL_PATHS.map(async (path) => {
            const compiled = await getTemplateFn(path);
            const filename = path.split("/").pop().replace(".hbs", "");
            Handlebars.registerPartial(`esc.${filename}`, compiled);
        }),
    );
    console.log(`Escalation | Registered ${PARTIAL_PATHS.length} template partial aliases`);
}

/**
 * Generate an ID-suitable string from a name.
 * The length of the string can be limited, and siblings can be provided to ensure uniqueness of the new ID string.
 *
 * @param {string} name - The name to generate an ID from.
 * @param {object} [options] - Options for ID generation.
 * @param {number} [options.length=16] - The length of the ID string to generate.
 * @param {Array<{id: string} | {_id: string}>} [options.siblings] - An array of objects to check for ID uniqueness.
 * @returns {string} The generated ID string.
 */
export function generateId(name, { length = 16, siblings = [] } = {}) {
    if (!Number.isNumeric(length)) throw new Error("ID length must be defined");
    if (length <= 3) throw new Error("ID length must be greater than 3");

    let id = name
        .split(" ")
        .map((word, index) => {
            const part = word.slugify({ replacement: "", strict: true });
            return index ? part.titleCase() : part;
        })
        .join("");
    id = id.slice(0, length - 3).padEnd(length, "0");

    if (siblings) {
        const existingIds = new Set(siblings.filter((s) => s.id || s._id).map((s) => s.id || s._id));
        while (existingIds.has(id)) {
            const counter = Number(id.slice(-3));
            id = id.slice(0, -3) + String(counter + 1).padStart(3, "0");
        }
    }

    return id;
}
