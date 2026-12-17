export class ESCActiveEffect extends ActiveEffect {
    /**
     * The actor this ActiveEffect is eventually embedded in.
     *
     * @type {Actor|null}
     */
    get actor() {
        if (this.parent instanceof Actor) return this.parent;
        return this.parent?.actor ?? null;
    }

    /**
     * Whether this is a "Token" type effect.
     *
     * @type {boolean}
     */
    get isTokenEffect() {
        return this.type === "token";
    }

    /**
     * Whether this ActiveEffect is suppressed due to system-specific logic, or should affect the actor.
     *
     * @type {boolean}
     */
    get isSuppressed() {
        // An item that only grants its benefits while handled suppresses everything it transfers to its owner
        // for as long as it is not being handled.
        if (this.parent instanceof Item && !this.parent.benefitsActive) return true;

        if (this.type === "stance") {
            // A stance's changes apply only while it is the actor's selected active stance
            // (whether it lives directly on the actor or on an embedded item). All other stances
            // are suppressed, so toggling the stance selector applies/unapplies its modifiers.
            return this.actor?.system.stance !== this;
        }
        return false;
    }

    /**
     * A human-readable label describing this effect's duration or amount.
     *
     * For Token effects, this returns the amount value (duration in rounds).
     * For all other effects it returns the standard prepared duration label.
     *
     * @type {string}
     */
    get durationLabel() {
        if (this.isTokenEffect) {
            return `${game.i18n.localize("ESC.EffectAmount.Name")}: ${this.#getTokenAmount()}`;
        }
        return this.duration.label ?? "";
    }

    /**
     * Permanent token effects represent a stack amount and should not be treated as expiring effects.
     *
     * @override
     * @type {boolean}
     */
    get isTemporary() {
        if (this.isTokenEffect && this.system?.permanent) return false;
        return super.isTemporary;
    }

    /**
     * Read the token effect amount from its source duration (v14 `{value, units}` format,
     * with a fallback for legacy `rounds` data).
     *
     * @returns {number}
     */
    #getTokenAmount() {
        const d = this._source.duration ?? {};
        if (Number.isFinite(d.value)) return d.value;
        if (Number.isFinite(d.rounds)) return d.rounds;
        return 0;
    }

    /** @override */
    async _preCreate(data, options, userId) {
        const result = await super._preCreate(data, options, userId);
        if (result === false) return false;

        const actor = this.parent;
        if (!(actor instanceof Actor)) return;

        // Token effect stacking: if a Token effect with the same name and base level already exists,
        // increase its amount (duration value in rounds) instead of creating a duplicate.
        if (this.isTokenEffect) {
            const amount = Math.max(0, this.#getTokenAmount());
            this.updateSource({ "duration.value": amount, "duration.units": "rounds" });

            // Only stack with a matching token effect of the same permanence: permanent stacks (which multiply
            // level by amount) must stay separate from temporary stacks (which tick down each round).
            const existingEffect = actor.effects.find(
                (e) =>
                    e.type === "token" &&
                    e.name === this.name &&
                    e.system.level === this.system.level &&
                    e.system.permanent === this.system.permanent,
            );
            if (existingEffect) {
                await existingEffect.update({
                    "duration.value": existingEffect.system.amount + amount,
                    "duration.units": "rounds",
                });
                return false; // Prevent creation of duplicate
            }
        }

        // Stance handling: when a stance effect is dropped directly on the actor, make it the active stance.
        // Stances created from the sheet's "add effect" button opt out via `options.activateStance === false`.
        if (this.type === "stance" && options.activateStance !== false) {
            // Clear any existing stance so _onCreate can set this one
            await actor.update({ "system.stance": "" });
        }
    }

    /** @override */
    async _onCreate(data, options, userId) {
        await super._onCreate(data, options, userId);

        // When a stance effect is created directly on an actor (not in an item), make it the active stance.
        // Stances created from the sheet's "add effect" button opt out via `options.activateStance === false`.
        // Only the initiating client performs the write: `_onCreate` runs on every client, and those without
        // ownership of the actor (or its token's ActorDelta) would fail the permission check.
        if (
            userId === game.user.id &&
            this.type === "stance" &&
            this.parent instanceof Actor &&
            options.activateStance !== false
        ) {
            await this.parent.update({ "system.stance": `.ActiveEffect.${this.id}` });
        }
    }

    /**
     * Enhance the default implementation with the option to get a relative UUID
     * for an ActiveEffect embedded in an Item embedded in an Actor.
     *
     * @override
     * @returns {string} The relative UUID for this ActiveEffect
     */
    getRelativeUUID(doc, { toActor = false } = {}) {
        if (toActor && this.actor) {
            // Match LocalEffectField._cast: actor-level effects use a short relative UUID,
            // while item-embedded effects include the containing item's path.
            if (this.parent instanceof Actor) return `.ActiveEffect.${this.id}`;
            return `.${this.parent.constructor.documentName}.${this.parent.id}.${this.constructor.documentName}.${this.id}`;
        }
        return super.getRelativeUUID(doc);
    }
}
