import * as _escalation from "./escalation.mjs";

export {};

declare global {
    // Documents
    export import ESCActor = _escalation.documents.ESCActor;
    export import ESCItem = _escalation.documents.ESCItem;

    type DamageType = keyof typeof escalation.config.damageTypes;
    // Action types
    export import ItemReloadAction = _escalation.actions.ReloadAction;
    interface DamageInstance extends _escalation.actions.DamageInstance {}
}
