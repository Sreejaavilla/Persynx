import 'dotenv/config';
import { chatJson } from '../research/extraction/llm-client.js';

async function main(): Promise<void> {
  const result = await chatJson({
    system: 'Respond with a valid JSON object only. Do not include markdown or extra text.',
    user: 'Return exactly the JSON object {"ok":true}.',
  });

  const parsed: unknown = JSON.parse(result.text);
  if (
    typeof parsed !== 'object' ||
    parsed === null ||
    Array.isArray(parsed) ||
    (parsed as { ok?: unknown }).ok !== true
  ) {
    throw new Error(`Unexpected smoke response payload: ${result.text}`);
  }

  console.log(JSON.stringify({ model: result.model, result: parsed }));
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`llm-smoke failed: ${message}`);
  process.exitCode = 1;
});
