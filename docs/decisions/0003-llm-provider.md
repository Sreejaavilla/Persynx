# ADR 0003: LLM Provider Configuration & Status

- **Status:** Pending live provider validation (offline client implemented and unit-tested)
- **Date:** 2026-12-13
- **Owner:** Person B (`backend/src/research/extraction/`)

## Context
Week 2 specification extraction requires a configurable LLM client that converts trimmed product page text into schema-validated `ProductSpecs` JSON without binding application code to a single LLM vendor.

## Implemented Client Design
Implemented in [`backend/src/research/extraction/llm-client.ts`](../../backend/src/research/extraction/llm-client.ts) using the official `openai` SDK (`^7.72.0`):
- **Public API:** `chatJson({ system, user }): Promise<{ text: string; model: string }>`
- **Environment Configuration:**
  - `LLM_API_KEY` *(required at runtime; rejected cleanly if missing without logging secrets)*
  - `LLM_MODEL` *(required at runtime; rejected cleanly if missing)*
  - `LLM_BASE_URL` *(optional OpenAI-compatible endpoint base URL; omitted uses SDK default)*
  - `LLM_JSON_MODE` *(optional boolean toggle; defaults to enabled unless set to `false`, `0`, or `no`)*
- **Request Behavior:**
  - **Timeout:** `DEFAULT_LLM_TIMEOUT_MS = 30_000` (30 seconds).
  - **Temperature:** `0`.
  - **JSON Mode:** Passes `response_format: { type: 'json_object' }` when enabled, and omits `response_format` when disabled via `LLM_JSON_MODE=false` or `jsonMode: false`.
  - **Response Validation:** Trims completion text and rejects empty or missing completion messages.

## Verified Offline Coverage
Verified in [`backend/tests/llmClient.test.ts`](../../backend/tests/llmClient.test.ts) (`4/4` offline Vitest unit tests using stubbed OpenAI-compatible client factories):
1. Forwards `LLM_BASE_URL`, `30_000 ms` timeout, `temperature: 0`, and `response_format: { type: 'json_object' }` by default.
2. Omits `response_format` when `LLM_JSON_MODE=false`.
3. Throws clear configuration errors naming `LLM_MODEL` / `LLM_API_KEY` when missing.
4. Rejects empty completion messages.

## Live Smoke Test & Pending Items
- **Smoke Script:** [`backend/src/scripts/llm-smoke.ts`](../../backend/src/scripts/llm-smoke.ts) calls `chatJson` asking for `{"ok":true}` and validates `JSON.parse(result.text).ok === true`.
- **Previous Live Attempt:** `LLM_API_KEY`, `LLM_BASE_URL`, and `LLM_MODEL` are not configured in `.env` or `backend/.env`. Running `llm-smoke.ts` against Gemini's OpenAI-compatible endpoint (`https://generativelanguage.googleapis.com/v1beta/openai/`, model `gemini-2.5-flash`) with the local environment's `GEMINI_API_KEY` failed with HTTP `400 INVALID_ARGUMENT ("Please pass a valid API key")`.
- **Pending Validation:** No LLM provider is validated for live traffic yet. Before enabling live extraction:
  1. Confirm the team's OpenAI-compatible provider choice (e.g., Groq or Gemini OpenAI-compatible endpoint) and set a valid `LLM_API_KEY`, `LLM_BASE_URL`, and `LLM_MODEL` in local `.env` (untracked).
  2. Run `npx --workspace=backend tsx src/scripts/llm-smoke.ts` until `{"ok": true}` is verified live.
  3. Record the validated model name, observed rate limits, and live JSON-mode behavior here.
