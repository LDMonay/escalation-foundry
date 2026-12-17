import { LocalDocumentField } from "./local-document.mjs";

/**
 * A field which stores a reference to an ActiveEffect document embedded in an Actor or in an Item
 * embedded in an Actor.
 *
 * Accepted value formats:
 * - Item-embedded effect:  `.Item.abc123.ActiveEffect.def456`
 * - Actor-level effect:    `.ActiveEffect.def456`
 */
export class LocalEffectField extends LocalDocumentField {
    constructor(options = {}) {
        // Replace `model` parameter with a hardcoded reference to the ActiveEffect model.
        super(foundry.documents.BaseActiveEffect, options);
    }

    /** @override */
    initialize(value, model, options = {}) {
        if (this.idOnly) return value;
        // Retrieve the effect using its relative UUID, and check if it is of the correct type.
        return () => {
            const effect = fromUuidSync(value, { relative: model.parent }) ?? null;
            if (options.type && effect?.type !== options.type) return null;
            return effect;
        };
    }

    /** @override */
    _cast(value) {
        if (typeof value === "string") return value;
        if (value instanceof this.model) {
            // Actor-level effects use a short relative UUID; item-embedded effects use the full path.
            if (value.parent instanceof Actor) return `.ActiveEffect.${value.id}`;
            return value.getRelativeUUID(null, { toActor: true });
        }
        throw new Error(`The value provided to a LocalEffectField must be a ${this.model.name} instance.`);
    }

    /** @override */
    _validateType(value) {
        // Accept ".Item.abc123.ActiveEffect.def456" (item-embedded) or ".ActiveEffect.def456" (actor-level).
        const itemEmbedded = /.Item.[a-zA-Z0-9]{16}.ActiveEffect.[a-zA-Z0-9]{16}/.test(value);
        const actorLevel = /^\.ActiveEffect\.[a-zA-Z0-9]{16}$/.test(value);
        if (!itemEmbedded && !actorLevel)
            throw new Error(`The value provided to a LocalEffectField must be a relative UUID string.`);
    }
}
