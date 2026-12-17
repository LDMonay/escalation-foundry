import { SAVE_KEYS } from "../data/unit.mjs";
import { ESCItemSheet } from "./item.mjs";

/**
 * Sheet for the `unitTemplate` item type.
 *
 * Extends the shared item sheet (inheriting tab switching and Active Effect drag/drop) and adds a base
 * stat "Fields" tab and an "Items" tab. Items are dropped onto the sheet and stored as raw source data in
 * `system.items`; they are display-only here (no use buttons, effects inert) and are only instantiated on
 * an actor when the template is applied.
 */
export class ESCUnitTemplateSheet extends ESCItemSheet {
    /** @override */
    static DEFAULT_OPTIONS = {
        classes: ["escalation", "sheet", "item-sheet", "unit-template-sheet"],
        position: { width: 720, height: 680 },
        // Accept drops anywhere on the sheet so items and effects can both be added.
        dragDrop: [{ dragSelector: ".effect-list .effect", dropSelector: null }],
    };

    /** @override */
    get template() {
        return "systems/escalation/templates/sheets/unit-template-sheet.hbs";
    }

    /** @override */
    async _prepareContext(options) {
        const context = await super._prepareContext(options);

        // The "Apply to Actor" button is only meaningful when the template lives on an actor.
        context.isOwned = Boolean(this.item.actor);

        // Prepared rows for the stored base items list.
        context.templateItems = (this.item.system.items ?? []).map((source, index) => ({
            index,
            name: source.name,
            img: source.img,
            typeLabel: `TYPES.Item.${source.type}`,
        }));

        // Saves pair a seeded number with its invulnerable marker, so they render as one row each.
        context.saveFields = SAVE_KEYS.map((key) => ({
            key,
            label: `ESC.${key.capitalize()}`,
            value: this.item.system[key],
            invulnerable: this.item.system[`${key}Invulnerable`],
        }));

        return context;
    }

    /** @override */
    _onRender(context, options) {
        super._onRender(context, options);
        if (!this.isEditable) return;

        // Remove a stored base item from the list.
        this.element
            .querySelectorAll(".template-item-delete")
            .forEach((el) => el.addEventListener("click", this._onTemplateItemDelete.bind(this)));

        // Re-apply the template to its owning actor.
        this.element.querySelector(".reapply-template")?.addEventListener("click", this._onReapply.bind(this));
    }

    /**
     * Re-apply this template to its owning actor after confirmation: re-seed the actor's base stats and
     * replace the items the template originally supplied.
     *
     * @private
     * @param {Event} event - The originating click event.
     * @returns {Promise<void>}
     */
    async _onReapply(event) {
        event.preventDefault();
        const actor = this.item.actor;
        if (!actor) return;

        const confirmed = await foundry.applications.api.DialogV2.confirm({
            window: { title: game.i18n.localize("ESC.UnitTemplate.ReapplyTitle") },
            content: `<p>${game.i18n.localize("ESC.UnitTemplate.ReapplyConfirm")}</p>`,
        });
        if (!confirmed) return;

        await this.item.applyToActor({ reapply: true });
        ui.notifications.info(game.i18n.format("ESC.UnitTemplate.ReapplyDone", { name: actor.name }));
    }

    /**
     * Handle deleting a stored base item from the template's item list.
     *
     * @private
     * @param {Event} event - The originating click event.
     * @returns {Promise<ESCItem>}
     */
    async _onTemplateItemDelete(event) {
        event.preventDefault();
        const index = Number(event.currentTarget.closest(".item")?.dataset.index);
        const items = this.item.toObject().system.items ?? [];
        if (Number.isNaN(index) || index < 0 || index >= items.length) return;
        items.splice(index, 1);
        return this.item.update({ "system.items": items });
    }

    /**
     * @override
     * Handle drops onto the sheet. Item drops append the item's source data to the template's item list;
     * everything else (ActiveEffect drops) falls through to the base item sheet handler.
     *
     * @param {DragEvent} event
     */
    async _onDrop(event) {
        const data = foundry.applications.ux.TextEditor.implementation.getDragEventData(event);
        if (data.type === "Item") {
            const item = await Item.implementation.fromDropData(data);
            if (!item) return;
            // Never let a template hold a template.
            if (item.type === "unitTemplate") return;
            const source = item.toObject();
            delete source._id;
            const items = this.item.toObject().system.items ?? [];
            items.push(source);
            return this.item.update({ "system.items": items });
        }
        return super._onDrop(event);
    }
}
