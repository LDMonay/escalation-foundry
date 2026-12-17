import { ESCALATION } from "../config.mjs";
import { SYSTEM } from "../const.mjs";
import { ESCArmor } from "../data/armor.mjs";

export class ESCItem extends Item {
    static displayTemplate = {
        equipment: "systems/escalation/templates/chat/item-display.hbs",
        ability: "systems/escalation/templates/chat/item-display.hbs",
        armor: "systems/escalation/templates/chat/defense-display.hbs",
        skill: "systems/escalation/templates/chat/skill-display.hbs",
        weapon: "systems/escalation/templates/chat/weapon-display.hbs",
    };

    /**
     * Create a macro from an Item drop, unless an identical macro already exists, and assign it to a hotbar slot.
     *
     * @param {Object} data     The dropped data
     * @param {number} slot     The hotbar slot to use
     * @returns {Promise<User | void>} The updated User after creating or moving the macro
     */
    static async createMacro(data, slot) {
        const item = await this.fromDropData(data);
        if (!item.isOwned) {
            ui.notifications.warn(game.i18n.localize("ESC.Notifications.ItemMacroOnlyOwned"));
            return;
        }

        // Create the macro command using the uuid.
        const action = data.action ?? "";
        const actionCls = ESCALATION.ACTIONS[action];
        let name = `${item.name}`;
        if (actionCls) name += ` (${game.i18n.localize(actionCls.LABEL)})`;

        const command = this.#buildMacroCommand(item, action);
        let macro = game.macros.find((m) => m.name === name && m.command === command);
        if (!macro) {
            macro = await Macro.create({
                name: name,
                type: "script",
                img: item.img,
                command: command,
                flags: {
                    [`${SYSTEM.ID}`]: {
                        itemMacro: true,
                        action: action,
                    },
                },
            });
        }
        return game.user.assignHotbarMacro(macro, slot);
    }

    /**
     * Build the script command for an item-action macro.
     *
     * A linked (or world) actor's item is addressed directly by its UUID. An unlinked token actor's UUID is
     * token-specific, so a macro built from it would only ever drive that one pawn. Instead the macro acts on
     * whichever pawn is currently selected — Foundry resolves the script's `actor` variable from the selected
     * token — and looks the item up by id (falling back to name). Because every copy of the same unlinked pawn
     * shares its embedded item ids, one macro can drive them all.
     *
     * @param {ESCItem} item     The owned item the macro should act on.
     * @param {string} action    The action key to invoke via {@link ESCItem#use}.
     * @returns {string}         The macro script command.
     */
    static #buildMacroCommand(item, action) {
        const actor = item.actor;
        const unlinked = actor?.isToken && !actor.token?.actorLink;
        if (!unlinked) return `fromUuidSync(${JSON.stringify(item.uuid)}).use({ action: ${JSON.stringify(action)} })`;

        // `actor` is provided by Foundry's macro scope, resolved from the currently selected token.
        const warning = game.i18n.localize("ESC.Notifications.ItemMacroNoPawn");
        return [
            `const item = actor?.items.get(${JSON.stringify(item.id)}) ?? actor?.items.getName(${JSON.stringify(item.name)});`,
            `if (!item) return ui.notifications.warn(${JSON.stringify(warning)});`,
            `item.use({ action: ${JSON.stringify(action)} });`,
        ].join("\n");
    }

    /** @override */
    async _preCreate(data, options, user) {
        await super._preCreate(data, options, user);

        // Prevent the creation of a second `unitTemplate` on an actor that already has one.
        if (this.type === "unitTemplate" && this.actor?.template) return false;
    }

    /** @override */
    async _onCreate(data, options, userId) {
        super._onCreate(data, options, userId);

        // When a unit template is attached to an actor, snapshot its base stats and copy its items onto
        // the actor. Only the initiating client performs the writes to avoid duplicate updates.
        if (userId === game.user.id && this.type === "unitTemplate" && this.actor) {
            await this.applyToActor();
        }
    }

    /** @override */
    async _onDelete(options, userId) {
        super._onDelete(options, userId);

        // Removing a unit template removes the actor items it originally supplied. Skipped when the parent
        // actor is itself being deleted (its embedded items are torn down wholesale).
        if (userId !== game.user.id || this.type !== "unitTemplate" || !(this.parent instanceof Actor)) return;
        const actorLives = this.parent.isToken
            ? Boolean(this.parent.token?.parent)
            : Boolean(game.actors?.get(this.parent.id));
        if (actorLives) await this._removeTemplateItems();
    }

    /**
     * Apply this unit template to its owning actor: seed the actor's base stats from the template's
     * (non-null) fields and copy the template's stored base items onto the actor, flagged so they can be
     * removed again if the template is later detached.
     *
     * @param {object} [options]
     * @param {boolean} [options.reapply=false] - When true, this is an explicit re-sync: previously
     *   supplied items are cleared and re-copied even if the template was already applied. When false
     *   (the automatic attach path), application is skipped if the actor already carries template items.
     * @returns {Promise<void>}
     */
    async applyToActor({ reapply = false } = {}) {
        const actor = this.actor;
        if (this.type !== "unitTemplate" || !actor) return;

        if (reapply) {
            // Explicit re-sync: clear the items this template previously supplied before re-copying.
            await this._removeTemplateItems();
        } else if (actor.items.some((item) => item.getFlag(SYSTEM.ID, "fromTemplate"))) {
            // Only one template is allowed per actor, so existing template-derived items mean this template
            // was already applied (e.g. the actor was duplicated or imported) — don't re-seed or re-copy.
            return;
        }

        // Seed base stats — unset fields are omitted so they never override the actor.
        const update = this.system.getActorApplyData();
        if (!foundry.utils.isEmpty(update)) await actor.update(update);

        // Copy stored base items onto the actor, tagging each with this template's id.
        const itemData = foundry.utils.deepClone(this.system.items ?? []).map((source) => {
            delete source._id;
            return foundry.utils.mergeObject(source, { flags: { [SYSTEM.ID]: { fromTemplate: this.id } } });
        });
        if (itemData.length) await actor.createEmbeddedDocuments("Item", itemData);
    }

    /**
     * Delete the actor items that were copied from this template when it was applied.
     *
     * @private
     * @returns {Promise<void>}
     */
    async _removeTemplateItems() {
        // Match any template-derived item (one template per actor), so cleanup is robust even if the flag's
        // template id was carried over from a duplicated/imported actor.
        const ids = this.parent.items.filter((item) => item.getFlag(SYSTEM.ID, "fromTemplate")).map((item) => item.id);
        if (ids.length) await this.parent.deleteEmbeddedDocuments("Item", ids);
    }

    /**
     * Prepare a data object which is passed to any Roll formulas which are created related to this Item
     */
    getRollData() {
        // If present, return the actor's roll data.
        if (!this.actor) return null;
        const rollData = this.actor.getRollData();
        // Grab the item's data as well.
        rollData.item = foundry.utils.deepClone(this);

        return rollData;
    }

    /**
     * Post a summary card for this item to chat.
     *
     * @returns {Promise<ChatMessage | undefined>} The created chat message.
     */
    async displayInChat() {
        // Initialize chat data.
        const speaker = ChatMessage.getSpeaker({ actor: this.actor });
        const messageMode = game.settings.get("core", "messageMode");

        // Retrieve roll data. An unowned item (a world or compendium item) has none, so fall back to a bare
        // context holding the item itself. The system config is exposed so display templates can resolve
        // enumerated labels (e.g. damage types) the same way the action-result templates do.
        const rollData = this.getRollData() ?? { item: this };
        rollData.config = ESCALATION;
        rollData.description = await foundry.applications.ux.TextEditor.implementation.enrichHTML(
            this.system.description,
            {
                rollData,
                relativeTo: this.actor,
            },
        );

        // Armor items store their protection as a list of typed bonuses; render it to a display string.
        if (this.type === "armor") rollData.armorString = ESCArmor.getArmorString(this.system.armorBonuses ?? []);

        // "Applied Effects" (stored on the item with transfer disabled) are the effects the item pushes onto
        // a target. A passive item has no "use" action to offer them from, so its summary card is the only
        // place they can be applied — the message records the item so the buttons can resolve them again.
        const appliedEffects = this.effects.filter((effect) => effect.transfer === false);
        if (appliedEffects.length) {
            rollData.effects = appliedEffects.map((e) => ({ name: e.name, img: e.img, id: e.id }));
        }

        const rollContent = await foundry.applications.handlebars.renderTemplate(
            this.constructor.displayTemplate[this.type],
            rollData,
        );

        const chatData = {
            speaker: speaker,
            content: rollContent,
            flags: { [SYSTEM.ID]: { itemUuid: this.uuid } },
        };
        ChatMessage.implementation.applyMode(chatData, messageMode);
        return ChatMessage.create(chatData);
    }

    /**
     * Use this item.
     *
     * @param {object} options - Options which configure how the item is used.
     * @param {TokenDocument} [options.token] - The specific token that is using this item.
     * @param {boolean} [options.createMessage=true] - Whether to create a chat message for this item.
     * @returns {Promise<ChatMessage>} - The created chat message, if any.
     */
    async use(options = {}) {
        const { action, token, ...otherOptions } = options;

        // Determine action through options, or default to a sensible action for the item type.
        let actionClass;
        if (action) actionClass = ESCALATION.ACTIONS[action];
        else {
            switch (this.type) {
                case "weapon":
                    actionClass = ESCALATION.ACTIONS.attack;
                    break;

                case "ability":
                case "equipment":
                    actionClass = ESCALATION.ACTIONS.itemUse;
                    break;

                // Passive types have nothing to spend or roll, so "using" one posts its summary card. This
                // is also what makes a hotbar macro built from such an item do something useful.
                case "skill":
                case "armor":
                    actionClass = ESCALATION.ACTIONS.display;
                    break;
            }
        }

        if (!actionClass) throw new Error(`Unknown action type: ${action}`);

        return actionClass.use({ actor: this.actor, token, ...otherOptions, item: this });
    }

    /**
     * Whether this item tracks a limited number of uses — either a capacity cap or a bare pool of uses with
     * no cap at all. Both count down when the item is used; only a capped item can be reloaded.
     *
     * @type {boolean}
     */
    get tracksCapacity() {
        const { value, max } = this.system.capacity ?? {};
        return (typeof max === "number" && max > 0) || typeof value === "number";
    }

    /**
     * Whether this item's passive benefits currently apply — its armor bonuses ({@link ESCUnit#armor}) and the
     * Active Effects it transfers to its owner ({@link ESCActiveEffect#isSuppressed}). An item flagged Require
     * Handling only grants them while it is being handled; anything else grants them unconditionally.
     *
     * @type {boolean}
     */
    get benefitsActive() {
        return !this.system.requireHandling || !!this.system.handling;
    }

    /**
     * Whether this item can currently be reloaded.
     *
     * @type {boolean}
     */
    get canReload() {
        if (!["weapon", "equipment", "ability"].includes(this.type)) return false;
        // A restore-only item's `max` is its starting charge, not a magazine: it is refilled by a post-combat
        // restore ({@link ESCActor#restore}) rather than reloaded mid-combat.
        if (this.system.capacity?.restoreOnly) return false;
        if (this.system.capacity?.max > 0 && this.system.capacity.value < this.system.capacity.max) return true;
        return false;
    }

    /**
     * Reload this item (if it is a weapon).
     *
     * @param {object} options - Options which configure how the item is reloaded. See {@link ItemReloadAction.use}.
     * @returns {Promise<ChatMessage>} - The created chat message, if any.
     */
    async reload(options) {
        return escalation.config.ACTIONS.reload.use({ actor: this.actor, ...options, item: this });
    }
}
