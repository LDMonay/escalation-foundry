import { registerActiveEffectTests } from "./active-effects.spec.mjs";
import { registerBasicActorTests } from "./actor-basic.spec.mjs";
import { registerDamageOverTimeTests } from "./damage-over-time.spec.mjs";
import { registerRestoreTests } from "./restore.spec.mjs";
import { registerTemplateTests } from "./templates.spec.mjs";
import { registerWeaponAttackTest } from "./weapon-attack.spec.mjs";

Hooks.on("quenchReady", (quench) => {
    registerBasicActorTests(quench);
    registerWeaponAttackTest(quench);
    registerActiveEffectTests(quench);
    registerDamageOverTimeTests(quench);
    registerRestoreTests(quench);
    registerTemplateTests(quench);
});
