import { SYSTEM } from "../const.mjs";

/**
 * The fields the system adds to every Item compendium's index so that pack rows can show an item's point
 * cost without loading the documents themselves.
 *
 * @type {string[]}
 */
export const ITEM_INDEX_FIELDS = ["system.pointCost", "system.ignoreCost"];

/**
 * The cost-sorting states a pack's rows can be in, in the order the header button cycles through them.
 * `null` is the off state, which leaves core's own ordering (alphabetical or manual) alone.
 *
 * @type {Array<string | null>}
 */
const SORT_MODES = [null, "asc", "desc"];

/**
 * The button icon and tooltip for each cost-sorting state, keyed by mode with `"off"` standing in for the
 * `null` one.
 *
 * @type {Record<string, {icon: string, label: string}>}
 */
const SORT_MODE_DISPLAY = {
    off: { icon: "fa-solid fa-coins", label: "ESC.SortByCost.Off" },
    asc: { icon: "fa-solid fa-arrow-down-1-9", label: "ESC.SortByCost.Ascending" },
    desc: { icon: "fa-solid fa-arrow-down-9-1", label: "ESC.SortByCost.Descending" },
};

/**
 * Read the point cost a compendium row should display, or `null` for none. A cost of zero, an unset cost
 * and an item flagged to ignore costs all count as "no cost" — the same rule the item sheet's footer uses
 * to hide the field.
 *
 * @param {object} indexEntry - An entry of a pack's index.
 * @returns {number | null} The cost to display.
 */
function getDisplayCost(indexEntry) {
    if (indexEntry?.system?.ignoreCost) return null;
    return indexEntry?.system?.pointCost || null;
}

/**
 * Read the point cost a row sorts by. Everything the rows show no cost for — zero, unset, or flagged to
 * ignore costs — sorts as zero, so those rows group at the cheap end of the list.
 *
 * @param {object} indexEntry - An entry of a pack's index.
 * @returns {number} The cost to sort by.
 */
function getSortCost(indexEntry) {
    return getDisplayCost(indexEntry) ?? 0;
}

/**
 * Read the cost-sorting state stored for a pack.
 *
 * @param {string} packId - The pack's collection id.
 * @returns {string | null} One of {@link SORT_MODES}.
 */
function getSortMode(packId) {
    const modes = game.settings.get(SYSTEM.ID, "compendiumCostSort") ?? {};
    return SORT_MODES.includes(modes[packId]) ? modes[packId] : null;
}

/**
 * Advance a pack to the next cost-sorting state and store it.
 *
 * @param {string} packId - The pack's collection id.
 * @returns {Promise<void>}
 */
async function cycleSortMode(packId) {
    const modes = { ...(game.settings.get(SYSTEM.ID, "compendiumCostSort") ?? {}) };
    const next = SORT_MODES[(SORT_MODES.indexOf(getSortMode(packId)) + 1) % SORT_MODES.length];

    if (next === null) delete modes[packId];
    else modes[packId] = next;

    await game.settings.set(SYSTEM.ID, "compendiumCostSort", modes);
}

/**
 * Add the button that cycles a pack's rows through the cost-sorting states, alongside core's own search and
 * sort controls. The button carries its own listener rather than a `data-action`: actions belong to the
 * application class, which this system does not own.
 *
 * @param {foundry.applications.sidebar.apps.Compendium} app - The rendered compendium browser.
 * @param {HTMLElement} element - The application's root element.
 * @param {string | null} mode - The pack's current cost-sorting state.
 * @returns {void}
 */
function addSortButton(app, element, mode) {
    const search = element.querySelector("search");
    if (!search) return;

    // A re-render replaces the header wholesale, but a partial one may hand back the button we already added.
    search.querySelector(":scope > .esc-sort-cost")?.remove();

    const { icon, label } = SORT_MODE_DISPLAY[mode ?? "off"];
    const button = document.createElement("button");
    button.type = "button";
    button.className = `inline-control esc-sort-cost icon ${icon}`;
    if (mode) button.classList.add("active");
    button.dataset.tooltip = game.i18n.localize(label);
    button.ariaLabel = game.i18n.localize(label);
    button.addEventListener("click", async () => {
        await cycleSortMode(app.collection.collection);
        app.render();
    });

    // Sit next to core's sort toggle, ahead of the collapse-all button that ends the row.
    const collapseAll = search.querySelector(":scope > .collapse-all");
    if (collapseAll) collapseAll.before(button);
    else search.append(button);
}

/**
 * Reorder each list of rows by point cost. Only entries move: folders keep their positions at the head of
 * the list they belong to, the way core lays them out. The sort is stable, so rows of equal cost stay in
 * whatever order core's own sorting mode gave them.
 *
 * @param {foundry.documents.collections.CompendiumCollection} pack - The pack being displayed.
 * @param {HTMLElement} element - The application's root element.
 * @param {string} mode - The pack's current cost-sorting state, `"asc"` or `"desc"`.
 * @returns {void}
 */
function sortRowsByCost(pack, element, mode) {
    const sign = mode === "desc" ? -1 : 1;

    for (const list of element.querySelectorAll(".directory-list, ol.subdirectory")) {
        const rows = Array.from(list.querySelectorAll(":scope > .directory-item.entry[data-entry-id]"));
        if (rows.length < 2) continue;

        rows.sort((a, b) => {
            const costA = getSortCost(pack.index.get(a.dataset.entryId));
            const costB = getSortCost(pack.index.get(b.dataset.entryId));
            return sign * (costA - costB);
        });

        // Re-appending a node that is already in the list moves it, so this leaves the folders in place and
        // rebuilds the entries after them in cost order.
        list.append(...rows);
    }
}

/**
 * Append each entry's point cost to the rows of a rendered Item compendium, and order those rows by cost
 * when the pack is set to.
 *
 * This runs off the render hook rather than a `Compendium` subclass because a pack's `applicationClass` is
 * fixed when the pack is constructed: a compendium the user creates mid-session would keep the core class
 * and miss out. The hook fires for every class in the application's inheritance chain, so it catches those
 * packs and any a module may have re-classed.
 *
 * @param {foundry.applications.sidebar.apps.Compendium} app - The rendered compendium browser.
 * @param {HTMLElement} element - The application's root element.
 * @returns {Promise<void>}
 */
export async function onRenderCompendium(app, element) {
    const pack = app.collection;
    if (pack?.documentName !== "Item") return;

    // Rows are drawn from the index Foundry loaded at startup, which only carries the core fields. Pull the
    // fuller index the first time a pack is opened — it merges into the entries the rendered tree already
    // holds, so no re-render is needed, and the pack counts as indexed from then on.
    if (!pack.indexed) {
        await pack.getIndex();
        if (!element.isConnected) return;
    }

    for (const row of element.querySelectorAll(".directory-item.entry[data-entry-id]")) {
        // Re-renders rebuild the list, but a partial refresh may hand back a row that was already tagged.
        row.querySelector(":scope > .esc-point-cost")?.remove();

        const cost = getDisplayCost(pack.index.get(row.dataset.entryId));
        if (cost === null) continue;

        const tag = document.createElement("span");
        tag.className = "esc-point-cost";
        tag.textContent = String(cost);
        tag.dataset.tooltip = game.i18n.localize("ESC.PointCost");
        row.append(tag);
    }

    const mode = getSortMode(pack.collection);
    addSortButton(app, element, mode);
    if (mode) sortRowsByCost(pack, element, mode);
}

/**
 * Register the fields the compendium rows need. Foundry has already loaded a core-fields-only index by the
 * time a system can do this, so registering here does not itself fetch anything — it makes each pack report
 * itself as under-indexed, which is what prompts {@link onRenderCompendium} to pull the fuller index.
 *
 * @returns {void}
 */
export function registerItemIndexFields() {
    CONFIG.Item.compendiumIndexFields.push(...ITEM_INDEX_FIELDS);
}
