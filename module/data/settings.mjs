import { getDefaultItemCompendiums } from "../world-packs.mjs";

/**
 * Settings for which compendium to open when importing items of a specific type to an actor sheet.
 */
export class ItemCompendiumSettings extends foundry.abstract.DataModel {
    /**
     * The compendium each item type falls back to, keyed by item type: this world's own
     * "discoverable-*" packs, which `ensureWorldCompendiums` creates on first load.
     *
     * These are *not* the schema's initial values. The packs are world documents created during
     * `ready`, so on a world's first load they do not exist yet when the setting is registered
     * during `init` — the fields start blank and `ensureWorldCompendiums` fills them in once the
     * packs are there.
     *
     * @returns {Record<string, string>}
     */
    static get DEFAULT_PACKS() {
        return getDefaultItemCompendiums();
    }

    /**
     * The defaults reduced to the item types this schema actually defines.
     *
     * @returns {Record<string, string>}
     */
    static getDefaults() {
        const types = new Set(Object.keys(this.schema.fields));
        return Object.fromEntries(Object.entries(this.DEFAULT_PACKS).filter(([type]) => types.has(type)));
    }

    /**
     * Resolve available item types safely during init across Foundry versions.
     *
     * @returns {string[]}
     */
    static getItemTypes() {
        const fromConfig = Object.keys(CONFIG.Item?.dataModels ?? {});
        if (fromConfig.length) return fromConfig;

        const fromDocumentTypes = game.documentTypes?.Item ?? [];
        if (fromDocumentTypes.length) return fromDocumentTypes;

        const fromTemplates = game.data?.template?.Item?.types ?? [];
        if (fromTemplates.length) return fromTemplates;

        return [];
    }

    /** @override */
    static defineSchema() {
        const fields = foundry.data.fields;

        // No `choices` here: a stored id can outlive the pack it names (a world pack the GM deleted,
        // or one of the system packs this system used to ship), and a choice list would make every
        // read of the setting fail validation. The configuration form offers the packs that exist,
        // and callers resolve the id through `game.packs` before using it.
        return this.getItemTypes().reduce((acc, type) => {
            acc[type] = new fields.StringField({ initial: "", nullable: false, blank: true });
            return acc;
        }, {});
    }
}
