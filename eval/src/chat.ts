import { createInterface } from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';
import { parseArgs } from 'node:util';
import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import { generateText, stepCountIs, type ModelMessage } from 'ai';
import { loadEvalEnv } from './env.js';
import { resolveProfiles } from './profiles.js';
import {
	assertMcpHealthy,
	connectEvalMcp,
	fetchDemoWorldSnapshot,
	filterToolSet
} from './mcp-helpers.js';

async function main(): Promise<void> {
	const { values } = parseArgs({
		args: Bun.argv.slice(2),
		options: {
			profile: { type: 'string', short: 'p', default: 'full-concise' },
			runner: { type: 'string', short: 'r' },
			model: { type: 'string', short: 'm' },
			'base-url': { type: 'string' },
			'api-key': { type: 'string' },
			thinking: { type: 'string' }
		}
	});

	const env = loadEvalEnv();
	const [profile] = resolveProfiles(values.profile);
	const runnerCfg = env.runners[values.runner || env.defaultRunner] ?? env.runners['llama-cpp'];
	const modelId = values.model || runnerCfg?.defaultModel || env.llmModel;
	const baseUrl = values['base-url'] || runnerCfg?.baseUrl || env.llmBaseUrl;
	const apiKey =
		values['api-key'] ??
		(values['base-url'] ? env.llmApiKey : (runnerCfg?.apiKey ?? env.llmApiKey));
	const enableThinking =
		values.thinking === 'on' ? true : values.thinking === 'off' ? false : profile.enableThinking;
	const token = env.tokens[profile.tokenScope];

	if (!token) {
		throw new Error(
			`Missing token for scope "${profile.tokenScope}" in eval/.env.eval. Run \`bun run db:reset\` first.`
		);
	}

	await assertMcpHealthy(env.mcpUrl);
	const world = await fetchDemoWorldSnapshot(env.mcpUrl, env.tokens.full || token);
	const client = await connectEvalMcp(env.mcpUrl, token);

	const rawTools = await client.tools();
	const tools = filterToolSet(rawTools, profile.allowedTools);
	const provider = createOpenAICompatible({
		name: runnerCfg?.id || 'local-llm',
		baseURL: baseUrl,
		apiKey,
		...(enableThinking !== undefined
			? {
					transformRequestBody: (body) => ({
						...body,
						chat_template_kwargs: {
							...(typeof body.chat_template_kwargs === 'object' && body.chat_template_kwargs
								? body.chat_template_kwargs
								: {}),
							enable_thinking: enableThinking
						}
					})
				}
			: {})
	});

	const system = `${profile.systemPrompt}\n\nToday is ${world.activeDateStr} (tomorrow is ${world.tomorrowDateStr}).`;
	const messages: ModelMessage[] = [];

	console.log(`[chat] Model:   ${modelId} (${baseUrl})`);
	console.log(`[chat] Profile: ${profile.id} (scope=${profile.tokenScope})`);
	console.log(`[chat] Tools:   ${Object.keys(tools).join(', ')}`);
	console.log(`[chat] Type "exit" or Ctrl+C to quit.\n`);

	const rl = createInterface({ input, output });
	try {
		while (true) {
			const line = (await rl.question('you> ')).trim();
			if (!line) continue;
			if (line === 'exit' || line === 'quit') break;

			messages.push({ role: 'user', content: line });
			const t0 = performance.now();

			try {
				const result = await generateText({
					model: provider.chatModel(modelId),
					system,
					messages,
					tools,
					temperature: profile.temperature ?? 0,
					stopWhen: stepCountIs(profile.maxSteps ?? 6)
				});

				for (const step of result.steps) {
					for (const tc of step.toolCalls) {
						console.log(`  [tool] ${tc.toolName}(${JSON.stringify(tc.input)})`);
					}
				}

				const elapsed = Math.round(performance.now() - t0);
				console.log(`\nai (${elapsed}ms)> ${result.text}\n`);
				if (result.response.messages.length > 0) {
					messages.push(...result.response.messages);
				} else {
					messages.push({ role: 'assistant', content: result.text });
				}
			} catch (err) {
				console.error(`\n[error] ${err instanceof Error ? err.message : String(err)}\n`);
				messages.pop();
			}
		}
	} finally {
		rl.close();
		await client.close();
	}
}

main().catch((err) => {
	console.error('[chat] Fatal error:', err instanceof Error ? err.message : err);
	process.exit(1);
});
