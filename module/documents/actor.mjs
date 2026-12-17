import { ESCArmor } from "../data/armor.mjs";
import { SAVE_KEYS } from "../data/unit.mjs";
import { getRecoilEffect } from "../effects.mjs";

export class ESCActor extends Actor {
    /**
     * The actor's `unitTemplate` type item, if any.
     *
     * @type {ESCItem | null}
     */
    get template() {
        return this.items.find((item) => item.type === "unitTemplate") ?? null;
    }

    /**
     * The actor's embedded `bark` item, if any. An actor owns at most one bark (see
     * {@link ESCActor#_preCreateDescendantDocuments}).
     *
     * @type {ESCItem | null}
     */
    get bark() {
        return this.items.find((item) => item.type === "bark") ?? null;
    }

    /**
     * Enforce the "one bark per actor" rule: drop any bark item from a batch create when the actor already
     * owns one (or when the batch itself contains several).
     *
     * @override
     */
    _preCreateDescendantDocuments(parent, collection, data, options, userId) {
        if (collection === "items") {
            let hasBark = this.items.some((item) => item.type === "bark");
            for (let i = data.length - 1; i >= 0; i--) {
                if (data[i]?.type !== "bark") continue;
                if (hasBark) data.splice(i, 1);
                else hasBark = true;
            }
        }
        return super._preCreateDescendantDocuments(parent, collection, data, options, userId);
    }

    /**
     * Refresh token health bars when the vigor pool changes. Vigor is overlaid on the health bar
     * (see {@link ESCToken#_drawVigorOverlay}), but core only auto-refreshes bars for the tracked bar
     * attribute (health) — a vigor-only update would otherwise leave the overlay stale.
     *
     * @override
     */
    _onUpdate(changed, options, userId) {
        super._onUpdate(changed, options, userId);
        if (foundry.utils.hasProperty(changed, "system.vigor")) {
            for (const token of this.getActiveTokens()) token.renderFlags.set({ refreshBars: true });
        }
    }

    /**
     * Apply a Token attribute-bar edit to the actor. Core clamps the new value to `[0, max]`, but a pool
     * such as vigor may be uncapped (`max === null`) — in that case `Math.clamp(value, 0, null)` treats
     * the null bound as 0 and collapses the value. Here we only clamp against the upper bound when `max` is a
     * finite number, leaving uncapped bars free to take any nonnegative value.
     *
     * @override
     */
    async modifyTokenAttribute(attribute, value, isDelta = false, isBar = true) {
        const attr = foundry.utils.getProperty(this.system, attribute);
        const max = isBar ? attr?.max : null;
        if (!(isBar && (max === null || max === undefined))) {
            return super.modifyTokenAttribute(attribute, value, isDelta, isBar);
        }

        const current = attr.value;
        const update = isDelta ? current + value : value;
        if (update === current) return this;

        const updates = { [`system.${attribute}.value`]: Math.max(update, 0) };
        const allowed = Hooks.call("modifyTokenAttribute", { attribute, value, isDelta, isBar }, updates, this);
        return allowed !== false ? this.update(updates) : this;
    }

    /**
     * Display a chat card detailing this actor's defenses.
     *
     * @returns {Promise<ChatMessage>} - The created chat message.
     */
    async displayDefenseCard() {
        // Initialize chat data.
        const speaker = ChatMessage.getSpeaker({ actor: this });
        const messageMode = game.settings.get("core", "messageMode");

        // Retrieve roll data.
        const rollData = { ...this.getRollData(), name: this.name };

        // Collect all armor values, discarding any that are 0 or only exist due to the "all" type.
        rollData.armor = ESCArmor.getArmorString(this.system.armor);

        // Saves show their target number, or the Invulnerable marker in place of it. Chip labels are
        // abbreviated so all three fit on one line of a chat card; the full name rides along as a tooltip.
        rollData.saveList = SAVE_KEYS.map((key) => ({
            label: `ESC.${key.capitalize()}`,
            abbr: `ESC.Saves.Abbr.${key.capitalize()}`,
            value: this.system.saves[key].value,
            invulnerable: this.system.saves[key].invulnerable,
        }));

        const rollContent = await foundry.applications.handlebars.renderTemplate(
            "systems/escalation/templates/chat/defense-stats-display.hbs",
            rollData,
        );

        const chatData = {
            speaker: speaker,
            content: rollContent,
        };
        ChatMessage.implementation.applyMode(chatData, messageMode);
        return ChatMessage.create(chatData);
    }

    /**
     * The default selection for a post-combat restore. Permanent Token effects are left alone by default:
     * unlike the temporary ones, they represent lasting state a user is likely to want to keep.
     *
     * @type {Readonly<RestoreOptions>}
     */
    static RESTORE_DEFAULTS = Object.freeze({
        uses: true,
        health: true,
        power: true,
        temporaryEffects: true,
        permanentEffects: false,
    });

    /**
     * Restore this unit after combat, refilling the pools and clearing the effects that were selected.
     *
     * @param {RestoreOptions} [options] - Which parts to restore. Defaults to {@link ESCActor.RESTORE_DEFAULTS}.
     * @returns {Promise<void>}
     */
    async restore(options = {}) {
        const { actor, items, effectIds } = this._prepareRestoreUpdates(options);

        if (!foundry.utils.isEmpty(actor)) await this.update(actor);
        if (items.length) await this.updateEmbeddedDocuments("Item", items);
        if (effectIds.length) await this.deleteEmbeddedDocuments("ActiveEffect", effectIds);
    }

    /**
     * Build the updates that {@link ESCActor#restore} persists. Split out so the selection logic can be
     * exercised without a database write.
     *
     * Item uses are refilled from `system.capacity.max`, which is a reload cap for ordinary items and the
     * starting charge for restore-only ones — either way it is the value the item returns to after combat.
     * Items carrying a bare pool of uses (no max) have no value to return to and are left as they are.
     *
     * @param {RestoreOptions} [options] - Which parts to restore. Defaults to {@link ESCActor.RESTORE_DEFAULTS}.
     * @returns {{ actor: object, items: object[], effectIds: string[] }}
     * @protected
     */
    _prepareRestoreUpdates(options = {}) {
        const { uses, health, power, temporaryEffects, permanentEffects } = {
            ...this.constructor.RESTORE_DEFAULTS,
            ...options,
        };

        const actorUpdate = {};
        if (health && this.system.health.max > 0) actorUpdate["system.health.value"] = this.system.health.max;
        if (power && this.system.power.max > 0) actorUpdate["system.power.value"] = this.system.power.max;

        const itemUpdates = [];
        if (uses) {
            for (const item of this.items) {
                const { value, max } = item.system.capacity ?? {};
                if (typeof max !== "number" || max <= 0 || value === max) continue;
                itemUpdates.push({ _id: item.id, "system.capacity.value": max });
            }
        }

        // Recoil is turn-scoped combat state rather than a pool to refill, so it is not one of the options:
        // a restore always ends with a steady gun, whatever else was selected. It is a permanent token effect
        // (it does not tick down), so it is taken here and skipped by the sweep below to avoid listing twice.
        const recoilEffect = getRecoilEffect(this);
        const effectIds = recoilEffect ? [recoilEffect.id] : [];
        if (temporaryEffects || permanentEffects) {
            for (const effect of this.effects) {
                if (effect.type !== "token" || effect === recoilEffect) continue;
                if (effect.system.permanent ? permanentEffects : temporaryEffects) effectIds.push(effect.id);
            }
        }

        return { actor: actorUpdate, items: itemUpdates, effectIds };
    }

    /**
     * Apply damage to specific actors, or all selected token actors.
     *
     * @param {number | DamageInstance} damageValue - The amount of damage to apply.
     *   If only a number is given, damage type is assumed to be `untyped`, and `isFinal` is assumed to be true.
     * @param {ESCActor | ESCActor[] | null} target - The actor(s) to apply damage to. If null, all selected token actors are used.
     * @returns {Promise<ESCActor[]>} - The updated actors.
     */
    static async applyDamage(damageValue, target = null) {
        console.log("Escalation | Apply Damage");
        const rawTargets =
            target === null ? canvas.tokens.controlled.map((t) => t.actor) : Array.isArray(target) ? target : [target];
        const targets = [...new Set(rawTargets.filter((t) => Boolean(t)))];
        const damageDefaults = { total: 0, type: "untyped", armorMultiplier: 1, armorPenetration: 0, isFinal: false };
        /** @type {DamageInstance} */
        const damage =
            typeof damageValue === "number"
                ? { ...damageDefaults, total: damageValue, isFinal: true }
                : { ...damageDefaults, ...damageValue };
        const updatePromises = targets.map((target) => {
            const { total, type, armorMultiplier, armorPenetration, isFinal } = damage;

            // If the damage is final, skip armor handling and apply damage as-is
            if (isFinal) {
                return target.update(this._depleteVigorThenHealth(target, total));
            }

            const armor = target.system.armor[type] ?? 0;
            const damageReduction = Math.max((armor - armorPenetration) * armorMultiplier, 0);
            const damageTaken = Math.max(total - damageReduction, armorMultiplier);
            return target.update(this._depleteVigorThenHealth(target, damageTaken));
        });
        return Promise.all(updatePromises);
    }

    /**
     * Build a document update that applies an amount of (post-mitigation) damage, depleting the vigor
     * pool before health. Vigor only absorbs damage while it is in use ({@link system.vigor.isUsed});
     * otherwise all damage falls through to health.
     *
     * @param {ESCActor} target - The actor taking damage.
     * @param {number} amount - The amount of damage to apply. Clamped to be nonnegative.
     * @returns {object} - A document update payload touching `system.health.value` and, if any was absorbed,
     *   `system.vigor.value`.
     */
    static _depleteVigorThenHealth(target, amount) {
        const damage = Math.max(amount, 0);
        const vigor = target.system.vigor;
        const vigorValue = vigor?.isUsed ? Math.max(Number(vigor.value) || 0, 0) : 0;
        const absorbed = Math.min(vigorValue, damage);
        const overflow = damage - absorbed;

        const update = { "system.health.value": Math.max(target.system.health.value - overflow, 0) };
        if (absorbed > 0) update["system.vigor.value"] = vigorValue - absorbed;
        return update;
    }

    /**
     * Apply damage to this actor.
     *
     * @see {@link ESCActor.applyDamage}
     * @param {number | DamageInstance} damageValue - The amount of damage to apply.
     * @returns {Promise<ESCActor>} - The updated actor.
     */
    async applyDamage(damage) {
        const result = await this.constructor.applyDamage(damage, this);
        return result[0];
    }

    /**
     * The pseudo-attribute key which, when targeted by a Damage-over-Time change, drains the vigor pool
     * before health (negative values) or heals health (positive values) rather than mapping to a stored field.
     *
     * @type {string}
     */
    static DAMAGE_KEY = "damage";

    /**
     * Apply a batch of end-of-round "Damage over Time" changes to this actor in a single update.
     *
     * These originate from Active Effect changes that use the `custom` change type (see
     * {@link ESCCombat#_applyDamageOverTime}); such changes are inert during normal data preparation and
     * are instead resolved here once per round. Each change's value is added to (or, when negative,
     * subtracted from) its target key.
     *
     * The special {@link ESCActor.DAMAGE_KEY} (`"damage"`) is not a stored attribute: negative values deal
     * damage through vigor-then-health depletion (mirroring the Apply Damage button), and positive values
     * heal health. Every other key is treated as a literal numeric attribute path (e.g.
     * `system.health.value`), clamped to `[0, max]` when the field defines a positive max.
     *
     * @param {{key: string, value: number|string}[]} changes - The custom changes to apply.
     * @returns {Promise<ESCActor|undefined>} - The updated actor, or undefined when nothing changed.
     */
    async applyOverTimeChanges(changes) {
        const update = this._prepareOverTimeUpdate(changes);
        if (foundry.utils.isEmpty(update)) return;
        return this.update(update);
    }

    /**
     * Build the document update that {@link ESCActor#applyOverTimeChanges} persists. Split out so the
     * vigor/health resolution can be exercised without a database write.
     *
     * @param {{key: string, value: number|string}[]} changes - The custom changes to resolve.
     * @returns {object} - A (possibly empty) document update payload.
     * @protected
     */
    _prepareOverTimeUpdate(changes) {
        const system = this.system;
        const rollData = this.getRollData();

        // Net delta for the vigor-then-health "damage" pool (negative damages, positive heals).
        let damagePool = 0;
        // Per-attribute deltas keyed by their document path (e.g. "system.health.value").
        const attrDeltas = {};

        for (const change of changes ?? []) {
            const amount = this.constructor._resolveOverTimeValue(change.value, rollData);
            if (!amount) continue;
            if (change.key === this.constructor.DAMAGE_KEY) damagePool += amount;
            else attrDeltas[change.key] = (attrDeltas[change.key] ?? 0) + amount;
        }

        const update = {};
        const healthStart = system.health.value;
        const vigorStart = Math.max(Number(system.vigor?.value) || 0, 0);
        let health = healthStart;
        let vigor = vigorStart;

        // Plain attribute deltas. Health and vigor are folded into the running totals so they combine with
        // the damage pool below; any other pool key is written directly, clamped to a nonnegative value.
        for (const [key, delta] of Object.entries(attrDeltas)) {
            if (key === "system.health.value") {
                health += delta;
                continue;
            }
            if (key === "system.vigor.value") {
                vigor += delta;
                continue;
            }
            const current = Number(foundry.utils.getProperty(this, key)) || 0;
            let next = Math.max(current + delta, 0);
            const max = foundry.utils.getProperty(this, key.replace(/\.value$/, ".max"));
            // Clamp to max, but never below the current value: a pool already over its max may be reduced
            // toward max, yet an addition must not raise it further nor snap it back down to max.
            if (Number.isFinite(max) && max > 0) next = Math.min(next, Math.max(max, current));
            if (next !== current) update[key] = next;
        }

        // Damage pool: negative depletes vigor before health (only while vigor is in use), positive heals.
        if (damagePool < 0) {
            const dmg = -damagePool;
            const absorbed = system.vigor?.isUsed ? Math.min(vigor, dmg) : 0;
            vigor -= absorbed;
            health -= dmg - absorbed;
        } else if (damagePool > 0) {
            health += damagePool;
        }

        // Clamp and write health/vigor only when they actually changed. The upper bound is never below the
        // starting value, so a pool already over its max can still be reduced toward max while an addition
        // neither raises it further nor forces it down to max.
        health = Math.max(health, 0);
        if (Number.isFinite(system.health.max) && system.health.max > 0) {
            health = Math.min(health, Math.max(system.health.max, healthStart));
        }
        if (health !== healthStart) update["system.health.value"] = health;

        vigor = Math.max(vigor, 0);
        if (Number.isFinite(system.vigor?.max)) vigor = Math.min(vigor, Math.max(system.vigor.max, vigorStart));
        if (vigor !== vigorStart) update["system.vigor.value"] = vigor;

        return update;
    }

    /**
     * Resolve a Damage-over-Time change value to a finite number. String values may reference actor roll
     * data via "@" expressions (e.g. `-@level` on a Token effect, already substituted in prepared data);
     * anything that does not resolve to a finite number contributes nothing.
     *
     * @param {number|string} raw - The raw change value.
     * @param {object} rollData - The actor's roll data, used to resolve "@" expressions.
     * @returns {number} - The resolved amount, or 0 when it cannot be resolved.
     * @protected
     */
    static _resolveOverTimeValue(raw, rollData) {
        const str = String(raw ?? "").trim();
        if (!str) return 0;
        let resolved = str;
        if (str.includes("@")) {
            try {
                resolved = Roll.defaultImplementation.replaceFormulaData(str, rollData, { warn: false });
            } catch {
                return 0;
            }
        }
        const amount = Number(resolved);
        return Number.isFinite(amount) ? amount : 0;
    }
}

/**
 * @typedef {object} RestoreOptions
 * @property {boolean} [uses] - Refill every item's uses/ammo to its max (or initial) value.
 * @property {boolean} [health] - Refill health to its maximum.
 * @property {boolean} [power] - Refill power to its maximum.
 * @property {boolean} [temporaryEffects] - Remove the actor's temporary Token effects.
 * @property {boolean} [permanentEffects] - Remove the actor's permanent Token effects.
 */
