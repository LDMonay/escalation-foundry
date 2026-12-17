import { SYSTEM } from "../const.mjs";
import { ESCArmor } from "../data/armor.mjs";
import { ESCItem } from "../documents/item.mjs";
import { effectTileData, onManageActiveEffect, orderEffectTiles } from "../effects.mjs";
import { requestNotesUpdate } from "../socket.mjs";
import { preloadHandlebarsTemplates } from "../utils.mjs";

const { HandlebarsApplicationMixin } = foundry.applications.api;
const { ActorSheetV2 } = foundry.applications.sheets;

export class ESCUnitSheet extends HandlebarsApplicationMixin(ActorSheetV2) {
    /** @override */
    static DEFAULT_OPTIONS = {
        classes: ["escalation", "sheet", "character-sheet"],
        position: { width: 800, height: 680 },
        window: { resizable: true },
        form: { submitOnChange: true, closeOnSubmit: false },
        dragDrop: [{ dragSelector: "a.item-action" }],
    };

    /** @override */
    static PARTS = {
        form: {
            template: "systems/escalation/templates/sheets/unit-sheet.hbs",
            scrollable: [".sheet-content"],
        },
    };

    /**
     * Whether the current user sees the cut-down Limited sheet (they hold Limited permission, but not Observer).
     *
     * @type {boolean}
     */
    get isLimitedView() {
        return !this.actor.testUserPermission(game.user, "OBSERVER");
    }

    /**
     * @override
     * The Limited sheet carries only a header and the notes, so it opens smaller than the full sheet.
     */
    _initializeApplicationOptions(options) {
        options = super._initializeApplicationOptions(options);
        if (!options.document.testUserPermission(game.user, "OBSERVER")) {
            options.position = { ...options.position, width: 560, height: 520 };
            options.classes = [...options.classes, "limited"];
        }
        return options;
    }

    /** @override */
    async _prepareContext(options) {
        await preloadHandlebarsTemplates();
        const context = await super._prepareContext(options);

        const actor = this.actor;
        const source = actor.toObject();

        context.actor = actor;
        context.config = CONFIG.ESCALATION;

        // Add the actor's system data to enable matching `name` and `value` props
        context.system = actor.system;

        // Disabled ("Effect Suspended") stances are excluded from the selector so they cannot be chosen.
        const stanceEntries = [...actor.allApplicableEffects()]
            .filter((effect) => effect.type === "stance" && !effect.disabled)
            .map((effect) => [effect.getRelativeUUID(null, { toActor: true }), effect.name]);
        context.stances = Object.fromEntries(stanceEntries);
        context.stance = source.system.stance ?? "";

        // Prepare embedded documents
        context.items = this._prepareItems(actor.items.contents);

        // Every active effect renders as a tile in the header effect bar, ordered Token, then Standard,
        // then Stance, each type with its own shape (see `effectTileData`).
        context.barEffects = orderEffectTiles(actor.effects).map(effectTileData);

        context.template = actor.template;
        context.bark = actor.bark;

        // The Notes tab holds player-facing flavor. Marking it secret restricts it to the actor's owners;
        // otherwise anyone who can open the sheet (observers included) may read it. The panel is omitted from
        // the rendered page rather than hidden with CSS, and the tab button goes with it.
        context.canViewNotes = actor.isOwner || !actor.system.secretNotes;
        if (!context.canViewNotes) this._activeTab = "stats";
        context.activeTab = this._activeTab ?? "stats";

        // Limited users get a cut-down sheet: name, portrait and the Notes tab's flavor fields — or just the
        // name and portrait while the notes are secret. See the `isLimited` branch of the sheet template.
        context.isLimited = this.isLimitedView;

        // Viewers without write access may still edit the Notes box once an owner unlocks it; the change is
        // relayed through the GM.
        context.canRelayNotes = !actor.isOwner && context.canViewNotes && !actor.system.notesLocked;

        if (context.canViewNotes) {
            const enrichOptions = { rollData: actor.getRollData(), relativeTo: actor, secrets: actor.isOwner };
            const enrich = (html) => foundry.applications.ux.TextEditor.implementation.enrichHTML(html, enrichOptions);
            context.enrichedCharacter = await enrich(actor.system.character);
            context.enrichedNotes = await enrich(actor.system.notes);
        }

        return context;
    }

    /**
     * @override
     * Keep Active-Effect-derived values out of the actor's source data on submit.
     *
     * Overridden stat inputs display the effective (post-effect) value; without this, `submitOnChange`
     * would persist those inflated values back into source and effects (e.g. stances) would stack on
     * every submit. Each overridden field is dropped from the submitted data, except the one the user is
     * actively editing — its input was swapped to the base value on focus, so its value is the new base.
     */
    _prepareSubmitData(event, form, formData, updateData) {
        const submitData = super._prepareSubmitData(event, form, formData, updateData);
        const editedName = event?.target?.name;
        for (const key of Object.keys(foundry.utils.flattenObject(this.actor.overrides ?? {}))) {
            if (key !== editedName) foundry.utils.deleteProperty(submitData, key);
        }
        return submitData;
    }

    /**
     * Organize items into sections.
     *
     * @protected
     * @param {ESCItem[]} items - The items to prepare.
     * @returns {Record<string, { label: string, items: object[], type: string }>} An object containing item secions.
     */
    _prepareItems(items) {
        // Initialize containers.
        const result = {
            abilities: { label: "ESC.Abilities", items: [], type: "ability" },
            defenses: { label: "ESC.Defenses", items: [], type: "armor" },
            equipment: { label: "ESC.Equipment", items: [], type: "equipment" },
            skills: { label: "ESC.Skills", items: [], type: "skill" },
            weapons: { label: "ESC.Weapons", items: [], type: "weapon" },
        };

        // Sort items by their stored sort order
        items.sort((a, b) => (a.sort || 0) - (b.sort || 0));

        for (const item of items) {
            const i = { id: item.id, name: item.name, img: item.img, system: item.system, document: item };
            switch (item.type) {
                case "ability": {
                    result.abilities.items.push(i);
                    break;
                }
                case "armor": {
                    i.armorBonusString = ESCArmor.getArmorString(i.system.armorBonuses);
                    result.defenses.items.push(i);
                    break;
                }
                case "equipment": {
                    result.equipment.items.push(i);
                    break;
                }
                case "skill": {
                    result.skills.items.push(i);
                    break;
                }
                case "weapon": {
                    // The same terms the roll is built from, summed — see {@link ESCUnit#getAttackTerms}.
                    i.attackBonus = this.actor.system
                        .getAttackTerms(item)
                        .reduce((total, term) => total + term.value, 0);
                    result.weapons.items.push(i);
                    break;
                }
            }
        }

        return result;
    }

    /**
     * @override
     * Reset to the Stats tab when the sheet is closed. The instance is cached on the document and reused on
     * reopen, so without this the sheet would come back on whichever tab it was left on.
     */
    _onClose(options) {
        super._onClose(options);
        this._activeTab = "stats";
    }

    /**
     * @override
     * Core disables every form control on a read-only sheet, and the tab buttons are form controls. Switching
     * tabs is navigation rather than editing, so keep them live for observers. The Notes box's edit button stays
     * live too: non-owners may edit that one field (see {@link ESCUnitSheet#_onEditNotes}).
     */
    _toggleDisabled(disabled) {
        super._toggleDisabled(disabled);
        for (const button of this.element?.querySelectorAll(".sheet-tab-toggle .tab-option, .notes-edit") ?? []) {
            button.disabled = false;
        }
    }

    /**
     * Open the Notes box for a viewer without write access to the actor. The sheet's form is inert for them, so
     * the editor is unlocked by hand and its saved value relayed to the GM instead of submitted. Closing the editor
     * re-renders the sheet, which locks it again (re-disabling the element in place would poke the editor core has
     * just destroyed and throw).
     *
     * @private
     * @param {MouseEvent} event - The originating click event.
     */
    _onEditNotes(event) {
        event.preventDefault();
        const editor = this.element.querySelector('prose-mirror[name="system.notes"]');
        if (!editor || editor.open) return;
        if (!game.users.activeGM) {
            ui.notifications.warn("ESC.Notes.NoGM", { localize: true });
            return;
        }
        const relay = () => requestNotesUpdate(this.actor, editor.value);
        editor.addEventListener("change", relay, { once: true });
        editor.addEventListener(
            "close",
            () => {
                editor.removeEventListener("change", relay);
                this.render();
            },
            { once: true },
        );
        editor.disabled = false;
        editor.open = true;
    }

    /**
     * @override
     * Bind the item rows' and effect tiles' context menus once. The menus are delegated from the sheet's root
     * element, so they keep working across part re-renders and must not be re-created on every render.
     */
    async _onFirstRender(context, options) {
        await super._onFirstRender(context, options);
        this._createContextMenu(
            this._getItemContextOptions,
            ".items.weapons .item[data-item-id], .items.equipment .item[data-item-id], .items.defenses .item[data-item-id]",
            { fixed: true },
        );
        this._createContextMenu(this._getEffectContextOptions, ".token-effects .token-effect[data-effect-id]", {
            fixed: true,
        });
    }

    /**
     * Build the context menu entries for an item row. Handling and Jammed are only offered for the item types
     * that define those states (Handling on weapons, equipment and armor; Jammed on weapons and equipment), and
     * only while the sheet is editable — the row's own buttons still cover editing, deleting and using the item.
     *
     * @protected
     * @returns {ContextMenuEntry[]}
     */
    _getItemContextOptions() {
        const getItem = (target) => this.actor.items.get(target.dataset.itemId);
        const hasState = (target, field) => {
            if (!this.isEditable) return false;
            const item = getItem(target);
            return Boolean(item) && field in item.system;
        };
        const toggle = (target, field) => {
            const item = getItem(target);
            return item?.update({ [`system.${field}`]: !item.system[field] });
        };

        return [
            {
                label: "ESC.ToggleHandling",
                icon: '<i class="fas fa-hand"></i>',
                visible: (target) => hasState(target, "handling"),
                onClick: (event, target) => toggle(target, "handling"),
            },
            {
                label: "ESC.ToggleJammed",
                icon: '<i class="fas fa-triangle-exclamation"></i>',
                visible: (target) => hasState(target, "jammed"),
                onClick: (event, target) => toggle(target, "jammed"),
            },
        ];
    }

    /**
     * Build the context menu entries for an effect tile in the header bar. Stack adjustment is offered for
     * Token effects only (their amount is stored as the duration value, in rounds); Display works even on a
     * non-editable sheet. The tiles' click shortcuts are unaffected — a plain click still edits, Ctrl-click
     * displays and Shift-click deletes.
     *
     * @protected
     * @returns {ContextMenuEntry[]}
     */
    _getEffectContextOptions() {
        const getEffect = (target) => this.actor.effects.get(target.dataset.effectId);
        const isStackable = (target) => {
            if (!this.isEditable) return false;
            return Boolean(getEffect(target)?.isTokenEffect);
        };
        const adjustAmount = (target, delta) => {
            const effect = getEffect(target);
            if (!effect) return;
            return effect.update({
                "duration.value": Math.max(0, effect.system.amount + delta),
                "duration.units": "rounds",
            });
        };

        return [
            {
                label: "ESC.EffectAmount.Increase",
                icon: '<i class="fas fa-plus"></i>',
                visible: (target) => isStackable(target),
                onClick: (event, target) => adjustAmount(target, 1),
            },
            {
                // Dropping the last stack is what Remove is for, so this stops at one.
                label: "ESC.EffectAmount.Decrease",
                icon: '<i class="fas fa-minus"></i>',
                visible: (target) => isStackable(target) && getEffect(target).system.amount > 1,
                onClick: (event, target) => adjustAmount(target, -1),
            },
            {
                label: "ESC.Display",
                icon: '<i class="fas fa-eye"></i>',
                onClick: (event, target) => {
                    const effect = getEffect(target);
                    if (effect) return this._displayEffectInChat(effect);
                },
            },
            {
                label: "ESC.Remove",
                icon: '<i class="fas fa-trash"></i>',
                visible: () => this.isEditable,
                onClick: (event, target) => getEffect(target)?.delete(),
            },
        ];
    }

    /** @override */
    _onRender(context, options) {
        super._onRender(context, options);

        // A Limited sheet with secret notes is only a header, so it shrinks to fit; it grows back when the notes
        // return. Only resized on a change of mode, so a re-render never undoes the user's own resizing.
        if (context.isLimited) {
            const compact = !context.canViewNotes;
            if (this._limitedCompact !== compact) {
                if (this._limitedCompact !== undefined || compact) this.setPosition({ height: compact ? "auto" : 520 });
                this._limitedCompact = compact;
            }
        }

        // Stats/Notes toggle. The panels are already in the page, so switching is a class swap rather than a
        // re-render; the choice is remembered on the instance only so a submit-on-change re-render (editing a
        // Notes field) does not throw the user back to Stats. `_onClose` clears it.
        this.element.querySelectorAll(".sheet-tab-toggle .tab-option").forEach((button) => {
            button.addEventListener("click", () => {
                const tab = button.dataset.tab;
                this._activeTab = tab;
                for (const el of this.element.querySelectorAll(".sheet-tab-toggle .tab-option, .tab-panel")) {
                    el.classList.toggle("active", el.dataset.tab === tab);
                }
            });
        });

        // Stat inputs display the derived (post-effect) value. For fields an Active Effect currently
        // overrides, swap the input to its editable base (source) value while focused and restore the
        // effective display on blur, so the user views the effective value but edits the base. Combined
        // with `_prepareSubmitData` (which keeps effect-modified values out of source on submit), this
        // prevents effects like stances from stacking on every form change while keeping inputs usable.
        const overrides = foundry.utils.flattenObject(this.actor.overrides ?? {});
        for (const key of Object.keys(overrides)) {
            const base = String(foundry.utils.getProperty(this.actor._source, key) ?? "");
            for (const input of this.element.querySelectorAll(`[name="${key}"]`)) {
                const effective = input.value;
                input.addEventListener("focus", () => {
                    input.value = base;
                });
                input.addEventListener("blur", () => {
                    // Left unchanged: restore the effective display. Edited: the value is the new base and
                    // a `change` event submits it, triggering a re-render that refreshes the display.
                    if (input.value === base) input.value = effective;
                });
            }
        }

        // Render the item sheet for viewing/editing prior to the editable check.
        this.element.querySelectorAll(".item-edit").forEach((el) => {
            el.addEventListener("click", (ev) => {
                const li = ev.currentTarget.closest(".item");
                const item = this.actor.items.get(li?.dataset?.itemId);
                item?.sheet.render(true);
            });
        });

        // Notes box edit button, offered only to viewers who cannot submit the sheet.
        this.element.querySelector(".notes-edit")?.addEventListener("click", this._onEditNotes.bind(this));

        // -------------------------------------------------------------
        // Everything below here is only needed if the sheet is editable
        if (!this.isEditable) return;

        // Add Inventory Item
        this.element
            .querySelectorAll(".item-create")
            .forEach((el) => el.addEventListener("click", this._onItemCreate.bind(this)));
        this.element
            .querySelectorAll(".item-import")
            .forEach((el) => el.addEventListener("click", this._onItemImport.bind(this)));

        // Delete Inventory Item
        this.element
            .querySelectorAll(".item-delete")
            .forEach((el) => el.addEventListener("click", this._onItemDelete.bind(this)));

        // Inline Edit Item
        this.element
            .querySelectorAll(".inline-edit")
            .forEach((el) => el.addEventListener("change", this._onInlineEdit.bind(this)));
        // Display defenses
        this.element
            .querySelectorAll(".displayDefenses")
            .forEach((el) => el.addEventListener("click", this._onDisplayDefenses.bind(this)));

        // Post-combat restore
        this.element.querySelector(".unit-restore")?.addEventListener("click", this._onRestore.bind(this));

        // Use weapon
        this.element
            .querySelectorAll(".item-action")
            .forEach((el) => el.addEventListener("click", this._onItemAction.bind(this)));

        // Toggle an item's Handling state by clicking its name
        this.element
            .querySelectorAll(".item-handling-toggle")
            .forEach((el) => el.addEventListener("click", this._onToggleHandling.bind(this)));

        // Active Effect management
        this.element
            .querySelectorAll(".effect-control")
            .forEach((el) => el.addEventListener("click", (ev) => onManageActiveEffect(ev, this.actor)));

        // Effect bar: click a tile to edit, ctrl-click to post to chat, shift-click to delete. While the cursor
        // is over a tile, track the modifier keys (via window key events, so a stationary press still registers)
        // and mark the tile so its hover overlay swaps the edit (pen) affordance for the chat (eye) or delete
        // (X) one. Ctrl takes precedence over Shift, matching #_onTokenEffectClick.
        this.element.querySelectorAll(".token-effect").forEach((el) => {
            el.addEventListener("click", this._onTokenEffectClick.bind(this));
            const syncMods = (ev) => {
                el.classList.toggle("ctrl", ev.ctrlKey);
                el.classList.toggle("shift", ev.shiftKey);
            };
            el.addEventListener("mouseenter", (ev) => {
                syncMods(ev);
                window.addEventListener("keydown", syncMods);
                window.addEventListener("keyup", syncMods);
            });
            el.addEventListener("mouseleave", () => {
                el.classList.remove("ctrl", "shift");
                window.removeEventListener("keydown", syncMods);
                window.removeEventListener("keyup", syncMods);
            });
        });

        // Effect bar create button. A plain click adds a Token effect, Shift-click a Standard effect, and
        // Ctrl-click a Stance effect. While hovering, track the modifier keys (via window key events, so a
        // stationary press still registers) and relabel the button "+Standard" / "+Stance" accordingly.
        const createBtn = this.element.querySelector(".token-effect-create");
        if (createBtn) {
            const label = createBtn.querySelector(".token-effect-create-label");
            const syncLabel = (ev) => {
                const type = ev.shiftKey ? "standard" : ev.ctrlKey ? "stance" : "token";
                createBtn.dataset.effectType = type;
                label.textContent =
                    type === "token"
                        ? ""
                        : ` ${game.i18n.localize(`ESC.EffectTypes.${type === "standard" ? "Standard" : "Stance"}`)}`;
            };
            createBtn.addEventListener("click", this._onBarEffectCreate.bind(this));
            createBtn.addEventListener("mouseenter", (ev) => {
                syncLabel(ev);
                window.addEventListener("keydown", syncLabel);
                window.addEventListener("keyup", syncLabel);
            });
            createBtn.addEventListener("mouseleave", () => {
                createBtn.dataset.effectType = "token";
                label.textContent = "";
                window.removeEventListener("keydown", syncLabel);
                window.removeEventListener("keyup", syncLabel);
            });
        }
    }

    /**
     * Handle clicking the effect bar's create button. The held modifier selects the effect type: Shift for
     * Standard, Ctrl for Stance, otherwise Token. The chosen type is written to the button's dataset so the
     * shared {@link onManageActiveEffect} creator picks it up.
     *
     * @private
     * @param {MouseEvent} event - The originating click event.
     */
    _onBarEffectCreate(event) {
        event.preventDefault();
        event.currentTarget.dataset.effectType = event.shiftKey ? "standard" : event.ctrlKey ? "stance" : "token";
        return onManageActiveEffect(event, this.actor);
    }

    /**
     * Handle clicking an effect tile in the header effect bar. A plain click opens the effect's sheet for
     * editing; a Ctrl-click posts the effect as a chat card; a Shift-click deletes it.
     *
     * @private
     * @param {MouseEvent} event - The originating click event.
     */
    _onTokenEffectClick(event) {
        event.preventDefault();
        const effect = this.actor.effects.get(event.currentTarget.dataset.effectId);
        if (!effect) return;
        if (event.ctrlKey) return this._displayEffectInChat(effect);
        if (event.shiftKey) return effect.delete();
        return effect.sheet.render(true);
    }

    /**
     * Post an effect from the bar as a chat card. The card shows the effect's name, level (for Token effects)
     * and description, plus an Apply button that copies the effect onto the currently selected token(s). The
     * effect's serialized data and source UUID ride along on message flags so the Apply handler can recreate
     * it (see the `applyActiveEffect` branch in the `renderChatLog` click delegation).
     *
     * @private
     * @param {ActiveEffect} effect - The effect to display.
     * @returns {Promise<ChatMessage|undefined>}
     */
    async _displayEffectInChat(effect) {
        let description;
        if (effect.description) {
            description = await foundry.applications.ux.TextEditor.implementation.enrichHTML(effect.description, {
                relativeTo: this.actor,
            });
        }

        const content = await foundry.applications.handlebars.renderTemplate(
            `${SYSTEM.TEMPLATE_PATH}/chat/effect-display.hbs`,
            {
                name: effect.name,
                img: effect.img,
                typeLabel: game.i18n.localize(`TYPES.ActiveEffect.${effect.type}`),
                isToken: effect.isTokenEffect,
                level: effect.system.level,
                amount: effect.system.amount,
                permanent: effect.system.permanent,
                description,
            },
        );

        return ChatMessage.implementation.create({
            speaker: ChatMessage.getSpeaker({ actor: this.actor, token: this.token }),
            content,
            flags: { escalation: { effectData: effect.toObject(), effectUuid: effect.uuid } },
        });
    }

    /**
     * Handle creating a new Owned Item for the actor using initial data defined in the HTML dataset
     * @param {Event} event   The originating click event
     * @private
     */
    async _onItemCreate(event) {
        event.preventDefault();
        const header = event.currentTarget;
        // Grab any data associated with this control.
        const { type, ...data } = foundry.utils.deepClone(header.dataset);
        // Initialize a default name.
        const name = game.i18n.format("DOCUMENT.New", { type: game.i18n.localize(`TYPES.Item.${type}`) });
        const sort = Math.max(...this.actor.itemTypes[type].map((i) => i.sort ?? 0), 0) + CONST.SORT_INTEGER_DENSITY;
        // Prepare the item object.
        const itemData = {
            name: name,
            type: type,
            system: data,
            sort: sort ?? CONST.SORT_INTEGER_DENSITY,
        };

        // Finally, create the item!
        return await Item.create(itemData, { parent: this.actor });
    }

    /**
     * Handle opening compendium applications for a certain item type.
     *
     * @param {Event} event - The originating click event.
     * @private
     */
    _onItemImport(event) {
        event.preventDefault();
        const createButton = event.currentTarget.previousElementSibling;
        const type = createButton.dataset.type;

        const itemCompendiums = game.settings.get(SYSTEM.ID, "itemCompendiums");
        if (!itemCompendiums[type]) return;

        // The configured pack can be gone — deleted by the GM, or belonging to a world this one was
        // copied from — so say so rather than throwing on a missing collection.
        const pack = game.packs.get(itemCompendiums[type]);
        if (!pack) {
            ui.notifications.warn(game.i18n.format("ESC.Packs.Missing", { pack: itemCompendiums[type] }));
            return;
        }
        pack.render(true);
    }

    async _onInlineEdit(event) {
        event.preventDefault();
        const element = event.currentTarget;
        const li = element.closest(".item");
        const item = this.actor.items.get(li?.dataset?.itemId);
        const field = element.dataset.field;

        return await item?.update({ [field]: element.value });
    }

    /**
     * Delete an item from the actor, prompting for confirmation unless shift is held.
     *
     * @private
     * @param {Event} event - The originating click event.
     * @returns {Promise<void>}
     */
    async _onItemDelete(event) {
        event.preventDefault();
        const li = event.currentTarget.closest(".item");
        const item = this.actor.items.get(li?.dataset?.itemId);
        if (event.shiftKey) {
            return item?.delete();
        } else {
            const bounds = li.getBoundingClientRect();
            return item?.deleteDialog({
                position: {
                    top: Math.min(bounds.top, window.innerHeight - 140),
                    left: Math.min(bounds.right + 8, window.innerWidth - 410),
                },
            });
        }
    }

    /**
     * Toggle an item's Handling state, flipping `system.handling` on the clicked item.
     *
     * @private
     * @param {Event} event - The originating click event.
     * @returns {Promise<ESCItem|undefined>}
     */
    _onToggleHandling(event) {
        event.preventDefault();
        const li = event.currentTarget.closest(".item");
        const item = this.actor.items.get(li?.dataset?.itemId);
        if (!item) return;
        return item.update({ "system.handling": !item.system.handling });
    }

    _onDisplayDefenses(event) {
        this.actor.displayDefenseCard();
    }

    /**
     * Restore the unit after combat. Opens a confirmation prompt whose checkboxes select which parts are
     * restored, then hands the selection to {@link ESCActor#restore}. The checkbox names match the option
     * keys, and the last selection is remembered on the sheet instance for the rest of the session.
     *
     * @private
     * @param {Event} event - The originating click event.
     * @returns {Promise<void>}
     */
    async _onRestore(event) {
        event.preventDefault();

        const defaults = this._restoreOptions ?? this.actor.constructor.RESTORE_DEFAULTS;
        const content = await foundry.applications.handlebars.renderTemplate(
            `${SYSTEM.TEMPLATE_PATH}/applications/unit-restore.hbs`,
            { defaults },
        );

        const selection = await foundry.applications.api.DialogV2.wait({
            window: { title: game.i18n.format("ESC.Restore.Title", { name: this.actor.name }) },
            content,
            buttons: [
                {
                    action: "restore",
                    label: "ESC.Restore.Confirm",
                    icon: "fas fa-rotate-left",
                    default: true,
                    // Read the checkboxes straight off the dialog's form; each name is a `restore` option.
                    callback: (event, button) =>
                        Object.fromEntries(
                            Array.from(button.form.querySelectorAll("input[type=checkbox]")).map((input) => [
                                input.name,
                                input.checked,
                            ]),
                        ),
                },
                { action: "cancel", label: "Cancel", icon: "fas fa-xmark" },
            ],
            rejectClose: false,
        });

        // Cancelling returns the button's action string, closing the dialog returns null.
        if (!selection || typeof selection !== "object") return;

        this._restoreOptions = selection;
        await this.actor.restore(selection);
        ui.notifications.info(game.i18n.format("ESC.Restore.Done", { name: this.actor.name }));
    }

    /**
     * Handle clicking on item actions like like "Use" or "Reload".
     *
     * @private
     * @param {Event} event - The originating click event.
     * @returns {void}
     */
    _onItemAction(event) {
        event.preventDefault();
        const li = event.currentTarget.closest(".item");
        const item = this.actor.items.get(li?.dataset?.itemId);
        const action = event.currentTarget.dataset.action;
        if (!action || !item) return;
        return item.use({ action, token: this.token });
    }

    /**
     * @override
     * @param {DragEvent} event - The originating drag event.
     */
    _onDragStart(event) {
        const liItem = event.currentTarget.closest(".item");
        const aAction = event.currentTarget.closest(".item-action");
        const item = this.actor.items.get(liItem?.dataset?.itemId);

        // Handle item actions
        if (item && aAction) {
            const dragData = item.toDragData();
            dragData.action = aAction.dataset.action;
            if (!dragData) return;
            // Set data transfer
            event.dataTransfer.setData("text/plain", JSON.stringify(dragData));
        } else {
            // Handle anything that is not a dragged item action
            super._onDragStart(event);
        }
    }
}
