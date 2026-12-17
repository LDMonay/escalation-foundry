import { SYSTEM } from "../const.mjs";
import { ItemCompendiumSettings } from "../data/settings.mjs";

const { HandlebarsApplicationMixin, ApplicationV2 } = foundry.applications.api;

/**
 * A form application for configuring which compendiums to open when importing items of a specific type to an actor sheet.
 */
export class ItemCompendiumConfig extends HandlebarsApplicationMixin(ApplicationV2) {
    constructor(options = {}) {
        super(options);
        this.compendiums = game.settings.get(SYSTEM.ID, "itemCompendiums");
    }

    /** @override */
    static DEFAULT_OPTIONS = {
        id: `${SYSTEM.ID}-item-compendiums`,
        classes: [SYSTEM.ID, "item-compendiums"],
        tag: "form",
        window: { title: "" },
        position: { width: 600, height: "auto" },
        form: { handler: ItemCompendiumConfig._onSubmit, closeOnSubmit: true },
        actions: {
            reset: ItemCompendiumConfig._onReset,
        },
    };

    /** @override */
    static PARTS = {
        form: {
            template: `systems/${SYSTEM.ID}/templates/applications/item-compendiums.hbs`,
        },
    };

    /** @override */
    get title() {
        return game.i18n.localize("ESC.Settings.ItemCompendiums.Name");
    }

    /** @override */
    async _prepareContext(options) {
        const context = await super._prepareContext(options);

        const itemTypes = Object.keys(CONFIG.Item.dataModels);
        const packs = Object.fromEntries(game.packs.map((pack) => [pack.metadata.id, pack.metadata.label]));

        context.compendiums = {};
        for (const type of itemTypes) {
            context.compendiums[type] = {
                label: game.i18n.format("ESC.Settings.ItemCompendiums.TypeLabel", {
                    type: game.i18n.localize(CONFIG.Item.typeLabels[type]),
                }),
                type: type,
                current: this.compendiums[type],
                choices: foundry.utils.deepClone(packs),
            };
        }

        return context;
    }

    /**
     * Handle form submission — save compendium selections to settings.
     *
     * @param {SubmitEvent} event
     * @param {HTMLFormElement} form
     * @param {FormDataExtended} formData
     */
    static async _onSubmit(event, form, formData) {
        await game.settings.set(SYSTEM.ID, "itemCompendiums", formData.object);
    }

    /**
     * Reset to default compendium settings without saving.
     *
     * @this {ItemCompendiumConfig} ApplicationV2 action handlers are called with the instance as `this`
     * @param {PointerEvent} event
     * @param {HTMLElement} target
     */
    static async _onReset(event, target) {
        event.preventDefault();
        // The schema starts blank (the world packs do not exist yet when it is defined), so the
        // defaults have to be applied explicitly here.
        this.compendiums = new ItemCompendiumSettings(ItemCompendiumSettings.getDefaults());
        this.render();
    }
}
