import { v, type Infer } from 'convex/values';

const bridgeValidator = v.union(v.literal('off'), v.literal('jacks'), v.literal('four-of-a-kind'));

export const rulesValidator = v.object({
	scoreCutoff: v.number(),
	kingOfSpades: v.boolean(),
	handSize: v.number(),
	openingEffects: v.boolean(),
	batchMode: v.union(v.literal('single'), v.literal('same-rank'), v.literal('match')),
	drawnCardBatching: v.boolean(),
	bridgeDeclaration: bridgeValidator,
	aceBehavior: v.union(v.literal('skip'), v.literal('cancel')),
	recycleMultiplier: v.union(v.literal(1), v.literal(2), v.literal(3)),
	starterPolicy: v.union(
		v.literal('highest-score'),
		v.literal('previous-starter'),
		v.literal('random')
	)
});

export type RulesConfiguration = Infer<typeof rulesValidator>;

const { batchMode, bridgeDeclaration, aceBehavior, recycleMultiplier, starterPolicy } =
	rulesValidator.fields;
export type ChoiceSetting =
	| 'batchMode'
	| 'bridgeDeclaration'
	| 'aceBehavior'
	| 'recycleMultiplier'
	| 'starterPolicy';
export const ruleChoices: { [K in ChoiceSetting]: readonly RulesConfiguration[K][] } = {
	batchMode: batchMode.members.map((member) => member.value),
	bridgeDeclaration: bridgeDeclaration.members.map((member) => member.value),
	aceBehavior: aceBehavior.members.map((member) => member.value),
	recycleMultiplier: recycleMultiplier.members.map((member) => member.value),
	starterPolicy: starterPolicy.members.map((member) => member.value)
};

export function findChoice<T extends string | number>(choices: readonly T[], value: string) {
	return choices.find((choice) => String(choice) === value);
}

// Stored rules may predate batch modes: Bridge was on or off and Batches were not configurable.
// Read them through `currentRules`.
export const storedRulesValidator = v.object({
	...rulesValidator.fields,
	batchMode: v.optional(rulesValidator.fields.batchMode),
	drawnCardBatching: v.optional(v.boolean()),
	bridgeDeclaration: v.union(bridgeValidator, v.boolean())
});

export const defaultRules = {
	scoreCutoff: 200,
	kingOfSpades: false,
	handSize: 5,
	openingEffects: true,
	batchMode: 'same-rank',
	drawnCardBatching: true,
	bridgeDeclaration: 'four-of-a-kind',
	aceBehavior: 'skip',
	recycleMultiplier: 2,
	starterPolicy: 'highest-score'
} as const satisfies RulesConfiguration;

// Legacy on/off Bridge settings map to Four of a kind/Off; missing Batch settings use defaults.
export function currentRules(rules: Infer<typeof storedRulesValidator>): RulesConfiguration {
	const { bridgeDeclaration: bridge } = rules;
	return {
		...rules,
		batchMode: rules.batchMode ?? defaultRules.batchMode,
		drawnCardBatching: rules.drawnCardBatching ?? defaultRules.drawnCardBatching,
		bridgeDeclaration: bridge === true ? 'four-of-a-kind' : bridge === false ? 'off' : bridge
	};
}
