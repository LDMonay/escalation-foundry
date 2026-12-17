const { ActiveEffectConfig } = foundry.applications.sheets;

/**
 * Escalation Active Effect configuration sheet.
 *
 * Extends the core v14 ApplicationV2 config with an extra "escalation" part in the Details tab
 * (effect type selector plus Level/Permanent for Token effects), and replaces the Duration tab
 * with a simple "Amount" input for Token effects, whose duration doubles as their stack amount.
 */
export class ESCActiveEffectConfig extends ActiveEffectConfig {
    /** @override */
    static PARTS = {
        header: ActiveEffectConfig.PARTS.header,
        tabs: ActiveEffectConfig.PARTS.tabs,
        details: ActiveEffectConfig.PARTS.details,
        escalation: { template: "systems/escalation/templates/sheets/active-effect-system.hbs" },
        duration: ActiveEffectConfig.PARTS.duration,
        changes: ActiveEffectConfig.PARTS.changes,
        footer: ActiveEffectConfig.PARTS.footer,
    };

    /**
     * Whether the configured effect is a Token effect.
     * @type {boolean}
     */
    get isTokenEffect() {
        return this.document.type === "token";
    }

    /** @override */
    _configureRenderParts(options) {
        const parts = super._configureRenderParts(options);
        // Token effects replace the duration mechanics with a single stack "Amount" input
        if (this.isTokenEffect) {
            parts.duration = { template: "systems/escalation/templates/sheets/active-effect-amount.hbs" };
        }
        return parts;
    }

    /** @override */
    async _prepareContext(options) {
        const context = await super._prepareContext(options);
        if (this.isTokenEffect && context.tabs?.duration) {
            context.tabs.duration.label = game.i18n.localize("ESC.EffectAmount.Name");
            context.tabs.duration.icon = "fa-solid fa-layer-group";
        }
        return context;
    }

    /** @override */
    async _preparePartContext(partId, context, options) {
        const partContext = await super._preparePartContext(partId, context, options);
        switch (partId) {
            case "escalation": {
                // Render inside the Details tab section
                partContext.tab = partContext.tabs.details;
                partContext.effectTypes = CONFIG.ESCALATION.effectTypes;
                partContext.isTokenEffect = this.isTokenEffect;
                partContext.system = this.document.system;
                break;
            }
            case "duration": {
                if (this.isTokenEffect) {
                    partContext.tab = partContext.tabs.duration;
                    const value = partContext.source?.duration?.value ?? this.document._source.duration.value;
                    partContext.amount = Number.isFinite(value) ? value : "";
                }
                break;
            }
        }
        return partContext;
    }
}
