import { createBarkSound, deleteBarkSound, previewBarkRow } from "../barks.mjs";
import { SYSTEM } from "../const.mjs";
import { preloadHandlebarsTemplates } from "../utils.mjs";

const { HandlebarsApplicationMixin } = foundry.applications.api;
const { ItemSheetV2 } = foundry.applications.sheets;

export class ESCItemSheet extends HandlebarsApplicationMixin(ItemSheetV2) {
    get template() {
        return `systems/escalation/templates/sheets/${this.item.type}-sheet.hbs`;
    }

    /** @override */
    static DEFAULT_OPTIONS = {
        classes: ["escalation", "sheet", "item-sheet"],
        position: { width: 650, height: 600 },
        window: { resizable: true },
        form: { submitOnChange: true, closeOnSubmit: false },
        dragDrop: [{ dragSelector: ".effect-list .effect", dropSelector: null }],
    };

    /** @override */
    static PARTS = {
        form: { template: "systems/escalation/templates/sheets/ability-sheet.hbs" },
    };

    /** @override */
    _configureRenderParts(options) {
        const parts = super._configureRenderParts(options);
        parts.form.template = this.template;
        return parts;
    }

    /** @override */
    _onRender(context, options) {
        super._onRender(context, options);

        // Set up tab switching between sheet tabs (details, effects, etc.)
        const navTabs = this.element.querySelectorAll(".sheet-tabs .item[data-tab]");
        navTabs.forEach((tab) => {
            tab.addEventListener("click", () => {
                this._activeTab = tab.dataset.tab;
                navTabs.forEach((t) => t.classList.remove("active"));
                this.element.querySelectorAll(".content .tab[data-tab]").forEach((t) => t.classList.remove("active"));
                tab.classList.add("active");
                this.element.querySelector(`.content .tab[data-tab="${tab.dataset.tab}"]`)?.classList.add("active");
            });
        });
        // Restore the previously active tab, or activate the first tab by default
        const activeTabName = this._activeTab ?? navTabs[0]?.dataset?.tab;
        if (activeTabName) {
            const activeNavTab = this.element.querySelector(`.sheet-tabs .item[data-tab="${activeTabName}"]`);
            if (activeNavTab) {
                activeNavTab.classList.add("active");
                this.element.querySelector(`.content .tab[data-tab="${activeTabName}"]`)?.classList.add("active");
            }
        }

        // -------------------------------------------------------------
        // Everything below here is only needed if the sheet is editable
        if (!this.isEditable) return;

        // Add Armor Bonus
        this.element
            .querySelectorAll(".armorBonus-create")
            .forEach((el) => el.addEventListener("click", this._onArmorBonusCreate.bind(this)));

        // Remove Armor Bonus
        this.element
            .querySelectorAll(".armorBonus-delete")
            .forEach((el) => el.addEventListener("click", this._onArmorBonusDelete.bind(this)));

        // Toggle the extras list between play mode and edit mode
        this.element
            .querySelectorAll(".extras-edit")
            .forEach((el) => el.addEventListener("click", this._onExtrasEditToggle.bind(this)));

        // Add Ability Extra
        this.element
            .querySelectorAll(".extra-create")
            .forEach((el) => el.addEventListener("click", this._onExtraCreate.bind(this)));

        // Remove Ability Extra
        this.element
            .querySelectorAll(".extra-delete")
            .forEach((el) => el.addEventListener("click", this._onExtraDelete.bind(this)));

        this.element
            .querySelectorAll(".item-controls a")
            .forEach((el) => el.addEventListener("click", this._onControls.bind(this)));

        // Gear beside the Properties label: edit the weapon's key properties.
        this.element
            .querySelectorAll(".key-properties-config")
            .forEach((el) => el.addEventListener("click", this._onKeyPropertiesConfig.bind(this)));

        // Bark sound editor (shared by the bark item sheet and a bark-bearing item's inline slot): add /
        // remove / preview sound entries. The array path is read from the editor container's dataset.
        this.element
            .querySelectorAll(".bark-create")
            .forEach((el) => el.addEventListener("click", this._onBarkSoundCreate.bind(this)));
        this.element
            .querySelectorAll(".bark-delete")
            .forEach((el) => el.addEventListener("click", this._onBarkSoundDelete.bind(this)));
        this.element
            .querySelectorAll(".bark-preview")
            .forEach((el) => el.addEventListener("click", this._onBarkSoundPreview.bind(this)));

        // Bark slot on bark-bearing items: create / clear / import the private bark copy.
        this.element
            .querySelectorAll(".item-bark-create")
            .forEach((el) => el.addEventListener("click", this._onItemBarkCreate.bind(this)));
        this.element
            .querySelectorAll(".item-bark-delete")
            .forEach((el) => el.addEventListener("click", this._onItemBarkDelete.bind(this)));
        this.element
            .querySelectorAll(".item-bark-import")
            .forEach((el) => el.addEventListener("click", this._onItemBarkImport.bind(this)));
    }

    /**
     * The sounds-array dot-path for the bark editor an event occurred in (e.g. `"system.sounds"` on a bark
     * item, `"system.bark.sounds"` on a bark-bearing item), read from the editor container's dataset.
     *
     * @private
     * @param {Event} event - The originating event.
     * @returns {string | undefined}
     */
    _barkSoundsPath(event) {
        return event.currentTarget.closest(".barks-editor")?.dataset.soundsPath;
    }

    /**
     * Append a new, empty sound entry to the bark editor the button belongs to.
     *
     * @private
     * @param {Event} event - The originating click event.
     */
    _onBarkSoundCreate(event) {
        event.preventDefault();
        const path = this._barkSoundsPath(event);
        if (!path) return;
        return createBarkSound(this.item, path, CONFIG.ESCALATION.barkTriggers);
    }

    /**
     * Remove the sound entry whose row was clicked.
     *
     * @private
     * @param {Event} event - The originating click event.
     */
    _onBarkSoundDelete(event) {
        event.preventDefault();
        const path = this._barkSoundsPath(event);
        if (!path) return;
        const index = Number(event.currentTarget.closest(".bark-row")?.dataset.index);
        return deleteBarkSound(this.item, path, index);
    }

    /**
     * Preview the clicked sound entry, playing it locally for the current client only.
     *
     * @private
     * @param {Event} event - The originating click event.
     */
    _onBarkSoundPreview(event) {
        event.preventDefault();
        return previewBarkRow(event.currentTarget.closest(".bark-row"));
    }

    /**
     * Create an empty private bark on a bark-bearing item.
     *
     * @private
     * @param {Event} event - The originating click event.
     */
    _onItemBarkCreate(event) {
        event.preventDefault();
        return this.item.update({ "system.bark": { sounds: [] } });
    }

    /**
     * Remove a bark-bearing item's private bark.
     *
     * @private
     * @param {Event} event - The originating click event.
     */
    _onItemBarkDelete(event) {
        event.preventDefault();
        return this.item.update({ "system.bark": null });
    }

    /**
     * Open the configured `bark` compendium so a bark can be dragged onto this item to copy it in.
     *
     * @private
     * @param {Event} event - The originating click event.
     */
    _onItemBarkImport(event) {
        event.preventDefault();
        const itemCompendiums = game.settings.get("escalation", "itemCompendiums");
        const pack = itemCompendiums?.bark;
        if (!pack) {
            ui.notifications.info(game.i18n.localize("ESC.Barks.NoCompendium"));
            return;
        }
        game.packs.get(pack)?.render(true);
    }

    /**
     * Open the key properties popup. `system.properties` is a free-text line the players use for whatever
     * they like, so nothing can be automated off it; the properties the system does act on live in
     * `system.keyProperties` and are edited here. Only Recoil exists so far — adding another means a field on
     * {@link ESCWeapon} and a row in the template, since the inputs are named for the paths they write to.
     *
     * @private
     * @param {Event} event - The originating click event.
     * @returns {Promise<void>}
     */
    async _onKeyPropertiesConfig(event) {
        event.preventDefault();
        if (this.item.type !== "weapon") return;

        const content = await foundry.applications.handlebars.renderTemplate(
            `${SYSTEM.TEMPLATE_PATH}/applications/weapon-key-properties.hbs`,
            { system: this.item.system },
        );

        // `input` resolves to the dialog form's own data, keyed by each field's name — item update paths here.
        const values = await foundry.applications.api.DialogV2.input({
            window: { title: game.i18n.format("ESC.KeyProperties.Title", { name: this.item.name }) },
            content,
            ok: { action: "save", label: "ESC.KeyProperties.Save", icon: "fas fa-floppy-disk" },
            buttons: [{ action: "cancel", label: "COMMON.Cancel", icon: "fas fa-xmark" }],
            rejectClose: false,
        });

        // Cancelling returns the button's action string, closing the dialog returns null.
        if (!values || typeof values !== "object") return;

        // A key property is a number where zero means the weapon simply does not have it, and an emptied
        // box reads back as null — take that as the same thing rather than failing the field's validation.
        for (const key of Object.keys(values)) values[key] ??= 0;

        await this.item.update(values);
    }

    /** @override */
    _canDragDrop(selector) {
        // Allow dragDrop not only for GMs
        return this.isEditable;
    }

    /**
     * Handle drag events to allow dragging of ActiveEffects
     *
     * @override
     * @param {DragEvent} event
     */
    _onDragStart(event) {
        const li = event.currentTarget;
        if (li.dataset.effectId) {
            const effect = this.item.effects.get(li.dataset.effectId);
            event.dataTransfer.setData("text/plain", JSON.stringify(effect.toDragData()));
        }

        return super._onDragStart(event);
    }

    /**
     * Handle drop events.
     * Add capability to drop ActiveEffects onto item sheets.
     *
     * @override
     * @param {DragEvent} event
     */
    async _onDrop(event) {
        const data = foundry.applications.ux.TextEditor.implementation.getDragEventData(event);

        // Dropping a `bark` item onto a bark-bearing item copies its sounds into the item's private bark.
        // (Bark items themselves have no bark slot, so this never applies to the bark sheet.)
        if (data.type === "Item" && this.item.type !== "bark") {
            const dropped = await Item.implementation.fromDropData(data);
            if (dropped?.type === "bark") {
                const sounds = foundry.utils.deepClone(dropped.system.sounds ?? []);
                return this.item.update({ "system.bark": { sounds } });
            }
        }

        if (data.type === "ActiveEffect") {
            const effect = await ActiveEffect.implementation.fromDropData(data);
            // Prevent dropping of effects into the same sheet; duplication could be added separately
            if (this.item.uuid === effect.parent?.uuid) return false;

            const effectData = effect.toObject();
            // The bucket (Effects vs Applied Effects) is decided by where the effect lands, not by the
            // dropped effect's own `transfer` value. Each `.effects` section carries `data-transfer`;
            // fall back to the active tab when the drop lands outside a list.
            const dropSection = event.target.closest?.(".effects");
            if (dropSection) effectData.transfer = dropSection.dataset.transfer !== "false";
            else effectData.transfer = this._activeTab !== "applied";

            return this.item.createEmbeddedDocuments("ActiveEffect", [effectData]);
        }
    }

    async _onArmorBonusCreate(event) {
        if (this.item.type === "armor") {
            const armorBonuses = this.item.toObject().system.armorBonuses;
            armorBonuses.push({ armorType: "untyped", value: 0 });
            await this.item.update({ "system.armorBonuses": armorBonuses });
        }
    }

    async _onArmorBonusDelete(event) {
        event.preventDefault();
        const li = event.currentTarget.closest(".item");
        const armorBonuses = this.item.toObject().system.armorBonuses;
        const index = Number(li.dataset.index);
        armorBonuses.splice(index, 1);
        await this.item.update({ "system.armorBonuses": armorBonuses });
    }

    /**
     * Flip the extras list in or out of edit mode, which is what reveals the add and delete controls. The
     * state lives on the sheet so a re-render (every field change submits) keeps the mode the user chose;
     * the class is toggled directly rather than re-rendering, since nothing on the item changed.
     *
     * @private
     * @param {Event} event - The originating click event.
     */
    _onExtrasEditToggle(event) {
        event.preventDefault();
        this._extrasEdit = !this._extrasEdit;
        event.currentTarget.closest(".extras")?.classList.toggle("editing", this._extrasEdit);
        event.currentTarget.classList.toggle("active", this._extrasEdit);
    }

    /**
     * Append a new, empty extra to an ability.
     *
     * @private
     * @param {Event} event - The originating click event.
     */
    async _onExtraCreate(event) {
        event.preventDefault();
        if (this.item.type !== "ability") return;
        const extras = this.item.toObject().system.extras;
        extras.push({ benefit: "", pointCost: 0, enabled: false });
        await this.item.update({ "system.extras": extras });
    }

    /**
     * Remove the extra whose row was clicked.
     *
     * @private
     * @param {Event} event - The originating click event.
     */
    async _onExtraDelete(event) {
        event.preventDefault();
        const extras = this.item.toObject().system.extras;
        const index = Number(event.currentTarget.closest(".extra-row")?.dataset.index);
        if (!Number.isInteger(index)) return;
        extras.splice(index, 1);
        await this.item.update({ "system.extras": extras });
    }

    async _onControls(event) {
        event.preventDefault();
        const a = event.currentTarget;
        // What action to perform
        const action = a.dataset.action;
        // ID of the targeted document
        const docId = a.closest(".effect")?.dataset.effectId;
        // Document itself; only for edit, delete and toggle
        const effect = docId ? this.item.effects.get(docId) : null;

        if (action === "edit") {
            effect.sheet.render(true);
        } else if (action === "delete") {
            effect.delete();
        } else if (action === "toggle") {
            effect.update({ disabled: !effect.disabled });
        } else if (action === "create") {
            // The button carries the subtype to create and which bucket it belongs to.
            // transfer=true → "Effects" (applied to the owner); transfer=false → "Applied Effects" (stored, applied to targets on use).
            const effectType = a.dataset.effectType ?? "standard";
            const transfer = a.dataset.transfer !== "false";
            const effectData = {
                name: game.i18n.format("DOCUMENT.New", {
                    type: game.i18n.localize(`TYPES.ActiveEffect.${effectType}`),
                }),
                img: "icons/svg/aura.svg",
                type: effectType,
                transfer,
            };
            // Token effects store their stack amount as their duration value, measured in rounds.
            if (effectType === "token") effectData.duration = { value: 1, units: "rounds" };
            this.item.createEmbeddedDocuments("ActiveEffect", [effectData]);
        }
    }

    /** @override */
    async _prepareContext(options) {
        await preloadHandlebarsTemplates();
        const context = await super._prepareContext(options);
        const item = this.item;
        const rollData = item.getRollData();

        context.item = item;
        context.config = CONFIG.ESCALATION;
        context.extrasEdit = this._extrasEdit ?? false;

        if (item.type === "armor") {
            context.armorTypes = { ...CONFIG.ESCALATION.damageTypes };
            context.armorTypes.true = "All";
        }

        // Add the actor's data to context.data for easier access, as well as flags.
        context.system = item.system;
        context.flags = item.flags;

        context.description = await foundry.applications.ux.TextEditor.implementation.enrichHTML(
            item.system.description,
            {
                rollData,
                secrets: item.isOwner,
                relativeTo: item,
            },
        );

        // Effects are split into two buckets by the core `transfer` flag:
        //   transfer === true  → "Effects" tab: applied to the owning actor.
        //   transfer === false → "Applied Effects" tab: stored on the item, applied to targets when it is used.
        // A single list per tab holds every subtype (Standard / Token / Stance), each tagged with its type.
        const toRow = (effect) => ({
            id: effect.id,
            img: effect.img,
            name: effect.name,
            disabled: effect.disabled,
            isTokenEffect: effect.isTokenEffect,
            level: effect.system?.level,
            typeLabel: `TYPES.ActiveEffect.${effect.type}`,
        });
        context.ownEffects = item.effects.filter((e) => e.transfer !== false).map(toRow);
        context.appliedEffects = item.effects.filter((e) => e.transfer === false).map(toRow);

        return context;
    }
}
