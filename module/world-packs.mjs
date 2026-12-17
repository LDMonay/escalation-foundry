import { SYSTEM } from "./const.mjs";

/**
 * The compendiums a fresh world is set up with, so a GM has somewhere to collect their own content
 * without building the packs by hand.
 *
 * These are deliberately *world* packs (`world.<name>`) rather than packs declared in system.json.
 * A system pack lives in the installed system directory: it is locked until the GM unlocks it, its
 * contents are then shared by every world running this system, and a system update overwrites it.
 * A world pack lives in the world's own folder, starts unlocked (`CompendiumCollection#locked`
 * defaults to `packageType !== "world"`), and no system update ever touches it.
 *
 * `itemType` is the Item type whose sheet import button opens the pack — see
 * {@link ItemCompendiumSettings} and the `itemCompendiums` setting.
 *
 * @type {{name: string, label: string, type: string, itemType: string}[]}
 */
export const WORLD_PACKS = [
    { name: "discoverable-weapons", label: "ESC.Packs.Weapons", type: "Item", itemType: "weapon" },
    { name: "discoverable-equipment", label: "ESC.Packs.Equipment", type: "Item", itemType: "equipment" },
    { name: "discoverable-abilities", label: "ESC.Packs.Abilities", type: "Item", itemType: "ability" },
    { name: "discoverable-skills", label: "ESC.Packs.Skills", type: "Item", itemType: "skill" },
    { name: "discoverable-armor", label: "ESC.Packs.Armor", type: "Item", itemType: "armor" },
    { name: "discoverable-unit-templates", label: "ESC.Packs.UnitTemplates", type: "Item", itemType: "unitTemplate" },
];

/**
 * Name of the compendium folder the pre-created packs are filed under. Worlds that ran an earlier
 * version already own a folder by this name (it came from the system's `packFolders`), so matching
 * on it keeps the sidebar layout those worlds already have.
 *
 * @type {string}
 */
const FOLDER_NAME = "Available Content";

/**
 * The pack id each item type points at by default, e.g. `{weapon: "world.discoverable-weapons"}`.
 *
 * @returns {Record<string, string>}
 */
export function getDefaultItemCompendiums() {
    return Object.fromEntries(WORLD_PACKS.map((pack) => [pack.itemType, `world.${pack.name}`]));
}

/**
 * Find — or create — the compendium folder the pre-created packs live in.
 *
 * @returns {Promise<Folder | null>}
 */
async function getPackFolder() {
    const existing = game.folders.find((folder) => folder.type === "Compendium" && folder.name === FOLDER_NAME);
    if (existing) return existing;

    return Folder.create({ name: FOLDER_NAME, type: "Compendium", color: "#6f5499", sorting: "m" });
}

/**
 * Create this world's copy of the discoverable packs, once.
 *
 * A pack is only ever created if the world has never had it: `provisionedWorldPacks` records every
 * name that has been handed to this world, so a GM who deletes or renames a pack does not find it
 * back on the next reload.
 *
 * @returns {Promise<string[]>} The names of the packs created by this call.
 */
async function createMissingPacks() {
    const provisioned = new Set(game.settings.get(SYSTEM.ID, "provisionedWorldPacks"));
    const created = [];
    let folder;

    for (const pack of WORLD_PACKS) {
        if (provisioned.has(pack.name)) continue;

        // A pack under this name already exists — the GM's, or ours from a run that failed to record
        // itself. Either way it is theirs to manage from here on.
        if (game.packs.has(`world.${pack.name}`)) {
            provisioned.add(pack.name);
            continue;
        }

        try {
            const collection = await foundry.documents.collections.CompendiumCollection.createCompendium({
                name: pack.name,
                label: game.i18n.localize(pack.label),
                type: pack.type,
            });
            folder ??= await getPackFolder();
            if (folder) await collection.setFolder(folder);
            provisioned.add(pack.name);
            created.push(pack.name);
        } catch (error) {
            // Leave the name unprovisioned so the next load retries it.
            console.error(`Escalation | Could not create world compendium "${pack.name}"`, error);
        }
    }

    await game.settings.set(SYSTEM.ID, "provisionedWorldPacks", Array.from(provisioned));
    return created;
}

/**
 * Point each item type's import button at a pack that actually exists. A type whose configured pack
 * is still present is left alone — that is the GM's choice — but a blank entry, or one left dangling
 * by a pack that was removed (such as the `escalation.discoverable-*` system packs this world may
 * have been configured against before they became world packs), is repaired.
 *
 * @returns {Promise<void>}
 */
async function repairItemCompendiums() {
    const compendiums = game.settings.get(SYSTEM.ID, "itemCompendiums").toObject();
    const defaults = getDefaultItemCompendiums();
    let changed = false;

    for (const [itemType, packId] of Object.entries(defaults)) {
        if (!(itemType in compendiums)) continue;
        if (compendiums[itemType] && game.packs.has(compendiums[itemType])) continue;
        if (compendiums[itemType] === packId || !game.packs.has(packId)) continue;

        compendiums[itemType] = packId;
        changed = true;
    }

    if (changed) await game.settings.set(SYSTEM.ID, "itemCompendiums", compendiums);
}

/**
 * Set the world up with its own discoverable compendiums, and make the item import buttons point at
 * them. Runs for the GM on `ready`; a no-op for everyone else, and cheap on every load after the
 * first one.
 *
 * @returns {Promise<void>}
 */
export async function ensureWorldCompendiums() {
    if (!game.user?.isGM) return;

    const created = await createMissingPacks();
    await repairItemCompendiums();

    if (created.length) {
        console.log(`Escalation | Created world compendium(s): ${created.join(", ")}`);
        ui.notifications.info(game.i18n.format("ESC.Packs.Created", { count: created.length }));
    }
}
