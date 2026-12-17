/**
 * Manage Active Effect instances through the Actor Sheet via effect control buttons.
 * @param {MouseEvent} event      The left-click event on the effect control
 * @param {Actor|Item} owner      The owning document which manages this effect
 */
export function onManageActiveEffect(event, owner) {
    event.preventDefault();
    const a = event.currentTarget;
    const li = a.closest("tr") ?? a.closest("[data-effect-id]");
    const effect = li?.dataset.effectId ? owner.effects.get(li.dataset.effectId) : null;
    switch (a.dataset.action) {
        case "create": {
            const type = a.closest("[data-effect-type]")?.dataset.effectType ?? "standard";
            const effectData = {
                name: game.i18n.format("DOCUMENT.New", { type: game.i18n.localize(`TYPES.ActiveEffect.${type}`) }),
                img: "icons/svg/aura.svg",
                origin: owner.uuid,
                type,
            };
            // Token effects use their duration as a stack amount, measured in rounds, and default to a green
            // tint so the icon's colored backdrop reads clearly (and signals a "good" effect by default).
            if (type === "token") {
                effectData.duration = { value: 1, units: "rounds" };
                effectData.tint = "#4caf50";
            }
            // A stance created from the sheet should not auto-activate; only drag-drop / chat actions do.
            return owner.createEmbeddedDocuments("ActiveEffect", [effectData], { activateStance: false });
        }
        case "edit":
            return effect.sheet.render(true);
        case "delete":
            return effect.delete();
        case "toggle":
            return effect.update({ disabled: !effect.disabled });
    }
}

/**
 * Prepare the data structure for Active Effects which are currently applied to an Actor or Item.
 * Effects are grouped by their system type: Standard, Token, and Stance.
 * @param {ActiveEffect[]} effects    The array of Active Effect instances to prepare sheet data for
 * @return {object}                   Data for rendering
 */
export function prepareActiveEffectCategories(effects) {
    // Define effect header categories, one per system effect type
    const categories = {
        standard: {
            type: "standard",
            label: "ESC.EffectList.Standard",
            effects: [],
        },
        token: {
            type: "token",
            label: "ESC.EffectList.Token",
            effects: [],
        },
        stance: {
            type: "stance",
            label: "ESC.EffectList.Stance",
            effects: [],
        },
    };

    // Iterate over active effects, classifying them by type; unknown types display as standard
    for (const e of effects) {
        (categories[e.type] ?? categories.standard).effects.push(e);
    }
    return categories;
}

/**
 * Order effects the way every effect tile display shows them: Token effects first, then Standard, then
 * Stance.
 *
 * @param {ActiveEffect[]} effects   The effects to order.
 * @returns {ActiveEffect[]}         The same effects, in display order.
 */
export function orderEffectTiles(effects) {
    const categories = prepareActiveEffectCategories(effects);
    return [...categories.token.effects, ...categories.standard.effects, ...categories.stance.effects];
}

/**
 * Build the render data for one effect tile, shared by every surface that draws effects as tinted shapes:
 * the unit sheet's effect bar and the canvas Ctrl-hover panel. Keeping it in one place is what keeps the
 * two surfaces speaking the same visual language — the shape vocabulary below is a contract with the LESS
 * rules of the same names.
 *
 * @param {ActiveEffect} effect   The effect to describe.
 * @returns {object}              Render data for the tile.
 */
export function effectTileData(effect) {
    const color = effect.tint ? Color.from(effect.tint) : null;
    return {
        id: effect.id,
        name: effect.name,
        img: effect.img,
        type: effect.type,
        isToken: effect.type === "token",
        // Pure-white tints read as an invisible tile against a dark surface, so nudge them to a light gray.
        tint: color ? (color.valueOf() === 0xffffff ? "#cccccc" : color.css) : null,
        level: effect.system.level,
        amount: effect.system.amount,
        permanent: effect.system.permanent,
        disabled: effect.disabled,
        shapeClass: effectTileShapeClass(effect),
    };
}

/**
 * The shape modifier class for an effect tile: temporary Token effects are circles, Stances are pentagons,
 * and permanent Token and Standard effects keep the default square.
 *
 * @param {ActiveEffect} effect   The effect to classify.
 * @returns {string}              The modifier class, or an empty string for the default square.
 */
function effectTileShapeClass(effect) {
    if (effect.type === "stance") return "token-effect-stance";
    if (effect.type === "token" && !effect.system.permanent) return "token-effect-temporary";
    return "";
}

/**
 * The Active Effect a Recoil weapon lays on whoever fires it. Recoil rides the effect bar the unit sheet
 * already draws rather than being an invisible number on the actor: it shows its stack, hover names it, and
 * it can be adjusted or dropped by hand like any other token stack when a session goes off the rails.
 *
 * It is `permanent` in the Token-effect sense of "does not tick down at end of round" — recoil is not a
 * countdown, it is wiped whole when the unit's turn starts ({@link ESCCombat#_clearRecoil}). Permanence is
 * also what makes the stack count: a permanent token's effective level is `level * amount`, so at level 1
 * the amount doubles as the accumulated penalty and the change below is worth exactly that many points.
 *
 * @param {number} amount - The recoil points to add, i.e. the firing weapon's `keyProperties.recoil`.
 * @returns {object} Active Effect data ready to create on the actor. Creating a second one stacks it into
 *                   the first rather than adding a tile ({@link ESCActiveEffect#_preCreate}).
 */
export function recoilEffectData(amount) {
    return {
        name: game.i18n.localize("ESC.KeyProperties.Recoil"),
        img: "icons/svg/explosion.svg",
        type: "token",
        // Red reads as a penalty against the green the effect bar defaults to.
        tint: "#c0392b",
        duration: { value: amount, units: "rounds" },
        system: {
            level: 1,
            permanent: true,
            // `@effectiveLevel` is substituted for the stacked amount in {@link ESCTokenEffect#prepareDerivedData},
            // before changes apply, so the penalty tracks the stack with no further bookkeeping.
            changes: [{ key: "system.recoil", type: "add", value: "@effectiveLevel" }],
        },
        flags: { escalation: { recoil: true } },
    };
}

/**
 * The Recoil effect a unit is carrying, if any. Found by its flag rather than its name, which is localized
 * and which players may rename.
 *
 * @param {ESCActor} actor - The actor to look on.
 * @returns {ESCActiveEffect | undefined}
 */
export function getRecoilEffect(actor) {
    return actor.effects.find((effect) => effect.flags.escalation?.recoil);
}

/**
 * Apply a copy of an effect to every currently controlled token's actor.
 *
 * @param {object} effectData          Serialized ActiveEffect data (e.g. from `effect.toObject()`).
 * @param {object} [options]
 * @param {string} [options.appliedFrom]  The source effect's UUID, recorded on the copy so repeated applies of
 *                                         a non-stacking effect dedup by source instead of piling up.
 * @returns {Promise<number>}          The number of actors the effect was applied to.
 */
export async function applyEffectToControlledActors(effectData, { appliedFrom } = {}) {
    const targets = canvas.tokens.controlled.map((token) => token.actor).filter(Boolean);
    if (!targets.length) {
        ui.notifications?.warn(game.i18n.localize("ESC.NoTokenSelected"));
        return 0;
    }

    effectData = foundry.utils.deepClone(effectData);
    // The applied copy lives directly on the target actor, so it should transfer/apply normally.
    effectData.transfer = true;
    if (appliedFrom) foundry.utils.setProperty(effectData, "flags.escalation.appliedFrom", appliedFrom);

    const isToken = effectData.type === "token";
    for (const target of targets) {
        // Token effects are meant to accumulate: let each apply flow into ESCActiveEffect#_preCreate, which
        // increases the matching stack's amount. Non-stacking effects dedup by their source so a second
        // apply does not double-apply the same buff.
        if (!isToken && appliedFrom && target.effects.find((e) => e.flags.escalation?.appliedFrom === appliedFrom))
            continue;
        await ActiveEffect.implementation.create(effectData, { parent: target });
    }
    return targets.length;
}
