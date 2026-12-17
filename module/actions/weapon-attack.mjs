import { ESCALATION } from "../config.mjs";
import { DamageRoll } from "../dice/damage-roll.mjs";
import { ESCActor } from "../documents/actor.mjs";
import { recoilEffectData } from "../effects.mjs";
import { EscalationAction } from "./action.mjs";

export class AttackAction extends EscalationAction {
    static ACTION_TYPE = "attack";
    static TEMPLATE = "systems/escalation/templates/chat/weapon-attack.hbs";
    static LABEL = "ESC.ActionTypes.Attack";

    /** @override */
    static fromData({ actor, item, token, rolls, ...flags } = {}) {
        const action = super.fromData({ actor, item, token, ...flags });

        const rawResults = flags.results;
        const resultList = Array.isArray(rawResults)
            ? rawResults
            : rawResults instanceof foundry.utils.Collection
              ? Array.from(rawResults.values())
              : rawResults && typeof rawResults === "object"
                ? Object.values(rawResults)
                : [];

        action.attackRoll = rolls?.[0];
        action.damageRoll = rolls?.[1];
        action.results = new foundry.utils.Collection(
            resultList.filter((result) => result?._id).map((result) => [result._id, result]),
        );
        action.targets = resultList
            .filter((result) => result?._id)
            .map((result) => fromUuidSync(result._id))
            .filter(Boolean);

        return action;
    }

    /**
     * Acquire the targets of the attack.
     * This is currently limited to using the user's current targets.
     * TODO: Expand for template usage.
     *
     * @returns {Promise<void>}
     * @private
     */
    async _acquireTargets() {
        return Array.from(game.user.targets).map((token) => token.document);
    }

    /** @override */
    async _use(options) {
        /**
         * An array of targets of the attack.
         *
         * @type {TokenDocument[]}
         */
        this.targets = await this._acquireTargets();

        // Create and evaluate rolls
        this.attackRoll = await this._rollAttack();
        this.damageRoll = await this._rollDamage();

        for (const target of this.targets) {
            this.results.set(target.uuid, this._evaluateResult(target));
        }

        // Set flag when using weapon without remaining ammo.
        if (this.item.system.capacity.value === 0) this._renderData.noAmmo = true;

        // Recoil: the penalty this shot rolled under is worth showing on the card, and a Recoil weapon lays
        // its own points on the wielder for the attacks that follow — stacking into the Recoil effect already
        // there, if any. The effect is created after the rolls above, so the shot that generates the recoil is
        // not the one it disturbs.
        this._renderData.recoil = this.actor.system.recoil;
        const weaponRecoil = this.item.system.keyProperties.recoil;
        if (weaponRecoil > 0) this._updateData.effects.push(recoilEffectData(weaponRecoil));

        // Add usage costs to update data
        if (this.item.system.powerCost > 0) {
            this.actorUpdate["system.power.value"] = this.actor.system.power.value - this.item.system.powerCost;
        }
        if (this.item.system.capacity.value > 0) {
            this.itemUpdate["system.capacity.value"] = this.item.system.capacity.value - 1;
        }

        if (this.item.effects) this._addOnUseEffects();
    }

    /**
     * Roll the attack {@link Roll roll} for this weapon attack.
     *
     * @returns {Promise<void>}
     * @private
     * @see {@link attackRoll}
     */
    async _rollAttack() {
        // Each modifier keeps its own labelled term, so a roll that came out low says why — a recoil penalty
        // subtracts rather than adding, and reads as such in the breakdown.
        const formula = this.actor.system
            .getAttackTerms(this.item)
            .reduce(
                (formula, { label, value }) =>
                    value < 0 ? `${formula} - ${-value}[${label}]` : `${formula} + ${value}[${label}]`,
                "1d20",
            );

        const attackRoll = new Roll(formula, {});
        return attackRoll.evaluate();
    }

    /**
     * Roll the damage {@link DamageRoll roll} for this weapon attack.
     *
     * @returns {Promise<void>}
     * @private
     * @see {@link damageRoll}
     */
    async _rollDamage() {
        const damageFormula = this.item.system.damage;
        const damageType = this.item.system.damageType;

        const damageRoll = new DamageRoll(damageFormula, {}, { damageType });
        return damageRoll.evaluate();
    }

    /**
     * Evaluate the concealment check for this attack based on the raw d20 result.
     *
     * Concealment rules:
     *  - A die showing 5, 10, 15 or 20 misses targets with partial concealment.
     *  - An odd die misses targets with (full) concealment.
     * 5 and 15 are both odd and multiples of five, so they fail against both.
     *
     * @returns {{ status: "pass" | "partial" | "odd" | "fail", label: string }}
     * @private
     */
    _evaluateConcealment() {
        const die = this.attackRoll?.dice?.[0]?.total ?? 0;
        const isPartial = die > 0 && die % 5 === 0; // 5, 10, 15, 20
        const isOdd = die % 2 === 1; // full concealment

        let status;
        if (isPartial && isOdd) status = "fail";
        else if (isPartial) status = "partial";
        else if (isOdd) status = "odd";
        else status = "pass";

        return { status, label: `ESC.ConcealmentStatus.${status.capitalize()}` };
    }

    /**
     * Measure the distance between two tokens, expressed in the scene's own distance units
     * (the "Grid Distance" of the scene: feet, metres, squares, ...). Weapon ranges are authored in
     * those same units, so the two are directly comparable.
     *
     * @param {TokenDocument} source
     * @param {TokenDocument} target
     * @returns {number}
     * @private
     */
    _measureTokenDistance(source, target) {
        const grid = canvas?.grid;
        if (!grid || !source || !target) return 0;

        // `getCenterPoint` accounts for token size, hex shapes and elevation, and exists on both the
        // TokenDocument and its placeable, so it is safe whichever of the two we were handed.
        const sourceCenter = source.getCenterPoint?.();
        const targetCenter = target.getCenterPoint?.();
        if (!sourceCenter || !targetCenter) return 0;

        return grid.measurePath([sourceCenter, targetCenter]).distance ?? 0;
    }

    /**
     * Evaluate this weapon attack's results.
     * This includes determining whether the attack hits, and how much damage it deals to each target.
     *
     * @see {results}
     * @private
     * @returns {Collection<AttackResult>}
     */
    _evaluateResult(target) {
        /** @type {AttackResult} */
        const result = {
            _id: target.uuid,
        };

        // Basic defense data
        const actor = target.actor;
        const defenseType = this.item.system.weaponType === "ranged" ? "profile" : "defense";
        const defenseValue = actor.system[defenseType].total;
        const defenseLabel = actor.system.schema.fields[defenseType].label;
        result.defense = {
            total: defenseValue,
            formula: `${defenseValue}[${game.i18n.localize(defenseLabel)}]`,
        };

        // Determine effective attack value and hit state
        if (this.item.system.weaponType === "ranged" && this.item.system.range > 0) {
            const attackRange = this.item.system.range ?? 1;
            if (this.token) {
                result.distance = this._measureTokenDistance(this.token, target);
            } else {
                result.distance = 0;
            }
            const distanceOverRange = Math.max(result.distance - attackRange, 0);
            const additionalRangeIncrements = Math.ceil(distanceOverRange / attackRange);
            const rangeModifier = additionalRangeIncrements * 2;
            if (rangeModifier) {
                result.defense.total += rangeModifier;
                result.defense.formula += ` + ${rangeModifier}[${game.i18n.localize("ESC.RangeModifier")}]`;
            }
        }
        result.isHit = this.attackRoll.total >= result.defense.total;

        // Determine effective damage
        const { damageType, total: damageValue } = this.damageRoll;
        const armor = actor.system.armor[damageType] ?? 0;
        const { armorPenetration, armorMultiplier } = this.item.system;
        const damageReduction = Math.max(armor - armorPenetration, 0) * armorMultiplier;
        const damageTotal = Math.max(damageValue - damageReduction, armorMultiplier);
        const isMinDamage = Boolean(damageReduction && damageTotal === armorMultiplier);
        let damageFormula = `${damageValue}[${game.i18n.localize("ESC.Damage")}]`;
        if (damageReduction) {
            const attackLabel = game.i18n.localize("ESC.Mult");
            const apPart = armorPenetration ? `${armorPenetration}[${game.i18n.localize("ESC.ArmorPenetration")}]` : "";
            const damageReductionPart = `${armor}[${game.i18n.localize("TYPES.Item.armor")}]`;
            damageFormula += apPart
                ? ` - ${armorMultiplier}[${attackLabel}] * (${damageReductionPart} - ${apPart})`
                : ` - ${armorMultiplier}[${attackLabel}] * ${damageReductionPart}`;
        }
        result.damage = {
            total: damageTotal,
            formula: damageFormula,
            isMinimum: isMinDamage,
        };

        return result;
    }

    /** @override */
    async toMessage(options = {}) {
        const renderData = this._renderData;

        // Add rolls and their tooltips
        renderData.atkRoll = this.attackRoll;
        renderData.atkRoll.tooltip = await this.attackRoll.getTooltip();
        renderData.dmgRoll = this.damageRoll;
        renderData.dmgRoll.tooltip = await this.damageRoll.getTooltip();
        renderData.vsDefense = game.i18n.localize(
            this.item.system.weaponType === "ranged" ? "ESC.DefenseTypes.Profile" : "ESC.DefenseTypes.Defense",
        );
        renderData.concealment = this._evaluateConcealment();

        // A natural 1 on the accuracy die offers (but does not force) jamming the weapon from the card.
        renderData.fumble = this.attackRoll?.dice?.[0]?.total === 1;

        // Enrich result data with data only needed for display.
        renderData.results = this.results.map((result) => {
            const target = this.targets.find((target) => target.uuid === result._id);

            return {
                ...result,
                img: target.texture.src,
                name: target.name,
            };
        });

        this.escFlags.results = Array.from(this.results.values());
        this.escFlags.armorMultiplier = this.item.system.armorMultiplier;
        this.escFlags.armorPenetration = this.item.system.armorPenetration;

        options.chatData ??= {};
        options.chatData.rolls = [this.attackRoll, this.damageRoll];

        return super.toMessage(options);
    }

    /**
     * Jam the weapon this attack was made with, flipping `system.jammed` on the item. Offered from the chat
     * card after a natural 1 on the accuracy roll, so jamming stays the players' call rather than automatic.
     *
     * @returns {Promise<ESCItem|undefined>}
     */
    async jamWeapon() {
        const item = this.item;
        if (!item || item.system.jammed) return item;
        if (!item.isOwner) {
            ui.notifications.warn(game.i18n.localize("ESC.Notifications.JamNotOwner"));
            return;
        }
        return item.update({ "system.jammed": true });
    }

    /**
     * Apply this weapon attack's result to one or more targets.
     *
     * @param {string[] | null} targetIds - The UUIDs of the targets to apply the damage to. If null, apply to all selected token actors.
     * @returns {Promise<void>}
     */
    async applyTargetDamage(targetId) {
        // Fall back to all selected tokens if no target is provided.
        if (targetId == null)
            return ESCActor.applyDamage({
                total: this.damageRoll.total,
                type: this.damageRoll.damageType,
                armorMultiplier:
                    this._messageFlags.escalation.armorMultiplier ?? this.item?.system?.armorMultiplier ?? 1,
                armorPenetration:
                    this._messageFlags.escalation.armorPenetration ?? this.item?.system?.armorPenetration ?? 0,
            });

        const target = await fromUuid(targetId);
        const actor = target.actor;
        const result = this.results.get(targetId);
        return actor.applyDamage({ total: result.damage.total, type: this.damageRoll.damageType, isFinal: true });
    }
}

ESCALATION.ACTIONS[AttackAction.ACTION_TYPE] = AttackAction;

/**
 * @typedef {object} AttackResult
 * @property {string} _id - The UUID of the target.
 * @property {boolean} isHit - Whether the attack hit the target.
 * @property {object} damage - Damage data for this particular target.
 * @property {number} damage.total - The total damage dealt to the target.
 * @property {string} damage.formula - The formula used to calculate the damage dealt to the target.
 * @property {boolean} damage.isMinimum - Whether the damage dealt to the target is the minimum possible due to armor.
 * @property {object} defense - Defense/Profile data for this particular target.
 * @property {number} defense.total - The total defense of the target.
 * @property {string} defense.formula - The formula used to calculate the defense of the target.
 * @property {number} distance - The total distance between attacker and target; 0 for melee.
 */

/**
 * @typedef {object} DamageInstance
 * @property {number} total - The total damage dealt.
 * @property {DamageType} type - The type of damage dealt.
 * @property {number} [armorMultiplier] - A multiplier to the amount of armor that applies to the enemy.
 * @property {number} [armorPenetration] - The armor penetration of the attack; used for armor calculations.
 * @property {boolean} [isFinal] - Whether the damage is final, i.e. ignores armor.
 */
